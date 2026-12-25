import { app, BrowserWindow } from "electron";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, "..");
const asar = path.join(rootDir, "release", "mac-arm64", "QuickResearch.app", "Contents", "Resources", "app.asar");
const outDir = path.join(rootDir, "docs", "evidence", "阶段4");

app.whenReady().then(async () => {
  await fs.mkdir(outDir, { recursive: true });
  const win = new BrowserWindow({
    width: 980,
    height: 760,
    show: false,
    backgroundColor: "#101014",
    webPreferences: {
      preload: path.join(asar, "desktop", "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  await win.loadFile(path.join(asar, "desktop", "ui", "index.html"));
  await new Promise((r) => setTimeout(r, 1500));

  const home = await win.webContents.capturePage();
  await fs.writeFile(path.join(outDir, "界面-首页.png"), home.toPNG());
  console.log("已保存 界面-首页.png");

  await win.webContents.executeJavaScript(`
    window.renderCompetitors({ kind: "industry", industry: "C端电商平台", competitors: [
      { name: "淘宝", reason: "C2C 平台，覆盖面最广" },
      { name: "京东", reason: "自营电商，物流与服务" },
      { name: "拼多多", reason: "低价与社交拼团" }
    ]});
    window.showStep("competitor");
  `);
  await new Promise((r) => setTimeout(r, 600));
  const comp = await win.webContents.capturePage();
  await fs.writeFile(path.join(outDir, "界面-竞品确认页.png"), comp.toPNG());
  console.log("已保存 界面-竞品确认页.png");

  app.exit(0);
});