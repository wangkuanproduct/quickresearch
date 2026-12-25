// QuickResearch 真实端到端冒烟脚本（本产品首版不用模型）。
// 跑真实链路：读预置来源 → 本机 Chrome 采集真实网页 → 证据抽取 → 成果生成，
// 并把结果追加写入 docs/evidence/阶段2-1/冒烟记录.md（verify.sh 判定是否表第 3 项）。
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { collectBrowserEvidence } from "../src/lib/browser-collector.mjs";
import { analyzeResearchEvidence } from "../src/lib/research-evidence.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const STAGE = process.env.QR_STAGE || "阶段2-1";
const EVIDENCE = path.join(rootDir, "docs", "evidence", STAGE);
const RECORD = path.join(EVIDENCE, "冒烟记录.md");
const MODEL_LABEL = "无（本产品首版不用模型，纯工程阶段真实端到端冒烟）";
const PROMPT = "调研 Kimi Work、豆包工作、WorkBuddy、千问办公，比较网页操作、表格、报告与定时任务能力";

function now() {
  return new Date().toLocaleString("sv-SE", { timeZone: "Asia/Shanghai" }).replace("T", " ");
}

function appendRecord(chain, totalMs, result) {
  const time = now();
  const header = "# 冒烟记录（冒烟脚本自动写入，不得手填）\n" +
    `- 产品：QuickResearch\n- 阶段：${STAGE}\n- 模型：${MODEL_LABEL}\n- 写入时间：${time}\n\n` +
    "| 时间 | 链路 | 请求 ID | 输入 token | 输出 token | 首字耗时 | 总耗时 | 结构校验 | 重试次数 | 结果 |\n" +
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |\n";
  const line = `| ${time} | ${chain} | - | - | - | - | ${(totalMs / 1000).toFixed(1)}s | - | 0 | ${result} |\n`;
  return fs.mkdir(EVIDENCE, { recursive: true }).then(() =>
    fs.readFile(RECORD, "utf8").then((old) => (old.trim() ? old.replace(/\n$/, "") + "\n" + line : header + line)).catch(() => header + line)
  ).then((text) => fs.writeFile(RECORD, text));
}

async function runBuilder(inputPath, outputDir) {
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [
      path.join(rootDir, "src/build_outputs.mjs"),
      "--input", inputPath,
      "--output-dir", outputDir,
      "--quiet"
    ], { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(stderr || `文件生成器退出码 ${code}`))));
  });
}

const started = Date.now();
try {
  // 1. 真实采集：config/sources.json 里 4 个产品、9 个官方页面（本机 Chrome）
  const sources = JSON.parse(await fs.readFile(path.join(rootDir, "config", "sources.json"), "utf8"));
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "qr-smoke-"));
  const evidence = await collectBrowserEvidence({
    sources,
    runId: "smoke",
    screenshotDir: path.join(tmp, "screenshots"),
    includeText: true
  });
  const failedSources = evidence.products.flatMap((p) => p.sources).filter((s) => s.status < 200 || s.status >= 400 || (s.textLength ?? 0) === 0);
  const collectedMs = Date.now() - started;

  // 2. 证据抽取：带引用 + 冲突提示
  const pages = evidence.products.flatMap((p) => p.sources);
  const research = analyzeResearchEvidence(PROMPT, pages);
  const extractMs = Date.now() - started;

  // 3. 成果生成：Excel + Markdown + JSON
  evidence.mode = "research";
  evidence.research = research;
  evidence.research.synthesis = { status: "not_configured", findings: [], conflicts: [] };
  for (const page of pages) delete page.text;
  const evidencePath = path.join(tmp, "evidence.json");
  await fs.writeFile(evidencePath, JSON.stringify(evidence));
  const outDir = path.join(tmp, "outputs");
  await runBuilder(evidencePath, outDir);
  const buildMs = Date.now() - started;

  const result = failedSources.length === 0 ? "通过" : "失败";
  await appendRecord("真实采集（4 产品 9 页面）", collectedMs, failedSources.length === 0 ? "通过" : `失败（${failedSources.length} 个来源）`);
  await appendRecord("证据抽取（带引用+冲突提示）", extractMs, research.claims.length > 0 ? "通过" : "失败（无证据）");
  await appendRecord("成果生成（Excel/MD/JSON）", buildMs, "通过");
  await fs.rm(tmp, { recursive: true, force: true });
  console.log(`冒烟完成：采集 ${failedSources.length === 0 ? "成功" : "失败 " + failedSources.length + " 来源"}，证据 ${research.claims.length} 条，冲突 ${research.conflicts.length} 条，成果 ${result}`);
  if (failedSources.length > 0) process.exitCode = 1;
} catch (error) {
  await appendRecord("真实端到端链路", Date.now() - started, `失败（${error.message.slice(0, 120)}）`).catch(() => {});
  console.error(`冒烟失败：${error.message}`);
  process.exitCode = 1;
}
