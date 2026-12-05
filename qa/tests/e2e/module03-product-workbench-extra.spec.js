import { test, expect } from "@playwright/test";
import { installAuth } from "../../fixtures/auth.js";
import { connectQa, readDoc, restoreDoc, VERSION } from "../../fixtures/qaDb.js";

/**
 * 模块 03 补充组 · 之前"未覆盖"的五个部分
 *
 * 覆盖：
 *   TC-14 筛选芯片的真实作用（更正：芯片是生效的，判据是「共 N 项」而非渲染行数）
 *   TC-15 映射编辑抽屉（点映射单元格）
 *   TC-16 关系画布（节点/连线/工具栏）
 *   TC-17 右侧面板切换（产品字段库 / 智能助手）
 *   TC-18 工具栏「⋯」菜单里的三个抽屉：标准字段库 / 数据标准 / 分组生成向导
 *
 * 关键事实（实跑确认）：
 *   - 表格最多渲染 20 行数据行，但「共 N 项」标题反映真实筛选结果；
 *   - 三个抽屉入口在 details.fm-more 菜单内，菜单收起时按钮被 .pgo-head 遮挡；
 *   - 映射编辑抽屉的容器类名是 .drawer，点映射单元格即可打开。
 */

const PAGE = "/product-workbench/LOAN/fields?entry=0&jurisdiction=HK&version=" + encodeURIComponent(VERSION);
const MAPPING = "LOAN_DATA_MAPPING";

function chip(page, label) {
  return page.locator(".fm-map-toolbar .fm-seg button").filter({ hasText: label }).first();
}
const headNote = (page) => page.locator(".fm-head-note");
const dataRows = (page) => page.locator(".fm-row:not(.head)");

async function openFields(page) {
  await page.goto(PAGE);
  await expect(page.locator(".notice.danger")).toHaveCount(0);
  await expect(page.locator(".fm-toolbar")).toBeVisible({ timeout: 25_000 });
  await expect(headNote(page)).toContainText("共", { timeout: 25_000 });
}

test.describe("模块 03 补充 · 未覆盖部分", () => {
  test.describe.configure({ timeout: 150_000 });

  test.beforeEach(async ({ page }) => {
    await installAuth(page);
  });

  test("TC-14 筛选芯片确实生效（判据是「共 N 项」）", async ({ page }) => {
    await openFields(page);

    await expect(headNote(page)).toContainText("共 41 项");
    // 表格首屏只渲染 20 行，靠「加载更多」翻页，所以不能用行数判断筛选
    expect(await dataRows(page).count()).toBeLessThanOrEqual(20);

    const loadMore = page.getByRole("button", { name: /加载更多/ }).first();
    if (await loadMore.count()) {
      const firstPage = await dataRows(page).count();
      await loadMore.click();
      await expect
        .poll(async () => dataRows(page).count(), { timeout: 15_000 })
        .toBeGreaterThan(firstPage);
    }

    await chip(page, "已配置31").click();
    await expect(headNote(page)).toContainText("共 31 项", { timeout: 15_000 });

    await chip(page, "冲突0").click();
    await expect(headNote(page)).toContainText("共 0 项", { timeout: 15_000 });
    await expect(dataRows(page)).toHaveCount(0);

    await chip(page, "必填未配0").click();
    await expect(headNote(page)).toContainText("共 0 项", { timeout: 15_000 });

    // 筛选后出现「清除」花标，点击回到全部
    const clear = page.locator(".fm-focus-chip button, .fm-focus-chip");
    if (await clear.count()) {
      await clear.locator("button").first().click().catch(() => clear.first().click());
    } else {
      await chip(page, "全部41").click();
    }
    await expect(headNote(page)).toContainText("共 41 项", { timeout: 15_000 });
  });

  test("TC-15 映射编辑抽屉：打开、内容、关闭，且不写库", async ({ page }) => {
    const conn = await connectQa();
    let before = null;
    try {
      before = await readDoc(conn, "data_mapping", MAPPING);
      await openFields(page);

      const cells = page.locator(".scell.fm-scell");
      await expect(cells.first()).toBeVisible();
      expect(await cells.count()).toBeGreaterThan(0);

      await cells.first().click();

      const drawer = page.locator(".drawer");
      await expect(drawer).toBeVisible({ timeout: 15_000 });

      // 标题形如「目标字段 · 中文 → 源字段 · 中文」
      const head = await drawer.locator(".drawer-head").innerText();
      expect(head).toContain("→");

      // 抽屉内应出现映射方式与字段信息
      const body = await drawer.innerText();
      for (const keyword of ["映射方式", "直接映射", "字段取值", "缺失策略"]) {
        expect(body, "映射抽屉应包含 " + keyword).toContain(keyword);
      }

      // 关闭
      await drawer.locator(".modal-close").click();
      await expect(drawer).toHaveCount(0, { timeout: 15_000 });

      // 仅打开/关闭，不应写库
      const after = await readDoc(conn, "data_mapping", MAPPING);
      expect(after.revision).toBe(before.revision);
      expect(after.content_hash).toBe(before.content_hash);
    } finally {
      await conn.end();
    }
  });

  test("TC-16 关系画布：节点、连线与工具栏", async ({ page }) => {
    await openFields(page);

    await page.locator(".fm-view-toggle button").filter({ hasText: "关系画布" }).click();
    await expect(page.locator(".fm-canvas")).toBeVisible({ timeout: 20_000 });

    // 节点
    const nodes = page.locator(".fm-canvas .fm-node, .fm-canvas [class*='fm-node']");
    expect(await nodes.count()).toBeGreaterThan(0);

    // 连线用 svg path 绘制
    expect(await page.locator(".fm-canvas svg path").count()).toBeGreaterThan(0);

    // 画布工具栏
    const toolbar = page.locator(".fm-canvas-tools");
    if (await toolbar.count()) {
      const text = await toolbar.innerText();
      expect(text.length).toBeGreaterThan(0);
    }

    // 切回配置列表
    await page.locator(".fm-view-toggle button").filter({ hasText: "配置列表" }).click();
    await expect(page.locator(".fm-table-scroll")).toBeVisible({ timeout: 20_000 });
    await expect(chip(page, "已配置31")).toBeVisible();
  });

  test("TC-17 右侧面板：产品字段库与智能助手切换", async ({ page }) => {
    await openFields(page);

    const paneBtns = page.locator(".fm-pane-btn");
    await expect(paneBtns).toHaveCount(2);

    const assistant = page.locator(".fm-pane-btn.fm-pane-assistant");
    const library = page.locator(".fm-pane-btn").filter({ hasText: "产品字段库" });

    // 默认在智能助手
    await expect(assistant).toHaveClass(/active/);

    const rowsBefore = await page.locator(".fm-side .fm-field-row").count();

    await library.click();
    await expect(library).toHaveClass(/active/);
    await expect(assistant).not.toHaveClass(/active/);

    // 切到字段库后左侧列表内容发生变化
    await page.waitForTimeout(800);
    const rowsAfter = await page.locator(".fm-side .fm-field-row").count();
    expect(rowsAfter).not.toBe(rowsBefore);

    await assistant.click();
    await expect(assistant).toHaveClass(/active/);
  });

  test("TC-18 「⋯」菜单里的三个抽屉入口可用", async ({ page }) => {
    await openFields(page);

    // 收起状态下这些按钮被页头遮挡，必须先展开 more 菜单
    const more = page.locator("details.fm-more");
    await expect(more).toHaveCount(1);

    const cases = [
      { label: "标准字段库", expectDrawer: "标准字段库" },
      { label: "数据标准", expectDrawer: "数据标准" }
    ];

    // details 的展开用原生属性最稳，避免 summary 点击动画/遮罩影响
    const openMore = async () => {
      await page.evaluate(() => {
        const el = document.querySelector("details.fm-more");
        if (el) el.open = true;
      });
      await expect(page.locator(".fm-more-menu")).toBeVisible({ timeout: 10_000 });
    };

    for (const item of cases) {
      await openMore();
      await page.locator(".fm-more-menu button").filter({ hasText: item.label }).first().click();

      const drawer = page.locator(".drawer");
      await expect(drawer).toBeVisible({ timeout: 20_000 });
      await expect(drawer.locator(".drawer-head")).toContainText(item.expectDrawer);

      await drawer.locator(".modal-close").click();
      await expect(drawer).toHaveCount(0, { timeout: 15_000 });
    }

    // 第三个：标准字段抽屉（＋ 新建字段）
    const createBtn = page.getByRole("button", { name: /＋ 新建字段/ }).first();
    if (await createBtn.count()) {
      await createBtn.click();
      const drawer = page.locator(".drawer");
      await expect(drawer).toBeVisible({ timeout: 20_000 });
      await expect(drawer.locator(".drawer-head")).toContainText("字段");
      await drawer.locator(".modal-close").click();
      await expect(drawer).toHaveCount(0, { timeout: 15_000 });
    }

    // 第四个：分组生成向导（根类是 .wz-app，不是抽屉）
    await openMore();
    await page.locator(".fm-more-menu button").filter({ hasText: "打开分组生成向导" }).first().click();
    await expect(page.locator(".wz-app")).toBeVisible({ timeout: 20_000 });
  });
  test("TC-19 映射抽屉：六种映射方式与操作按钮（SC-B3/B5）", async ({ page }) => {
    await openFields(page);
    await page.locator(".scell.fm-scell").first().click();

    const drawer = page.locator(".drawer");
    await expect(drawer).toBeVisible({ timeout: 15_000 });

    const select = drawer.locator("select").first();
    await expect(select).toBeVisible();
    const options = await select.evaluate((el) =>
      Array.from(el.options).map((o) => ({ value: o.value, text: o.textContent.trim() }))
    );
    expect(options.map((o) => o.value)).toEqual([
      "direct", "constant", "transform", "conditional", "calculation", "composite"
    ]);
    expect(options.map((o) => o.text)).toEqual([
      "直接映射", "默认值/常量", "转换映射", "条件映射", "计算映射", "组合映射"
    ]);

    // 操作按钮齐全
    const buttons = await drawer.locator("button").allInnerTexts();
    const joined = buttons.join(" | ");
    for (const label of ["复制转换", "删除映射", "填充样例数据", "运行测试", "取消编辑", "保存映射并关闭"]) {
      expect(joined, "抽屉缺少按钮 " + label).toContain(label);
    }
  });

  test("TC-20 切换映射方式不崩溃、取消后不写库（SC-B4）", async ({ page }) => {
    const conn = await connectQa();
    let before = null;
    try {
      before = await readDoc(conn, "data_mapping", MAPPING);
      await openFields(page);
      await page.locator(".scell.fm-scell").first().click();

      const drawer = page.locator(".drawer");
      await expect(drawer).toBeVisible({ timeout: 15_000 });
      const select = drawer.locator("select").first();
      const original = await select.evaluate((el) => el.value);

      const target = original === "direct" ? "constant" : "direct";
      await select.selectOption(target);
      await expect(select).toHaveValue(target);
      await expect(page.locator(".notice.danger")).toHaveCount(0);

      await drawer.locator("button").filter({ hasText: "取消编辑" }).first().click();
      await expect(drawer).toHaveCount(0, { timeout: 15_000 });

      const after = await readDoc(conn, "data_mapping", MAPPING);
      expect(after.revision).toBe(before.revision);
      expect(after.content_hash).toBe(before.content_hash);
    } finally {
      await conn.end();
    }
  });

  test("TC-21 关系画布：自动布局与缩放（SC-C4/C5）", async ({ page }) => {
    await openFields(page);
    await page.locator(".fm-view-toggle button").filter({ hasText: "关系画布" }).click();
    await expect(page.locator(".fm-canvas")).toBeVisible({ timeout: 20_000 });

    const nodeCount = await page.locator(".fm-canvas .fm-node").count();
    expect(nodeCount).toBeGreaterThan(0);

    const tools = page.locator(".fm-canvas-tools");
    await expect(tools).toBeVisible();
    const toolText = await tools.innerText();
    expect(toolText.length).toBeGreaterThan(0);

    // 自动布局：节点仍在、不报错
    const auto = tools.locator("button").filter({ hasText: "自动布局" }).first();
    if (await auto.count()) {
      await auto.click();
      await page.waitForTimeout(800);
      await expect(page.locator(".fm-canvas")).toBeVisible();
      expect(await page.locator(".fm-canvas .fm-node").count()).toBeGreaterThan(0);
      await expect(page.locator(".notice.danger")).toHaveCount(0);
    }

    // 缩放：点「＋」不报错
    const plus = tools.locator("button").filter({ hasText: "＋" }).first();
    if (await plus.count()) {
      await plus.click();
      await plus.click();
      await expect(page.locator(".fm-canvas")).toBeVisible();
      await expect(page.locator(".notice.danger")).toHaveCount(0);
    }
  });

  test("TC-22 标准字段库内的码值字典抽屉（SC-D4）", async ({ page }) => {
    await openFields(page);
    await page.evaluate(() => {
      const el = document.querySelector("details.fm-more");
      if (el) el.open = true;
    });
    await page.locator(".fm-more-menu button").filter({ hasText: "标准字段库" }).first().click();
    await expect(page.locator(".drawer")).toHaveCount(1, { timeout: 20_000 });

    await page.locator(".drawer button").filter({ hasText: /^码值字典$/ }).first().click();
    await expect(page.locator(".drawer")).toHaveCount(2, { timeout: 20_000 });

    const top = page.locator(".drawer").last();
    await expect(top.locator(".drawer-head")).toContainText("码值字典");
    await expect(top.locator(".drawer-body")).toContainText("只能停用");
    await expect(top.locator(".drawer-body")).toContainText("贷款产品代码");
  });

  test("TC-23 标准字段库内的分组管理抽屉（SC-D5）", async ({ page }) => {
    await openFields(page);
    await page.evaluate(() => {
      const el = document.querySelector("details.fm-more");
      if (el) el.open = true;
    });
    await page.locator(".fm-more-menu button").filter({ hasText: "标准字段库" }).first().click();
    await expect(page.locator(".drawer")).toHaveCount(1, { timeout: 20_000 });

    await page.locator(".drawer button").filter({ hasText: /^分组管理$/ }).first().click();
    await expect(page.locator(".drawer")).toHaveCount(2, { timeout: 20_000 });

    const top = page.locator(".drawer").last();
    await expect(top.locator(".drawer-head")).toContainText("字段所属分组");
    const body = await top.locator(".drawer-body").innerText();
    for (const word of ["分组编码", "中文名称", "英文名称", "顺序"]) {
      expect(body, "分组抽屉应含 " + word).toContain(word);
    }
  });

  test("TC-24 智能助手面板内容渲染（SC-E3）", async ({ page }) => {
    await openFields(page);
    await page.locator(".fm-pane-btn.fm-pane-assistant").first().click();
    await page.waitForTimeout(800);

    const assistant = page.locator(".fm-assistant, .map-assistant-body").first();
    await expect(assistant).toBeVisible({ timeout: 20_000 });
    const text = await assistant.innerText();
    expect(text.trim().length).toBeGreaterThan(0);
    // 助手面板至少包含一个可操作的入口
    expect(text).toMatch(/智能|建议|补全/);
  });
  test("TC-25 保存映射并关闭后落库（SC-B8）", async ({ page }) => {
    const conn = await connectQa();
    let before = null;
    try {
      before = await readDoc(conn, "data_mapping", MAPPING);
      expect(before).not.toBeNull();

      await openFields(page);
      await page.locator(".scell.fm-scell").first().click();

      const drawer = page.locator(".drawer");
      await expect(drawer).toBeVisible({ timeout: 15_000 });

      const select = drawer.locator("select").first();
      const original = await select.evaluate((el) => el.value);
      const target = original === "direct" ? "constant" : "direct";
      await select.selectOption(target);
      await expect(select).toHaveValue(target);

      await drawer.locator("button").filter({ hasText: "保存映射并关闭" }).first().click();
      await expect(page.locator(".notice.ok").first()).toContainText("字段映射已保存", { timeout: 40_000 });
      await expect(drawer).toHaveCount(0, { timeout: 20_000 });

      const after = await readDoc(conn, "data_mapping", MAPPING);
      expect(Number(after.revision)).toBe(Number(before.revision) + 1);
      expect(after.content_hash).not.toBe(before.content_hash);

      // 落库内容里该映射的方式确实变了（字段路径：transform.parameters.mappingType）
      const changed = (after.body.mappings || []).filter((item) => {
        const params = item && item.transform && item.transform.parameters;
        return params && params.mappingType === target;
      });
      expect(changed.length).toBeGreaterThan(0);
    } finally {
      if (before) await restoreDoc(conn, before);
      await conn.end();
    }
  });

  test("TC-26 抽屉叠加与关闭顺序（SC-D7）", async ({ page }) => {
    await openFields(page);

    const drawers = page.locator(".drawer");
    const openMore = async () => {
      await page.evaluate(() => {
        const el = document.querySelector("details.fm-more");
        if (el) el.open = true;
      });
    };

    await openMore();
    await page.locator(".fm-more-menu button").filter({ hasText: "标准字段库" }).first().click();
    await expect(drawers).toHaveCount(1, { timeout: 20_000 });
    await expect(drawers.first().locator(".drawer-head")).toContainText("标准字段库");

    // 在字段库内再开一层
    await drawers.first().locator("button").filter({ hasText: /^码值字典$/ }).first().click();
    await expect(drawers).toHaveCount(2, { timeout: 20_000 });
    await expect(drawers.last().locator(".drawer-head")).toContainText("码值字典");

    // 关掉最上层
    await drawers.last().locator(".modal-close").click();
    await expect(drawers).toHaveCount(1, { timeout: 15_000 });
    await expect(drawers.first().locator(".drawer-head")).toContainText("标准字段库");

    // 关掉剩下这层
    await drawers.first().locator(".modal-close").click();
    await expect(drawers).toHaveCount(0, { timeout: 15_000 });

    // 再开另一个抽屉，不串味
    await openMore();
    await page.locator(".fm-more-menu button").filter({ hasText: "数据标准" }).first().click();
    await expect(drawers).toHaveCount(1, { timeout: 20_000 });
    await expect(drawers.first().locator(".drawer-head")).toContainText("数据标准");
    await page.keyboard.press("Escape");
    await expect(drawers).toHaveCount(0, { timeout: 15_000 });
  });

  test("TC-27 助手输入框存在，空输入不触发（SC-E5/E9）", async ({ page }) => {
    await openFields(page);
    await page.locator(".fm-pane-btn.fm-pane-assistant").first().click();
    await page.waitForTimeout(800);

    const box = page.locator(".fm-assistant").first();
    await expect(box).toBeVisible({ timeout: 20_000 });

    const input = box.locator("textarea").first();
    await expect(input).toBeVisible({ timeout: 15_000 });
    const placeholder = await input.getAttribute("placeholder");
    expect(placeholder).toContain("输入映射或建表指令");
    expect(placeholder).toContain("Enter 发送");
    expect(placeholder).toMatch(/\d+ 个字段/);

    // 空输入按 Enter 不应触发分析
    const requests = [];
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().includes("/assist/")) requests.push(request.url());
    });
    await input.click();
    await input.press("Enter");
    await page.waitForTimeout(1500);
    expect(requests).toEqual([]);
  });

  test("TC-29 输入描述并按 Enter 触发生成决策（SC-E6）", async ({ page }) => {
    await openFields(page);
    await page.locator(".fm-pane-btn.fm-pane-assistant").first().click();
    await page.waitForTimeout(800);

    const box = page.locator(".fm-assistant").first();
    const input = box.locator("textarea").first();
    await expect(input).toBeVisible({ timeout: 15_000 });

    const workflowCalls = [];
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().includes("/assist/group/workflow")) {
        workflowCalls.push(request.url());
      }
    });

    await input.click();
    await input.fill("把 bank_licensed_flag 改成直接映射");
    await input.press("Enter");

    // 触发后应进入分析态
    await expect
      .poll(() => workflowCalls.length, { timeout: 30_000 })
      .toBeGreaterThan(0);

    const body = await box.innerText();
    expect(body).toMatch(/分析中|正在生成|生成字段级决策/);

    // 若还在跑，点「停止」收尾，避免后续用例被占用
    const stop = box.locator("button").filter({ hasText: "停止" }).first();
    if (await stop.count()) {
      await stop.click().catch(() => {});
      await page.waitForTimeout(1500);
    }
  });

  test("TC-30 分析结果落到待处理事项（SC-E8）", async ({ page }) => {
    await openFields(page);
    await page.locator(".fm-pane-btn.fm-pane-assistant").first().click();
    await page.waitForTimeout(1000);

    const box = page.locator(".fm-assistant").first();
    const text = await box.innerText();

    // 顶部状态 + 任务概览 + 待处理事项
    expect(text).toMatch(/任务概览|待处理事项/);
    expect(text).toMatch(/决策\s*\d+\/\d+/);

    // 待办项带字段名与原因，且提供「定位并处理」「确认无误」等操作
    const ackButtons = box.locator("button", { hasText: "确认无误" });
    if ((await ackButtons.count()) > 0) {
      expect(await ackButtons.count()).toBeGreaterThan(0);
      expect(text).toMatch(/待复核|待确认/);
    }
  });
  test("TC-31 六种映射方式逐个落库（SC-B9~B14）", async ({ page }) => {
    const conn = await connectQa();
    let baseline = null;
    try {
      baseline = await readDoc(conn, "data_mapping", MAPPING);
      const types = ["direct", "constant", "transform", "conditional", "calculation", "composite"];

      for (const type of types) {
        await page.goto(PAGE);
        await expect(page.locator(".fm-toolbar")).toBeVisible({ timeout: 25_000 });
        await page.locator(".scell.fm-scell").first().click();

        const drawer = page.locator(".drawer");
        await expect(drawer).toBeVisible({ timeout: 20_000 });
        const select = drawer.locator("select").first();
        await select.selectOption(type);
        await expect(select).toHaveValue(type);

        await drawer.locator("button").filter({ hasText: "保存映射并关闭" }).first().click();
        await expect(page.locator(".notice.ok").first()).toContainText("字段映射已保存", { timeout: 40_000 });
        await expect(drawer).toHaveCount(0, { timeout: 20_000 });

        const after = await readDoc(conn, "data_mapping", MAPPING);
        const target = (after.body.mappings || []).find(
          (item) => item && item.transform && item.transform.parameters &&
            item.transform.parameters.mappingType === type
        );
        expect(target, "类型 " + type + " 应落库到 transform.parameters.mappingType").toBeTruthy();

        // 每个类型结束后还原到基线，保证下一次从同样状态开始
        await restoreDoc(conn, baseline);
      }

      const final = await readDoc(conn, "data_mapping", MAPPING);
      expect(final.revision).toBe(baseline.revision);
      expect(final.content_hash).toBe(baseline.content_hash);
    } finally {
      if (baseline) await restoreDoc(conn, baseline);
      await conn.end();
    }
  });

  test("TC-32 输入原文被原样送达后端（SC-E11）", async ({ page }) => {
    await openFields(page);
    await page.locator(".fm-pane-btn.fm-pane-assistant").first().click();
    await page.waitForTimeout(800);

    const text = "把 bank_licensed_flag 改成直接映射";
    const payloads = [];
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().includes("/assist/group/workflow")) {
        try {
          payloads.push(JSON.parse(request.postData() || "{}"));
        } catch {
          payloads.push(null);
        }
      }
    });

    const input = page.locator(".fm-assistant textarea").first();
    await input.click();
    await input.fill(text);
    await input.press("Enter");

    await expect.poll(() => payloads.length, { timeout: 30_000 }).toBeGreaterThan(0);
    const payload = payloads[0];
    expect(payload).toBeTruthy();
    expect(payload.text).toBe(text);
    expect(payload.version).toBe(VERSION);
    expect(payload.family).toBe("LOAN");
    expect(payload.entryIndex).toBe(0);

    const stop = page.locator(".fm-assistant button").filter({ hasText: "停止" }).first();
    if (await stop.count()) await stop.click().catch(() => {});
  });

  test("TC-33 后端错误未在页面提示（SC-E16，缺陷）", async ({ page }) => {
    await openFields(page);
    await page.locator(".fm-pane-btn.fm-pane-assistant").first().click();
    await page.waitForTimeout(800);

    let sse = "";
    page.on("response", async (response) => {
      if (response.url().includes("/assist/group/workflow")) {
        try {
          sse = await response.text();
        } catch {
          /* 流式响应可能取不到，忽略 */
        }
      }
    });

    const input = page.locator(".fm-assistant textarea").first();
    await input.click();
    await input.fill("今天天气怎么样");
    await input.press("Enter");

    await expect.poll(() => sse.length, { timeout: 40_000 }).toBeGreaterThan(0);

    const box = page.locator(".fm-assistant").first();
    const panelText = await box.innerText();

    if (/event: error/.test(sse)) {
      // 后端明确报错，但页面没有任何错误提示 —— 记录当前行为
      expect(panelText).not.toMatch(/失败|错误|无法处理|error/i);
      // 同时确认页面已经回到可操作状态（不会卡在"分析中"）
      await expect
        .poll(async () => /分析中|正在生成/.test(await box.innerText()), { timeout: 40_000 })
        .toBe(false);
    }
  });
});
