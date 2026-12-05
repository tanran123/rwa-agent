/**
 * 同步工具函数：规范化哈希、环境加载、标识符转义、批次目录。
 *
 * 哈希规则必须稳定，否则每次跑都会"全表变更"：
 *  - 列按 ASCII 升序；
 *  - NULL 与空串区分；
 *  - 日期统一为字符串（连接层用 dateStrings: true 保证）；
 *  - JSON 文本先 parse 再按 key 排序序列化，避免键序/空白造成假变更；
 *  - 数值统一十进制字符串。
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const SYNC_ROOT = path.resolve(process.cwd(), ".sync");

export function loadEnv(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const text = line.trim();
    if (!text || text.startsWith("#") || !text.includes("=")) continue;
    const index = text.indexOf("=");
    out[text.slice(0, index).trim()] = text.slice(index + 1).trim();
  }
  return out;
}

/** 反引号转义标识符。只允许字母数字下划线，避免注入。 */
export function ident(name) {
  const text = String(name || "");
  if (!/^[A-Za-z0-9_]+$/.test(text)) throw new Error("非法标识符: " + text);
  return "`" + text + "`";
}

const JSON_SUFFIX = /json$/i;
const DATE_COLUMN = /(_at|_from|_to|^date|^effective)/i;

function canonicalValue(column, value) {
  if (value === null || value === undefined) return "null";
  if (Buffer.isBuffer(value)) return "b64:" + value.toString("base64");
  if (value instanceof Date) return "date:" + value.toISOString();
  if (typeof value === "number") return "num:" + String(value);
  if (typeof value === "boolean") return "bool:" + (value ? "1" : "0");

  const text = String(value);
  // JSON 列：先解析再按键排序，避免键序/空白造成假变更。
  if (JSON_SUFFIX.test(column) || /^[[{]/.test(text.trim())) {
    try {
      return "json:" + stableStringify(JSON.parse(text));
    } catch {
      // 不是合法 JSON，按普通字符串处理
    }
  }
  if (DATE_COLUMN.test(column) && /^\d{4}-\d{2}-\d{2}[ T]/.test(text)) {
    return "date:" + text.replace(" ", "T").replace(/\.\d+$/, "");
  }
  return "str:" + text;
}

export function stableStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]";
  const keys = Object.keys(value).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + stableStringify(value[k])).join(",") + "}";
}

export function sha256(text) {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

/** 行内容哈希：只包含参与比较的列。 */
export function contentHash(row, columns, excludeColumns) {
  const parts = [];
  for (const column of columns) {
    if (excludeColumns.includes(column)) continue;
    if (!(column in row)) continue;
    parts.push(column + "=" + canonicalValue(column, row[column]));
  }
  return sha256(parts.join("\u001f"));
}

/** 业务主键哈希：用于快照里的紧凑键。 */
export function keyHash(naturalKey, row) {
  return sha256(naturalKey.map((column) => canonicalValue(column, row[column])).join("\u001f"));
}

/** 可读的业务键（写报告用）。 */
export function keyLabel(naturalKey, row) {
  return naturalKey.map((column) => column + "=" + String(row[column] ?? "")).join(" | ");
}

export function batchDir(batchId) {
  return path.join(SYNC_ROOT, batchId);
}

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function readJson(file, fallback = null) {
  if (!fs.existsSync(file)) return fallback;
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}

export function writeJson(file, value) {
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
}

export function stateFile() {
  return path.join(SYNC_ROOT, "state.json");
}

export function readState() {
  return readJson(stateFile(), { lastSuccessBatchId: "", batches: [] });
}

export function writeState(state) {
  writeJson(stateFile(), state);
}

export function newBatchId(now = new Date()) {
  const stamp = now.toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);
  const random = Math.random().toString(36).slice(2, 6).toUpperCase();
  return "SYNC-" + stamp + "-" + random;
}

/** 从 .env.qa.sync 读同步凭证；找不到就报错，绝不回退到 root。 */
export function loadSyncCredentials() {
  const file = path.resolve(process.cwd(), ".env.qa.sync");
  if (!fs.existsSync(file)) throw new Error("缺少 .env.qa.sync（同步专用凭证）");
  const env = loadEnv(file);
  if (!env.SYNC_RO_USER || !env.SYNC_RO_PASSWORD) throw new Error(".env.qa.sync 缺少只读账号凭证");
  if (!env.SYNC_QA_USER || !env.SYNC_QA_PASSWORD) throw new Error(".env.qa.sync 缺少 QA 同步账号凭证");
  if (String(env.SYNC_RO_USER).toLowerCase() === "root" || String(env.SYNC_QA_USER).toLowerCase() === "root") {
    throw new Error("拒绝执行：同步账号不允许使用 root");
  }
  return env;
}

/** 打印用地址：只到 host:port/db，绝不输出账号密码。 */
export function safeAddress(env, schema) {
  return env.QA_MYSQL_HOST + ":" + env.QA_MYSQL_PORT + "/" + schema;
}

export function minutesAgo(date) {
  return Math.floor((Date.now() - new Date(date).getTime()) / 60000);
}
