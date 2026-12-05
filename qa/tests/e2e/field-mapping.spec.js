import { test, expect } from "@playwright/test";
import { installAuth } from "../../fixtures/auth.js";
import { env, productWorkbenchUrl } from "../../fixtures/env.js";

test.describe("标准字段与映射统一工作台", () => {
  test.beforeEach(async ({ page }) => {
    await installAuth(page);
  });

  test("映射工作台和右侧助手/字段库面板可直接使用", async ({ page }) => {
    await page.goto(productWorkbenchUrl());
    await expect(page.locator(".fm-shell")).toBeVisible();
    await expect(page.locator(".fm-topbar")).toBeVisible();
    await expect(page.locator(".fm-toolbar")).toContainText("完成度");
    await expect(page.locator(".fm-workspace-title")).toContainText("LOAN");
    await expect(page.locator(".fm-back")).toBeVisible();
    await expect(page.locator(".map-scope-tabs")).toContainText("全部暴露");
    await expect(page.locator(".fm-map-panel .fm-row select.fm-strategy").first()).toBeVisible();

    await page.getByRole("button", { name: /产品字段库/ }).first().click();
    await expect(page.locator(".fm-library-tabs")).toBeVisible();
    await expect(page.locator(".fm-companion .fm-search")).toBeVisible();
    await expect(page.locator(".fm-library-tabs")).toContainText("未引用");

    await page.getByRole("button", { name: /智能助手/ }).first().click();
    await expect(page.locator(".fm-assistant")).toBeVisible();
    await expect(page.locator(".fm-assistant")).toContainText("实时检查与建议");
    await expect(page.locator(".fm-chat-input textarea")).toBeVisible();
  });

  test("字段映射页仍支持列表/画布切换", async ({ page }) => {
    await page.goto(productWorkbenchUrl());
    await expect(page.locator(".fm-shell")).toBeVisible();
    await expect(page.locator(".fm-map-panel, .fm-canvas").first()).toBeVisible();
    const canvasButton = page.getByRole("button", { name: "关系画布" });
    await canvasButton.click();
    await expect(page.locator(".fm-canvas")).toBeVisible();
  });
});
