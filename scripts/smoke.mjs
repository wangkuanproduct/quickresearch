// QuickResearch 1.1.1 真实冒烟脚本（模型链路，写 docs/evidence/<阶段>/冒烟记录.md）。
// 遵循通用手册第十节：无 Key 时不跑、不造记录、如实"待验"；有 Key 时跑真实链路并自动写记录。
// 链路：①多引擎检索（工程，真实浏览器）②行业名→模型竞品发现（真实调用，需 Key）。
import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { discoverCompetitors } from "../src/lib/discover-competitors.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const STAGE = process.env.QR_STAGE || "阶段2-1";
const EVIDENCE = path.join(rootDir, "docs", "evidence", STAGE);
const RECORD = path.join(EVIDENCE, "冒烟记录.md");
const SAMPLE_INDUSTRY = process.env.QR_SMOKE_INDUSTRY || "C端电商平台";
const SAMPLE_LIST = process.env.QR_SMOKE_LIST || '["京东", "淘宝"]';

const apiKey = (process.env.QR_LLM_API_KEY || process.env.DEEPSEEK_API_KEY || "").trim();
const baseUrl = (process.env.QR_LLM_BASE_URL || "https://api.deepseek.com/v1").trim();
const model = (process.env.QR_LLM_MODEL || "deepseek-chat").trim();

function now() {
  return new Date().toLocaleString("sv-SE", { timeZone: "Asia/Shanghai" }).replace("T", " ");
}

function appendRecord(chain, totalMs, inputTokens, outputTokens, retries, result) {
  const time = now();
  const header =
    "# 冒烟记录（冒烟脚本自动写入，不得手填）\n" +
    `- 产品：QuickResearch\n- 阶段：${STAGE}\n- 模型：${model}（真实调用）\n- 写入时间：${time}\n\n` +
    "| 时间 | 链路 | 请求 ID | 输入 token | 输出 token | 首字耗时 | 总耗时 | 结构校验 | 重试次数 | 结果 |\n" +
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |\n";
  const line =
    `| ${time} | ${chain} | - | ${inputTokens !== undefined ? inputTokens : "-"} | ` +
    `${outputTokens !== undefined ? outputTokens : "-"} | - | ${(totalMs / 1000).toFixed(1)}s | - | ${retries} | ${result} |\n`;
  return fs
    .mkdir(EVIDENCE, { recursive: true })
    .then(() =>
      fs
        .readFile(RECORD, "utf8")
        .then((old) => (old.trim() ? `${old.replace(/\n$/, "")}\n${line}` : header + line))
        .catch(() => header + line)
    )
    .then((text) => fs.writeFile(RECORD, text));
}

function runSourcesStage(competitors) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [path.join(rootDir, "src/discover_sources.mjs"), "--prompt", "多引擎检索冒烟", "--stage", "sources", "--competitors-json", JSON.stringify(competitors)],
      { stdio: ["ignore", "pipe", "pipe"] }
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

if (!apiKey) {
  console.log("待验：未配置 QR_LLM_API_KEY，真实模型冒烟未运行（冒烟记录不写，避免无 Key 造记录）。");
  console.log("配置后重跑：export QR_LLM_API_KEY=sk-… && node scripts/smoke.mjs");
  console.log("多引擎检索（工程链路，无需 Key）可单独真实验证：");
  console.log('node src/discover_sources.mjs --stage sources --competitors-json \'["京东","淘宝"]\'');
  process.exitCode = 0;
} else {
  let exitCode = 0;

  // 链路 1：多引擎检索（真实浏览器 + 搜索引擎）
  try {
    let competitors;
    try { competitors = JSON.parse(SAMPLE_LIST); } catch { competitors = SAMPLE_LIST.split(/[、,，\n]/).map((s) => s.trim()).filter(Boolean); }
    const started = Date.now();
    const searchResult = await runSourcesStage(competitors);
    const elapsed = Date.now() - started;
    const missing = searchResult.missing || [];
    const ok = searchResult.results.length > 0;
    const result = ok
      ? `通过（引擎 ${searchResult.provider}，${searchResult.results.length} 条来源${missing.length ? `；${missing.join("、")} 未搜到来源` : ""}）`
      : "失败（无可用来源）";
    await appendRecord("多引擎检索（竞品清单 → 来源）", elapsed, undefined, undefined, 0, result);
    console.log(`链路1（多引擎检索）：${result}`);
    if (!ok) exitCode = 1;
  } catch (error) {
    console.error(`链路1 失败：${error.message}`);
    exitCode = 1;
  }

  // 链路 2：行业名 → 模型竞品发现（真实调用）
  try {
    const started = Date.now();
    const found = await discoverCompetitors(SAMPLE_INDUSTRY, { baseUrl, model, apiKey });
    const elapsed = Date.now() - started;
    if (found.status !== "completed" || !found.competitors?.length) {
      throw new Error("未发现有效竞品");
    }
    const usage = found.usage || {};
    await appendRecord(
      `模型竞品发现（${SAMPLE_INDUSTRY} → ${found.competitors.length} 家）`,
      elapsed,
      usage.promptTokens,
      usage.completionTokens,
      0,
      `通过（${found.competitors.map((c) => c.name).join("、")}）`
    );
    console.log(`链路2（模型竞品发现）：通过，${found.competitors.length} 家：${found.competitors.map((c) => c.name).join("、")}`);
  } catch (error) {
    await appendRecord(`模型竞品发现（${SAMPLE_INDUSTRY}）`, Date.now(), undefined, undefined, 0, `失败（${error.message.slice(0, 100)}）`);
    console.error(`链路2 失败：${error.message}`);
    exitCode = 1;
  }

  process.exitCode = exitCode;
}