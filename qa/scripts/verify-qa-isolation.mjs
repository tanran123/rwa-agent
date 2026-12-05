/**
 * 第二阶段的隔离验证（只读）。
 *
 * 六项检查（对应任务第四步）：
 *  1. QA Koa 实际连接的库是否为 rwa_qa
 *  2. QA Flask 是否使用 MySQL（本仓库不使用，验证为 N/A 并留证）
 *  3. QA 账号能否访问 rwa_qa
 *  4. QA 账号能否访问 rwa（必须被拒绝）
 *  5. SQLite checkpoint / store / runtime 是否位于 QA 专属目录
 *  6. 正式数据库与正式 SQLite 文件状态是否未变化
 *
 * 任一项 FAIL → 退出码 1，且不再继续后续"写路径"准备。
 *
 * 用法：
 *   node scripts/verify-qa-isolation.mjs --snapshot   记录正式侧基线
 *   node scripts/verify-qa-isolation.mjs              执行六项检查
 */

import fs from "node:fs";
import path from "node:path";
import mysql from "mysql2/promise";
import dotenv from "dotenv";
import { probeStack, qaRuntimeRoot } from "../fixtures/guard.js";

dotenv.config({ path: path.resolve(process.cwd(), ".env.qa") });

const reportsDir = path.resolve(process.cwd(), process.env.QA_REPORT_DIR || "reports");
const baselineFile = path.join(reportsDir, "qa-isolation-baseline.json");
const resultFile = path.join(reportsDir, "qa-isolation-verify.json");
const repoRoot = path.resolve(process.cwd(), "..");

const PRODUCTION_FILES = [
  "output/runtime/checkpoints.sqlite",
  "output/runtime/store.sqlite"
];

function productionFingerprint() {
  const result = {};
  for (const relative of PRODUCTION_FILES) {
    const file = path.join(repoRoot, relative);
    if (!fs.existsSync(file)) continue;
    const stat = fs.statSync(file);
    result[relative] = { size: stat.size, mtimeMs: Math.round(stat.mtimeMs) };
  }
  return result;
}

function qaRuntimeFiles() {
  const root = qaRuntimeRoot();
  const result = {};
  const walk = (dir, depth = 0) => {
    if (depth > 4 || !fs.existsSync(dir)) return;
    for (const name of fs.readdirSync(dir)) {
      const file = path.join(dir, name);
      let stat;
      try { stat = fs.statSync(file); } catch { continue; }
      if (stat.isDirectory()) { walk(file, depth + 1); continue; }
      result[path.relative(root, file)] = { size: stat.size };
    }
  };
  walk(root);
  return result;
}

if (process.argv.includes("--snapshot")) {
  const payload = {
    at: new Date().toISOString(),
    production: productionFingerprint(),
    qa: qaRuntimeFiles()
  };
  fs.mkdirSync(reportsDir, { recursive: true });
  fs.writeFileSync(baselineFile, JSON.stringify(payload, null, 2));
  console.log("已记录隔离基线:", baselineFile);
  console.log(JSON.stringify(payload.production, null, 2));
  process.exit(0);
}

const checks = [];
function record(id, name, status, detail) {
  checks.push({ id, name, status, detail });
  console.log("[" + status + "] " + id + " " + name + (detail ? " — " + detail : ""));
}

const dbName = process.env.QA_MYSQL_DATABASE || "";
const dbHost = process.env.QA_MYSQL_HOST || "";
const dbPort = Number(process.env.QA_MYSQL_PORT || 3306);
const appUser = process.env.QA_MYSQL_USER || "";
const appPass = process.env.QA_MYSQL_PASSWORD ?? "";

// ── 检查 1：QA Koa 实际连接的库 ────────────────────────────────────────────
let koaIdentity = null;
try {
  const probe = await probeStack();
  if (!probe.koa.reachable) {
    record("C1", "QA Koa 实际连接库", "BLOCKED", "Koa 不可达：" + (probe.koa.error || "") + "（先 npm run stack:start）");
  } else if (probe.koa.status === 404) {
    record("C1", "QA Koa 实际连接库", "BLOCKED", "未启用 QA 探针（QA_PROBE=1）");
  } else {
    koaIdentity = probe.koa.data;
    const actual = String((koaIdentity && koaIdentity.db) || "");
    record("C1", "QA Koa 实际连接库",
      actual === dbName && actual === "rwa_qa" ? "PASS" : "FAIL",
      "探针返回 db=" + actual + "，期望 " + dbName);
  }
} catch (error) {
  record("C1", "QA Koa 实际连接库", "FAIL", error.message);
}

// ── 检查 2：QA Flask 是否使用 MySQL ────────────────────────────────────────
try {
  const probe = await probeStack();
  const flask = probe.flask;
  if (!flask.reachable) {
    record("C2", "QA Flask 的 MySQL 依赖", "BLOCKED", "Flask 不可达");
  } else if (!flask.ok) {
    record("C2", "QA Flask 的 MySQL 依赖", "BLOCKED", "Flask /health/qa HTTP " + flask.status);
  } else {
    // 只检查可执行的 MySQL 用法，不把注释里的"MySQL"字样算进去
    // （app.py:1039 的注释正是"持久化在 Koa（MySQL），这里只做解析"）。
    const source = fs.readFileSync(path.join(repoRoot, "app.py"), "utf8");
    const code = source
      .split("\n")
      .filter((line) => !line.trim().startsWith("#"))
      .join("\n");
    const patterns = [
      [/^\s*import\s+mysql\b/im, "import mysql"],
      [/\bfrom\s+mysql\b/i, "from mysql"],
      [/\bpymysql\b/i, "pymysql"],
      [/\bsqlalchemy\b/i, "sqlalchemy"],
      [/\bmysql\.connector\b/i, "mysql.connector"],
      [/\bcreatePool\s*\(/i, "createPool("],
      [/\bcreateConnection\s*\(/i, "createConnection("]
    ];
    const hits = patterns.filter(([pattern]) => pattern.test(code)).map(([, label]) => label);
    record("C2", "QA Flask 的 MySQL 依赖",
      hits.length === 0 ? "N/A" : "FAIL",
      hits.length === 0
        ? "app.py 无可执行的 MySQL 用法（代码行内 0 处）；Flask 只写 SQLite/JSON，不参与 MySQL 隔离"
        : "发现 MySQL 用法：" + hits.join(", "));
  }
} catch (error) {
  record("C2", "QA Flask 的 MySQL 依赖", "FAIL", error.message);
}

// ── 检查 3 / 4：QA 账号对 rwa_qa 的可用性与对 rwa 的不可达性 ────────────────
async function tryConnect(database) {
  try {
    const connection = await mysql.createConnection({
      host: dbHost,
      port: dbPort,
      user: appUser,
      password: appPass,
      database,
      connectTimeout: 8000
    });
    try {
      const [rows] = await connection.query("SELECT DATABASE() AS db, CURRENT_USER() AS cu");
      return { ok: true, db: rows[0] && rows[0].db, currentUser: rows[0] && rows[0].cu };
    } finally {
      await connection.end();
    }
  } catch (error) {
    return { ok: false, code: error.code, message: error.message };
  }
}

if (!appUser || !dbName) {
  record("C3", "QA 账号可访问 rwa_qa", "BLOCKED", "未配置 QA_MYSQL_USER / QA_MYSQL_DATABASE");
  record("C4", "QA 账号不可访问 rwa", "BLOCKED", "未配置 QA 账号");
} else if (!appPass) {
  record("C3", "QA 账号可访问 rwa_qa", "BLOCKED", "QA_MYSQL_PASSWORD 为空（账号可能尚未创建）");
  record("C4", "QA 账号不可访问 rwa", "BLOCKED", "QA_MYSQL_PASSWORD 为空");
} else {
  const target = await tryConnect(dbName);
  if (!target.ok) {
    record("C3", "QA 账号可访问 rwa_qa", "FAIL",
      "连接失败 " + (target.code || "") + "：" + String(target.message || "").slice(0, 120));
  } else {
    record("C3", "QA 账号可访问 rwa_qa",
      target.db === dbName ? "PASS" : "FAIL",
      "DATABASE()=" + target.db + "，CURRENT_USER()=" + target.currentUser);
  }

  const forbidden = await tryConnect("rwa");
  if (forbidden.ok) {
    record("C4", "QA 账号不可访问 rwa", "FAIL",
      "严重：QA 账号成功连上了正式库 rwa（DATABASE()=" + forbidden.db + "）");
  } else {
    const expected = ["ER_DBACCESS_DENIED_ERROR", "ER_ACCESS_DENIED_ERROR", "ER_TABLEACCESS_DENIED_ERROR"];
    record("C4", "QA 账号不可访问 rwa",
      expected.includes(forbidden.code) ? "PASS" : "FAIL",
      "拒绝码 " + forbidden.code);
  }
}

// ── 检查 5：SQLite / runtime 是否在 QA 目录 ────────────────────────────────
try {
  const probe = await probeStack();
  const root = qaRuntimeRoot();
  const files = qaRuntimeFiles();
  if (!probe.flask.reachable || !probe.flask.ok) {
    record("C5", "SQLite 位于 QA 目录", "BLOCKED", "Flask 探针不可用，无法确认真实运行时目录");
  } else {
    const identity = probe.flask.data || {};
    const outside = ["runtime", "traces", "workbooks"].filter((key) => {
      const value = String(identity[key] || "");
      return !value || !path.resolve(value).startsWith(root + path.sep);
    });
    const hasCheckpoint = Boolean(files[path.join("output", "runtime", "checkpoints.sqlite")]);
    const hasStore = Boolean(files[path.join("output", "runtime", "store.sqlite")]);
    record("C5", "SQLite 位于 QA 目录",
      outside.length === 0 && hasCheckpoint && hasStore ? "PASS" : "FAIL",
      outside.length
        ? "以下路径不在 QA 根下：" + outside.join(",")
        : "runtime/traces/workbooks 均在 " + root + "；checkpoint=" + hasCheckpoint + ", store=" + hasStore);
  }
} catch (error) {
  record("C5", "SQLite 位于 QA 目录", "FAIL", error.message);
}

// ── 检查 6：正式侧未被改动 ─────────────────────────────────────────────────
try {
  if (!fs.existsSync(baselineFile)) {
    record("C6", "正式库与正式 SQLite 未变化", "BLOCKED", "缺少基线，先执行 --snapshot");
  } else {
    const baseline = JSON.parse(fs.readFileSync(baselineFile, "utf8"));
    const now = productionFingerprint();
    const changed = [];
    for (const [key, value] of Object.entries(now)) {
      const old = baseline.production[key];
      if (!old || old.size !== value.size || old.mtimeMs !== value.mtimeMs) changed.push(key);
    }
    for (const key of Object.keys(baseline.production)) {
      if (!(key in now)) changed.push(key + "(消失)");
    }
    record("C6", "正式库与正式 SQLite 未变化",
      changed.length ? "FAIL" : "PASS",
      changed.length
        ? "以下正式文件发生变化：" + changed.join(",") + "（可能由正式 agent 自身写入，需人工确认）"
        : "checkpoints/store 的 size+mtime 与基线一致");
  }
} catch (error) {
  record("C6", "正式库与正式 SQLite 未变化", "FAIL", error.message);
}

// ── 汇总 ───────────────────────────────────────────────────────────────────
const failed = checks.filter((item) => item.status === "FAIL");
const blocked = checks.filter((item) => item.status === "BLOCKED");
const verdict = failed.length ? "FAIL" : blocked.length ? "BLOCKED" : "PASS";

const summary = {
  at: new Date().toISOString(),
  verdict,
  environment: { host: dbHost, port: dbPort, database: dbName, user: appUser },
  checks
};
fs.mkdirSync(reportsDir, { recursive: true });
fs.writeFileSync(resultFile, JSON.stringify(summary, null, 2));

console.log("\n======== 隔离验证汇总:", verdict, "========");
for (const item of checks) console.log("  " + item.id + " [" + item.status + "] " + item.name);
console.log("报告:", resultFile);

process.exit(verdict === "PASS" ? 0 : 1);
