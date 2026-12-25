// QuickResearch 1.1.1 真实冒烟脚本（Electron 版）——从应用「设置」读取已保存的模型配置，
// 让产品经理无需在终端里改任何字：在应用里粘贴 Key 保存后，跑 `npm run smoke` 即可。
// 结果自动写入 docs/evidence/<阶段>/冒烟记录.md（无配置时不写记录、如实"待验"）。
import { app, safeStorage } from "electron";
import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { collectBrowserEvidence } from "../src/lib/browser-collector.mjs";
import { extractByDimension } from "../src/lib/research-evidence.mjs";
import { DIMENSIONS } from "../src/lib/dimensions.mjs";
import { buildSourceIndex, annotateWithSources, analyzeCompetitors } from "../src/lib/competitor-analysis.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const STAGE = process.env.QR_STAGE || "阶段3-1";
const EVIDENCE = path.join(rootDir, "docs", "evidence", STAGE);
const RECORD = path.join(EVIDENCE, "冒烟记录.md");
const SAMPLE_INDUSTRY = process.env.QR_SMOKE_INDUSTRY || "C端电商平台";
const SAMPLE_LIST = process.env.QR_SMOKE_LIST || '["京东", "淘宝"]';

function llmPaths() {
  const configDir = path.join(app.getPath("userData"), "llm");
  return { settingsPath: path.join(configDir, "settings.json"), secretPath: path.join(configDir, "api-key.bin") };
}

async function readLlmConfig() {
  const { settingsPath, secretPath } = llmPaths();
  let settings = { baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" };
  try {
    settings = { ...settings, ...JSON.parse(await fs.readFile(settingsPath, "utf8")) };
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  let apiKey = "";
  try {
    const encrypted = await fs.readFile(secretPath);
    const available = await safeStorage.isAsyncEncryptionAvailable();
    if (!available) throw new Error("当前系统安全存储不可用");
    const decrypted = await safeStorage.decryptStringAsync(encrypted);
    apiKey = decrypted.result;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  return {
    baseUrl: settings.baseUrl,
    model: settings.model,
    apiKey,
    configured: Boolean(settings.baseUrl && settings.model && apiKey)
  };
}

function now() {
  return new Date().toLocaleString("sv-SE", { timeZone: "Asia/Shanghai" }).replace("T", " ");
}

function appendRecord(model, chain, totalMs, inputTokens, outputTokens, retries, result) {
  const time = now();
  const header =
    "# 冒烟记录（冒烟脚本自动写入，不得手填）\n" +
    `- 产品：QuickResearch\n- 阶段：${STAGE}\n- 模型：${model}（真实调用）\n- 写入时间：${time}\n\n` +
    "| 时间 | 链路 | 请求 ID | 输入 token | 输出 token | 首字耗时 | 总耗时 | 结构校验 | 重试次数 | 结果 |\n" +
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |\n";
  const line =
    `| ${time} | ${chain} | - | ${inputTokens !== undefined ? inputTokens : "-"} | ` +
    `${outputTokens !== undefined ? outputTokens : "-"} | - | ${(totalMs / 1000).toFixed(1)}s | - | ${retries} | ${result} |\n`;
  const write = (text) => fs.writeFile(RECORD, text);
  return fs.mkdir(EVIDENCE, { recursive: true })
    .then(() => fs.readFile(RECORD, "utf8"))
    .then((old) => write(old.trim() ? `${old.replace(/\n$/, "")}\n${line}` : header + line))
    .catch(() => write(header + line));
}

function runSourcesStage(competitors) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [path.join(rootDir, "src/discover_sources.mjs"), "--prompt", "多引擎检索冒烟", "--stage", "sources", "--competitors-json", JSON.stringify(competitors)],
      { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } }
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk.toString(); });
    child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code !== 0) return reject(new Error(stderr.trim() || `来源搜索退出码 ${code}`));
      try {
        resolve(JSON.parse(stdout.trim().split("\n").filter(Boolean).at(-1)));
      } catch {
        reject(new Error("来源搜索返回了无法解析的结果"));
      }
    });
  });
}

function runDiscoverStage(industry, cfg) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [path.join(rootDir, "src/discover_sources.mjs"), "--stage", "discover", "--prompt", industry],
      {
        stdio: ["ignore", "pipe", "pipe"],
        env: {
          ...process.env,
          ELECTRON_RUN_AS_NODE: "1",
          QUICKRESEARCH_LLM_BASE_URL: cfg.baseUrl,
          QUICKRESEARCH_LLM_MODEL: cfg.model,
          QUICKRESEARCH_LLM_API_KEY: cfg.apiKey
        }
      }
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk.toString(); });
    child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code !== 0) return reject(new Error(stderr.trim() || `竞品发现退出码 ${code}`));
      try {
        resolve(JSON.parse(stdout.trim().split("\n").filter(Boolean).at(-1)));
      } catch {
        reject(new Error("竞品发现返回了无法解析的结果"));
      }
    });
  });
}

app.whenReady().then(async () => {
  const cfg = await readLlmConfig();
  if (!cfg.configured) {
    console.log("待验：应用里还没保存完整的模型配置。请打开应用 → 右上角「⚙ 设置」→ 填 Base URL、模型名、API Key → 保存，再回来跑 npm run smoke。");
    app.exit(0);
    return;
  }

  let exitCode = 0;
  let chain1Sources = [];

  // 链路 1：多引擎检索（真实浏览器 + 搜索引擎，不调模型）
  try {
    let competitors;
    try { competitors = JSON.parse(SAMPLE_LIST); } catch { competitors = SAMPLE_LIST.split(/[、,，\n]/).map((s) => s.trim()).filter(Boolean); }
    const started = Date.now();
    const searchResult = await runSourcesStage(competitors);
    chain1Sources = searchResult.results || [];
    const elapsed = Date.now() - started;
    const missing = searchResult.missing || [];
    const ok = searchResult.results.length > 0;
    const result = ok
      ? `通过（引擎 ${searchResult.provider}，${searchResult.results.length} 条来源${missing.length ? `；${missing.join("、")} 未搜到来源` : ""}）`
      : "失败（无可用来源）";
    await appendRecord(cfg.model, "多引擎检索（竞品清单 → 来源）", elapsed, undefined, undefined, 0, result);
    console.log(`链路1（多引擎检索）：${result}`);
    if (!ok) exitCode = 1;
  } catch (error) {
    console.error(`链路1 失败：${error.message}`);
    exitCode = 1;
  }

  // 链路 2：行业名 → 模型竞品发现（真实调用）
  try {
    const started = Date.now();
    const found = await runDiscoverStage(SAMPLE_INDUSTRY, cfg);
    const elapsed = Date.now() - started;
    const competitors = found.competitors || [];
    if (found.kind !== "industry" || competitors.length === 0) {
      throw new Error("未发现有效竞品");
    }
    await appendRecord(
      cfg.model,
      `模型竞品发现（${SAMPLE_INDUSTRY} → ${competitors.length} 家）`,
      elapsed,
      undefined,
      undefined,
      0,
      `通过（${competitors.map((c) => c.name).join("、")}）`
    );
    console.log(`链路2（模型竞品发现 → 竞品确认页数据）：通过，${competitors.length} 家：${competitors.map((c) => c.name).join("、")}`);
  } catch (error) {
    await appendRecord(cfg.model, `模型竞品发现（${SAMPLE_INDUSTRY}）`, Date.now(), undefined, undefined, 0, `失败（${error.message.slice(0, 100)}）`);
    console.error(`链路2 失败：${error.message}`);
    exitCode = 1;
  }

  // 链路 3：分析结论（真实采集网页 ➜ 按维度抽取证据 ➜ 模型生成结论 + 引用护栏）
  try {
    const byProduct = new Map();
    for (const r of chain1Sources) {
      if (!byProduct.has(r.product)) byProduct.set(r.product, []);
      if (byProduct.get(r.product).length < 1) byProduct.get(r.product).push(r);
    }
    const sources = [...byProduct.entries()].map(([product, list]) => ({
      product,
      company: "",
      sources: list.map((r) => ({ label: r.title || r.domain || product, url: r.url }))
    }));
    if (sources.length === 0) throw new Error("链路1没有可用来源，无法采集与分析");
    const names = sources.map((s) => s.product).join("、");
    const started = Date.now();
    const collected = await collectBrowserEvidence({
      sources,
      runId: `smoke-analysis-${Date.now()}`,
      screenshotDir: path.join(EVIDENCE, "smoke-analysis"),
      includeText: true
    });
    const dimEvidence = extractByDimension(collected.products, DIMENSIONS.map((d) => d.key));
    const { byUrl } = buildSourceIndex(dimEvidence);
    const annotated = annotateWithSources(dimEvidence, byUrl);
    const analysis = await analyzeCompetitors({
      prompt: `竞品分析：${names}`,
      dimEvidence: annotated,
      config: { baseUrl: cfg.baseUrl, model: cfg.model, apiKey: cfg.apiKey }
    });
    const elapsed = Date.now() - started;
    if (analysis.status !== "completed" || !analysis.findings?.length) {
      throw new Error(analysis.status === "no_evidence" ? "未采集到可用于分析的证据" : "分析结论生成失败");
    }
    const usage = analysis.usage || {};
    await appendRecord(
      cfg.model,
      `分析结论（${names} → ${analysis.findings.length} 条）`,
      elapsed,
      usage.promptTokens,
      usage.completionTokens,
      0,
      `通过（${analysis.findings.length} 条结论、${analysis.conflicts.length} 条分歧）`
    );
    const findingsLines = analysis.findings.map((f, i) => `${i + 1}. ${f.text} ${f.citation}`).join("\n");
    const conflictLines = analysis.conflicts.length
      ? analysis.conflicts.map((c, i) => `${i + 1}. ${c.text} ${c.citation}`).join("\n")
      : "（未发现明显分歧）";
    const sampleText =
      `# 分析结论样例（冒烟自动生成，供验收打分）\n` +
      `- 任务：${names}\n- 生成时间：${now()}\n- 模型：${cfg.model}\n\n` +
      `## 总体判断\n${analysis.summary || "（无）"}\n\n` +
      `## 关键结论（${analysis.findings.length} 条）\n${findingsLines}\n\n` +
      `## 分歧（${analysis.conflicts.length} 条）\n${conflictLines}\n`;
    await fs.mkdir(EVIDENCE, { recursive: true });
    await fs.writeFile(path.join(EVIDENCE, "分析结论样例.md"), sampleText);
    console.log(`链路3 总体判断：${analysis.summary || "（无）"}`);
    console.log(`链路3 关键结论样例：\n${findingsLines}`);
    console.log(`链路3（分析结论）：通过，${analysis.findings.length} 条结论、${analysis.conflicts.length} 条分歧（${(elapsed / 1000).toFixed(1)}s）`);
  } catch (error) {
    await appendRecord(cfg.model, "分析结论", Date.now(), undefined, undefined, 0, `失败（${error.message.slice(0, 100)}）`);
    console.error(`链路3 失败：${error.message}`);
    exitCode = 1;
  }

  console.log(exitCode === 0 ? "✅ 三条链路都通过，冒烟记录已写入。" : "⚠ 有链路未通过，见上方输出。");
  app.exit(exitCode);
});