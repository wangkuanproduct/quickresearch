/**
 * 多引擎网页检索。
 * 顺序：Google → DuckDuckGo → Bing，任一引擎成功即返回，失败自动降级。
 * 各引擎的结果链接可能是重定向，统一解码为真实 URL。
 */

export const SEARCH_ENGINE_ORDER = ["google", "duckduckgo", "bing"];

export function decodeGoogleUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    const q = url.searchParams.get("q") || url.searchParams.get("url");
    if (url.hostname.includes("google.") && q?.startsWith("http")) return q;
  } catch {}
  return rawUrl;
}

export function decodeDuckDuckGoUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    const uddg = url.searchParams.get("uddg");
    if (uddg) return decodeURIComponent(uddg);
  } catch {}
  return rawUrl;
}

export function decodeBingUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    const encoded = parsed.searchParams.get("u");
    if (parsed.hostname.endsWith("bing.com") && encoded?.startsWith("a1")) {
      return Buffer.from(encoded.slice(2), "base64url").toString("utf8");
    }
  } catch {}
  return rawUrl;
}

const DECODERS = {
  google: decodeGoogleUrl,
  duckduckgo: decodeDuckDuckGoUrl,
  bing: decodeBingUrl
};

export function decodeResultUrl(engine, rawUrl) {
  return (DECODERS[engine] || ((value) => value))(rawUrl);
}

async function readGoogle(page, query) {
  await page.goto(`https://www.google.com/search?q=${encodeURIComponent(query)}&hl=zh-CN&num=10`, {
    waitUntil: "domcontentloaded",
    timeout: 15_000
  });
  await page.waitForLoadState("networkidle", { timeout: 6_000 }).catch(() => {});
  await page.waitForTimeout(600);
  const items = await page.locator("#search h3").evaluateAll((headers) =>
    headers.slice(0, 12).map((h) => {
      const a = h.closest("a");
      return { title: h.textContent?.trim() || "", url: a?.href || "" };
    }).filter((item) => item.title && item.url)
  );
  return items;
}

async function readDuckDuckGo(page, query) {
  await page.goto(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
    waitUntil: "domcontentloaded",
    timeout: 15_000
  });
  await page.waitForLoadState("networkidle", { timeout: 6_000 }).catch(() => {});
  await page.waitForTimeout(600);
  const items = await page.locator("a.result__a").evaluateAll((links) =>
    links.slice(0, 12).map((link) => {
      const row = link.closest(".result");
      return {
        title: link.textContent?.trim() || "",
        url: link.href || "",
        snippet: row?.querySelector(".result__snippet")?.textContent?.trim() || ""
      };
    }).filter((item) => item.title && item.url)
  );
  return items;
}

async function readBing(page, query) {
  await page.goto(`https://www.bing.com/search?q=${encodeURIComponent(query)}`, {
    waitUntil: "domcontentloaded",
    timeout: 15_000
  });
  await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
  const items = await page.locator("li.b_algo").evaluateAll((nodes) =>
    nodes.slice(0, 12).map((item) => {
      const link = item.querySelector("h2 a");
      return {
        title: link?.textContent?.trim() || "",
        url: link?.href || "",
        snippet: item.querySelector(".b_caption p")?.textContent?.trim() || ""
      };
    }).filter((item) => item.title && item.url)
  );
  return items;
}

const READERS = {
  google: readGoogle,
  duckduckgo: readDuckDuckGo,
  bing: readBing
};

/**
 * 对单个查询词，按顺序尝试各引擎并返回首个非空结果。
 * @param {Function} createPage 每次返回一个新的 Playwright page（独立 context），由调用方负责关闭
 * @param {string} query 搜索词
 * @param {object} [options] { engines, delayMs }
 * @returns {Promise<{provider:string, results:Array<{title:string,url:string,snippet:string}>}>}
 */
export async function searchWithFallback(createPage, query, { engines = SEARCH_ENGINE_ORDER, delayMs = 1200 } = {}) {
  let lastError;
  for (const engine of engines) {
    let page;
    try {
      page = await createPage();
      const results = await (READERS[engine] || readBing)(page, query);
      if (results.length > 0) {
        return { provider: engine, results };
      }
      throw new Error(`${engine} 返回了 0 条结果`);
    } catch (error) {
      lastError = error;
    } finally {
      if (page) await page.close().catch(() => {});
    }
    if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  throw lastError || new Error("所有搜索引擎均未返回结果");
}