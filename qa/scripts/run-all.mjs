import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { env } from "../fixtures/env.js";
import { resolvePython } from "./lib/python.mjs";

const reportsDir = path.resolve(process.cwd(), env.reportDir);
const logsDir = path.join(reportsDir, "logs");
fs.mkdirSync(logsDir, { recursive: true });

function listTests(dir) {
  const abs = path.resolve(process.cwd(), dir);
  if (!fs.existsSync(abs)) return [];
  return fs.readdirSync(abs)
    .filter((name) => name.endsWith(".test.js"))
    .sort()
    .map((name) => path.join(dir, name));
}

function run(name, command, args) {
  return new Promise((resolve) => {
    const log = [];
    const child = spawn(command, args, {
      cwd: process.cwd(),
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"]
    });
    child.stdout.on("data", (chunk) => { const text = chunk.toString(); log.push(text); process.stdout.write(text); });
    child.stderr.on("data", (chunk) => { const text = chunk.toString(); log.push(text); process.stderr.write(text); });
    child.on("error", (error) => {
      log.push(String(error.stack || error));
      fs.writeFileSync(path.join(logsDir, name + ".log"), log.join(""));
      resolve({ name, code: 1, error: error.message });
    });
    child.on("close", (code) => {
      fs.writeFileSync(path.join(logsDir, name + ".log"), log.join(""));
      resolve({ name, code: code ?? 1 });
    });
  });
}

const outcomes = [];
const unitFiles = listTests("tests/unit");
const apiFiles = listTests("tests/api");
if (unitFiles.length) outcomes.push(await run("unit", process.execPath, ["--test", ...unitFiles]));
if (apiFiles.length) outcomes.push(await run("api", process.execPath, ["--test", ...apiFiles]));
outcomes.push(await run("e2e", "npx", ["playwright", "test"]));
outcomes.push(await run("python", resolvePython(), ["-m", "unittest", "discover", "-s", "tests/python", "-v"]));

fs.writeFileSync(
  path.join(reportsDir, "run-all.json"),
  JSON.stringify({ finishedAt: new Date().toISOString(), outcomes }, null, 2)
);

process.exit(outcomes.every((item) => item.code === 0) ? 0 : 1);
