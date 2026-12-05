import { test, expect } from "@playwright/test";

test.describe("登录和权限入口", () => {
  test("未登录访问业务页会跳转登录页", async ({ page }) => {
    await page.goto("/product-workbench/LOAN/fields?entry=0&jurisdiction=HK&version=HK-SA-2026.1");
    await expect(page).toHaveURL(/\/login/);
    await expect(page.locator("#loginUser")).toBeVisible();
    await expect(page.locator("#loginPass")).toBeVisible();
    await expect(page.locator(".lg-submit")).toBeVisible();
  });

  test("登录页必填校验", async ({ page }) => {
    await page.goto("/login");
    await page.locator(".lg-submit").click();
    await expect(page.locator(".lg-error")).toHaveText("请输入用户名和密码");
  });

  test.describe("真实登录", () => {
    test.skip(process.env.QA_LOGIN_TESTS !== "1", "设置 QA_LOGIN_TESTS=1 后在测试库执行登录日志测试");
    test("演示账号登录并进入工作台", async ({ page }) => {
      await page.goto("/login");
      await page.locator("#loginUser").fill(process.env.QA_USERNAME || "admin");
      await page.locator("#loginPass").fill(process.env.QA_PASSWORD || "admin123");
      await page.locator(".lg-submit").click();
      await expect(page).not.toHaveURL(/\/login/);
    });
  });
});
