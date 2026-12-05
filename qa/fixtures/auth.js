import fs from "node:fs";
import { authUser } from "./env.js";

export async function installAuth(page) {
  const user = authUser();
  await page.addInitScript((payload) => {
    try {
      localStorage.setItem("rwa-auth-v1", JSON.stringify({ user: payload, at: Date.now() }));
    } catch {
      // 浏览器禁用 localStorage 时测试应显式失败，避免静默走登录页。
    }
  }, user);
}

export async function installMockSessions(page) {
  // 形状来自 fixtures/contracts/session.json（对照服务端 format()），
  // 不再手抄一份，避免服务端改字段名而 mock 仍然通过。
  const contract = JSON.parse(
    fs.readFileSync(new URL("./contracts/session.json", import.meta.url), "utf8")
  );
  const at = new Date().toISOString();
  const session = {
    sessionId: "SESS-QA-MOCK",
    version: process.env.QA_VERSION || "HK-SA-2026.1",
    family: process.env.QA_FAMILY || "LOAN",
    groupId: process.env.QA_GROUP || "OBLIGOR_PROFILE",
    owner: process.env.QA_USERNAME || "admin",
    status: "active",
    cursor: 0,
    lastRunId: "",
    lastProposalId: "",
    draftDigest: "",
    summary: {},
    createdAt: at,
    updatedAt: at
  };
  const missing = contract.keys.filter((key) => !(key in session));
  if (missing.length) {
    throw new Error("会话 mock 与契约不一致，缺少字段：" + missing.join(","));
  }
  const extra = Object.keys(session).filter((key) => !contract.keys.includes(key));
  if (extra.length) {
    throw new Error("会话 mock 出现契约外字段：" + extra.join(","));
  }
  await page.route("**/api/product-standard/group-sessions**", async (route) => {
    const url = route.request().url();
    if (url.includes("/messages")) {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ sessionId: session.sessionId, cursor: 0, messages: [] }) });
    }
    if (url.endsWith("/sync")) {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(session) });
    }
    if (url.endsWith("/close")) {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...session, status: "closed" }) });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(session) });
  });
}
