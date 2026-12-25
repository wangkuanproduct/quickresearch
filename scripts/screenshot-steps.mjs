// QuickResearch 阶段 3-1 界面截图脚本：复用 renderer 真实渲染函数，
// 生成首页、首次配置引导、竞品确认、来源勾选汇总四张证据包截图。
// 用法：electron scripts/screenshot-steps.mjs [输出目录] [窗口宽度]
import { app, BrowserWindow } from "electron";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, "..");
const desktopDir = path.join(rootDir, "desktop");
const outDir = process.argv[2] || path.join(rootDir, "docs", "evidence", "阶段3-1");
const width = Number(process.argv[3] || 980);
const height = Number(process.argv[4] || 760);

// 展示用示例数据（字段结构与真实返回一致；功能验证由 desktop:smoke 与 npm run smoke 承担）
const competitors = [
  { name: "淘宝", reason: "C2C + 品牌旗舰店综合电商平台" },
  { name: "京东", reason: "自营为主的综合电商平台" },
  { name: "拼多多", reason: "社交拼团低价电商平台" },
  { name: "天猫", reason: "品牌官方旗舰店 B2C 电商平台" },
  { name: "抖音电商", reason: "内容短视频带货电商" },
  { name: "快手电商", reason: "直播短视频信任电商" },
  { name: "唯品会", reason: "品牌特卖折扣电商" },
  { name: "苏宁易购", reason: "家电 3C 起家的全品类电商" }
];

const sources = [
  { title: "京东 (JD.COM)-正品低价、品质保障、配送及时", url: "https://www.jd.com/", domain: "jd.com", snippet: "京东是专业的综合网上购物商城，销售家电、数码、家居等品类。", product: "京东" },
  { title: "京东家电 - 品质家电 放心购", url: "https://jd.com/jiadian", domain: "jd.com", snippet: "京东家电频道，自营正品、极速配送。", product: "京东" },
  { title: "京东 - 关于我们", url: "https://about.jd.com/", domain: "jd.com", snippet: "京东集团介绍：以供应链为基础的技术与服务企业。", product: "京东" },
  { title: "淘宝网 - 淘！我喜欢", url: "https://www.taobao.com/", domain: "taobao.com", snippet: "淘宝网是亚太地区较大的网络零售、商圈平台。", product: "淘宝" },
  { title: "手机淘宝 - 随时随地想淘就淘", url: "https://market.m.taobao.com/", domain: "taobao.com", snippet: "手机淘宝客户端，服饰、美容、家居等品类购物。", product: "淘宝" },
  { title: "淘宝规则 - 消费者保障", url: "https://rule.taobao.com/", domain: "taobao.com", snippet: "担保交易、退货承诺、破损补寄等平台保障服务。", product: "淘宝" }
];

async function capture(win, name) {
  await new Promise((resolve) => setTimeout(resolve, 450));
  const image = await win.webContents.capturePage();
  const outPath = path.join(outDir, name);
  await fs.writeFile(outPath, image.toPNG());
  console.log(`已保存：${outPath}`);
}

app.whenReady().then(async () => {
  await fs.mkdir(outDir, { recursive: true });
  const win = new BrowserWindow({
    width,
    height,
    show: false,
    backgroundColor: "#F4F4F0",
    webPreferences: {
      preload: path.join(desktopDir, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  await win.loadFile(path.join(desktopDir, "ui", "index.html"));
  await new Promise((resolve) => setTimeout(resolve, 1600));

  // 1. 首页（已配置好的正常态）
  await capture(win, "界面-首页.png");

  // 2. 首次进入配置引导（未配置模型时强制提示）
  await win.webContents.executeJavaScript(
    `document.querySelector('#modelGuideBanner').classList.remove('hidden');
     const el = document.querySelector('#modelStatus');
     el.innerHTML = '<i style="background:var(--danger)"></i>未配置模型';`
  );
  await capture(win, "界面-首次进入配置引导.png");
  await win.webContents.executeJavaScript(`document.querySelector('#modelGuideBanner').classList.add('hidden');`);

  // 3. 竞品确认页（弹窗第 1 步）
  await win.webContents.executeJavaScript(
    `window.renderCompetitors(${JSON.stringify({ kind: "industry", industry: "C端电商平台", competitors })});
     window.showStep("competitor");`
  );
  await capture(win, "界面-竞品确认页.png");

  // 4. 来源勾选汇总页（弹窗第 2 步）
  await win.webContents.executeJavaScript(
    `window.renderSources(${JSON.stringify({ results: sources, missing: [] })});
     window.showStep("source");`
  );
  await capture(win, "界面-来源勾选汇总页.png");

  app.exit(0);
});