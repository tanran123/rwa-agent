import { test, expect } from "@playwright/test";
import { installAuth } from "../../fixtures/auth.js";
import { env } from "../../fixtures/env.js";

/**
 * M01 规则页面 · 数据一致性（只读）
 *
 * 验证页面渲染的数据条数/关键字段与接口一致，而不是只验证“页面能打开”。
 */

const VERSION = "HK-SA-2026.1";
const Q = "?jurisdiction=HK&version=" + encodeURIComponent(VERSION);

async function api(pathname) {
  const response = await fetch(env.apiBase + pathname, { signal: AbortSignal.timeout(20_000) });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  return { status: response.status, data };
}

test.describe("M01 规则页面 · 数据一致性", () => {
  test.beforeEach(async ({ page }) => {
    await installAuth(page);
  });

  test("TC-RP-D01 条款库行数与接口一致", async ({ page }) => {
    const result = await api("/clauses?jurisdiction=HK&version=" + encodeURIComponent(VERSION));
    expect(result.status).toBe(200);
    expect(Array.isArray(result.data)).toBe(true);
    await page.goto("/clauses" + Q);
    await expect(page.locator(".notice.danger")).toHaveCount(0);
    await expect(page.locator(".tbl tbody .pg-code")).toHaveCount(result.data.length, { timeout: 20_000 });
    for (const item of result.data) {
      await expect(page.locator(".tbl tbody tr", { hasText: item.clause })).toHaveCount(1);
    }
  });

  test("TC-RP-D02 机构库行数与接口一致", async ({ page }) => {
    const result = await api("/orgs");
    expect(result.status).toBe(200);
    await page.goto("/orgs");
    await expect(page.locator(".notice.danger")).toHaveCount(0);
    await page.locator(".dl-seg button", { hasText: "全部地区" }).first().click();
    await expect(page.locator(".dl-table tbody tr")).toHaveCount(result.data.length, { timeout: 20_000 });
    for (const item of result.data) {
      await expect(page.locator(".dl-table tbody tr", { hasText: item.name })).toHaveCount(1);
    }
  });

  test("TC-RP-D03 风险权重三表行数与首行字段一致", async ({ page }) => {
    const result = await api("/weights");
    expect(result.status).toBe(200);
    await page.goto("/weights" + Q);
    await expect(page.locator(".notice.danger")).toHaveCount(0);
    const panelOf = (name) => page.locator(".panel").filter({ has: page.getByRole("heading", { name }) }).first();
    await expect(panelOf("权重规则").locator("tbody tr")).toHaveCount(result.data.rules.length);
    await expect(panelOf("第一档银行评级").locator("tbody tr")).toHaveCount(result.data.grades.length);
    await expect(panelOf("澳门评级档").locator("tbody tr")).toHaveCount(result.data.mo.length);

    const first = result.data.rules[0];
    const rowText = await panelOf("权重规则").locator("tbody tr").first().innerText();
    for (const value of [first.cls, first.cond, first.rw, first.basis].filter(Boolean)) {
      expect(rowText).toContain(String(value));
    }
  });

  test("TC-RP-D04 产品线路页签与当前版本产品一致", async ({ page }) => {
    const result = await api("/products?version=" + encodeURIComponent(VERSION));
    expect(result.status).toBe(200);
    const products = (result.data || []).filter((item) => item.ruleVersion === VERSION);
    expect(products.length).toBeGreaterThan(0);
    await page.goto("/exposure" + Q);
    await expect(page.locator(".notice.danger")).toHaveCount(0);
    for (const product of products) {
      await expect(page.getByRole("button", { name: product.label, exact: true }).first()).toBeVisible({ timeout: 20_000 });
    }
    await page.getByRole("button", { name: products[0].label, exact: true }).first().click();
    await expect(page.getByRole("heading", { name: "专属规则" })).toBeVisible({ timeout: 20_000 });
  });

  test("TC-RP-D05 缓释工具行数与接口一致", async ({ page }) => {
    const result = await api("/crm");
    expect(result.status).toBe(200);
    await page.goto("/crm" + Q);
    await expect(page.locator(".notice.danger")).toHaveCount(0);
    await expect(page.locator(".tbl tbody tr")).toHaveCount(result.data.length, { timeout: 20_000 });
    const headers = await page.locator(".tbl thead th").allInnerTexts();
    expect(headers.map((item) => item.trim())).toEqual(expect.arrayContaining(["类型", "合格工具", "覆盖部分", "不计入"]));
  });

  test("TC-RP-D06 决策树页签与分类文档列表一致", async ({ page }) => {
    const result = await api("/exposure-classes?version=" + encodeURIComponent(VERSION));
    expect(result.status).toBe(200);
    await page.goto("/tree" + Q);
    await expect(page.locator(".notice.danger")).toHaveCount(0);
    await expect(page.locator(".section-tabs")).toBeVisible({ timeout: 30_000 });
    for (const item of result.data || []) {
      await expect(page.getByRole("button", { name: item.label, exact: true }).first()).toBeVisible({ timeout: 20_000 });
    }
    await expect(page.getByRole("button", { name: /添加/ }).first()).toBeVisible();
  });

  test("TC-RP-D07 规则助手播放脚本且不产生写请求", async ({ page }) => {
    const result = await api("/assistant");
    expect(result.status).toBe(200);
    expect(Array.isArray(result.data)).toBe(true);
    const writes = [];
    page.on("request", (request) => {
      if (["POST", "PUT", "DELETE", "PATCH"].includes(request.method()) && request.url().includes("/api/")) {
        writes.push(request.method() + " " + request.url());
      }
    });
    await page.goto("/assistant" + Q);
    await expect(page.locator(".notice.danger")).toHaveCount(0);
    await expect(page.locator(".chat")).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: /播放模拟对话/ }).click();
    await expect(page.locator(".chat .msg").first()).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(1200);
    expect(writes, "播放脚本不应产生写请求：" + writes.join(" ; ")).toEqual([]);
  });
});
