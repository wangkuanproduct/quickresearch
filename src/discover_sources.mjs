import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright-core";
import { searchWithFallback, decodeResultUrl, SEARCH_ENGINE_ORDER } from "./lib/search-engines.mjs";
import { classifyInput, normalizeResults } from "./lib/classify-input.mjs";
import { discoverCompetitors } from "./lib/discover-competitors.mjs";

const chromeCandidates = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "/Applications/Chromium.app/Contents/MacOS/Chromium"
];

const rootDir = path.resolve(import.meta.dirname, "..");

function readArg(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : "";
}

const prompt = readArg("--prompt") || "";
const stage = readArg("--stage") || ""; // "" 为一次性（兼容），"discover" 只发现竞品，"sources" 只搜来源
const competitorsJson = readArg("--competitors-json") || "";

function llmConfig() {
  return {
    baseUrl: String(process.env.QUICKRESEARCH_LLM_BASE_URL || "").trim(),
    model: String(process.env.QUICKRESEARCH_LLM_MODEL || "").trim(),
    apiKey: String(process.env.QUICKRESEARCH_LLM_API_KEY || "").trim()
  };
}

function queryFor(name) {
  return String(name || "").replace(/\s+/g, " ").trim().slice(0, 100);
}

async function findBrowser() {
  for (const candidate of chromeCandidates) {
    try {
      await fs.access(candidate, fs.constants.X_OK);
      return candidate;
    } catch {}
  }
  throw new Error("未找到可执行的 Chrome、Edge 或 Chromium");
}

/** 第一步：分类 + （行业名时）模型发现竞品 */
async function resolveCompetitors() {
  const classified = classifyInput(prompt);
  if (classified.kind === "industry") {
    const config = llmConfig();
    if (!config.baseUrl || !config.model || !config.apiKey) {
      throw new Error("输入的是行业/市场名，需先配置模型才能自动发现竞品（设置 → 模型配置）");
    }
    const found = await discoverCompetitors(classified.name, config);
    if (found.status !== "completed" || !found.competitors?.length) {
      throw new Error("未能在该行业发现有效竞品，请换一个更具体的行业描述或改为直接输入竞品名");
    }
    return {
      kind: "industry",
      industry: classified.name,
      competitors: found.competitors,
      model: found.model,
      discoveredProducts: found.competitors.map((item) => item.name)
    };
  }
  return {
    kind: classified.kind,
    competitors: classified.competitors,
    discoveredProducts: classified.competitors.map((item) => item.name)
  };
}

/** 第二步：对一组竞品名逐家做多引擎搜索（单家失败不中断整体，记入 missing） */
async function searchSources(names) {
  const browser = await chromium.launch({ executablePath: await findBrowser(), headless: true });
  const results = [];
  const providers = new Set();
  const missing = [];
  const total = names.length;
  let lastGoodEngine = null; // 记住首个可用引擎，后面直接用它，跳过已证不可达的引擎，避免每次都等超时
  try {
    for (let i = 0; i < names.length; i += 1) {
      const name = names[i];
      const query = queryFor(name);
      if (!query) continue;
      try {
        const engines = lastGoodEngine
          ? [lastGoodEngine, ...SEARCH_ENGINE_ORDER.filter((engine) => engine !== lastGoodEngine)]
          : SEARCH_ENGINE_ORDER;
        const { provider, results: group } = await searchWithFallback(
          async () => (await browser.newContext({ locale: "zh-CN", viewport: { width: 1280, height: 900 } })).newPage(),
          query,
          { engines }
        );
        providers.add(provider);
        lastGoodEngine = provider;
        const decoded = normalizeResults(group, (url) => decodeResultUrl(provider, url), { maxResults: 3 });
        for (const item of decoded) results.push({ ...item, product: name });
        process.stderr.write(`${JSON.stringify({ progress: { index: i + 1, total, name, status: "done" } })}\n`);
      } catch {
        missing.push(name);
        process.stderr.write(`${JSON.stringify({ progress: { index: i + 1, total, name, status: "failed" } })}\n`);
      }
      await new Promise((resolve) => setTimeout(resolve, 1200));
    }
  } finally {
    await browser.close();
  }
  return {
    query: names.map(queryFor).filter(Boolean).join(" / "),
    provider: [...providers].join(" / "),
    results,
    ...(missing.length ? { missing } : {})
  };
}

async function main() {
  if (stage === "discover") {
    const resolved = await resolveCompetitors();
    process.stdout.write(`${JSON.stringify(resolved)}\n`);
    return;
  }
  const resolved = await resolveCompetitors();
  const names = resolved.competitors.map((item) => item.name).filter(Boolean);
  if (stage === "sources") {
    let givenNames = [];
    try {
      givenNames = JSON.parse(competitorsJson || "[]");
    } catch {
      throw new Error("--competitors-json 不是有效的 JSON 数组");
    }
    givenNames = givenNames
      .map((item) => (typeof item === "string" ? item : item?.name))
      .map((name) => String(name || "").trim())
      .filter(Boolean)
      .slice(0, 8);
    if (givenNames.length === 0) throw new Error("未提供竞品名");
    const searched = await searchSources(givenNames);
    process.stdout.write(`${JSON.stringify(searched)}\n`);
    return;
  }
  // 默认：一次性（发现竞品 + 搜索来源），兼容现有界面
  const searched = await searchSources(names);
  process.stdout.write(`${JSON.stringify({
    kind: resolved.kind,
    ...(resolved.industry ? { industry: resolved.industry } : {}),
    ...(resolved.model ? { model: resolved.model } : {}),
    discoveredProducts: resolved.discoveredProducts,
    competitors: resolved.competitors,
    ...searched
  })}\n`);
}

await main();