/**
 * 竞品自动发现：给定一个行业/市场名，用模型列出同类竞品。
 * 输出结构校验：每家必须有名称 + 一句"为什么算同类"，数量默认 5 家、最多 8 家。
 */

import { chatCompletion, notConfigured, parseJsonObject } from "./llm-client.mjs";

export const DISCOVERY_DEFAULTS = {
  defaultCount: 5,
  maxCount: 8,
  nameMaxLength: 40,
  reasonMaxLength: 120
};

function cleanText(value, maxLength) {
  return String(value || "").replace(/\s+/gu, " ").trim().slice(0, maxLength);
}

/**
 * 校验并规整模型返回的竞品名单。
 * 纯函数，便于单测。返回规整后的候选列表；不合格整体返回空数组。
 */
export function validateCompetitors(raw, { defaultCount = DISCOVERY_DEFAULTS.defaultCount, maxCount = DISCOVERY_DEFAULTS.maxCount } = {}) {
  const list = Array.isArray(raw?.competitors) ? raw.competitors : [];
  const seen = new Set();
  const competitors = [];
  for (const item of list) {
    const name = cleanText(item?.name, DISCOVERY_DEFAULTS.nameMaxLength);
    const reason = cleanText(item?.reason, DISCOVERY_DEFAULTS.reasonMaxLength);
    if (!name || !reason) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    competitors.push({ name, reason });
    if (competitors.length >= maxCount) break;
  }
  // 少于 3 家视为模型输出不合格，交由重试
  if (competitors.length < 3) return [];
  return competitors;
}

const SYSTEM_PROMPT = [
  "你是竞品分析助手。用户给一个行业或市场名，你要列出该市场最主要、最知名的同类竞品。",
  "要求：",
  "- 优先输出头部、知名玩家，按影响力从高到低排序；",
  "- 每家必须给一句简短理由，说明它为什么算这个行业的同类；",
  "- 只输出 JSON 对象，不要 Markdown 代码块，不要额外解释。",
  "正例：{\"competitors\":[{\"name\":\"京东\",\"reason\":\"自营为主的综合电商平台\"},{\"name\":\"淘宝\",\"reason\":\"C2C+品牌旗舰店电商平台\"}]}",
  "反例（禁止）：用 1.2.3 编号列出、输出 Markdown 表格、给 15 家以上、把不相关的供应链或 ERP 软件混进来。"
].join("\n");

/**
 * 调用模型发现竞品。
 * @param {string} industryName 行业/市场名
 * @param {object} config { baseUrl, model, apiKey }
 * @param {object} [options] { defaultCount, maxCount }
 */
export async function discoverCompetitors(industryName, config = {}, options = {}) {
  if (notConfigured(config)) {
    return { status: "not_configured", competitors: [] };
  }
  const { defaultCount = DISCOVERY_DEFAULTS.defaultCount, maxCount = DISCOVERY_DEFAULTS.maxCount } = options;

  let lastError;
  for (let attempt = 0; attempt <= 2; attempt += 1) {
    try {
      const { content, payload } = await chatCompletion({
        baseUrl: config.baseUrl,
        model: config.model,
        apiKey: config.apiKey,
        temperature: 0.2,
        maxTokens: 800,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          {
            role: "user",
            content: JSON.stringify({
              industry: industryName,
              requiredSchema: {
                competitors: [{ name: "竞品名称", reason: "为什么算同类" }]
              },
              countHint: `请给 ${defaultCount} 到 ${maxCount} 家`
            })
          }
        ]
      });
      const parsed = parseJsonObject(content);
      const competitors = validateCompetitors(parsed, { defaultCount, maxCount });
      if (competitors.length === 0) throw new Error("模型返回的竞品名单校验失败（名称或理由缺失）");
      return {
        status: "completed",
        model: config.model,
        competitors: competitors.slice(0, maxCount),
        guardrail: "仅保留有名称+同类理由的竞品，最多 8 家；其余已丢弃",
        usage: payload?.usage
          ? { promptTokens: payload.usage.prompt_tokens ?? 0, completionTokens: payload.usage.completion_tokens ?? 0 }
          : undefined
      };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error("竞品发现失败");
}