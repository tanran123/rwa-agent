/**
 * 隔离守卫：把「被测服务到底连了哪个库、写到哪个目录」变成可查询、可拒绝的事实。
 *
 * 语义约定（重要）：
 *  - 服务**不可达** → 返回 skip 原因，用例记为 BLOCKED（环境未就绪）；
 *  - 服务可达但身份不对 → 抛 IsolationError，用例记为 FAIL（配置错误，不能被跳过掩盖）。
 *
 * 绝不允许用「设置了 QA 环境变量」来代替「查询服务身份」。
 */

import path from "node:path";
import { env } from "./env.js";

const SAFE_DB = /(^|_)(qa|test|ci)($|_)/i;
const FORBIDDEN_DB = new Set(["rwa", "mysql", "information_schema", "performance_schema", "sys"]);
const PATH_KEYS = ["output", "runtime", "traces", "workbooks"];

export class IsolationError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = "IsolationError";
    this.details = details;
  }
}

export function qaRuntimeRoot() {
  return path.resolve(process.cwd(), process.env.QA_RUNTIME_ROOT || ".runtime");
}

async function getJson(url, timeoutMs = 5000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal });
    const text = await response.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
    return { reachable: true, status: response.status, ok: response.ok, data };
  } catch (error) {
    return { reachable: false, status: 0, ok: false, data: null, error: error.message };
  } finally {
    clearTimeout(timer);
  }
}

/** 同时探测 Koa 与 Flask 的身份。不抛异常，只描述事实。 */
export async function probeStack() {
  const [koa, flask] = await Promise.all([
    getJson(env.apiBase + "/health/qa"),
    getJson(env.agentBase + "/health/qa")
  ]);
  return {
    koa,
    flask,
    anyReachable: koa.reachable || flask.reachable,
    runtimeRoot: qaRuntimeRoot()
  };
}

function pathProblem(label, value, root) {
  if (!value) return label + " 未返回路径";
  const resolved = path.resolve(String(value));
  if (resolved === root || resolved.startsWith(root + path.sep)) return "";
  return label + " 未落在 " + root + " 内，实际 " + resolved;
}

/**
 * 根据探测结果判定隔离是否成立。
 * @param {object} probe probeStack() 的返回
 * @param {{requireWriteSafe?: boolean}} options
 */
export function assertStackIdentity(probe, { requireWriteSafe = false } = {}) {
  const problems = [];
  const details = { runtimeRoot: probe.runtimeRoot, koa: probe.koa.data, flask: probe.flask.data };

  if (!probe.koa.reachable) {
    problems.push("Koa 不可达：" + (probe.koa.error || "连接失败"));
  } else if (probe.koa.status === 404) {
    problems.push("Koa 未启用 QA 探针（需要 QA_PROBE=1 启动）");
  } else if (!probe.koa.ok) {
    problems.push("Koa /health/qa 返回 HTTP " + probe.koa.status);
  } else {
    const identity = probe.koa.data || {};
    if (identity.app !== "koa") problems.push("Koa 探针返回的 app 不是 koa");
    const db = String(identity.db || "");
    if (!db) {
      problems.push("Koa 未报告数据库名");
    } else {
      if (FORBIDDEN_DB.has(db.toLowerCase())) problems.push("Koa 连到了禁止的库：" + db);
      if (!SAFE_DB.test(db)) problems.push("Koa 连接的库名不像独立测试库：" + db);
      if (requireWriteSafe && db !== String(process.env.QA_MYSQL_DATABASE || "")) {
        problems.push(
          "Koa 实际库 " + db + " 与 QA_MYSQL_DATABASE " +
          (process.env.QA_MYSQL_DATABASE || "(未设置)") + " 不一致"
        );
      }
      if (requireWriteSafe && Number(identity.readOnly)) {
        problems.push("Koa 的 MySQL 处于只读模式，不能执行写路径用例");
      }
    }
  }

  if (!probe.flask.reachable) {
    problems.push("Flask 不可达：" + (probe.flask.error || "连接失败"));
  } else if (probe.flask.status === 404) {
    problems.push("Flask 未启用 QA 探针（需要 QA_PROBE=1 启动）");
  } else if (!probe.flask.ok) {
    problems.push("Flask /health/qa 返回 HTTP " + probe.flask.status);
  } else {
    const identity = probe.flask.data || {};
    if (identity.app !== "flask") problems.push("Flask 探针返回的 app 不是 flask");
    for (const key of PATH_KEYS) {
      const problem = pathProblem("Flask 的 " + key, identity[key], probe.runtimeRoot);
      if (problem) problems.push(problem);
    }
  }

  if (problems.length) {
    throw new IsolationError("隔离校验未通过：\n- " + problems.join("\n- "), details);
  }
  return details;
}

/**
 * 测试用例的统一入口：栈没起来 → 跳过（BLOCKED）；起来了但身份不对 → 抛错（FAIL）。
 * @returns {Promise<{ok: boolean, skip?: string, details?: object}>}
 */
export async function gate({ requireWriteSafe = false } = {}) {
  const probe = await probeStack();
  if (!probe.anyReachable) {
    return { ok: false, skip: "BLOCKED: QA 栈未启动（先执行 npm run stack:start）" };
  }
  const details = assertStackIdentity(probe, { requireWriteSafe });
  return { ok: true, details };
}

/** Playwright globalSetup 用：必须通过，否则整轮 E2E 不执行。 */
export async function assertStackOrThrow({ requireWriteSafe = false } = {}) {
  const probe = await probeStack();
  if (!probe.anyReachable) {
    throw new IsolationError(
      "QA 栈不可达，E2E 不执行。\n" +
      "请先启动独立 QA 栈（npm run stack:start），不要对正式服务跑 E2E。\n" +
      "Koa: " + env.apiBase + "\nFlask: " + env.agentBase
    );
  }
  return assertStackIdentity(probe, { requireWriteSafe });
}
