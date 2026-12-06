/** QA 库直连（测试内断言用）。只读为主，构造类用例显式调用写入函数。 */

import fs from "node:fs";
import path from "node:path";
import mysql from "mysql2/promise";

const QA_ROOT = path.resolve(process.cwd());
const envFile = path.join(QA_ROOT, ".env.qa");

function loadEnv() {
  const out = {};
  if (!fs.existsSync(envFile)) return out;
  for (const line of fs.readFileSync(envFile, "utf8").split("\n")) {
    const text = line.trim();
    if (!text || text.startsWith("#") || !text.includes("=")) continue;
    const index = text.indexOf("=");
    out[text.slice(0, index).trim()] = text.slice(index + 1).trim();
  }
  return out;
}

const env = loadEnv();

export async function connectQa() {
  return mysql.createConnection({
    host: env.QA_MYSQL_HOST,
    port: Number(env.QA_MYSQL_PORT),
    user: env.QA_MYSQL_USER,
    password: env.QA_MYSQL_PASSWORD,
    database: "rwa_qa",
    dateStrings: true,
    connectTimeout: 20000
  });
}

export const VERSION = "HK-SA-2026.1";
export const REGISTRY_NAME = "STC_PRODUCT_REGISTRY";

/** 读某类文档（含 revision / content_hash / body 对象）。 */
export async function readDoc(conn, kind, name) {
  const [rows] = await conn.query(
    "SELECT id, kind, name, title, doc_version, status, revision, content_hash, updated_at, body FROM rule_document WHERE rule_version=? AND kind=?" +
      (name ? " AND name=?" : ""),
    name ? [VERSION, kind, name] : [VERSION, kind]
  );
  if (!rows[0]) return null;
  const row = rows[0];
  let body = row.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch { body = null; }
  }
  return { ...row, body };
}

/** 直接改 QA 库的文档正文（构造测试状态用，绕过接口校验）。 */
export async function writeBodyDirect(conn, id, body) {
  await conn.query(
    "UPDATE rule_document SET body=?, updated_at=?, revision=revision+1 WHERE id=?",
    [JSON.stringify(body), new Date().toISOString().slice(0, 19).replace("T", " "), id]
  );
}

/** 还原文档正文与修订号（构造类用例的 finally 用）。 */
export async function restoreDoc(conn, doc) {
  await conn.query(
    "UPDATE rule_document SET body=?, revision=?, content_hash=?, updated_at=?, title=?, doc_version=?, status=? WHERE id=?",
    [
      JSON.stringify(doc.body),
      doc.revision,
      doc.content_hash,
      doc.updated_at,
      doc.title,
      doc.doc_version,
      doc.status,
      doc.id
    ]
  );
}

/** 读版本状态。 */
export async function readVersionStatus(conn, version = VERSION) {
  const [rows] = await conn.query("SELECT id, status FROM rule_version WHERE version=?", [version]);
  return rows[0] || null;
}

export async function setVersionStatus(conn, id, status) {
  await conn.query("UPDATE rule_version SET status=? WHERE id=?", [status, id]);
}

/** 统计审计记录条数。 */
export async function countRevisions(conn) {
  const [rows] = await conn.query("SELECT COUNT(*) AS n FROM config_revision");
  return rows[0].n;
}
