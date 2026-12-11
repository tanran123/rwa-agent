import { test, expect } from "@playwright/test";
import { installAuth } from "../../fixtures/auth.js";
import { env } from "../../fixtures/env.js";

const pages = [
  { path: "/", title: "框架总览", anchor: "这是框架预览" },
  { path: "/sample", title: "示例记录", anchor: "item-1" },
  { path: "/tasks", title: "任务工作台", anchor: "任务" },
  { path: "/system/users", title: "用户管理", anchor: "admin" }
];

test.describe("框架页面只读导航", () => {
  test.beforeEach(async ({ page }) => {
    await installAuth(page);
  });

  for (const item of pages) {
    test(item.path + " 加载并渲染数据", async ({ page }) => {
      await page.goto(item.path);
      await expect(page).not.toHaveURL(/\/login/);
      await expect(page.locator("main")).toBeVisible();
      await expect(page.locator(".notice.danger")).toHaveCount(0);
      await expect(page.locator("body")).toContainText(item.title);
      if (item.anchor) {
        await expect(page.locator("main")).toContainText(item.anchor);
      }
      if (item.path === "/") {
        await expect(page.locator("main")).toContainText(env.jurisdiction === "DEMO" ? "框架" : env.jurisdiction);
      }
    });
  }
});
