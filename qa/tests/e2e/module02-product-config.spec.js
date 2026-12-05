import { test, expect } from "@playwright/test";
import fs from "node:fs";
import { installAuth } from "../../fixtures/auth.js";

/**
 * 模块 02 · 产品标准字段配置（/product-config）· 只读组
 *
 * 覆盖：TC-01 / TC-02 / TC-03 / TC-04 / TC-06 / TC-07 / TC-17
 *
 * 重要事实（从源码确认，勿凭直觉）：
 *  - 页面默认视图是「列表」（viewMode 初值 "list"），不是卡片；
 *  - 无 product_registry 的版本只渲染一条 .notice.warn，不渲染 .pr-empty / .section-tabs；
 *  - 已发布版本会额外渲染只读 .notice.warn，因此 .notice.warn 可能有两条，断言需按文本过滤。
 */

const EXPECTED = JSON.parse(
  fs.readFileSync(new URL("../../fixtures/expected-product-cards.json", import.meta.url), "utf8")
);
const VERSION = EXPECTED.version;
const CARDS = EXPECTED.cards;
const PAGE = "/product-config?jurisdiction=HK&version=" + encodeURIComponent(VERSION);

const listRows = (page) => page.locator(".pr-table tbody tr");
const cards = (page) => page.locator(".pr-card");

function selectByText(page, text) {
  return page.locator(".pr-toolbar select").filter({ hasText: text });
}

/** 按产品族精确定位卡片（卡片按中文名排序，不能用下标定位）。 */
function cardOf(page, family) {
  return page.locator(".pr-card").filter({
    has: page.locator(".pr-family-tag", { hasText: new RegExp("^" + family + "$") })
  });
}

async function gotoCards(page) {
  await page.goto(PAGE);
  await expect(page.locator(".pr-stats-line")).toBeVisible({ timeout: 20_000 });
  await page.locator(".pr-seg button", { hasText: "卡片" }).click();
  await expect(cards(page)).toHaveCount(CARDS.length);
}

test.describe("模块 02 产品标准字段配置 · 只读", () => {
  test.beforeEach(async ({ page }) => {
    await installAuth(page);
  });

  test("TC-01 首屏加载与汇总自洽（默认列表视图）", async ({ page }) => {
    await page.goto(PAGE);
    await expect(page.locator(".notice.danger")).toHaveCount(0);
    await expect(listRows(page)).toHaveCount(CARDS.length, { timeout: 20_000 });

    // 默认是列表视图，卡片视图此时不应存在
    await expect(cards(page)).toHaveCount(0);

    const stats = await page.locator(".pr-stats-line").innerText();
    expect(stats).toContain("全部产品 " + CARDS.length + " 个");
    expect(stats).toContain("已注册 0");
    expect(stats).toContain("配置中 " + CARDS.length);
    expect(stats).toContain("配置异常 0");
    expect(stats).toContain("第 1/1 页");
    expect(stats).toMatch(/Mapping 平均完成率 \d+%/);

    await expect(page.locator(".pr-total")).toHaveText(CARDS.length + " / " + CARDS.length);
  });

  test("TC-02 卡片视图与列表视图内容一致", async ({ page }) => {
    // 列表视图：取名称顺序
    await page.goto(PAGE);
    await expect(listRows(page)).toHaveCount(CARDS.length);
    const namesList = await page.locator(".pr-table tbody tr td:nth-child(1)").allInnerTexts();
    expect(namesList).toHaveLength(CARDS.length);

    const headers = await page.locator(".pr-table thead th").allInnerTexts();
    expect(headers).toEqual([
      "产品名称", "产品编码", "产品族", "状态", "标准字段",
      "Mapping", "规则", "产品代码", "更新时间", "快捷入口"
    ]);

    // 切到卡片视图：名称顺序与数量应一致
    await page.locator(".pr-seg button", { hasText: "卡片" }).click();
    await expect(cards(page)).toHaveCount(CARDS.length);
    const namesCard = await page.locator(".pr-card-head h3").allInnerTexts();
    expect(namesCard).toEqual(namesList);

    // 切回列表
    await page.locator(".pr-seg button", { hasText: "列表" }).click();
    await expect(listRows(page)).toHaveCount(CARDS.length);
  });

  test("TC-03 五个筛选维度与排序", async ({ page }) => {
    await page.goto(PAGE);
    await expect(listRows(page)).toHaveCount(CARDS.length);

    // 1) 搜索命中：搜索范围包含产品代码，所以 "loan" 同时命中 LOAN 与 OFF_BALANCE（后者有 LOAN_COMMITMENT）
    await page.locator(".pr-search").fill("LOAN");
    await expect(listRows(page)).toHaveCount(2);
    const hitFamilies = await page.locator(".pr-table tbody tr td:nth-child(3)").allInnerTexts();
    expect(hitFamilies.sort()).toEqual(["LOAN", "OFF_BALANCE"]);

    // 2) 大小写不敏感
    await page.locator(".pr-search").fill("loan");
    await expect(listRows(page)).toHaveCount(2);

    // 3) 无匹配空态
    await page.locator(".pr-search").fill("AAA不存在BBB");
    await expect(page.locator(".pr-empty.small")).toBeVisible();
    await expect(page.locator(".pr-empty.small")).toContainText("没有匹配的产品");

    // 4) 状态筛选：当前无草稿产品
    await page.locator(".pr-search").fill("");
    await selectByText(page, "全部状态").selectOption({ label: "草稿" });
    await expect(page.locator(".pr-empty.small")).toBeVisible();

    // 5) 映射状态：当前无未开始
    await selectByText(page, "全部状态").selectOption({ label: "全部状态" });
    await selectByText(page, "全部映射状态").selectOption({ label: "未开始" });
    await expect(page.locator(".pr-empty.small")).toBeVisible();

    // 6) 产品族筛选
    await selectByText(page, "全部映射状态").selectOption({ label: "全部映射状态" });
    await selectByText(page, "全部产品族").selectOption({ label: "LOAN" });
    await expect(listRows(page)).toHaveCount(1);

    // 7) 排序切换不丢数据
    await page.locator(".pr-toolbar button", { hasText: "清空筛选" }).click();
    await expect(listRows(page)).toHaveCount(CARDS.length);
    await selectByText(page, "按名称排序").selectOption({ label: "按最近更新" });
    await expect(listRows(page)).toHaveCount(CARDS.length);
    await selectByText(page, "按最近更新").selectOption({ label: "按配置状态" });
    await expect(listRows(page)).toHaveCount(CARDS.length);

    // 8) 清空筛选复位
    await page.locator(".pr-toolbar button", { hasText: "清空筛选" }).click();
    await expect(listRows(page)).toHaveCount(CARDS.length);
    await expect(page.locator(".pr-search")).toHaveValue("");
    await expect(page.locator(".pr-pager-info").first()).toContainText("第 1 / 1 页");

    // 9) 暴露类型下拉不显示（8 个产品族 exposure_type 全空）
    await expect(page.locator(".pr-toolbar select").filter({ hasText: "全部暴露类型" })).toHaveCount(0);
  });

  test("TC-04 卡片指标与数据库期望值一致", async ({ page }) => {
    await gotoCards(page);

    for (const expected of CARDS) {
      const card = cardOf(page, expected.family);
      await expect(card).toHaveCount(1);

      await expect(card.locator(".pr-family-tag")).toHaveText(expected.family);

      const metrics = card.locator(".pr-metrics > div");
      await expect(metrics).toHaveCount(4);
      const labels = await metrics.locator("span").allInnerTexts();
      expect(labels).toEqual(["标准字段", "Mapping", "分类/权重", "产品代码"]);

      // 标准字段
      const fieldValue = (await metrics.nth(0).locator("b").innerText()).replace(/[^\d]/g, "");
      expect(Number(fieldValue), expected.family + " 标准字段数").toBe(expected.sourceFields);

      // 分类/权重
      const ruleValue = (await metrics.nth(2).locator("b").innerText()).trim();
      expect(ruleValue, expected.family + " 分类/权重").toBe(expected.classRules + "/" + expected.weightRules);

      // 产品代码
      const codeValue = (await metrics.nth(3).locator("b").innerText()).replace(/[^\d]/g, "");
      expect(Number(codeValue), expected.family + " 产品代码数").toBe(expected.productCodes);

      // Mapping：内部一致性（分子 ≤ 分母，分母 > 0）
      const mappingText = await metrics.nth(1).locator("b").innerText();
      const match = mappingText.match(/(\d+)\s*\/\s*(\d+)/);
      expect(match, expected.family + " 的 Mapping 文案应形如 12/34，实际 " + mappingText).toBeTruthy();
      expect(Number(match[2])).toBeGreaterThan(0);
      expect(Number(match[1])).toBeLessThanOrEqual(Number(match[2]));
    }
  });

  test("TC-06 两种空态要区分", async ({ page }) => {
    // ① 有产品但筛选无匹配
    await page.goto(PAGE);
    await expect(listRows(page)).toHaveCount(CARDS.length);
    await page.locator(".pr-search").fill("AAA不存在BBB");
    await expect(page.locator(".pr-empty.small")).toBeVisible();
    await expect(page.locator(".pr-empty.small")).toContainText("没有匹配的产品");
    await expect(
      page.locator(".pr-empty.small").getByRole("button", { name: "清空筛选" })
    ).toBeVisible();

    // ② 整个版本都没有产品注册
    await page.goto("/product-config?jurisdiction=CN&version=CN-SA-2026.1");
    const noRegistry = page.locator(".notice.warn").filter({ hasText: "这一版还没有产品注册" });
    await expect(noRegistry).toBeVisible({ timeout: 20_000 });
    await expect(cards(page)).toHaveCount(0);
    await expect(page.locator(".pr-table")).toHaveCount(0);
    await expect(page.locator(".notice.danger")).toHaveCount(0);
    // 无注册文档时不存在"清空筛选"这种空态按钮
    await expect(page.locator(".pr-empty")).toHaveCount(0);
  });

  test("TC-07 五个快捷入口跳转参数", async ({ page }) => {
    const modules = [
      ["产品组信息", "info"],
      ["标准字段", "fields"],
      ["暴露类型", "exposure"],
      ["字段映射", "mapping"],
      ["规则预览", "rules"]
    ];
    const cases = [
      { index: 0, family: "LOAN" },
      { index: 1, family: "BOND" }
    ];

    for (const item of cases) {
      for (const [label, module] of modules) {
        await gotoCards(page);
        await cardOf(page, item.family).locator(".pr-quick button", { hasText: label }).click();
        await expect(page).toHaveURL(
          new RegExp(
            "/product-workbench/" + item.family + "/" + module +
            "\\?entry=" + item.index +
            "&jurisdiction=HK&version=" + VERSION.replace(/\./g, "\\.")
          )
        );
      }
    }

    // 点卡片标题（点击区域在 .pr-card-head 上，不在 .pr-quick 内）也应进入 info
    await gotoCards(page);
    await cardOf(page, "LOAN").locator(".pr-card-head h3").click();
    await expect(page).toHaveURL(/\/product-workbench\/LOAN\/info\?entry=0/);
  });

  test("TC-17 无注册文档版本的空态", async ({ page }) => {
    await page.goto("/product-config?jurisdiction=CN&version=CN-SA-2026.1");

    const noRegistry = page.locator(".notice.warn").filter({ hasText: "这一版还没有产品注册" });
    await expect(noRegistry).toBeVisible({ timeout: 20_000 });

    await expect(cards(page)).toHaveCount(0);
    await expect(page.locator(".pr-table")).toHaveCount(0);
    await expect(page.locator(".notice.danger")).toHaveCount(0);
    // 无注册文档时顶部工具条（校验/保存）不渲染
    await expect(page.locator(".section-tabs")).toHaveCount(0);
    // 也不应出现"新建产品"按钮
    await expect(page.getByRole("button", { name: "＋ 新建产品" })).toHaveCount(0);
  });
});
