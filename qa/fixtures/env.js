import fs from "node:fs";
import path from "node:path";

const envFile = path.resolve(process.cwd(), ".env.qa");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split("\n")) {
    const text = line.trim();
    if (!text || text.startsWith("#") || !text.includes("=")) continue;
    const eq = text.indexOf("=");
    const key = text.slice(0, eq).trim();
    let value = text.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (key && process.env[key] == null) process.env[key] = value;
  }
}

export const env = {
  webBase: process.env.QA_WEB_BASE_URL || "http://127.0.0.1:5174",
  apiBase: process.env.QA_API_BASE_URL || "http://127.0.0.1:8781/api",
  agentBase: process.env.QA_AGENT_BASE_URL || "http://127.0.0.1:8767",
  username: process.env.QA_USERNAME || "admin",
  userName: process.env.QA_USER_NAME || "管理员",
  password: process.env.QA_PASSWORD || "kit2026",
  version: process.env.QA_VERSION || "DEMO-1",
  jurisdiction: process.env.QA_JURISDICTION || "DEMO",
  dbTests: process.env.QA_DB_TESTS === "1",
  loginTests: process.env.QA_LOGIN_TESTS === "1",
  qaRuntimeRoot: process.env.QA_RUNTIME_ROOT || ".runtime",
  sqliteCheckpoint: process.env.QA_SQLITE_CHECKPOINT || ".runtime/output/runtime/checkpoints.sqlite",
  reportDir: process.env.QA_REPORT_DIR || "reports"
};

export function authUser() {
  return {
    id: process.env.QA_USER_ID || "U_ADMIN",
    username: env.username,
    name: env.userName,
    roleId: "R_ADMIN",
    roleName: "超级管理员",
    orgs: ["demo-org"],
    menus: ["*"]
  };
}
