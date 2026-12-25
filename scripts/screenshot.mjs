// QuickResearch 界面截图脚本（生成证据包截图）。
// 用法：electron scripts/screenshot.mjs <输出路径.png> [窗口宽度]
import { app, BrowserWindow } from "electron";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url)); // scripts/
const rootDir = path.resolve(scriptDir, ".."); // 产品根
const desktopDir = path.join(rootDir, "desktop");
const outPath = process.argv[2] || path.join(rootDir, "docs", "evidence", "阶段2-1", "首页-桌面.png");
const width = Number(process.argv[3] || 980);
const height = Number(process.argv[4] || 720);

app.whenReady().then(async () => {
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
  // 等待渲染与初始样式稳定
  await new Promise((resolve) => setTimeout(resolve, 1800));
  const image = await win.webContents.capturePage();
  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await fs.writeFile(outPath, image.toPNG());
  console.log(`截图已保存：${outPath}（${width}x${height}）`);
  app.exit(0);
});
