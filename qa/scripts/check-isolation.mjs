/**
 * 隔离校验：证明"跑测试没有写生产目录"。
 *
 * 用法：
 *   node scripts/check-isolation.mjs probe     # 只查询两个 /health/qa 身份
 *   node scripts/check-isolation.mjs snapshot  # 记录生产目录与 QA 目录的文件指纹
 *   node scripts/check-isolation.mjs verify    # 与 snapshot 比对，产出 reports/isolation.json
 *
 * 注意：正式 agent 在跑的时候会自己写 output/runtime，因此生产文件的 mtime 变化
 * 不能单独证明"QA 写了生产"。本脚本只做事实记录与显式判定：
 *   - QA 身份路径不在 qa/.runtime 下 → 直接失败（这是真正的隔离缺陷）；
 *   - 生产目录发生变化 → 记为 warning 并要求人工确认，不冒充通过。
 */

import fs from "node:fs";
import path from "node:path";
import { env } from "../fixtures/env.js";
import { probeStack, qaRuntimeRoot, IsolationError } from "../fixtures/guard.js";

const reportsDir = path.resolve(process.cwd(), env.reportDir);
const snapshotFile = path.join(reportsDir, "isolation.before.json");
const resultFile = path.join(reportsDir, "isolation.json");

const mode = process.argv[2] || "probe";

const PRODUCTION_DIRS = ["output/runtime", "output/traces", "output/workbooks"];

function fingerprint(root) {
  const repo = path.resolve(process.cwd(), "..");
  const result = {};
  for (const relative of PRODUCTION_DIRS) {
    const dir = path.join(repo, relative);
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      const file = path.join(dir, name);
      let stat;
      try { stat = fs.statSync(file); } catch { continue; }
      if (!stat.isFile()) continue;
      result[relative + "/" + name] = { size: stat.size, mtimeMs: Math.round(stat.mtimeMs) };
    }
  }
  return result;
}

function qaFingerprint() {
  const root = qaRuntimeRoot();
  const result = {};
  const walk = (dir, depth = 0) => {
    if (depth > 4 || !fs.existsSync(dir)) return;
    for (const name of fs.readdirSync(dir)) {
      const file = path.join(dir, name);
      let stat;
      try { stat = fs.statSync(file); } catch { continue; }
      if (stat.isDirectory()) { walk(file, depth + 1); continue; }
      result[path.relative(root, file)] = { size: stat.size, mtimeMs: Math.round(stat.mtimeMs) };
    }
  };
  walk(root);
  return result;
}

async function identityReport() {
  const probe = await probeStack();
  const root = qaRuntimeRoot();
  const problems = [];
  if (!probe.anyReachable) {
    problems.push("QA 栈不可达");
  } else {
    try {
      const { assertStackIdentity } = await import("../fixtures/guard.js");
      assertStackIdentity(probe, { requireWriteSafe: false });
    } catch (error) {
      if (error instanceof IsolationError) problems.push(...error.message.split("\n").filter((line) => line.startsWith("- ")));
      else throw error;
    }
  }
  return {
    at: new Date().toISOString(),
    runtimeRoot: root,
    koa: probe.koa.reachable ? { status: probe.koa.status, body: probe.koa.data } : { unreachable: probe.koa.error },
    flask: probe.flask.reachable ? { status: probe.flask.status, body: probe.flask.data } : { unreachable: probe.flask.error },
    problems
  };
}

if (mode === "probe") {
  const report = await identityReport();
  fs.mkdirSync(reportsDir, { recursive: true });
  fs.writeFileSync(resultFile, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.problems.length ? 1 : 0);
}

if (mode === "snapshot") {
  const payload = {
    at: new Date().toISOString(),
    production: fingerprint(),
    qa: qaFingerprint(),
    identity: await identityReport()
  };
  fs.mkdirSync(reportsDir, { recursive: true });
  fs.writeFileSync(snapshotFile, JSON.stringify(payload, null, 2));
  console.log("已记录隔离快照:", snapshotFile, "生产文件", Object.keys(payload.production).length, "个");
  process.exit(0);
}

if (mode === "verify") {
  if (!fs.existsSync(snapshotFile)) {
    console.error("缺少", snapshotFile, "；先执行 snapshot");
    process.exit(2);
  }
  const before = JSON.parse(fs.readFileSync(snapshotFile, "utf8"));
  const after = { production: fingerprint(), qa: qaFingerprint() };

  const changed = [];
  const added = [];
  for (const [key, value] of Object.entries(after.production)) {
    const old = before.production[key];
    if (!old) { added.push(key); continue; }
    if (old.size !== value.size || old.mtimeMs !== value.mtimeMs) changed.push(key);
  }
  const qaChanged = Object.keys(after.qa).filter((key) => {
    const old = before.qa[key];
    return !old || old.size !== after.qa[key].size || old.mtimeMs !== after.qa[key].mtimeMs;
  });

  const identity = await identityReport();
  const report = {
    at: new Date().toISOString(),
    identity,
    production: { changed, added },
    qa: { touched: qaChanged },
    // 生产文件变化可能是正式 agent 自己写的，不能直接判为"QA 写生产"。
    warnings: changed.concat(added).map((key) => "生产目录有变化：" + key + "（正式 agent 运行时也会写，需人工确认）"),
    verdict: identity.problems.length ? "FAIL" : "OK"
  };
  fs.mkdirSync(reportsDir, { recursive: true });
  fs.writeFileSync(resultFile, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  process.exit(identity.problems.length ? 1 : 0);
}

console.error("未知模式:", mode, "；可用 probe | snapshot | verify");
process.exit(2);
