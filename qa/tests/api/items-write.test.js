import test from "node:test";
import assert from "node:assert/strict";
import { env } from "../../fixtures/env.js";
import { gate } from "../../fixtures/guard.js";

async function json(url, options = {}) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(10_000),
    headers: { "content-type": "application/json", ...(options.headers || {}) },
    ...options
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: response.status, data };
}

test("PUT /items/:id 改名称并写回", async (t) => {
  if (process.env.QA_DB_TESTS !== "1") {
    t.skip("设置 QA_DB_TESTS=1 后在 app_qa 执行写路径");
    return;
  }
  const ready = await gate({ requireWriteSafe: true });
  if (!ready.ok) {
    t.skip(ready.skip);
    return;
  }
  const note = "qa-" + Date.now();
  const saved = await json(env.apiBase + "/items/item-1", {
    method: "PUT",
    body: JSON.stringify({ name: "示例记录", note })
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.id, "item-1");
  assert.equal(saved.data.note, note);
  const listed = await json(env.apiBase + "/items");
  const row = listed.data.find((item) => item.id === "item-1");
  assert.equal(row.note, note);
});
