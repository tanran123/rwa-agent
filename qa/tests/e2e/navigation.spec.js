import { test, expect } from "@playwright/test";
import { installAuth } from "../../fixtures/auth.js";
import { env } from "../../fixtures/env.js";

/**
 * 页面可达性 + 数据渲染。
 *
 * 两条硬断言（对应 P1-04.4）：
 *  1. `.notice.danger` 必须为 0 —— AsyncView 的失败态只加一个红色横幅，
 *     页头与侧栏仍在，旧用例因此会在接口 500 时照样通过；
 *  2. 有稳定数据锚点的页面必须真的渲染出该锚点，而不是只匹配侧栏菜单文案。
 *
 * anchor 为 null 的页面只做冒烟，测试名里会显式标注"未验证数据"，
 * 不允许被当成"数据已验证"。
 */
const pages = [
  { path: "/versions", title: "监管规则配置管理", anchor: env.version },
  { path: "/product-config", title: "产品标准字段配置", anchor: env.family },
  { path: "/exposure-config", title: "敞口划分", anchor: null },
  { path: "/tasks", title: "任务工作台", anchor: null },
  { path: "/liquidity-config", title: "流动性产品管理", anchor: null }
];

test.describe("主要业务页面只读导航", () => {
  test.beforeEach(async ({ page }) => {
    await installAuth(page);
  });

  for (const item of pages) {
    const label = item.anchor
      ? item.path + " 加载并渲染业务数据"
      : item.path + " 可加载（仅冒烟，未验证数据）";

    test(label, async ({ page }) => {
      await page.goto(item.path);
      await expect(page).not.toHaveURL(/\/login/);
      await expect(page.locator("main")).toBeVisible();

      // 关键：加载失败必须让用例失败，而不是被页头/侧栏掩盖。
      await expect(page.locator(".notice.danger")).toHaveCount(0);

      await expect(page.locator("body")).toContainText(item.title);

      if (item.anchor) {
        await expect(page.locator("main")).toContainText(item.anchor);
      }
    });
  }
});
