/**
 * 串行跑全部套件并产出汇总。
 *
 * P0-03 要求：开跑前归档旧报告并写入 .current-run.json，
 * 确保上一轮的产物无法冒充本轮；汇总失败必须让本脚本返回非零。
 */

import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { env } from "../fixtures/env.js";
import { archiveStale, newRunId, writeCurrentRun } from "./lib/run-context.mjs";
import { resolvePython } from "./lib/python.mjs";

const reportsDir = path.resolve(process.cwd(), env.reportDir);
const logsDir = path.join(reportsDir, "logs");
fs.mkdirSync(logsDir, { recursive: true });

const runId = newRunId();
const startedAt = new Date().toISOString();
// 下发本轮 ID，供 fixtures/run.js 与 cleanup 共用同一登记表。
process.env.QA_RUN_ID = runId;
const archived = archiveStale(reportsDir, runId);
writeCurrentRun(reportsDir, { runId, startedAt });

if (archived.moved.length) {
  console.log("已归档上一轮报告到", archived.target, "(" + archived.moved.join(", ") + ")");
}

/** 用文件列表代替 shell glob，避免跨平台差异与空目录时的静默成功。 */
function listTests(dir) {
  const abs = path.resolve(process.cwd(), dir);
  if (!fs.existsSync(abs)) return [];
  return fs.readdirSync(abs)
    .filter((name) => name.endsWith(".test.js"))
    .sort()
    .map((name) => path.join(dir, name));
}

function run(name, command, args, options = {}) {
  return new Promise((resolve) => {
    const log = [];
    const child = spawn(command, args, {
      cwd: process.cwd(),
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
      ...options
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

function nodeTest(targets, destination) {
  return [
    "--test",
    "--test-reporter=spec",
    "--test-reporter=junit",
    "--test-reporter-destination=stdout",
    "--test-reporter-destination=" + path.relative(process.cwd(), path.join(reportsDir, destination)),
    ...targets
  ];
}

const outcomes = [];
const unitFiles = listTests("tests/unit");
const apiFiles = listTests("tests/api");

if (!unitFiles.length) {
  console.error("警告：tests/unit 没有用例，unit.xml 将缺失并计为 NOT_VERIFIED");
} else {
  outcomes.push(await run("unit", process.execPath, nodeTest(unitFiles, "unit.xml")));
}

if (!apiFiles.length) {
  console.error("警告：tests/api 没有用例，api.xml 将缺失并计为 NOT_VERIFIED");
} else {
  outcomes.push(await run("api", process.execPath, nodeTest(apiFiles, "api.xml")));
}

outcomes.push(await run("e2e", "npx", ["playwright", "test"]));

const pythonBin = resolvePython();
console.log("pytest 解释器:", pythonBin);
outcomes.push(await run("python", pythonBin, [
  "-m", "pytest", "-c", "pytest.ini", "tests/python",
  "--junitxml=" + path.relative(process.cwd(), path.join(reportsDir, "python.xml")),
  "--html=" + path.relative(process.cwd(), path.join(reportsDir, "python.html")),
  "--self-contained-html"
]));

const report = await run("summary", process.execPath, ["scripts/summarize.mjs"]);

fs.writeFileSync(
  path.join(reportsDir, "run-all.json"),
  JSON.stringify({ runId, startedAt, finishedAt: new Date().toISOString(), outcomes, summaryExit: report.code }, null, 2)
);

const allOk = outcomes.every((item) => item.code === 0) && report.code === 0;
process.exit(allOk ? 0 : 1);
