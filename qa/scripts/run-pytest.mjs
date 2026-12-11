import { spawn } from "node:child_process";
import { resolvePython } from "./lib/python.mjs";

const python = resolvePython();
console.log("python:", python);

const child = spawn(python, ["-m", "unittest", "discover", "-s", "tests/python", "-v"], {
  cwd: process.cwd(),
  env: process.env,
  stdio: "inherit"
});

child.on("error", (error) => {
  console.error("无法启动 python：", error.message);
  process.exit(1);
});

child.on("close", (code) => process.exit(code ?? 1));
