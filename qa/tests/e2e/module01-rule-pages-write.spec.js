import { test, expect } from "@playwright/test";
import { installAuth } from "../../fixtures/auth.js";
import { env } from "../../fixtures/env.js";

/**
 * M01 规则页面写路径（条款库、机构管理）。
 *
 * 安全约束：
 *  - 必须 QA_M01_RULE_WRITE_TESTS=1；
 *  - 只操作 QA-M01- 前缀的临时条款/机构；
 *  - 每条用例 finally 清理；不修改业务条款/机构。
 */

const WRITE = process.env.QA_M01_RULE_WRITE_TESTS === "1";
const VERSION = "HK-SA-2026.1";
const Q = "?jurisdiction=HK&version=" + encodeURIComponent(VERSION);
const SUFFIX = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);

function api(pathname, { method = "GET", body } = {}) {
  return fetch(env.apiBase + pathname, {
    method,
    headers: { "content-type": "application/json", "x-rwa-user": "qa-m01" },
    body: body == null ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  }).then(async (response) => {
    const text = await response.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
    return { status: response.status, data };
  });
}

async function cleanupClause(id) {
  try { await api("/clauses/" + encodeURIComponent(id), { method: "DELETE" }); } catch { /* ignore */ }
}

async function cleanupOrg(id) {
  try { await api("/orgs/" + encodeURIComponent(id), { method: "DELETE" }); } catch { /* ignore */ }
}

test.describe("M01 规则页面 · 写路径", () => {
  test.skip(!WRITE, "需要 QA_M01_RULE_WRITE_TESTS=1");
  test.describe.configure({ timeout: 120_000 });

  test.beforeEach(async ({ page }) => {
    await installAuth(page);
  });

  test("TC-RP-W01 机构管理：新建 → 列表可见 → 删除", async ({ page }) => {
    const id = "QA-M01-ORG-" + SUFFIX;
    const name = "QA-M01 机构 " + SUFFIX;
    try {
      await page.goto("/orgs");
      await expect(page.locator(".dl-page-head h1")).toHaveText("机构管理", { timeout: 20_000 });
      await page.locator(".dl-cta").click();
      const drawer = page.locator(".drawer.open");
      await expect(drawer).toBeVisible();
      await expect(drawer.locator(".drawer-head h3")).toHaveText("新建机构");
      await drawer.locator("label.field", { hasText: "编号" }).locator("input").fill(id);
      await drawer.locator("label.field", { hasText: "名称" }).locator("input").fill(name);
      await drawer.locator("label.field", { hasText: "地区" }).locator("select").selectOption("HK");
      await drawer.locator(".drawer-foot button", { hasText: "保存" }).click();
      await expect(page.locator(".drawer.open")).toHaveCount(0, { timeout: 20_000 });

      const search = page.locator(".dl-search input");
      await search.fill(name);
      await expect(page.locator(".dl-table tbody tr")).toHaveCount(1, { timeout: 20_000 });
      await expect(page.locator(".dl-table tbody tr").first()).toContainText(name);

      await page.locator(".dl-table tbody tr.clickable").first().click();
      await expect(page.locator(".drawer.open")).toBeVisible();
      await page.locator(".drawer.open .drawer-foot button", { hasText: "删除" }).click();
      await page.locator(".modal-dialog.confirm .modal-foot button", { hasText: "删除" }).click();
      await expect(page.locator(".drawer.open")).toHaveCount(0, { timeout: 20_000 });
      await expect(page.locator(".dl-table tbody .dl-empty")).toBeVisible({ timeout: 20_000 });
    } finally {
      await cleanupOrg(id);
    }
  });

  test("TC-RP-W02 条款库：新建必须绑定当前草稿版本（已知缺陷 DEF-20261206-0004）", async ({ page }) => {
    test.fail(true, "DEF-20261206-0004：条款新建未绑定当前草稿版本");
    const id = "QA-M01-CL-" + SUFFIX;
    const title = "QA-M01 条款 " + SUFFIX;
    try {
      await page.goto("/clauses" + Q);
      await expect(page.locator(".panel-head h3")).toHaveText("监管条款", { timeout: 20_000 });
      await page.getByRole("button", { name: "新建", exact: true }).click();
      const drawer = page.locator(".drawer.open");
      await expect(drawer).toBeVisible();

      const fill = async (label, value) => {
        await drawer.locator("label.field", { hasText: label }).locator("input,textarea").first().fill(value);
      };
      await fill("编号", id);
      await fill("条款编号", "QA-" + SUFFIX);
      await fill("标题", title);
      await fill("制度", "QA-M01 制度");
      await fill("制度版本", "1.0");
      await fill("原文", "QA-M01 条款原文");
      await drawer.locator(".drawer-foot button", { hasText: "保存" }).click();

      await expect(page.locator(".drawer.open")).toHaveCount(0, { timeout: 20_000 });
    } finally {
      await cleanupClause(id);
    }
  });

  test("TC-RP-W03 条款库：接口显式指定草稿版本可创建，页面可见", async ({ page }) => {
    const id = "QA-M01-API-CL-" + SUFFIX;
    const clause = "QA-API-" + SUFFIX;
    const title = "QA-M01 API 条款 " + SUFFIX;
    const body = {
      id,
      jurisdiction: "HK",
      ruleVersion: VERSION,
      doc: "QA-M01 制度",
      docVersion: "1.0",
      clause,
      title,
      text: "QA-M01 API 条款原文",
      scope: "",
      effectiveFrom: "2026-01-01",
      source: "QA",
      actor: "qa-m01",
    };
    try {
      const created = await api("/clauses", { method: "POST", body });
      expect(created.status).toBe(200);

      await page.goto("/clauses" + Q);
      await page.locator(".pg-search").fill(title);
      await expect(page.locator(".tbl tbody .pg-code")).toHaveText(clause, { timeout: 20_000 });
      await expect(page.locator(".tbl tbody tr.clickable")).toHaveCount(1);
    } finally {
      await cleanupClause(id);
    }
  });

  test("TC-RP-W04 条款库：必填校验不写库", async ({ page }) => {
    await page.goto("/clauses" + Q);
    await expect(page.locator(".panel-head h3")).toHaveText("监管条款", { timeout: 20_000 });
    await page.getByRole("button", { name: "新建", exact: true }).click();
    const drawer = page.locator(".drawer.open");
    await expect(drawer).toBeVisible();
    await drawer.locator(".drawer-foot button", { hasText: "保存" }).click();
    await expect(drawer.locator(".notice.danger")).toContainText(/不能为空/, { timeout: 10_000 });
    await expect(page.locator(".drawer.open")).toBeVisible();
    await page.locator(".drawer.open .drawer-foot button", { hasText: "取消" }).click();
    await expect(page.locator(".drawer.open")).toHaveCount(0);
  });

  test("TC-RP-W05 机构管理：同地区同名机构被拒绝", async ({ page }) => {
    const id = "QA-M01-DUP-" + SUFFIX;
    try {
      await page.goto("/orgs");
      await expect(page.locator(".dl-page-head h1")).toHaveText("机构管理", { timeout: 20_000 });
      await page.locator(".dl-cta").click();
      const drawer = page.locator(".drawer.open");
      await expect(drawer).toBeVisible();
      await drawer.locator("label.field", { hasText: "编号" }).locator("input").fill(id);
      await drawer.locator("label.field", { hasText: "名称" }).locator("input").fill("香港分行");
      await drawer.locator("label.field", { hasText: "地区" }).locator("select").selectOption("HK");
      await drawer.locator(".drawer-foot button", { hasText: "保存" }).click();
      await expect(drawer.locator(".notice.danger")).toContainText("这个地区已经有同名机构", { timeout: 10_000 });
      await expect(page.locator(".drawer.open")).toBeVisible();
      await page.locator(".drawer.open .drawer-foot button", { hasText: "取消" }).click();
    } finally {
      await cleanupOrg(id);
    }
  });
});
