import Koa from "koa";
import Router from "@koa/router";
import cors from "@koa/cors";
import bodyParser from "koa-bodyparser";
import { query } from "./db.js";
import {
  createLlm, createRole, createTokenLog, createUser, defaultLlm, listLlm, listLoginLogs, listOperationLogs,
  activeLlm,
  listRoles, listTokenLogs, listUsers, login, logout, menuTree, resetPassword, saveRoleMenus, sessionInfo, testLlm,
  toggleLlm, toggleRole, toggleUser, updateLlm, updateRole, updateUser
} from "./admin.js";

const app = new Koa();
const router = new Router({ prefix: "/api" });
const AGENT = process.env.AGENT_URL || "http://127.0.0.1:8766";

async function requestLlm(ctx) {
  const owner = String(ctx.get("x-rwa-user") || (ctx.request.body || {}).owner || "").trim();
  return activeLlm(owner);
}

function fail(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function nowText() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function uid(prefix) {
  return prefix + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase();
}

router.get("/health", async (ctx) => {
  await query("SELECT 1 AS ok");
  ctx.body = { status: "ok", service: "app-api", ok: true };
});

if (process.env.QA_PROBE === "1") {
  router.get("/health/qa", async (ctx) => {
    const rows = await query(
      "SELECT DATABASE() AS db, @@read_only AS readOnly, @@hostname AS host"
    );
    const row = rows[0] || {};
    ctx.body = {
      app: "koa",
      db: row.db || "",
      readOnly: Number(row.readOnly) || 0,
      host: row.host || ""
    };
  });
}

router.post("/auth/login", async (ctx) => {
  ctx.body = await login(ctx.request.body || {});
});
router.post("/auth/logout", async (ctx) => {
  ctx.body = await logout(ctx.request.body || {});
});
router.get("/auth/session", async (ctx) => {
  ctx.body = await sessionInfo(String(ctx.query.username || ""));
});
router.get("/menus", async (ctx) => {
  ctx.body = menuTree();
});
router.get("/users", async (ctx) => { ctx.body = await listUsers(); });
router.post("/users", async (ctx) => {
  const body = ctx.request.body || {};
  ctx.status = 201;
  ctx.body = await createUser(body, body.actor);
});
router.put("/users/:id", async (ctx) => {
  const body = ctx.request.body || {};
  ctx.body = await updateUser(ctx.params.id, body, body.actor);
});
router.post("/users/:id/toggle", async (ctx) => {
  const body = ctx.request.body || {};
  ctx.body = await toggleUser(ctx.params.id, body.actor);
});
router.post("/users/:id/reset-password", async (ctx) => {
  const body = ctx.request.body || {};
  ctx.body = await resetPassword(ctx.params.id, body.actor);
});
router.get("/roles", async (ctx) => { ctx.body = await listRoles(); });
router.post("/roles", async (ctx) => {
  const body = ctx.request.body || {};
  ctx.status = 201;
  ctx.body = await createRole(body, body.actor);
});
router.put("/roles/:id", async (ctx) => {
  const body = ctx.request.body || {};
  ctx.body = await updateRole(ctx.params.id, body, body.actor);
});
router.put("/roles/:id/menus", async (ctx) => {
  const body = ctx.request.body || {};
  ctx.body = await saveRoleMenus(ctx.params.id, body, body.actor);
});
router.post("/roles/:id/toggle", async (ctx) => {
  const body = ctx.request.body || {};
  ctx.body = await toggleRole(ctx.params.id, body.actor);
});
router.get("/login-logs", async (ctx) => {
  ctx.body = await listLoginLogs(Number(ctx.query.limit) || 200);
});
router.get("/operation-logs", async (ctx) => {
  ctx.body = await listOperationLogs(Number(ctx.query.limit) || 200);
});
router.get("/llm-configs", async (ctx) => {
  ctx.body = await listLlm(String(ctx.query.owner || ""));
});
router.post("/llm-configs", async (ctx) => {
  const body = ctx.request.body || {};
  ctx.status = 201;
  ctx.body = await createLlm(body.owner, body, body.actor);
});
router.put("/llm-configs/:id", async (ctx) => {
  const body = ctx.request.body || {};
  ctx.body = await updateLlm(ctx.params.id, body.owner, body, body.actor);
});
router.post("/llm-configs/:id/toggle", async (ctx) => {
  const body = ctx.request.body || {};
  ctx.body = await toggleLlm(ctx.params.id, body.owner, body.actor);
});
router.post("/llm-configs/:id/default", async (ctx) => {
  const body = ctx.request.body || {};
  ctx.body = await defaultLlm(ctx.params.id, body.owner, body.actor);
});
router.post("/llm-configs/:id/test", async (ctx) => {
  const body = ctx.request.body || {};
  ctx.body = await testLlm(ctx.params.id, body.owner, body.actor);
});
router.get("/token-logs", async (ctx) => {
  ctx.body = await listTokenLogs(ctx.query || {});
});
router.post("/token-logs", async (ctx) => {
  ctx.status = 201;
  ctx.body = await createTokenLog(ctx.request.body || {});
});

router.get("/bootstrap", async (ctx) => {
  const [jurisdictions, versions, orgs] = await Promise.all([
    query("SELECT code, label, regulator, currency, currency_label AS currencyLabel FROM jurisdiction ORDER BY code"),
    query("SELECT id, jurisdiction, version, name, status FROM sample_version ORDER BY jurisdiction, version"),
    query("SELECT id, name, jurisdiction FROM org_unit ORDER BY id")
  ]);
  ctx.body = { customers: [], jurisdictions, versions, orgs };
});

router.get("/items", async (ctx) => {
  const rows = await query("SELECT id, name, note, updated_at AS updatedAt FROM sample_item ORDER BY id");
  ctx.body = rows;
});

router.put("/items/:id", async (ctx) => {
  const body = ctx.request.body || {};
  const name = String(body.name || "").trim();
  if (!name) throw fail(400, "名称必填");
  const note = String(body.note || "").slice(0, 255);
  const at = nowText();
  const result = await query("UPDATE sample_item SET name = ?, note = ?, updated_at = ? WHERE id = ?", [name, note, at, ctx.params.id]);
  if (!result.affectedRows) throw fail(404, "记录不存在");
  const rows = await query("SELECT id, name, note, updated_at AS updatedAt FROM sample_item WHERE id = ?", [ctx.params.id]);
  ctx.body = rows[0];
});

router.get("/tasks", async (ctx) => {
  ctx.body = await query("SELECT id, name, source_path AS sourcePath, status, result FROM sample_task ORDER BY id DESC");
});

router.post("/tasks", async (ctx) => {
  const body = ctx.request.body || {};
  const name = String(body.name || "").trim();
  if (!name) throw fail(400, "名称必填");
  const id = uid("T");
  await query(
    "INSERT INTO sample_task (id, name, source_path, status) VALUES (?, ?, ?, 'open')",
    [id, name, String(body.sourcePath || "").slice(0, 512)]
  );
  ctx.status = 201;
  ctx.body = { id, name, sourcePath: body.sourcePath || "", status: "open", result: null };
});

router.post("/agent/chat", async (ctx) => {
  try {
    const { llm: ignored, ...payload } = ctx.request.body || {};
    const llm = await requestLlm(ctx);
    const response = await fetch(AGENT + "/api/agent/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(llm ? { ...payload, llm } : payload)
    });
    const text = await response.text();
    let body;
    try { body = text ? JSON.parse(text) : { error: "服务异常" }; }
    catch { body = { error: "服务异常" }; }
    ctx.status = response.status;
    ctx.body = body;
  } catch (err) {
    console.error(err);
    ctx.status = 502;
    ctx.body = { error: "服务异常" };
  }
});

app.use(cors());
app.use(bodyParser({ jsonLimit: "4mb" }));
app.use(async (ctx, next) => {
  try {
    await next();
  } catch (err) {
    const status = Number(err.status) || 500;
    ctx.status = status;
    if (status >= 500) console.error(err);
    ctx.body = { error: status >= 500 ? "服务异常" : (err.message || "服务异常") };
  }
});
app.use(router.routes());
app.use(router.allowedMethods());

const port = Number(process.env.PORT || 8780);
app.listen(port, "127.0.0.1", () => {
  console.log("Koa listening on http://127.0.0.1:" + port);
});
