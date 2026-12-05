import { test, expect } from "@playwright/test";
import { installAuth } from "../../fixtures/auth.js";
import { env } from "../../fixtures/env.js";

/**
 * 银行 Bank Return 监管规则配置管理（/versions）只读用例。
 *
 * 页面事实（来自当前源码与 QA 库）：
 *  - 标题：银行 Bank Return 监管规则配置管理；
 *  - 8 个版本：CN 2 / HK 3 / MO 3；已发布 3 / 草稿 3 / 总计 8；
 *  - 地区筛选按钮、搜索框、版本表格、新建版本抽屉、行内“维护”入口。
 *
 * 本用例只读：不新建、不保存、不发布、不删除。
 */

const PAGE = "/versions";
const TITLE = "银行 Bank Return 监管规则配置管理";
const TOTAL = 8;
const BY_REGION = [
  { code: "CN", label: "内地", count: 2 },
  { code: "HK", label: "香港", count: 3 },
  { code: "MO", label: "澳门", count: 3 }
];

async function gotoPage(page) {
  await page.goto(PAGE);
  await expect(page.locator(".dl-page-head h1")).toHaveText(TITLE, { timeout: 20_000 });
  await expect(page.locator(".notice.danger")).toHaveCount(0);
  await expect(page.locator(".dl-table tbody tr")).toHaveCount(TOTAL, { timeout: 20_000 });
}

test.describe("M01 /versions 银行 Bank Return 监管规则配置管理 · 只读", () => {
  test.beforeEach(async ({ page }) => {
    await installAuth(page);
  });

  test("TC-V01 标题、汇总与版本表格", async ({ page }) => {
    await gotoPage(page);

    await expect(page.locator(".dl-summary")).toContainText("已发布 3 · 草稿 3 · 总计 8 版");
    await expect(page.locator(".dl-table thead")).toContainText("版本编号");

    const codes = await page.locator(".dl-table tbody .dl-code").allInnerTexts();
    expect(codes.length).toBe(TOTAL);
    expect(codes.map((item) => item.trim())).toContain(env.version);

    const statuses = (await page.locator(".dl-table tbody .dl-status").allInnerTexts())
      .map((item) => item.trim())
      .filter(Boolean);
    expect(statuses.length).toBe(TOTAL);
    for (const status of statuses) {
      expect(["草稿", "已发布", "已被取代", "已停用"]).toContain(status);
    }

    await expect(page.locator(".dl-table tbody .dl-name").first()).not.toBeEmpty();
    await expect(page.locator(".dl-table tbody .dl-meta").first()).toContainText("修订");
  });

  test("TC-V02 地区筛选：全部 / 内地 / 香港 / 澳门", async ({ page }) => {
    await gotoPage(page);
    const seg = page.locator(".dl-seg button");

    await expect(seg.first()).toContainText("全部地区");
    for (const item of BY_REGION) {
      const button = seg.filter({ hasText: item.label }).first();
      await expect(button).toContainText(String(item.count));
      await button.click();
      await expect(page.locator(".dl-table tbody tr")).toHaveCount(item.count, { timeout: 20_000 });
      const regions = await page.locator(".dl-table tbody tr td:first-child").allInnerTexts();
      expect(regions.map((text) => text.trim())).toEqual(Array(item.count).fill(item.label));
      await expect(page.locator(".dl-summary")).toContainText("总计 " + item.count + " 版");
    }

    await seg.first().click();
    await expect(page.locator(".dl-table tbody tr")).toHaveCount(TOTAL, { timeout: 20_000 });
  });

  test("TC-V03 搜索版本编号与清除", async ({ page }) => {
    await gotoPage(page);
    const search = page.locator(".dl-search input");

    await search.fill("HK-SA-2026.1");
    await expect(page.locator(".dl-table tbody tr")).toHaveCount(1, { timeout: 20_000 });
    await expect(page.locator(".dl-table tbody .dl-code")).toHaveText("HK-SA-2026.1");

    await search.fill("不存在的版本");
    await expect(page.locator(".dl-table tbody tr")).toHaveCount(1);
    await expect(page.locator(".dl-table tbody .dl-empty")).toContainText("没有符合筛选条件的版本");
    await expect(page.locator(".dl-table tbody .dl-empty button")).toContainText("清除筛选");

    await page.locator(".dl-table tbody .dl-empty button").click();
    await expect(search).toHaveValue("");
    await expect(page.locator(".dl-table tbody tr")).toHaveCount(TOTAL, { timeout: 20_000 });
  });

  test("TC-V04 新建版本入口进入新建工作台，取消后回到列表且不产生写入", async ({ page }) => {
    await gotoPage(page);

    await page.locator(".dl-cta").click();
    await expect(page).toHaveURL(/\/versions\/new\/workbench/, { timeout: 20_000 });
    await expect(page.locator("h1")).toContainText("监管规则维护工作台");
    await expect(page.getByRole("heading", { name: "新建监管规则版本" })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByLabel("地区")).toBeVisible();
    await expect(page.getByLabel("规则名称")).toBeVisible();

    await page.getByRole("button", { name: "取消" }).click();
    await expect(page).toHaveURL(/\/versions$/, { timeout: 20_000 });
    await expect(page.locator(".dl-page-head h1")).toHaveText(TITLE, { timeout: 20_000 });
    await expect(page.locator(".dl-table tbody tr")).toHaveCount(TOTAL, { timeout: 20_000 });
    await expect(page.locator(".notice.danger")).toHaveCount(0);
  });

  test("TC-V05 行内“维护”进入版本工作台", async ({ page }) => {
    await gotoPage(page);

    const firstRow = page.locator(".dl-table tbody tr").first();
    const versionId = await firstRow.locator(".dl-meta").innerText();
    const id = versionId.split("·")[0].trim();
    await firstRow.locator(".dl-ops button", { hasText: "维护" }).click();

    await expect(page).toHaveURL(new RegExp("/versions/" + id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "/workbench"));
    await expect(page.locator("main")).toBeVisible();
  });
});
