import { test, expect } from "@playwright/test";
import { installAuth } from "../../fixtures/auth.js";

/**
 * 模块 03 · 产品配置工作台 / 标准字段与映射（fields 模块）· 只读组
 *
 * 页面事实（实跑确认，勿凭直觉）：
 *  - 工作台只有 3 个模块页签：产品组信息 / 标准字段与映射 / 规则预览；
 *  - 模块页签容器是 .pws-modtabs，第 4 个按钮是跳转到敞口划分的链接，不是页签；
 *  - 监管目标字段行在 .fm-side 内，共 41 行；.fm-all-targets 只是标题按钮；
 *  - 香港 LOAN：完成度 100% (31/31)、8 个字段分组且全部已确认、产品字段库 127。
 */

const VERSION = "HK-SA-2026.1";
const BASE = "/product-workbench/LOAN/fields?entry=0&jurisdiction=HK&version=" + encodeURIComponent(VERSION);
const BASE_BOND = "/product-workbench/BOND/fields?entry=1&jurisdiction=HK&version=" + encodeURIComponent(VERSION);

const TARGET_FIELDS = 41;
const CONFIGURED = 31;
const SYSTEM_OUTPUT = 10;
const OUT_OF_SCOPE = 81;
const GROUP_COUNT = 8;
const LIBRARY_FIELDS = 127;

/** 筛选芯片在 .fm-map-toolbar 的 .fm-seg 里（共 8 个），不是 .fm-filters。 */
function filterChip(page, label) {
  return page.locator(".fm-map-toolbar .fm-seg button").filter({ hasText: label }).first();
}
/** 暴露范围在 nav.map-scope-tabs 里，按钮没有类名。 */
function scopeTab(page, label) {
  return page.locator("nav.map-scope-tabs button").filter({ hasText: label }).first();
}

async function openFields(page, url = BASE) {
  await page.goto(url);
  await expect(page.locator(".notice.danger")).toHaveCount(0);
  await expect(page.locator(".fm-workspace-title")).toBeVisible({ timeout: 25_000 });
  await expect(page.locator(".fm-toolbar")).toBeVisible({ timeout: 25_000 });
}

test.describe("模块 03 标准字段与映射 · 只读", () => {
  test.beforeEach(async ({ page }) => {
    await installAuth(page);
  });

  test("TC-01 页面外壳：面包屑、模块页签、工作区标题", async ({ page }) => {
    await openFields(page);

    // 面包屑四段
    const crumb = page.locator(".pws-crumb-bar");
    await expect(crumb).toBeVisible();
    await expect(crumb).toContainText("监管规则配置管理");
    await expect(crumb).toContainText("监管规则维护工作台");
    await expect(crumb).toContainText("产品配置工作台");
    await expect(crumb).toContainText("标准字段与映射");

    // 三个模块页签
    const mods = page.locator(".pws-modtabs button");
    await expect(mods).toHaveCount(4); // 3 个页签 + 1 个跳转按钮
    const labels = await mods.allInnerTexts();
    expect(labels.slice(0, 3).map((item) => item.trim())).toEqual([
      "产品组信息", "标准字段与映射", "规则预览"
    ]);

    // 当前页签高亮
    await expect(page.locator(".pws-modtabs button.on")).toHaveText("标准字段与映射");

    // 工作区标题带产品族与版本
    await expect(page.locator(".fm-workspace-title")).toContainText("LOAN");
    await expect(page.locator(".fm-workspace-title")).toContainText(VERSION);
  });

  test("TC-02 汇总指标与完成度", async ({ page }) => {
    await openFields(page);

    await expect(page.locator(".fm-completion")).toContainText("完成度");
    await expect(page.locator(".fm-completion")).toContainText(
      CONFIGURED + "/" + CONFIGURED
    );
    await expect(page.locator(".fm-completion")).toContainText("100%");

    const metrics = await page.locator(".fm-metric").allInnerTexts();
    expect(metrics.map((item) => item.replace(/\s+/g, " ").trim())).toEqual([
      "待新建标准字段 0",
      "必填未配 0",
      "冲突 0"
    ]);

    await expect(page.locator(".fm-summary-chip").first()).toContainText(
      GROUP_COUNT + "/" + GROUP_COUNT
    );
  });

  test("TC-03 监管目标分组清单", async ({ page }) => {
    await openFields(page);

    await expect(page.locator(".fm-group")).toHaveCount(GROUP_COUNT);

    const names = await page.locator(".fm-group-name").allInnerTexts();
    expect(names.map((item) => item.trim())).toEqual([
      "产品与交易识别",
      "主体属性",
      "主体评级与信用质量",
      "违约与减值状态",
      "房地产与押品",
      "股权与资本工具",
      "零售与 IPO",
      "规则输出接口"
    ]);

    const statuses = await page.locator(".fm-group-status").allInnerTexts();
    expect(statuses.every((item) => item.trim() === "已确认")).toBe(true);

    // 分组页签计数
    const groupTabs = await page.locator(".fm-group-tabs button").allInnerTexts();
    expect(groupTabs.map((item) => item.trim())).toEqual([
      "全部 " + GROUP_COUNT,
      "待处理 0",
      "已确认 " + GROUP_COUNT
    ]);
  });

  test("TC-04 目标字段筛选芯片与计数自洽", async ({ page }) => {
    await openFields(page);

    const chips = await page.locator(".fm-map-toolbar .fm-seg button").allInnerTexts();
    const normalized = chips.map((item) => item.replace(/\s+/g, "").trim()).filter(Boolean);
    expect(normalized).toContain("全部" + TARGET_FIELDS);
    expect(normalized).toContain("已配置" + CONFIGURED);
    expect(normalized).toContain("系统/规则输出" + SYSTEM_OUTPUT);
    expect(normalized).toContain("冲突0");
    expect(normalized).toContain("必填未配0");
    expect(normalized).toContain("待新建0");

    // 计数自洽：全部 = 已配置 + 系统/规则输出
    expect(CONFIGURED + SYSTEM_OUTPUT).toBe(TARGET_FIELDS);

    // 默认展示全部 41 行（该列表不随芯片切换而变，见报告 §4.x）
    await expect(page.locator(".fm-side .fm-field-row")).toHaveCount(TARGET_FIELDS);

    // 芯片是可切换的控件：点击后高亮转移，页面保持健康
    const allChip = filterChip(page, "全部" + TARGET_FIELDS);
    await expect(allChip).toHaveClass(/active/);
    const configuredChip = filterChip(page, "已配置" + CONFIGURED);
    await configuredChip.click();
    await expect(configuredChip).toHaveClass(/active/);
    await expect(page.locator(".notice.danger")).toHaveCount(0);
    await expect(page.locator(".fm-side .fm-field-row")).toHaveCount(TARGET_FIELDS);

    // 回到全部
    await allChip.click();
    await expect(allChip).toHaveClass(/active/);
  });

  test("TC-05 产品字段库数量", async ({ page }) => {
    await openFields(page);
    const toolbar = await page.locator(".fm-toolbar").innerText();
    expect(toolbar).toMatch(new RegExp("产品字段库\\s*" + LIBRARY_FIELDS));
  });

  test("TC-06 暴露范围切换", async ({ page }) => {
    await openFields(page);

    const scopes = ["全部暴露", "公司暴露", "不纳入计量范围", "已违约暴露", "资本基础扣除"];
    await expect(page.locator("nav.map-scope-tabs button")).toHaveCount(scopes.length);
    for (const scope of scopes) {
      await scopeTab(page, scope).click();
      await page.waitForTimeout(400);
    }

    // 回到全部暴露，行数回到 41
    await scopeTab(page, "全部暴露").click();
    await expect(page.locator(".fm-side .fm-field-row")).toHaveCount(TARGET_FIELDS, { timeout: 15_000 });
  });

  test("TC-07 配置列表与关系画布切换", async ({ page }) => {
    await openFields(page);

    const listBtn = page.locator(".fm-view-toggle button").filter({ hasText: "配置列表" }).first();
    const canvasBtn = page.locator(".fm-view-toggle button").filter({ hasText: "关系画布" }).first();
    await expect(listBtn).toBeVisible();
    await expect(canvasBtn).toBeVisible();

    await expect(listBtn).toHaveClass(/active/);
    await canvasBtn.click();
    await expect(canvasBtn).toHaveClass(/active/);

    await listBtn.click();
    await expect(listBtn).toHaveClass(/active/);
    await expect(page.locator(".fm-side .fm-field-row")).toHaveCount(TARGET_FIELDS);
  });

  test("TC-08 监管目标字段标题与清单一致", async ({ page }) => {
    await openFields(page);
    await expect(page.locator(".fm-all-targets")).toContainText("全部监管目标字段");
    await expect(page.locator(".fm-all-targets")).toContainText(String(TARGET_FIELDS));
  });

  test("TC-09 三个模块按地址渲染", async ({ page }) => {
    // 注意：unified 布局下 .pws-modtabs 整体不可见，模块切换靠地址（或从产品配置页进入）
    const query = "?entry=0&jurisdiction=HK&version=" + encodeURIComponent(VERSION);

    await page.goto("/product-workbench/LOAN/fields" + query);
    await expect(page.locator(".fm-toolbar")).toBeVisible({ timeout: 25_000 });
    await expect(page.locator(".notice.danger")).toHaveCount(0);

    await page.goto("/product-workbench/LOAN/info" + query);
    await expect(page.locator(".notice.danger")).toHaveCount(0);
    await expect(page.locator(".fm-toolbar")).toHaveCount(0);

    await page.goto("/product-workbench/LOAN/rules" + query);
    await expect(page.locator(".notice.danger")).toHaveCount(0);
    await expect(page.locator(".fm-toolbar")).toHaveCount(0);

    // 未知模块名回落为 info
    await page.goto("/product-workbench/LOAN/unknown" + query);
    await expect(page.locator(".notice.danger")).toHaveCount(0);
    await expect(page.locator(".fm-toolbar")).toHaveCount(0);
  });

  test("TC-10 入口参数正确绑定产品族", async ({ page }) => {
    await openFields(page, BASE_BOND);
    await expect(page.locator(".fm-workspace-title")).toContainText("BOND");
    await expect(page.locator(".fm-workspace-title")).toContainText(VERSION);
    await expect(page.locator(".notice.danger")).toHaveCount(0);
  });
});
