/**
 * 用户输入分类：判断是"竞品清单"还是"行业/市场名"。
 * 纯函数，便于单测。规则确定性，不依赖模型。
 */

const PREFIX_WORDS = /^(?:(?:请|麻烦|帮我|我要|希望|需要|想|调研|研究|分析|比较|对比|整理|查看|生成|制作|输出|查)\s*)+/iu;
const DIMENSION_TAIL = /[，,、；;]\s*(?:比较|对比|从)?\s*(功能|价格|目标用户|优劣势|市场定位|优缺点|定价|定位|生态|适用场景|免费|付费|差异化)/iu;
const SEPARATOR = /[、，,；;\n]/u;
const INDUSTRY_MARKERS = /(市场|行业|赛道|领域|细分|品类|垂类|风)/u;
const INDUSTRY_SUFFIX = /(平台|App|应用|软件|工具|产品|系统)$/u;

/** 去掉词尾标点与多余空格，但保留换行（换行是竞品名分隔符） */
function normalize(value) {
  return String(value || "").replace(/[ \t\r]+/gu, " ").trim().replace(/[，,、；;。]+$/u, "").trim();
}

/** 从"调研 京东、淘宝，比较功能、价格…"这类带套话的输入里提取核心对象 */
export function extractCoreInput(promptText) {
  let text = String(promptText || "").trim();
  text = text.replace(PREFIX_WORDS, "");
  const cut = text.search(DIMENSION_TAIL);
  if (cut >= 0) text = text.slice(0, cut);
  return normalize(text);
}

export function splitNames(core) {
  return normalize(core)
    .split(SEPARATOR)
    .map((item) => normalize(item))
    .filter(Boolean)
    .slice(0, 8);
}

/**
 * 分类结果：
 * - { kind: "list", competitors: [{name, reason:""}] }  竞品清单
 * - { kind: "industry", name }                           行业/市场名
 * - { kind: "single", competitors: [{name, reason:""}] } 单个竞品名
 */
export function classifyInput(promptText) {
  const core = extractCoreInput(promptText);
  if (!core) return { kind: "single", competitors: [{ name: "", reason: "" }] };
  if (SEPARATOR.test(core)) {
    return { kind: "list", competitors: splitNames(core).map((name) => ({ name, reason: "" })) };
  }
  const looksLikeIndustry = INDUSTRY_MARKERS.test(core) || INDUSTRY_SUFFIX.test(core);
  if (looksLikeIndustry) {
    return { kind: "industry", name: core };
  }
  return { kind: "single", competitors: [{ name: core, reason: "" }] };
}

export function isPublicUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    if (!["http:", "https:"].includes(url.protocol)) return false;
    const host = url.hostname.toLowerCase();
    if (host === "localhost" || host.endsWith(".local")) return false;
    if (/^(127\.|10\.|192\.168\.|169\.254\.)/.test(host)) return false;
    const private172 = host.match(/^172\.(\d+)\./);
    if (private172 && Number(private172[1]) >= 16 && Number(private172[1]) <= 31) return false;
    return true;
  } catch {
    return false;
  }
}

/** 把各引擎返回的原始条目去重、过滤公开网址、限制每个域名数量 */
export function normalizeResults(rawResults, decode, { maxResults = 8, maxPerDomain = 2 } = {}) {
  const seen = new Set();
  const domainCounts = new Map();
  const results = [];
  for (const result of rawResults) {
    const url = decode(result.url);
    if (!result.title || !isPublicUrl(url)) continue;
    let domain;
    try {
      domain = new URL(url).hostname.replace(/^www\./, "");
    } catch {
      continue;
    }
    const key = `${domain}${new URL(url).pathname}`.replace(/\/$/, "");
    if (seen.has(key) || (domainCounts.get(domain) ?? 0) >= maxPerDomain) continue;
    seen.add(key);
    domainCounts.set(domain, (domainCounts.get(domain) ?? 0) + 1);
    results.push({
      id: `R${results.length + 1}`,
      title: result.title,
      url,
      domain,
      snippet: (result.snippet || "").slice(0, 220)
    });
    if (results.length >= maxResults) break;
  }
  return results;
}