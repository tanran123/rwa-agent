/**
 * 把四个 QA 专用账号的来源 IP 重新绑定到"当前客户端出口 IP"。
 *
 * 为什么需要：MySQL 账号是 `user@host` 形式，host 必须与客户端出口 IP 匹配。
 * 换网络后出口 IP 变化，账号就登不上（MySQL 找不到匹配账号，返回认证失败）。
 * 方案 A 的选择就是"每次换 IP 重新绑定"，本脚本把这个动作收敛成一条命令。
 *
 * 安全性：
 *  - 只重绑 4 个固定账号，不碰 root 与任何其它账号；
 *  - 用 RENAME USER 保留原账号的全部授权，不重建、不重新授权；
 *  - 默认 dry-run，必须 --yes 才执行；
 *  - 不读取、不打印任何密码；只改 .env 文件里的 host 值。
 *
 * 用法：
 *   node scripts/rebind-qa-accounts.mjs          # 预演
 *   node scripts/rebind-qa-accounts.mjs --yes    # 执行
 */

import fs from "node:fs";
import path from "node:path";
import mysql from "mysql2/promise";

const ACCOUNTS = ["rwa_qa_app", "rwa_qa_migrator", "rwa_qa_sync", "rwa_ro"];
const ROOT = path.resolve(process.cwd());
const ADMIN_ENV = path.resolve(ROOT, "..", "server", ".env");
const QA_ENV = path.join(ROOT, ".env.qa");
const SYNC_ENV = path.join(ROOT, ".env.qa.sync");

function loadEnvFile(file) {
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

function replaceHostValue(file, key, value) {
  if (!fs.existsSync(file)) return false;
  const text = fs.readFileSync(file, "utf8");
  const pattern = new RegExp("^" + key + "=.*$", "m");
  if (!pattern.test(text)) return false;
  const next = text.replace(pattern, key + "=" + value);
  if (next === text) return false;
  fs.writeFileSync(file, next);
  return true;
}

const execute = process.argv.includes("--yes");
const admin = loadEnvFile(ADMIN_ENV);
if (!admin.MYSQL_HOST || !admin.MYSQL_USER) {
  console.error("缺少 server/.env 的管理员连接信息");
  process.exit(2);
}

const connection = await mysql.createConnection({
  host: admin.MYSQL_HOST,
  port: Number(admin.MYSQL_PORT || 3306),
  user: admin.MYSQL_USER,
  password: admin.MYSQL_PASSWORD,
  connectTimeout: 15000
});

try {
  const [who] = await connection.query(
    "SELECT SUBSTRING_INDEX(USER(),'@',-1) AS ip"
  );
  const currentIp = String(who[0].ip || "").trim();
  if (!currentIp) {
    console.error("无法识别当前客户端出口 IP");
    process.exit(3);
  }

  console.log("当前客户端出口 IP:", currentIp);
  console.log("受管账号:", ACCOUNTS.join(", "));

  const [rows] = await connection.query(
    "SELECT user, host FROM mysql.user WHERE user IN (" + ACCOUNTS.map(() => "?").join(",") + ") ORDER BY user, host",
    ACCOUNTS
  );

  const plan = [];
  const already = [];
  for (const account of ACCOUNTS) {
    const existing = rows.filter((row) => row.user === account);
    if (!existing.length) {
      plan.push({ account, action: "missing", note: "账号不存在，跳过（需重新创建）" });
      continue;
    }
    const atCurrent = existing.find((row) => row.host === currentIp);
    if (atCurrent) {
      already.push(account);
      continue;
    }
    // 已有多个旧 host 时不猜测，交给人工处理，避免误删
    if (existing.length > 1) {
      plan.push({ account, action: "ambiguous", note: "存在多个来源 host：" + existing.map((r) => r.host).join(", ") });
      continue;
    }
    plan.push({ account, action: "rename", from: existing[0].host, to: currentIp });
  }

  if (already.length) console.log("已在当前 IP 上，无需变更:", already.join(", "));

  const work = plan.filter((item) => item.action === "rename");
  const blocked = plan.filter((item) => item.action !== "rename");

  for (const item of work) {
    console.log("  计划重绑 " + item.account.padEnd(18) + " " + item.from + " → " + item.to);
  }
  for (const item of blocked) {
    console.log("  ⚠️ " + item.account.padEnd(18) + " " + item.action + "：" + item.note);
  }

  if (!work.length) {
    console.log("\n没有需要重绑的账号。");
    if (!execute) process.exit(0);
  }

  if (!execute) {
    console.log("\n[dry-run] 未执行任何变更。加 --yes 才会真正重绑。");
    process.exit(blocked.length ? 4 : 0);
  }

  for (const item of work) {
    const sql = "RENAME USER " + mysql.escape(item.account) + "@" + mysql.escape(item.from) +
      " TO " + mysql.escape(item.account) + "@" + mysql.escape(item.to);
    try {
      await connection.query(sql);
      console.log("  已重绑 " + item.account + " → " + item.to);
    } catch (error) {
      console.error("  重绑失败 " + item.account + "：" + (error.code || "") + " " + (error.sqlMessage || ""));
      process.exitCode = 5;
    }
  }

  // 同步更新两个 env 文件里的 host 值（只改 host，不动密码）
  const changed = [];
  if (replaceHostValue(QA_ENV, "QA_MYSQL_CLIENT_HOST", currentIp)) changed.push(".env.qa");
  if (replaceHostValue(SYNC_ENV, "SYNC_CLIENT_HOST", currentIp)) changed.push(".env.qa.sync");
  if (changed.length) console.log("\n已更新 host 配置:", changed.join(", "));

  // 复核：重新查询确认 host 已变化
  const [after] = await connection.query(
    "SELECT user, host FROM mysql.user WHERE user IN (" + ACCOUNTS.map(() => "?").join(",") + ") ORDER BY user",
    ACCOUNTS
  );
  console.log("\n重绑后账号来源:");
  for (const row of after) console.log("  " + row.user + "@" + row.host);
} finally {
  await connection.end();
}
