import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { collectBrowserEvidence } from "./lib/browser-collector.mjs";
import { extractByDimension } from "./lib/research-evidence.mjs";
import { DIMENSIONS } from "./lib/dimensions.mjs";
import { buildSourceIndex, annotateWithSources, analyzeCompetitors } from "./lib/competitor-analysis.mjs";

const rootDir = path.resolve(import.meta.dirname, "..");
const promptIndex = process.argv.indexOf("--prompt");
const prompt = promptIndex >= 0 ? process.argv[promptIndex + 1] : "调研 Kimi Work、豆包工作、WorkBuddy、千问办公";
const sourcesJsonIndex = process.argv.indexOf("--sources-json");
const selectedSources = sourcesJsonIndex >= 0 ? JSON.parse(process.argv[sourcesJsonIndex + 1]) : [];
const dimensionsIndex = process.argv.indexOf("--dimensions");
const selectedDimensions = dimensionsIndex >= 0 ? JSON.parse(process.argv[dimensionsIndex + 1]) : null;
const outputRootIndex = process.argv.indexOf("--output-root");
const outputRoot = outputRootIndex >= 0 ? path.resolve(process.argv[outputRootIndex + 1]) : path.join(rootDir, "outputs");
const taskIdIndex = process.argv.indexOf("--task-id");
const taskId = taskIdIndex >= 0 ? process.argv[taskIdIndex + 1] : `task-${new Date().toISOString().replaceAll(":", "-").replaceAll(".", "-")}`;
const taskDir = path.join(outputRoot, "mvp-task", taskId);
const configuredSources = JSON.parse(await fs.readFile(path.join(rootDir, "config/sources.json"), "utf8"));
const customResearch = selectedSources.length > 0;
const sources = customResearch ? [{
  product: "自定义研究",
  company: "",
  sources: selectedSources.map((source) => ({ label: source.title || source.domain, url: source.url }))
}] : configuredSources;

function emit(type, payload = {}) {
  process.stdout.write(`${JSON.stringify({ type, taskId, at: new Date().toISOString(), ...payload })}\n`);
}

async function runBuilder(inputPath) {
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [
      path.join(rootDir, "src/build_outputs.mjs"),
      "--input", inputPath,
      "--output-dir", taskDir,
      "--quiet"
    ], { cwd: outputRoot, stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
    child.on("error", reject);
    child.on("exit", (code) => code === 0 ? resolve() : reject(new Error(stderr || `文件生成器退出码 ${code}`)));
  });
}

try {
  await fs.mkdir(taskDir, { recursive: true });
  emit("task.started", { prompt });
  const evidence = await collectBrowserEvidence({
    sources,
    runId: taskId,
    screenshotDir: path.join(taskDir, "screenshots"),
    includeText: customResearch
  });
  if (customResearch) {
    const pages = evidence.products.flatMap((product) => product.sources);
    evidence.mode = "competitor";
    evidence.selectedDimensions = selectedDimensions ?? DIMENSIONS.map((d) => d.key);
    const dimEvidence = extractByDimension(evidence.products, evidence.selectedDimensions);
    const { sources, byUrl } = buildSourceIndex(dimEvidence);
    evidence.dimensionEvidence = annotateWithSources(dimEvidence, byUrl);
    evidence.sourceIndex = sources;
    const llmConfig = {
      baseUrl: process.env.QUICKRESEARCH_LLM_BASE_URL || "",
      model: process.env.QUICKRESEARCH_LLM_MODEL || "",
      apiKey: process.env.QUICKRESEARCH_LLM_API_KEY || ""
    };
    try {
      evidence.synthesis = await analyzeCompetitors({ prompt, dimEvidence: evidence.dimensionEvidence, config: llmConfig });
      emit("analysis.completed", { status: evidence.synthesis.status, findingCount: evidence.synthesis.findings?.length ?? 0 });
    } catch (error) {
      evidence.synthesis = { status: "failed", message: error.message, summary: "", findings: [], conflicts: [], guardrail: "分析结论生成失败，报告仅为证据对比表" };
      emit("analysis.failed", { message: error.message });
    }
    for (const page of pages) delete page.text;
  }
  const failedSources = evidence.products.flatMap((product) => product.sources.map((source) => ({
    product: product.product,
    label: source.label,
    status: source.status,
    textLength: source.textLength ?? 0,
    error: source.error ?? ""
  }))).filter((source) => source.status < 200 || source.status >= 400 || source.textLength === 0);
  evidence.validation = {
    runs: 1,
    consistent: true,
    failedSourceCount: failedSources.length,
    failedSources,
    passed: failedSources.length === 0,
    limitations: [
      "仅验证公开网页，不包含登录、验证码和 Cookie 复用",
      "证据按维度抽取自网页原文，需结合页面上下文复核",
      evidence.synthesis?.status === "completed"
        ? "分析结论由模型根据已抽取证据生成，每条结论挂 [Sx] 来源引用，需结合报告原文复核"
        : "未取得有效分析结论，本报告为规则证据对比表"
    ]
  };
  const evidencePath = path.join(taskDir, "evidence.json");
  await fs.writeFile(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`);
  emit("task.collected", { failedSourceCount: failedSources.length });
  emit("task.generating");
  await runBuilder(evidencePath);
  const artifacts = customResearch ? [
    { label: "竞品对比表", path: path.join(taskDir, "竞品对比表.xlsx"), kind: "xlsx" },
    { label: "竞品调研分析报告", path: path.join(taskDir, "竞品调研分析报告.docx"), kind: "docx" },
    { label: "结构化证据", path: evidencePath, kind: "json" }
  ] : [
    { label: "竞品能力对比", path: path.join(taskDir, "QuickResearch能力对比.xlsx"), kind: "xlsx" },
    { label: "技术验证报告", path: path.join(taskDir, "技术验证报告.md"), kind: "markdown" },
    { label: "结构化证据", path: evidencePath, kind: "json" }
  ];
  emit("task.completed", { artifacts, failedSourceCount: failedSources.length });
} catch (error) {
  emit("task.failed", { message: error.message });
  process.exitCode = 1;
}
