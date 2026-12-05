import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";

const reports = path.resolve(process.cwd(), "reports");
const logs = path.join(reports, "logs");
fs.mkdirSync(logs, { recursive: true });

function collect(name) {
  return new Promise((resolve) => {
    execFile("pm2", ["logs", name, "--lines", "300", "--nostream"], { timeout: 15000 }, (error, stdout, stderr) => {
      const text = [stdout || "", stderr || "", error ? String(error.message) : ""].join("\n");
      fs.writeFileSync(path.join(logs, name + ".log"), text);
      resolve();
    });
  });
}

await Promise.all(["rwa-agent", "rwa-api", "rwa-web"].map(collect));
console.log("日志已写入", logs);
