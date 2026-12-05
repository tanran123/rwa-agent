import { test, expect } from "@playwright/test";
import { installAuth } from "../../fixtures/auth.js";
import { env } from "../../fixtures/env.js";
import {
  connectQa, readDoc, readVersionStatus, setVersionStatus, restoreDoc,
  writeBodyDirect, REGISTRY_NAME, VERSION
} from "../../fixtures/qaDb.js";

/**
 * 模块 02 · 产品标准字段配置 · 状态构造与写入组
 *
 * 覆盖：TC-05 / TC-08 / TC-09 / TC-10 / TC-11 / TC-15 / TC-19
 *
 * 数据安全：
 *  - 只操作 rwa_qa 的 rule_document / rule_version；
 *  - 每个用例在 finally 里把自己改过的数据写回原值；
 *  - 整组跑完后由 runner 再执行一次 sync:apply 兜底复位。
 */

const PAGE = "/product-config?jurisdiction=HK&version=" + encodeURIComponent(VERSION);

function selectByText(page, text) {
  return page.locator(".pr-toolbar select").filter({ hasText: text });
}

function cardOf(page, family) {
  return page.locator(".pr-card").filter({
    has: page.locator(".pr-family-tag", { hasText: new RegExp("^" + family + "$") })
  });
}

async function gotoCards(page) {
  await page.goto(PAGE);
  await expect(page.locator(".pr-stats-line")).toBeVisible({ timeout: 20_000 });
  await page.locator(".pr-seg button", { hasText: "卡片" }).click();
}

/**
 * 注册文档的 JSON 体积很大（上百 KB），用 fill() 会卡在 actionability 检查上。
 * 这里用原生 value setter + input 事件，等价于用户粘贴，但对框架同样生效。
 */
async function setJsonText(page, value) {
  await page.locator(".panel textarea").evaluate((el, next) => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set;
    setter.call(el, next);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, value);
}

async function openJson(page) {
  await page.goto(PAGE);
  await expect(page.locator(".pr-stats-line")).toBeVisible({ timeout: 20_000 });
  await page.locator(".section-tabs button", { hasText: "JSON 原文" }).click();
  await expect(page.locator(".panel textarea")).toBeVisible();
}

test.describe("模块 02 产品标准字段配置 · 状态与写入", () => {
  test.describe.configure({ timeout: 120_000 });
  test.beforeEach(async ({ page }) => {
    await installAuth(page);
  });

  test("TC-08 校验不写库", async ({ page }) => {
    const conn = await connectQa();
    try {
      const before = await readDoc(conn, "product_registry", REGISTRY_NAME);
      expect(before).not.toBeNull();

      await openJson(page);

      // 原样校验应通过
      await page.locator(".section-tabs button", { hasText: "校验" }).click();
      await expect(page.locator(".notice.ok").first()).toContainText("校验通过", { timeout: 20_000 });

      // 改成非法 registry_name 后校验应报错
      const textarea = page.locator(".panel textarea");
      const original = await textarea.inputValue();
      const broken = original.replace(/"registry_name"\s*:\s*"[^"]+"/, '"registry_name": "stc_product_registry"');
      expect(broken).not.toBe(original);
      await setJsonText(page, broken);
      await page.locator(".panel button", { hasText: "解析并应用" }).click();
      await page.locator(".panel button", { hasText: "校验" }).click();

      await expect(page.locator(".notice.danger").first()).toContainText("registry_name", { timeout: 20_000 });

      // 关键断言：校验前后数据库一字未改
      const after = await readDoc(conn, "product_registry", REGISTRY_NAME);
      expect(after.revision).toBe(before.revision);
      expect(after.content_hash).toBe(before.content_hash);
      expect(after.updated_at).toBe(before.updated_at);
    } finally {
      await conn.end();
    }
  });

  test("TC-09 保存后刷新能看到新内容", async ({ page }) => {
    const conn = await connectQa();
    let before = null;
    try {
      before = await readDoc(conn, "product_registry", REGISTRY_NAME);
      expect(before).not.toBeNull();

      await openJson(page);

      // JSON 模式下顶部"保存"恒为禁用（disabled 条件含 jsonMode），真正可用的是编辑器内的"保存"
      await expect(page.locator(".section-tabs button", { hasText: "保存" })).toBeDisabled();
      const saveBtn = page.locator(".panel button", { hasText: "保存" });
      await expect(saveBtn).toBeEnabled();

      // 改 title 触发脏状态
      const textarea = page.locator(".panel textarea");
      const parsed = JSON.parse(await textarea.inputValue());
      parsed.title = String(parsed.title || "") + "-QA";
      await setJsonText(page, JSON.stringify(parsed, null, 2));
      await page.locator(".panel button", { hasText: "解析并应用" }).click();
      await saveBtn.click();
      await expect(page.locator(".notice.ok").first()).toContainText("已保存", { timeout: 20_000 });

      const after = await readDoc(conn, "product_registry", REGISTRY_NAME);
      expect(after.revision).toBe(Number(before.revision) + 1);
      expect(after.content_hash).not.toBe(before.content_hash);
      expect(String(after.body.title)).toContain("-QA");

      // 刷新后改动仍在
      await page.reload();
      await page.locator(".section-tabs button", { hasText: "JSON 原文" }).click();
      await expect(page.locator(".panel textarea")).toHaveValue(/-QA/, { timeout: 20_000 });
    } finally {
      if (before) await restoreDoc(conn, before);
      await conn.end();
    }
  });

  test("TC-10 JSON 原文模式加载与切回", async ({ page }) => {
    const conn = await connectQa();
    try {
      const doc = await readDoc(conn, "product_registry", REGISTRY_NAME);
      await openJson(page);

      const textarea = page.locator(".panel textarea");
      const raw = await textarea.inputValue();
      const parsed = JSON.parse(raw);
      expect(Array.isArray(parsed.product_mappings)).toBeTruthy();
      expect(parsed.product_mappings).toHaveLength(8);
      expect(parsed.registry_name).toBe(REGISTRY_NAME);

      // 切回结构化编辑：卡片渲染正常
      await page.locator(".section-tabs button", { hasText: "结构化编辑" }).click();
      await page.locator(".pr-seg button", { hasText: "卡片" }).click();
      await expect(page.locator(".pr-card")).toHaveCount(8);

      void doc;
    } finally {
      await conn.end();
    }
  });

  test("TC-11 已发布版本只读（前端禁用 + 接口 409）", async ({ page, request }) => {
    const conn = await connectQa();
    let version = null;
    try {
      version = await readVersionStatus(conn);
      expect(version.status).toBe("draft");

      // 构造：把版本改为已发布
      await setVersionStatus(conn, version.id, "published");

      await page.goto(PAGE);
      await expect(page.locator(".notice.warn").first()).toContainText("当前版本已发布，产品配置只读", { timeout: 20_000 });
      await expect(page.locator(".tag.warn")).toContainText("已发布 · 只读");
      await expect(page.getByRole("button", { name: "＋ 新建产品" })).toBeDisabled();
      await expect(page.locator(".section-tabs button", { hasText: "保存" })).toBeDisabled();
      // 只读时卡片上的"更多"菜单不渲染
      await page.locator(".pr-seg button", { hasText: "卡片" }).click();
      await expect(cardOf(page, "LOAN").locator(".pr-more-btn")).toHaveCount(0);

      // 后端也必须拒绝
      const doc = await readDoc(conn, "product_registry", REGISTRY_NAME);
      const response = await request.put(env.apiBase + "/rule-documents/" + encodeURIComponent(doc.id), {
        data: { body: doc.body, baseRevision: doc.revision }
      });
      expect(response.status()).toBe(409);
      const payload = await response.json();
      expect(String(payload.error || "")).toContain("已发布");
    } finally {
      if (version) await setVersionStatus(conn, version.id, version.status);
      await conn.end();
    }
  });

  test("TC-19 已注册只看 status=APPROVED", async ({ page }) => {
    const conn = await connectQa();
    let before = null;
    try {
      before = await readDoc(conn, "data_mapping", "LOAN_DATA_MAPPING");
      expect(before).not.toBeNull();

      // 改状态 + 删掉若干映射：用来验证"已注册"与"映射是否配完"无关
      const body = JSON.parse(JSON.stringify(before.body));
      body.status = "APPROVED";
      body.mappings = body.mappings.slice(0, 5);
      await writeBodyDirect(conn, before.id, body);

      await gotoCards(page);
      await expect(cardOf(page, "LOAN").locator(".pr-status")).toHaveText("已注册", { timeout: 20_000 });

      const stats = await page.locator(".pr-stats-line").innerText();
      expect(stats).toContain("已注册 1");

      // 记录此时的 Mapping 完成率（用于暴露"状态与映射完整性无关"）
      const metrics = cardOf(page, "LOAN").locator(".pr-metrics > div").nth(1).locator("b");
      const mappingText = await metrics.innerText();
      console.log("[TC-19] 标记为已注册时，LOAN 的 Mapping =", mappingText);
    } finally {
      if (before) await restoreDoc(conn, before);
      await conn.end();
    }
  });

  test("TC-05 状态徽章：草稿 / 配置异常", async ({ page }) => {
    const conn = await connectQa();
    let before = null;
    try {
      before = await readDoc(conn, "data_mapping", "LOAN_DATA_MAPPING");
      expect(before).not.toBeNull();
      const original = JSON.parse(JSON.stringify(before.body));

      // ① 草稿：映射清空
      const draftBody = JSON.parse(JSON.stringify(original));
      draftBody.mappings = [];
      await writeBodyDirect(conn, before.id, draftBody);
      await gotoCards(page);
      await expect(cardOf(page, "LOAN").locator(".pr-status")).toHaveText("草稿", { timeout: 20_000 });

      // ② 配置异常：删掉某条映射的 target_field
      const errorBody = JSON.parse(JSON.stringify(original));
      expect(errorBody.mappings.length).toBeGreaterThan(0);
      delete errorBody.mappings[0].target_field;
      await writeBodyDirect(conn, before.id, errorBody);
      await page.reload();
      await expect(page.locator(".pr-stats-line")).toBeVisible({ timeout: 20_000 });
      await page.locator(".pr-seg button", { hasText: "卡片" }).click();
      await expect(cardOf(page, "LOAN").locator(".pr-status")).toHaveText("配置异常", { timeout: 20_000 });

      const stats = await page.locator(".pr-stats-line").innerText();
      expect(stats).toContain("配置异常 1");
    } finally {
      if (before) await restoreDoc(conn, before);
      await conn.end();
    }
  });

  test("TC-15 未保存离开会被拦截", async ({ page }) => {
    const conn = await connectQa();
    try {
      await openJson(page);
      const textarea = page.locator(".panel textarea");
      const parsed = JSON.parse(await textarea.inputValue());
      parsed.title = String(parsed.title || "") + "-DIRTY";
      await setJsonText(page, JSON.stringify(parsed, null, 2));
      await page.locator(".panel button", { hasText: "解析并应用" }).click();

      // 站内跳转应弹确认
      await page.locator("aside.side-nav button", { hasText: "监管规则配置管理" }).click();
      const dialog = page.locator(".modal-dialog.confirm");
      await expect(dialog).toBeVisible({ timeout: 10_000 });
      await expect(dialog).toContainText("未保存的修改");
      // 取消后仍留在本页
      await dialog.locator(".modal-foot button").first().click();
      await expect(page).toHaveURL(/\/product-config/);
    } finally {
      await conn.end();
    }
  });
  test("TC-14 删除产品：只从清单移除，不删映射文档", async ({ page }) => {
    const conn = await connectQa();
    let before = null;
    try {
      before = await readDoc(conn, "product_registry", REGISTRY_NAME);
      expect(before.body.product_mappings).toHaveLength(8);

      const [mappingBefore] = await conn.query(
        "SELECT COUNT(*) AS n FROM rule_document WHERE rule_version=? AND kind='data_mapping'",
        [VERSION]
      );
      const mappingCountBefore = mappingBefore[0].n;

      await gotoCards(page);
      const target = cardOf(page, "TREASURY");
      await expect(target).toHaveCount(1);

      // 打开更多菜单 → 删除产品 → 确认
      await target.locator(".pr-more-btn").click();
      await target.locator(".pr-menu button", { hasText: "删除产品" }).click();

      const dialog = page.locator(".modal-dialog.confirm");
      await expect(dialog).toBeVisible({ timeout: 10_000 });
      await expect(dialog).toContainText("不会删除对应的字段映射文档");
      await dialog.locator(".modal-foot button").last().click();

      await expect(page.locator(".notice.ok").first()).toContainText("已删除产品组", { timeout: 20_000 });
      await expect(page.locator(".pr-card")).toHaveCount(7);

      const after = await readDoc(conn, "product_registry", REGISTRY_NAME);
      expect(after.body.product_mappings).toHaveLength(7);
      expect(after.body.product_mappings.some((item) => item.product_family === "TREASURY")).toBe(false);

      // 关键：映射文档数量不变
      const [mappingAfter] = await conn.query(
        "SELECT COUNT(*) AS n FROM rule_document WHERE rule_version=? AND kind='data_mapping'",
        [VERSION]
      );
      expect(mappingAfter[0].n).toBe(mappingCountBefore);
    } finally {
      if (before) await restoreDoc(conn, before);
      await conn.end();
    }
  });

  test("TC-20 产品代码与标准字段的结构完整性（只读 DB 校验）", async ({}) => {
    const conn = await connectQa();
    try {
      const doc = await readDoc(conn, "product_registry", REGISTRY_NAME);
      const maps = doc.body.product_mappings;
      expect(maps).toHaveLength(8);

      const allCodes = [];
      for (const item of maps) {
        expect(item.product_family, "每个产品族都应有 family").toBeTruthy();
        expect(Array.isArray(item.product_codes), item.product_family + " 的 product_codes 应为数组").toBe(true);
        expect(item.product_codes.length, item.product_family + " 应至少有一个产品代码").toBeGreaterThan(0);
        expect(
          Array.isArray(item.standard_fields) && item.standard_fields.length > 0,
          item.product_family + " 应至少有一个标准字段"
        ).toBe(true);
        allCodes.push(...item.product_codes);
      }

      // 合计 80 个产品代码；且没有跨产品族重复
      expect(allCodes.length).toBe(80);
      const dup = allCodes.filter((code, index) => allCodes.indexOf(code) !== index);
      expect(dup, "存在跨产品族重复的产品代码：" + dup.join(", ")).toEqual([]);
    } finally {
      await conn.end();
    }
  });
});
