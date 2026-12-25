// QuickResearch 离线单元测试（mock 测试，verify.sh 第一层验收用）
// 只测纯函数，不联网、不启动浏览器、不调模型。
import assert from "node:assert/strict";
import { analyzeProduct, evidenceSignature } from "../src/lib/evidence.mjs";
import { analyzeResearchEvidence } from "../src/lib/research-evidence.mjs";
import { validateSynthesis } from "../src/lib/llm-synthesis.mjs";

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
