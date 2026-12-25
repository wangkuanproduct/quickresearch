// QuickResearch 离线单元测试（mock 测试，verify.sh 第一层验收用）
// 只测纯函数，不联网、不启动浏览器、不调模型。
import assert from "node:assert/strict";
import { analyzeProduct, evidenceSignature } from "../src/lib/evidence.mjs";
import { analyzeResearchEvidence, extractByDimension } from "../src/lib/research-evidence.mjs";
import { validateSynthesis } from "../src/lib/llm-synthesis.mjs";
import { classifyInput, extractCoreInput, normalizeResults, isPublicUrl } from "../src/lib/classify-input.mjs";
import { validateCompetitors } from "../src/lib/discover-competitors.mjs";
import { decodeGoogleUrl, decodeDuckDuckGoUrl, decodeBingUrl } from "../src/lib/search-engines.mjs";
import { notConfigured } from "../src/lib/llm-client.mjs";
import { buildSourceIndex, annotateWithSources, validateAnalysis } from "../src/lib/competitor-analysis.mjs";

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

// ---- evidence.mjs：能力正则匹配 ----
test("能力匹配：含「网页检索/深度调研」命中 web_operation", () => {
  const result = analyzeProduct(
    { product: "示例产品", company: "示例公司" },
    [{ label: "官方页", url: "https://example.com", finalUrl: "https://example.com", status: 200, textLength: 100, text: "本产品支持浏览器检索、深度调研和深度研究，可自动搜集公开信息。" }],
    { includeText: false }
  );
  assert.equal(result.findings.web_operation.found, true);
  assert.ok(result.findings.web_operation.evidence.includes("深度调研"));
});

test("能力匹配：不含任何关键词时 found 为 false", () => {
  const result = analyzeProduct(
    { product: "示例产品", company: "示例公司" },
    [{ label: "页", url: "https://example.com", finalUrl: "https://example.com", status: 200, textLength: 40, text: "这是完全无关的正文内容。" }],
    { includeText: false }
  );
  assert.equal(result.findings.web_operation.found, false);
  assert.equal(result.findings.structured_data.found, false);
});

test("证据签名：把 findings 映射成布尔能力数组", () => {
  const evidence = {
    products: [
      { product: "A", findings: { web_operation: { found: true }, structured_data: { found: false } } },
      { product: "B", findings: { web_operation: { found: false }, structured_data: { found: true } } }
    ]
  };
  const sig = evidenceSignature(evidence);
  assert.equal(sig.length, 2);
  assert.equal(sig[0].product, "A");
  assert.equal(sig[0].capabilities[1], true);   // web_operation found
  assert.equal(sig[0].capabilities[3], false);  // structured_data not found
});

// ---- research-evidence.mjs：证据抽取与引用 ----
test("证据抽取：为命中关键词的句子生成带 [S1] 引用的 claim", () => {
  const prompt = "调研竞品的数据分析能力";
  const pages = [
    { title: "官方说明", label: "官方页", url: "https://a.com", finalUrl: "https://a.com", status: 200, textLength: 300, text: "本产品提供强大的数据分析能力，支持表格处理和数据整理，可以生成结构化的分析报告供用户下载使用。" }
  ];
  const result = analyzeResearchEvidence(prompt, pages);
  assert.ok(result.claims.length >= 1);
  assert.ok(result.claims[0].citation.startsWith("[S"));
  assert.equal(result.sources.length, 1);
  assert.equal(result.sources[0].id, "S1");
});

test("证据抽取：过滤导航/协议类句子，不产生无关 claim", () => {
  const prompt = "调研某个产品的数据分析能力";
  const pages = [
    { title: "首页", label: "首页", url: "https://a.com", finalUrl: "https://a.com", status: 200, textLength: 200, text: "登录 注册 首页 导航 菜单 下载小程序 服务条款 隐私协议" }
  ];
  const result = analyzeResearchEvidence(prompt, pages);
  assert.equal(result.claims.length, 0);
});

test("冲突检测：跨来源相反措辞会生成冲突提示", () => {
  const prompt = "产品是否支持离线使用";
  const pages = [
    { title: "来源A", label: "A", url: "https://a.com", finalUrl: "https://a.com", status: 200, textLength: 300, text: "该产品支持完全离线运行，在没有网络连接的情况下依然可以正常使用全部核心功能。" },
    { title: "来源B", label: "B", url: "https://b.com", finalUrl: "https://b.com", status: 200, textLength: 300, text: "该产品不支持离线运行，没有网络连接的情况下无法使用任何核心功能。" }
  ];
  const result = analyzeResearchEvidence(prompt, pages);
  assert.equal(result.claims.length, 2);
  assert.ok(result.conflicts.length >= 1, "应至少检测到一条跨来源冲突");
});

// ---- llm-synthesis.mjs：模型输出结构校验 ----
test("模型校验：无有效证据编号的结论被丢弃", () => {
  const research = { prompt: "x", claims: [{ id: "C1", sourceIds: ["S1"], text: "证据一" }] };
  const validated = validateSynthesis({
    summary: "完成",
    findings: [
      { text: "有效结论", evidenceIds: ["C1"], confidence: "high" },
      { text: "伪造结论", evidenceIds: ["C999"], confidence: "high" }
    ],
    conflicts: []
  }, research, "mock");
  assert.equal(validated.findings.length, 1);
  assert.equal(validated.findings[0].citation, "[S1]");
});

test("模型校验：全部结论无证据时整份拒收", () => {
  const research = { prompt: "x", claims: [{ id: "C1", sourceIds: ["S1"], text: "证据一" }] };
  assert.throws(() => validateSynthesis({ summary: "x", findings: [{ text: "伪造", evidenceIds: ["C999"] }], conflicts: [] }, research, "mock"), /没有可校验/);
});

test("模型校验：置信度非法时归一为 medium", () => {
  const research = { prompt: "x", claims: [{ id: "C1", sourceIds: ["S1"], text: "证据一" }] };
  const validated = validateSynthesis({
    summary: "完成",
    findings: [{ text: "结论", evidenceIds: ["C1"], confidence: "超级高" }],
    conflicts: []
  }, research, "mock");
  assert.equal(validated.findings[0].confidence, "medium");
});

test("按维度抽取：功能/价格句子分到对应维度", () => {
  const products = [{
    product: "示例产品",
    company: "示例公司",
    sources: [{
      label: "官方页",
      url: "https://example.com",
      finalUrl: "https://example.com",
      text: "本产品支持自动生成分析报告和导出Excel表格，功能十分强大。提供免费版和付费版，付费版每月29元，价格合理适合中小企业使用。"
    }]
  }];
  const result = extractByDimension(products, ["feature", "price"]);
  assert.equal(result.length, 1);
  assert.ok(result[0].dimensions.feature.length >= 1, "应有功能维度证据");
  assert.ok(result[0].dimensions.price.length >= 1, "应有价格维度证据");
});

test("按维度抽取：证据带来源标签与链接", () => {
  const products = [{
    product: "P",
    company: "",
    sources: [{ label: "官网", url: "https://a.com", finalUrl: "https://a.com", text: "该产品支持表格处理和数据分析，可以生成结构化的分析报告供用户下载使用。" }]
  }];
  const result = extractByDimension(products, ["feature"]);
  assert.equal(result[0].dimensions.feature[0].sourceLabel, "官网");
  assert.equal(result[0].dimensions.feature[0].sourceUrl, "https://a.com");
});

// ---- 1.1.1 新增：输入分类 / 竞品发现校验 / 多引擎链接解码 ----
test("输入分类：顿号分隔识别为竞品清单", () => {
  const result = classifyInput("京东、淘宝、亚马逊");
  assert.equal(result.kind, "list");
  assert.deepEqual(result.competitors.map((item) => item.name), ["京东", "淘宝", "亚马逊"]);
});

test("输入分类：含平台/软件尾缀识别为行业名", () => {
  assert.equal(classifyInput("C端电商平台").kind, "industry");
  assert.equal(classifyInput("在线办公协作软件").kind, "industry");
  assert.equal(classifyInput("新能源汽车市场").kind, "industry");
});

test("输入分类：单个具体名识别为单个竞品", () => {
  const result = classifyInput("京东");
  assert.equal(result.kind, "single");
  assert.equal(result.competitors[0].name, "京东");
});

test("输入清理：去掉调研与维度套话", () => {
  assert.equal(extractCoreInput("调研京东、淘宝，比较功能、价格、市场定位"), "京东、淘宝");
  assert.equal(extractCoreInput("请帮我研究在线办公协作软件，对比功能和定价"), "在线办公协作软件");
});

test("输入清理：换行分隔的竞品名最多取 8 家", () => {
  const result = classifyInput("A\nB\nC\nD\nE\nF\nG\nH\nI\nJ");
  assert.equal(result.kind, "list");
  assert.equal(result.competitors.length, 8);
});

test("竞品发现校验：只留名称+理由，去重并限 8 家", () => {
  const raw = { competitors: [
    { name: "京东", reason: "综合电商" },
    { name: " 淘宝 ", reason: "  C2C平台 " },
    { name: "京东", reason: "重复项" },
    { name: "", reason: "无名称" },
    { name: "无理由项" },
    ...Array.from({ length: 20 }, (_, index) => ({ name: `竞品${index}`, reason: `理由${index}` }))
  ] };
  const list = validateCompetitors(raw);
  assert.equal(list.length, 8);
  assert.equal(list[0].name, "京东");
  assert.equal(list[1].name, "淘宝");
  assert.equal(list[1].reason, "C2C平台");
});

test("竞品发现校验：少于 3 家整份拒收", () => {
  assert.equal(validateCompetitors({ competitors: [{ name: "A", reason: "r" }, { name: "B", reason: "r" }] }).length, 0);
  assert.equal(validateCompetitors({}).length, 0);
});

test("链接解码：Bing a1 重定向解码为真实 URL", () => {
  const target = "https://example.com/page";
  const encoded = `a1${Buffer.from(target).toString("base64url")}`;
  const raw = `https://www.bing.com/ck/a?u=${encodeURIComponent(encoded)}`;
  assert.equal(decodeBingUrl(raw), target);
});

test("链接解码：DuckDuckGo uddg 参数解码", () => {
  const raw = `https://html.duckduckgo.com/html/?uddg=${encodeURIComponent("https://example.com/a?b=1")}`;
  assert.equal(decodeDuckDuckGoUrl(raw), "https://example.com/a?b=1");
});

test("链接解码：Google /url?q= 重定向解码", () => {
  const raw = `https://www.google.com/url?q=${encodeURIComponent("https://example.com")}&sa=U`;
  assert.equal(decodeGoogleUrl(raw), "https://example.com");
});

test("来源规整：过滤私有地址、每域名限 2、去重", () => {
  const raw = [
    { title: "官方", url: "https://example.com", snippet: "a" },
    { title: "官方2", url: "https://example.com/page2", snippet: "b" },
    { title: "官方3", url: "https://example.com/page3", snippet: "c" },
    { title: "内网", url: "http://127.0.0.1/x", snippet: "d" },
    { title: "另站", url: "https://other.com", snippet: "e" }
  ];
  const results = normalizeResults(raw, (url) => url);
  assert.equal(results.length, 3);
  assert.ok(results.every((item) => !item.url.includes("127.0.0.1")));
  assert.equal(isPublicUrl("http://127.0.0.1/x"), false);
  assert.equal(isPublicUrl("https://example.com"), true);
});

test("模型配置判定：缺任一要素视为未配置", () => {
  assert.equal(notConfigured({ baseUrl: "https://a.com", model: "m", apiKey: "" }), true);
  assert.equal(notConfigured({ baseUrl: "", model: "m", apiKey: "k" }), true);
  assert.equal(notConfigured({ baseUrl: "https://a.com", model: "m", apiKey: "k" }), false);
});

test("分析来源编号：同 URL 去重，不同 URL 顺序编号 S1/S2", () => {
  const dimEvidence = [
    { product: "京东", dimensions: { feature: [{ text: "自营为主", sourceLabel: "官网", sourceUrl: "https://jd.com" }], price: [{ text: "会员价", sourceLabel: "官网", sourceUrl: "https://jd.com" }] } },
    { product: "淘宝", dimensions: { feature: [{ text: "C2C 集市", sourceLabel: "官网", sourceUrl: "https://taobao.com" }] } }
  ];
  const { sources, byUrl } = buildSourceIndex(dimEvidence);
  assert.equal(sources.length, 2);
  assert.equal(sources[0].id, "S1");
  assert.equal(byUrl.get("https://jd.com").id, "S1");
  assert.equal(byUrl.get("https://taobao.com").id, "S2");
});

test("分析来源标注：证据按 sourceUrl 反查 sourceId", () => {
  const dimEvidence = [
    { product: "京东", dimensions: { feature: [{ text: "自营", sourceLabel: "官网", sourceUrl: "https://jd.com" }] } }
  ];
  const { byUrl } = buildSourceIndex(dimEvidence);
  const annotated = annotateWithSources(dimEvidence, byUrl);
  assert.equal(annotated[0].dimensions.feature[0].sourceId, "S1");
});

test("分析校验：无有效来源引用的结论被丢弃", () => {
  const result = validateAnalysis(
    { summary: "总述", findings: [{ text: "有效结论", sourceIds: ["S1"] }, { text: "伪造", sourceIds: ["S999"] }], conflicts: [] },
    ["S1"]
  );
  assert.equal(result.findings.length, 1);
  assert.equal(result.findings[0].citation, "[S1]");
});

test("分析校验：全部结论无有效来源时返回 null", () => {
  const result = validateAnalysis(
    { summary: "总述", findings: [{ text: "伪造", sourceIds: ["S999"] }], conflicts: [] },
    ["S1"]
  );
  assert.equal(result, null);
});

test("分析校验：冲突至少引两条来源，单来源丢弃", () => {
  const result = validateAnalysis(
    {
      summary: "总述",
      findings: [{ text: "结论", sourceIds: ["S1"] }],
      conflicts: [{ text: "单来源不算冲突", sourceIds: ["S1"] }, { text: "双来源冲突", sourceIds: ["S1", "S2"] }]
    },
    ["S1", "S2"]
  );
  assert.equal(result.conflicts.length, 1);
  assert.equal(result.conflicts[0].id, "LX1");
});

test("分析校验：置信度非法时归一为 medium", () => {
  const result = validateAnalysis(
    { summary: "总述", findings: [{ text: "结论", sourceIds: ["S1"], confidence: "超高" }], conflicts: [] },
    ["S1"]
  );
  assert.equal(result.findings[0].confidence, "medium");
});

// ---- 运行 ----
let passed = 0;
const failed = [];
for (const t of tests) {
  try {
    t.fn();
    passed += 1;
    console.log(`  ✓ ${t.name}`);
  } catch (error) {
    failed.push({ name: t.name, error });
    console.error(`  ✗ ${t.name}: ${error.message}`);
  }
}
console.log(`PASSED ${passed} 条测试通过 / 共 ${tests.length} 条`);
if (failed.length > 0) {
  console.error(`${failed.length} 条测试失败`);
  process.exit(1);
}
