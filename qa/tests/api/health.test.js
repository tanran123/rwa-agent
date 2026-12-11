import test from "node:test";
import assert from "node:assert/strict";
import { env } from "../../fixtures/env.js";
import { gate } from "../../fixtures/guard.js";

async function json(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: response.status, data };
}

async function requireStack(t, options = {}) {
  const result = await gate(options);
  if (!result.ok) {
    t.skip(result.skip);
    return false;
  }
  return true;
}

test("Koa health 返回 200", async (t) => {
  if (!(await requireStack(t))) return;
  const result = await json(env.apiBase + "/health");
  assert.equal(result.status, 200);
  assert.equal(result.data.ok, true);
  assert.equal(result.data.service, "app-api");
});

test("Flask health 返回 200", async (t) => {
  if (!(await requireStack(t))) return;
  const result = await json(env.agentBase + "/health");
  assert.equal(result.status, 200);
  assert.equal(result.data.status, "ok");
});

test("bootstrap 返回辖区和版本结构", async (t) => {
  if (!(await requireStack(t))) return;
  const result = await json(env.apiBase + "/bootstrap");
  assert.equal(result.status, 200);
  assert.ok(Array.isArray(result.data.versions));
  assert.ok(Array.isArray(result.data.jurisdictions));
  assert.ok(Array.isArray(result.data.customers));
  assert.ok(Array.isArray(result.data.orgs));
  assert.ok(result.data.versions.some((item) => item.version === env.version));
  assert.ok(result.data.jurisdictions.some((item) => item.code === env.jurisdiction));
});

test("示例记录接口返回种子行", async (t) => {
  if (!(await requireStack(t))) return;
  const result = await json(env.apiBase + "/items");
  assert.equal(result.status, 200);
  assert.ok(Array.isArray(result.data));
  assert.ok(result.data.some((item) => item.id === "item-1"));
});

test("任务接口返回数组", async (t) => {
  if (!(await requireStack(t))) return;
  const result = await json(env.apiBase + "/tasks");
  assert.equal(result.status, 200);
  assert.ok(Array.isArray(result.data));
});
