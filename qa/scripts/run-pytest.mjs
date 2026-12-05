/** 用解析出的解释器跑 pytest，供 npm run test:py 复用。 */

import { spawn } from "node:child_process";
import { resolvePython } from "./lib/python.mjs";

const python = resolvePython();
console.log("pytest 解释器:", python);

const child = spawn(python, ["-m", "pytest", ...process.argv.slice(2)], {
  cwd: process.cwd(),
  env: process.env,
  stdio: "inherit"
});

child.on("error", (error) => {
  console.error("无法启动 pytest：", error.message);
  process.exit(1);
});

child.on("close", (code) => process.exit(code ?? 1));
