import { test, expect } from "@playwright/test";
import { installAuth } from "../../fixtures/auth.js";

/**
 * 模块 01 · 敞口划分（/exposure-config）· 只读组
 *
 * 覆盖测试点：TP-01 / TP-02 / TP-03 / TP-04 / TP-05 / TP-06 / TP-07 / TP-08 / TP-10 / TP-18
 *
 * 页面事实（均从源码与实跑确认）：
 *  - 四个视图：规则全景（默认）/ 分类矩阵 / 规则流程图 / JSON 配置；
 *  - 香港版本：9 条泳道（8 业务 + 1 兜底）、110 个节点 chip、26 行分类矩阵、10 个流程框；
 *  - 权重三种渲染：null → "人工复核"，"" → "—"，数字 → "xx%"；
 *  - 无文档的版本只显示一条 warn，不渲染 tabs。
 */

const VERSION = "HK-SA-2026.1";
const PAGE = "/exposure-config?jurisdiction=HK&version=" + encodeURIComponent(VERSION);

const LANES = 9; // 8 条业务泳道 + 1 条兜底泳道
const NODE_CHIPS = 110;
const MATRIX_ROWS = 26; // 25 个暴露类别 + 1 行兜底
const FLOW_BOXES = 10;
const OTAGS = 177;

function nodeChip(page, id) {
  return page
    .locator(".xp-nchip")
    .filter({ has: page.locator("span.id", { hasText: new RegExp("^" + id + "$") }) })
    .first();
}

async function gotoPano(page) {
  await page.goto(PAGE);
  await expect(page.locator(".notice.danger")).toHaveCount(0);
  await expect(page.locator(".xp-tabs")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(".xp-lane")).toHaveCount(LANES);
}

test.describe("模块 01 敞口划分 · 只读", () => {
  test.beforeEach(async ({ page }) => {
    await installAuth(page);
  });

  test("TC-01 四视图加载与切换", async ({ page }) => {
    await gotoPano(page);

    // 四个视图按钮
    const tabs = await page.locator(".xp-tabs button").allInnerTexts();
    expect(tabs.map((item) => item.trim())).toEqual(["规则全景", "分类矩阵", "规则流程图", "JSON 配置"]);

    // 默认：规则全景
    await expect(page.locator(".xp-lane")).toHaveCount(LANES);
    await expect(page.locator(".xp-nchip")).toHaveCount(NODE_CHIPS);
    await expect(page.locator(".xp-otag")).toHaveCount(OTAGS);

    // 分类矩阵
    await page.locator(".xp-tabs button", { hasText: "分类矩阵" }).click();
    await expect(page.locator(".xp-mx tbody tr")).toHaveCount(MATRIX_ROWS, { timeout: 20_000 });

    // 规则流程图
    await page.locator(".xp-tabs button", { hasText: "规则流程图" }).click();
    await expect(page.locator(".xp-fbox")).toHaveCount(FLOW_BOXES, { timeout: 20_000 });
    await expect(page.locator(".xp-sitem")).toHaveCount(25);

    // JSON 配置
    await page.locator(".xp-tabs button", { hasText: "JSON 配置" }).click();
    await expect(page.locator(".jw-body")).toBeVisible({ timeout: 20_000 });

    await expect(page.locator(".notice.danger")).toHaveCount(0);
  });

  test("TC-02 版本上下文：缺版本号自动补全并提示", async ({ page }) => {
    // 只给辖区
    await page.goto("/exposure-config?jurisdiction=HK");
    await expect(page.locator(".notice.warn").first()).toContainText("未指定版本号，已使用当前版本", { timeout: 20_000 });
    await expect(page).toHaveURL(new RegExp("version=" + VERSION.replace(/\./g, "\\.")));
    await expect(page.locator(".xp-lane")).toHaveCount(LANES);

    // version 为空串
    await page.goto("/exposure-config?jurisdiction=HK&version=");
    await expect(page.locator(".notice.warn").first()).toContainText("未指定版本号，已使用当前版本", { timeout: 20_000 });
    await expect(page).toHaveURL(new RegExp("version=" + VERSION.replace(/\./g, "\\.")));
  });

  test("TC-03 非法版本与非法辖区的降级", async ({ page }) => {
    // 不存在的版本：回退到当前版本并提示
    await page.goto("/exposure-config?jurisdiction=HK&version=NOT-EXIST-1.0");
    await expect(page.locator(".notice.warn").first()).toContainText("不存在，已切换到", { timeout: 20_000 });
    await expect(page.locator(".notice.danger")).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp("version=" + VERSION.replace(/\./g, "\\.")));

    // 不存在的辖区：报错并隐藏版本上下文
    await page.goto("/exposure-config?jurisdiction=XX");
    await expect(page.locator(".notice.danger")).toContainText("司法管辖区 XX 没有可用的监管规则版本", { timeout: 20_000 });
    await expect(page.locator(".xp-tabs")).toHaveCount(0);
    await expect(page.locator(".xp-lane")).toHaveCount(0);
  });

  test("TC-04 分类规则的结构化呈现", async ({ page }) => {
    await gotoPano(page);

    // 泳道按业务线分组，每道有名称
    await expect(page.locator(".xp-lname")).toHaveCount(LANES);
    const laneNames = await page.locator(".xp-lname").allInnerTexts();
    expect(laneNames.every((name) => name.trim().length > 0)).toBe(true);

    // 节点总数与名单/参数表标签
    await expect(page.locator(".xp-nchip")).toHaveCount(NODE_CHIPS);
    await expect(page.locator(".xp-otag")).toHaveCount(OTAGS);

    // 抽一个节点，确认 id 可读（RW100-40 是子节点，不在全景；用全景可见的 CLS005）
    await expect(nodeChip(page, "CLS005")).toBeVisible();
  });

  test("TC-05 风险权重的三种渲染", async ({ page }) => {
    await gotoPano(page);
    const drawer = page.locator(".drawer");

    // ① 无 risk_weight 字段 → 显示 "—"（RW100 是路由节点，没有 result）
    await nodeChip(page, "RW100").click();
    await expect(drawer).toBeVisible({ timeout: 10_000 });
    await expect(drawer).toContainText("风险权重");
    await expect(drawer).toContainText("—");
    await drawer.locator(".modal-close").click();

    // ② 数值型 → 显示 "0%"（RW200 的 risk_weight = 0）
    await nodeChip(page, "RW200").click();
    await expect(drawer).toBeVisible({ timeout: 10_000 });
    await expect(drawer).toContainText("0%");
    await drawer.locator(".modal-close").click();

    // ③ 表达式型 → 当前实现把表达式原样拼上 %（RW190 的 risk_weight = "$context.retail_rw.risk_weight"）
    //    这里断言"当前实际行为"，并在报告中记录为疑似缺陷
    await nodeChip(page, "RW190").click();
    await expect(drawer).toBeVisible({ timeout: 10_000 });
    const drawerText = await drawer.innerText();
    expect(drawerText).toContain("$context.retail_rw.risk_weight");
  });

  test("TC-06 节点详情抽屉内容", async ({ page }) => {
    await gotoPano(page);
    await nodeChip(page, "CLS030").click();

    const drawer = page.locator(".drawer");
    await expect(drawer).toBeVisible({ timeout: 10_000 });
    await expect(drawer.locator(".xp-detail-head")).toBeVisible();
    await expect(drawer).toContainText("规则名称");
    await expect(drawer).toContainText("判断条件");
    await expect(drawer).toContainText("规则结果");

    // 关闭后抽屉消失
    await drawer.locator(".modal-close").click();
    await expect(drawer).toHaveCount(0, { timeout: 10_000 });
  });

  test("TC-07 参数表抽屉", async ({ page }) => {
    await gotoPano(page);

    // CLS030 带参数表引用 T_STC_RW_CONSTANTS
    await nodeChip(page, "CLS030").click();
    const drawer = page.locator(".drawer");
    await expect(drawer).toBeVisible({ timeout: 10_000 });

    const chip = drawer.locator(".xp-chip").first();
    await expect(chip).toBeVisible();
    const chipText = (await chip.innerText()).trim();
    expect(chipText).toBe("T_STC_RW_CONSTANTS");

    await chip.click();
    const tableDrawer = page.locator(".drawer.open").last();
    await expect(tableDrawer.locator(".drawer-head h3")).toContainText("T_STC_RW_CONSTANTS", { timeout: 15_000 });
    await expect(tableDrawer.locator("table tbody tr").first()).toBeVisible({ timeout: 15_000 });
    await expect(tableDrawer).toContainText("UNHEDGED_RW_MULTIPLIER");
  });

  test("TC-08 名单抽屉", async ({ page }) => {
    await gotoPano(page);

    // 名单标签（.xp-otag 且 class 含 l）
    const listTag = page.locator(".xp-otag.l").first();
    await expect(listTag).toBeVisible();
    const label = (await listTag.innerText()).trim();
    expect(label.length).toBeGreaterThan(0);

    await listTag.click();
    const listDrawer = page.locator(".drawer.open").last();
    await expect(listDrawer.locator(".drawer-head h3")).toContainText("·", { timeout: 15_000 });
    // 当前 QA 名单种子 rows_json 为空；页面应显示空态而不是报错
    await expect(listDrawer).toContainText("名单还没有条目");
  });

  test("TC-10 视图交互不产生写操作", async ({ page }) => {
    const writes = [];
    page.on("request", (request) => {
      const method = request.method();
      if (["POST", "PUT", "DELETE", "PATCH"].includes(method) && request.url().includes("/api/")) {
        writes.push(method + " " + request.url());
      }
    });

    await gotoPano(page);

    // 全景视图的缩放按钮没有类名（模板里是裸 <button>），改在流程图上验证带 .xp-zbtn 的缩放
    await page.locator(".xp-tabs button", { hasText: "规则流程图" }).click();
    await expect(page.locator(".xp-fbox")).toHaveCount(FLOW_BOXES, { timeout: 20_000 });

    for (let index = 0; index < 3; index += 1) {
      await page.locator(".xp-zbtn", { hasText: "＋" }).click();
    }
    const zoomText = await page.locator(".xp-zval").first().innerText();
    const zoom = Number(zoomText.replace("%", ""));
    expect(zoom).toBeLessThanOrEqual(150);
    expect(zoom).toBeGreaterThan(100);

    // 切视图不应该产生写请求
    await page.locator(".xp-tabs button", { hasText: "分类矩阵" }).click();
    await page.locator(".xp-tabs button", { hasText: "规则全景" }).click();

    expect(writes, "视图交互不应产生写请求：" + writes.join(" ; ")).toEqual([]);
  });

  test("TC-20 表达式型风险权重不应显示原始表达式（已知缺陷 OBS-M01-01）", async ({ page }) => {
    test.fail(true, "OBS-M01-01：RW190 仍显示 $context.retail_rw.risk_weight%");
    await gotoPano(page);
    await nodeChip(page, "RW190").click();
    const drawer = page.locator(".drawer");
    await expect(drawer).toBeVisible({ timeout: 10_000 });
    await expect(drawer).not.toContainText("$context");
    await expect(drawer).toContainText("人工复核");
  });

  test("TC-18 无文档版本的降级提示", async ({ page }) => {
    await page.goto("/exposure-config?jurisdiction=CN&version=CN-SA-2026.1");

    await expect(page.locator(".notice.warn").first()).toContainText(
      "这一版还没有分类规则和风险权重规则文档",
      { timeout: 20_000 }
    );
    await expect(page.locator(".xp-tabs")).toHaveCount(0);
    await expect(page.locator(".xp-lane")).toHaveCount(0);
    await expect(page.locator(".notice.danger")).toHaveCount(0);
  });
});
