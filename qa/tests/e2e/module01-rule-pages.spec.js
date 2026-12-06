import { test, expect } from "@playwright/test";
import { installAuth } from "../../fixtures/auth.js";

/**
 * M01 监管规则配置 · 规则页面只读覆盖
 *
 * 覆盖 /versions 与 /exposure-config 之外的规则页面：
 *  /clauses 条款库、/orgs 机构、/weights 风险权重、/generic 通用分类、
 *  /exposure 产品线路、/crm 缓释、/tree 决策树、/assistant 规则助手。
 *
 * 全部只读：不新建、不保存、不删除。
 */

const VERSION = "HK-SA-2026.1";
const Q = "?jurisdiction=HK&version=" + encodeURIComponent(VERSION);

test.describe("M01 监管规则配置 · 规则页面只读", () => {
  test.beforeEach(async ({ page }) => {
    await installAuth(page);
  });

  test("TC-RP-01 监管条款库：列表、搜索、详情", async ({ page }) => {
    await page.goto("/clauses" + Q);
    await expect(page.locator(".panel-head h3")).toHaveText("监管条款", { timeout: 20_000 });
    await expect(page.locator(".panel-head .sub")).toHaveText("1 条");
    await expect(page.locator(".notice.danger")).toHaveCount(0);

    const headers = await page.locator(".tbl thead th").allInnerTexts();
    expect(headers.map((item) => item.trim())).toEqual(
      expect.arrayContaining(["条款", "标题", "制度版本", "地区", "被引用", "结构化引用"])
    );
    await expect(page.locator(".tbl tbody .pg-code")).toHaveCount(1);

    const search = page.locator(".pg-search");
    await search.fill("不存在的条款");
    await expect(page.locator(".tbl tbody .pg-code")).toHaveCount(0, { timeout: 20_000 });
    await expect(page.locator(".tbl tbody .pg-empty")).toBeVisible();
    await search.fill("");
    await expect(page.locator(".tbl tbody .pg-code")).toHaveCount(1, { timeout: 20_000 });

    await page.locator(".tbl tbody tr.clickable").first().click();
    await expect(page.locator(".drawer.open")).toBeVisible();
    await expect(page.locator(".drawer-head h3")).not.toBeEmpty();
    await page.locator(".drawer.open .modal-close").click();
    await expect(page.locator(".drawer.open")).toHaveCount(0);
  });

  test("TC-RP-02 机构管理：列表、地区筛选、搜索、新建入口", async ({ page }) => {
    await page.goto("/orgs");
    await expect(page.locator(".dl-page-head h1")).toHaveText("机构管理", { timeout: 20_000 });
    await expect(page.locator(".notice.danger")).toHaveCount(0);
    // 默认按当前会话地区（香港）筛选
    await expect(page.locator(".dl-summary")).toContainText("共 1 个机构");
    await expect(page.locator(".dl-table tbody tr")).toHaveCount(1);
    await page.locator(".dl-seg button", { hasText: "全部地区" }).first().click();
    await expect(page.locator(".dl-summary")).toContainText("共 3 个机构", { timeout: 20_000 });
    await expect(page.locator(".dl-table tbody tr")).toHaveCount(3);
    await page.locator(".dl-seg button", { hasText: "香港" }).first().click();
    await expect(page.locator(".dl-table tbody tr")).toHaveCount(1, { timeout: 20_000 });
    await page.locator(".dl-seg button", { hasText: "全部地区" }).first().click();
    await expect(page.locator(".dl-table tbody tr")).toHaveCount(3, { timeout: 20_000 });

    const search = page.locator(".dl-search input");
    await search.fill("不存在的机构");
    await expect(page.locator(".dl-table tbody .dl-empty")).toContainText("没有匹配", { timeout: 20_000 });
    await page.locator(".dl-table tbody .dl-empty button").click();
    await expect(page.locator(".dl-table tbody tr")).toHaveCount(3, { timeout: 20_000 });

    await page.locator(".dl-cta").click();
    await expect(page.locator(".drawer.open")).toBeVisible();
    await expect(page.locator(".drawer-head h3")).toHaveText("新建机构");
    await page.locator(".drawer.open .drawer-foot button", { hasText: "取消" }).click();
    await expect(page.locator(".drawer.open")).toHaveCount(0);
  });

  test("TC-RP-03 风险权重：三张权重表与数据", async ({ page }) => {
    await page.goto("/weights" + Q);
    await expect(page.locator(".notice.danger")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "权重规则" })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("heading", { name: "第一档银行评级" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "澳门评级档" })).toBeVisible();

    const panelOf = (name) => page.locator(".panel").filter({ has: page.getByRole("heading", { name }) }).first();
    await expect(panelOf("权重规则").locator("tbody tr")).toHaveCount(54);
    await expect(panelOf("第一档银行评级").locator("tbody tr")).toHaveCount(3);
    await expect(panelOf("澳门评级档").locator("tbody tr")).toHaveCount(6);

    await expect(panelOf("权重规则").locator("tbody tr").first()).toContainText("专业贷款");
    await expect(panelOf("第一档银行评级").locator("tbody tr").first()).toContainText("一般债权");
  });

  test("TC-RP-04 通用暴露分类：瀑布图与节点", async ({ page }) => {
    await page.goto("/generic" + Q);
    await expect(page.locator(".notice.danger")).toHaveCount(0);
    await expect(page.locator(".waterfall-svg")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(".exp-toolbar")).toBeVisible();
    expect(await page.locator(".exp-node").count()).toBeGreaterThan(0);
  });

  test("TC-RP-05 产品线路：产品页签与专属规则", async ({ page }) => {
    await page.goto("/exposure" + Q);
    await expect(page.locator(".notice.danger")).toHaveCount(0);

    // 顶部还有“分类规则/产品线路/缓释”页面切换页签，必须点产品页签（如“债券投资”）
    await expect(page.getByRole("button", { name: "债券投资", exact: true })).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "债券投资", exact: true }).click();

    const panel = page.locator(".panel").filter({ has: page.getByRole("heading", { name: "专属规则" }) }).first();
    await expect(panel).toBeVisible({ timeout: 20_000 });
    const headers = await panel.locator("thead th").allInnerTexts();
    expect(headers.map((item) => item.trim())).toEqual(expect.arrayContaining(["顺序", "规则", "条件", "归入", "权重"]));

    const rows = panel.locator("tbody tr");
    const count = await rows.count();
    if (count === 0) await expect(panel.locator(".pg-empty")).toBeVisible();
    else expect(count).toBeGreaterThan(0);
  });

  test("TC-RP-06 信用风险缓释：工具表", async ({ page }) => {
    await page.goto("/crm" + Q);
    await expect(page.locator(".notice.danger")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "缓释工具" })).toBeVisible({ timeout: 20_000 });
    const headers = await page.locator(".tbl thead th").allInnerTexts();
    expect(headers.map((item) => item.trim())).toEqual(expect.arrayContaining(["类型", "合格工具", "覆盖部分", "不计入"]));
    await expect(page.locator(".tbl tbody tr")).toHaveCount(5);
  });

  test("TC-RP-07 暴露分类决策树：页签与图表", async ({ page }) => {
    await page.goto("/tree" + Q);
    await expect(page.locator(".notice.danger")).toHaveCount(0);
    await expect(page.locator(".section-tabs")).toBeVisible({ timeout: 30_000 });
    expect(await page.locator(".section-tab").count()).toBeGreaterThan(0);
    await expect(page.locator(".dt-canvas, .dt-stage, .mermaid").first()).toBeVisible({ timeout: 30_000 });
  });

  test("TC-RP-08 自然语言规则配置助手：脚本与输入", async ({ page }) => {
    await page.goto("/assistant" + Q);
    await expect(page.locator(".notice.danger")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "对话式规则配置" })).toBeVisible({ timeout: 20_000 });
    await expect(page.locator(".chat")).toBeVisible();
    await expect(page.locator(".chat-compose textarea")).toBeVisible();
    await expect(page.getByRole("button", { name: /播放模拟对话/ })).toBeVisible();
  });
});
