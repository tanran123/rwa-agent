import { test, expect } from "@playwright/test";
import { installAuth } from "../../fixtures/auth.js";
import { env } from "../../fixtures/env.js";
import { connectQa, readDoc } from "../../fixtures/qaDb.js";

/**
 * M01 规则页面 · 数据源深度一致性（只读）
 *
 * 验证页面数据与库内规则文档/参数表/分类文档一致，而不只是条数一致。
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

function findDocNode(doc, id) {
  const stack = [...(doc.rules || [])];
  while (stack.length) {
    const node = stack.shift();
    if (!node || typeof node !== "object") continue;
    if (node.id === id) return node;
    if (Array.isArray(node.children)) stack.push(...node.children);
  }
  return null;
}

test.describe("M01 规则页面 · 数据源深度一致性", () => {
  test.beforeEach(async ({ page }) => {
    await installAuth(page);
  });

  test("P1-DATA-01 敞口分类页面与分类文档一致", async ({ page }) => {
    const conn = await connectQa();
    let doc;
    try {
      doc = await readDoc(conn, "exposure_classification", "STC_EXPOSURE_CLASSIFICATION");
    } finally {
      await conn.end();
    }
    expect(doc).not.toBeNull();
    const node = findDocNode(doc.body, "CLS005");
    expect(node).not.toBeNull();

    await page.goto("/exposure-config" + Q);
    await expect(page.locator(".notice.danger")).toHaveCount(0);
    await expect(page.locator(".xp-tabs")).toBeVisible({ timeout: 20_000 });
    await expect(page.locator(".xp-lane")).toHaveCount(9);
    await expect(page.locator(".xp-nchip")).toHaveCount(110);
    await expect(page.locator(".xp-mx tbody tr")).toHaveCount(26);

    // 兜底与文档一致
    const otherwise = doc.body.otherwise || {};
    expect(otherwise.exposure_class).toBeTruthy();
    await expect(page.locator("main")).toContainText("兜底");
    await expect(page.locator("main")).toContainText("未命中以上全部条件");

    // 抽样节点：页面能定位，抽屉能显示文档里的名称/备注
    const chip = page.locator(".xp-nchip").filter({ has: page.locator("span.id", { hasText: /^CLS005$/ }) }).first();
    await expect(chip).toBeVisible();
    await chip.click();
    const drawer = page.locator(".drawer");
    await expect(drawer).toBeVisible({ timeout: 10_000 });
    if (node.label) await expect(drawer).toContainText(String(node.label));
    if (node.note) await expect(drawer).toContainText(String(node.note).slice(0, 20));
  });

  test("P1-DATA-02 参数表抽屉内容与库表一致", async ({ page }) => {
    const conn = await connectQa();
    let table;
    try {
      const [rows] = await conn.query(
        "SELECT table_id, columns_json, rows_json FROM rule_parameter_table WHERE table_id='T_STC_RW_CONSTANTS' LIMIT 1"
      );
      table = rows[0];
    } finally {
      await conn.end();
    }
    expect(table).toBeTruthy();
    const first = Array.isArray(table.rows_json) ? table.rows_json[0] : null;
    expect(first).toBeTruthy();

    await page.goto("/exposure-config" + Q);
    await expect(page.locator(".xp-tabs")).toBeVisible({ timeout: 20_000 });
    const chip = page.locator(".xp-nchip").filter({ has: page.locator("span.id", { hasText: /^CLS030$/ }) }).first();
    await chip.click();
    const drawer = page.locator(".drawer");
    await expect(drawer).toBeVisible({ timeout: 10_000 });
    await drawer.locator(".xp-chip", { hasText: "T_STC_RW_CONSTANTS" }).first().click();
    const tableDrawer = page.locator(".drawer.open").last();
    await expect(tableDrawer.locator(".drawer-head h3")).toContainText("T_STC_RW_CONSTANTS", { timeout: 15_000 });
    const rows = tableDrawer.locator("table tbody tr");
    await expect(rows.first()).toBeVisible({ timeout: 15_000 });
    for (const value of first.slice(0, 2)) {
      expect(await rows.first().innerText()).toContain(String(value));
    }
  });

  test("P1-DATA-03 决策树页签与分类文档一致", async ({ page }) => {
    const result = await api("/exposure-classes?version=" + encodeURIComponent(VERSION));
    expect(result.status).toBe(200);
    expect(Array.isArray(result.data)).toBe(true);
    expect(result.data.length).toBeGreaterThan(0);

    await page.goto("/tree" + Q);
    await expect(page.locator(".notice.danger")).toHaveCount(0);
    await expect(page.locator(".section-tabs")).toBeVisible({ timeout: 30_000 });
    for (const item of result.data) {
      await expect(page.getByRole("button", { name: item.label, exact: true }).first()).toBeVisible({ timeout: 20_000 });
    }
    await expect(page.locator("main")).toContainText("兜底");
    await expect(page.locator(".dt-canvas, .dt-stage, .mermaid").first()).toBeVisible({ timeout: 30_000 });
  });
});
