import path from "node:path";
import dotenv from "dotenv";

dotenv.config({ path: path.resolve(process.cwd(), ".env.qa") });

export const env = {
  webBase: process.env.QA_WEB_BASE_URL || "http://127.0.0.1:5173",
  apiBase: process.env.QA_API_BASE_URL || "http://127.0.0.1:8780/api",
  agentBase: process.env.QA_AGENT_BASE_URL || "http://127.0.0.1:8766",
  username: process.env.QA_USERNAME || "admin",
  userName: process.env.QA_USER_NAME || "管理员",
  password: process.env.QA_PASSWORD || "",
  version: process.env.QA_VERSION || "HK-SA-2026.1",
  family: process.env.QA_FAMILY || "LOAN",
  jurisdiction: process.env.QA_JURISDICTION || "HK",
  entry: process.env.QA_ENTRY || "0",
  group: process.env.QA_GROUP || "OBLIGOR_PROFILE",
  exposureClasses: (process.env.QA_EXPOSURE_CLASSES || "CORPORATE,OUT_OF_SCOPE,DEFAULTED,CAPITAL_DEDUCTION").split(",").filter(Boolean),
  mockSession: process.env.QA_MOCK_SESSION !== "0",
  liveAgent: process.env.QA_LIVE_AGENT === "1",
  dbTests: process.env.QA_DB_TESTS === "1",
  sessionTests: process.env.QA_SESSION_TESTS === "1",
  // QA 专用运行时根目录：checkpoint / store / traces / workbooks 都必须落在它下面。
  qaRuntimeRoot: process.env.QA_RUNTIME_ROOT || ".runtime",
  sqliteCheckpoint: process.env.QA_SQLITE_CHECKPOINT || ".runtime/output/runtime/checkpoints.sqlite",
  reportDir: process.env.QA_REPORT_DIR || "reports"
};

export function productWorkbenchUrl() {
  const query = new URLSearchParams({
    entry: env.entry,
    jurisdiction: env.jurisdiction,
    version: env.version
  });
  return `/product-workbench/${env.family}/fields?${query.toString()}`;
}

export function authUser() {
  return {
    id: process.env.QA_USER_ID || "1",
    username: env.username,
    name: env.userName,
    roleId: "1",
    roleName: "超级管理员",
    orgs: [],
    menus: ["*"]
  };
}
