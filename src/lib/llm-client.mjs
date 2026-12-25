/**
 * OpenAI Chat Completions 兼容接口的本地调用客户端。
 * 供竞品发现、分析结论等模块复用；统一处理超时、有限重试、HTTP 错误兜底。
 */

export function notConfigured(config = {}) {
  const baseUrl = String(config.baseUrl || "").trim();
  const model = String(config.model || "").trim();
  const apiKey = String(config.apiKey || "").trim();
  return !(baseUrl && model && apiKey);
}

/**
 * 调用一次 Chat Completions。
 * @param {object} args
 * @param {string} args.baseUrl
 * @param {string} args.model
 * @param {string} args.apiKey
 * @param {Array<{role:string, content:string}>} args.messages
 * @param {number} [args.temperature]
 * @param {number} [args.maxTokens]
 * @param {number} [args.timeoutMs]
 * @param {number} [args.retries] 失败后额外重试次数（默认 2 次）
 * @returns {Promise<object>} 原始 API 响应 payload
 */
export async function chatCompletion({
  baseUrl,
  model,
  apiKey,
  messages,
  temperature = 0.1,
  maxTokens,
  timeoutMs = 90000,
  retries = 2
}) {
  const endpoint = `${String(baseUrl).replace(/\/$/, "")}/chat/completions`;
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model,
          temperature,
          ...(maxTokens ? { max_tokens: maxTokens } : {}),
          messages
        }),
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (!response.ok) {
        const detail = (await response.text()).slice(0, 300);
        throw new Error(`模型接口返回 HTTP ${response.status}${detail ? `：${detail}` : ""}`);
      }
      const payload = await response.json();
      const content = payload?.choices?.[0]?.message?.content;
      if (!content) throw new Error("模型接口未返回内容");
      return { content, payload };
    } catch (error) {
      lastError = error;
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, 800 * (attempt + 1)));
      }
    }
  }
  throw lastError || new Error("模型调用失败");
}

export function stripCodeFence(value) {
  return String(value || "").trim().replace(/^```(?:json)?\s*/iu, "").replace(/\s*```$/u, "");
}

export function parseJsonObject(value) {
  const cleaned = stripCodeFence(value);
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw new Error("模型没有返回有效 JSON");
  }
}