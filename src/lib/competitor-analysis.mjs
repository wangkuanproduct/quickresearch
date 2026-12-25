/**
 * 竞品分析结论（PRD 1.1.1 阶段 2-2）。
 * 把按维度抽取的证据喂给模型，输出"谁强谁弱、各自适合谁"的结论，
 * 每条结论必须引用真实来源 [Sx]，无有效引用的结论自动丢弃（引用护栏）。
 * 复用 llm-client.mjs 的 chatCompletion（超时/重试/错误兜底）。
 */

import { chatCompletion, notConfigured, parseJsonObject } from "./llm-client.mjs";
import { DIMENSIONS } from "./dimensions.mjs";

export const ANALYSIS_DEFAULTS = {
  maxFindings: 10,
  maxConflicts: 6,
  maxFindingLength: 300,
  maxConflictLength: 240,
  maxSummaryLength: 1200,
  evidenceMaxPerDim: 3,
  evidenceTextLength: 100
};

function cleanText(value, maxLength) {
  return String(value || "").replace(/\s+/gu, " ").trim().slice(0, maxLength);
}

/**
 * 从维度证据里建立来源编号表 S1..Sn（按证据出现的来源 URL 去重）。
 * 纯函数，便于单测。返回 { sources, byUrl }。
 */
export function buildSourceIndex(dimEvidence) {
  const sources = [];
  const byUrl = new Map();
  for (const item of dimEvidence) {
    for (const list of Object.values(item.dimensions || {})) {
      for (const e of list || []) {
        const url = String(e.sourceUrl || "").trim();
        if (!url || byUrl.has(url)) continue;
        const id = `S${sources.length + 1}`;
        const record = { id, label: String(e.sourceLabel || "未命名来源"), url };
        sources.push(record);
        byUrl.set(url, record);
      }
    }
  }
  return { sources, byUrl };
}

/**
 * 给每条维度证据标注 sourceId（依据 sourceUrl 反查来源编号）。
 * 纯函数。返回新的 dimensionEvidence（不修改原对象）。
 */
export function annotateWithSources(dimEvidence, byUrl) {
  return dimEvidence.map((item) => ({
    ...item,
    dimensions: Object.fromEntries(
      Object.entries(item.dimensions || {}).map(([key, list]) => [
        key,
        (list || []).map((e) => ({ ...e, sourceId: byUrl.get(String(e.sourceUrl || "").trim())?.id || "" }))
      ])
    )
  }));
}

function buildEvidenceLines(dimEvidence) {
  const dimLabel = new Map(DIMENSIONS.map((d) => [d.key, d.label]));
  const lines = [];
  for (const item of dimEvidence) {
    for (const [key, list] of Object.entries(item.dimensions || {})) {
      const label = dimLabel.get(key) || key;
      const taken = (list || []).slice(0, ANALYSIS_DEFAULTS.evidenceMaxPerDim);
      for (const e of taken) {
        const text = cleanText(e.text, ANALYSIS_DEFAULTS.evidenceTextLength);
        if (!text || !e.sourceId) continue;
        lines.push(`[${e.sourceId}] ${label}·${item.product}：${text}`);
      }
    }
  }
  return lines;
}

const SYSTEM_PROMPT = [
  "你是审慎的竞品分析员。请只根据用户提供的证据作答，不得补充外部知识、不得编造来源。",
  "任务：基于各竞品在各维度上的证据，输出总体结论和需要人工复核的分歧。",
  "要求：",
  "- 每一条 finding 必须引用至少一个真实存在的 [Sx] 来源编号，编号必须来自用户给出的证据；",
  "- 只输出单个 JSON 对象，不要 Markdown 代码块、不要编号列表、不要额外解释；",
  "- 无法由证据支持的结论不要输出；来源之间事实分歧时归入 conflicts。"
].join("\n");

/**
 * 校验并规整模型返回的分析结论（引用护栏）。
 * 纯函数：只保留 sourceIds 全部真实存在的结论，无引用的丢弃。
 */
export function validateAnalysis(raw, validSourceIds, { maxFindings = ANALYSIS_DEFAULTS.maxFindings, maxConflicts = ANALYSIS_DEFAULTS.maxConflicts } = {}) {
  const sourceSet = new Set(validSourceIds);
  const findings = [];
  for (const item of Array.isArray(raw?.findings) ? raw.findings : []) {
    const sourceIds = [...new Set((Array.isArray(item?.sourceIds) ? item.sourceIds : []).map(String).filter((id) => sourceSet.has(id)))];
    const text = cleanText(item?.text, ANALYSIS_DEFAULTS.maxFindingLength);
    if (!text || sourceIds.length === 0) continue;
    const confidence = ["high", "medium", "low"].includes(item?.confidence) ? item.confidence : "medium";
    findings.push({
      id: `F${findings.length + 1}`,
      text,
      sourceIds,
      citation: sourceIds.map((id) => `[${id}]`).join(" "),
      confidence
    });
    if (findings.length >= maxFindings) break;
  }
  if (findings.length === 0) return null;
  const conflicts = [];
  for (const item of Array.isArray(raw?.conflicts) ? raw.conflicts : []) {
    const sourceIds = [...new Set((Array.isArray(item?.sourceIds) ? item.sourceIds : []).map(String).filter((id) => sourceSet.has(id)))];
    const text = cleanText(item?.text, ANALYSIS_DEFAULTS.maxConflictLength);
    if (!text || sourceIds.length < 2) continue;
    conflicts.push({
      id: `LX${conflicts.length + 1}`,
      text,
      sourceIds,
      citation: sourceIds.map((id) => `[${id}]`).join(" ")
    });
    if (conflicts.length >= maxConflicts) break;
  }
  return {
    summary: cleanText(raw?.summary, ANALYSIS_DEFAULTS.maxSummaryLength),
    findings,
    conflicts
  };
}

/**
 * 调模型生成竞品分析结论。
 * @param {object} args
 * @param {string} args.prompt 调研任务（竞品清单或行业名）
 * @param {Array} args.dimEvidence 已标注 sourceId 的维度证据
 * @param {object} args.config { baseUrl, model, apiKey }
 */
export async function analyzeCompetitors({ prompt, dimEvidence, config }) {
  const evidenceLines = buildEvidenceLines(dimEvidence);
  const validSourceIds = [...new Set(dimEvidence.flatMap((item) => Object.values(item.dimensions || {}).flatMap((list) => (list || []).map((e) => e.sourceId).filter(Boolean))))];
  if (evidenceLines.length === 0) {
    return { status: "no_evidence", summary: "", findings: [], conflicts: [], guardrail: "没有可分析的有效证据" };
  }
  if (notConfigured(config)) {
    return { status: "not_configured", summary: "", findings: [], conflicts: [], guardrail: "未配置模型，无法生成分析结论" };
  }

  let lastError;
  for (let attempt = 0; attempt <= 2; attempt += 1) {
    try {
      const { content, payload } = await chatCompletion({
        baseUrl: config.baseUrl,
        model: config.model,
        apiKey: config.apiKey,
        temperature: 0.1,
        maxTokens: 1500,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          {
            role: "user",
            content: JSON.stringify({
              task: prompt,
              evidence: evidenceLines,
              requiredSchema: {
                summary: "不超过300字的总体判断（谁更强、各自适合谁）",
                findings: [{ text: "综合结论", sourceIds: ["S1"], confidence: "high|medium|low" }],
                conflicts: [{ text: "需要人工复核的分歧", sourceIds: ["S1", "S2"] }]
              }
            })
          }
        ]
      });
      const parsed = parseJsonObject(content);
      const result = validateAnalysis(parsed, validSourceIds);
      if (!result) throw new Error("模型结论校验失败：没有带有效来源引用的 finding");
      return {
        status: "completed",
        model: config.model,
        summary: result.summary,
        findings: result.findings,
        conflicts: result.conflicts,
        guardrail: "每条结论必须引用已抽取证据的真实来源 [Sx]；无有效引用的内容已自动丢弃",
        usage: payload?.usage
          ? { promptTokens: payload.usage.prompt_tokens ?? 0, completionTokens: payload.usage.completion_tokens ?? 0 }
          : undefined
      };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error("竞品分析失败");
}