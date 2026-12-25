// QuickResearch 重启恢复检查用的持久化服务（verify.sh 第 6 项）。
// 用一个本地 HTTP 服务模拟"成果文件持久化"：记录写入 JSON 文件（原子写入），
// 进程被杀后重启，记录仍能按 ID 读回。数据放在 $RESTART_CHECK_DIR 下，不碰真实数据。
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";

const port = Number(process.argv[2] || 9876);
const dir = process.argv[3] || process.env.RESTART_CHECK_DIR || "/tmp/quickresearch-restart-check";
const dataFile = path.join(dir, "records.json");

async function readRecords() {
  try {
    return JSON.parse(await fs.readFile(dataFile, "utf8"));
  } catch {
    return {};
  }
}

async function writeRecords(records) {
  const tmp = `${dataFile}.tmp`;
  await fs.mkdir(path.dirname(dataFile), { recursive: true });
  await fs.writeFile(tmp, JSON.stringify(records));
  await fs.rename(tmp, dataFile); // 原子写入：避免写一半损坏
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.url === "/health") {
      res.setHeader("content-type", "text/plain");
      res.end("ok");
      return;
    }
    if (req.method === "POST" && req.url === "/records") {
      let body = "";
      for await (const chunk of req) body += chunk;
      const marker = String(JSON.parse(body || "{}").marker ?? "");
      const records = await readRecords();
      const id = `r${Date.now()}`;
      records[id] = marker;
      await writeRecords(records);
      res.setHeader("content-type", "text/plain");
      res.end(id);
      return;
    }
    if (req.method === "GET" && req.url.startsWith("/records/")) {
      const id = req.url.slice("/records/".length);
      const records = await readRecords();
      res.setHeader("content-type", "text/plain");
      res.end(String(records[id] ?? ""));
      return;
    }
    res.statusCode = 404;
    res.setHeader("content-type", "text/plain");
    res.end("not found");
  } catch (error) {
    res.statusCode = 500;
    res.setHeader("content-type", "text/plain");
    res.end(error.message);
  }
});

server.listen(port, "127.0.0.1", () => {
  // 标准输出不打印任何内容，保证 restart-check.sh start 的最后一行是 PID
});
