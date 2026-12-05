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

/** 只读用例：栈没起来记 BLOCKED；起来了但身份不对直接 FAIL。 */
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
});

test("Flask health 返回 200", async (t) => {
  if (!(await requireStack(t))) return;
  const result = await json(env.agentBase + "/health");
  assert.equal(result.status, 200);
  assert.equal(result.data.status, "ok");
});

test("bootstrap 返回版本、司法辖区和客户结构", async (t) => {
  if (!(await requireStack(t))) return;
  const result = await json(env.apiBase + "/bootstrap");
  assert.equal(result.status, 200);
  assert.ok(Array.isArray(result.data.versions));
  assert.ok(Array.isArray(result.data.jurisdictions));
  assert.ok(Array.isArray(result.data.customers));
  assert.ok(result.data.versions.some((item) => item.version === env.version));
});

test("产品标准接口返回指定版本的产品结构", async (t) => {
  if (!(await requireStack(t))) return;
  const result = await json(env.apiBase + "/product-standard/products?version=" + encodeURIComponent(env.version));
  assert.equal(result.status, 200);

  // configProducts() 返回的是数组（server/src/productStandard.js:153-155）。
  // 旧断言用 `typeof === "object"` 兜底，null/{} 都能过，等于没验。
  assert.ok(Array.isArray(result.data), "响应必须是数组，实际 " + typeof result.data);
  assert.ok(result.data.length > 0, "版本 " + env.version + " 应至少有一个产品，实际为空");

  const sample = result.data[0];
  assert.ok(sample && sample.code, "产品缺少 code");
  assert.ok(sample.label, "产品缺少 label");
  assert.ok(sample.ruleVersion, "产品缺少 ruleVersion");
  assert.ok(Array.isArray(sample.fields), "产品缺少 fields 数组");
  assert.ok(Array.isArray(sample.standardFieldGroups), "产品缺少 standardFieldGroups 数组");
  assert.ok(Array.isArray(sample.candidateExposureClasses), "产品缺少 candidateExposureClasses 数组");

  // version 过滤语义：返回的每条都必须是目标版本。
  const wrong = result.data.filter((item) => item.ruleVersion !== env.version);
  assert.equal(wrong.length, 0, "返回了非目标版本的产品：" + wrong.slice(0, 3).map((x) => x.ruleVersion).join(","));
});
