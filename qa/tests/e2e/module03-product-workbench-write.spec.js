import { test, expect } from "@playwright/test";
import { installAuth } from "../../fixtures/auth.js";
import { env } from "../../fixtures/env.js";
import {
  connectQa, readDoc, readVersionStatus, setVersionStatus, restoreDoc, VERSION
} from "../../fixtures/qaDb.js";

/**
 * 模块 03 · 标准字段与映射 · 状态与写入组
 *
 * 覆盖：TC-11 校验并保存 / TC-12 已发布只读 / TC-13 映射文档与页面基线一致
 */

const PAGE = "/product-workbench/LOAN/fields?entry=0&jurisdiction=HK&version=" + encodeURIComponent(VERSION);
const MAPPING = "LOAN_DATA_MAPPING";

async function openFields(page) {
  await page.goto(PAGE);
  await expect(page.locator(".notice.danger")).toHaveCount(0);
  await expect(page.locator(".fm-workspace-title")).toBeVisible({ timeout: 25_000 });
  await expect(page.locator(".fm-toolbar")).toBeVisible({ timeout: 25_000 });
}

test.describe("模块 03 标准字段与映射 · 状态与写入", () => {
  test.describe.configure({ timeout: 150_000 });

  test.beforeEach(async ({ page }) => {
    await installAuth(page);
  });

  test("TC-11 校验并保存：保存前检查弹窗、取消不写库、确认后才写库", async ({ page }) => {
    const conn = await connectQa();
    let before = null;
    try {
      before = await readDoc(conn, "data_mapping", MAPPING);
      expect(before).not.toBeNull();
      expect(Array.isArray(before.body.mappings)).toBe(true);

      await openFields(page);

      const saveBtn = page.locator(".fm-save");
      await expect(saveBtn).toBeVisible();
      await expect(saveBtn).toContainText("校验并保存");
      await expect(saveBtn).toBeEnabled();

      const dialog = page.locator(".modal-dialog.confirm");
      const dialogBody = dialog.locator(".modal-body");

      // ① 取消：不写库
      await saveBtn.click();
      await expect(dialog).toBeVisible({ timeout: 40_000 });
      await expect(dialog).toContainText("保存前检查");
      await dialog.locator(".modal-foot button").first().click();
      await expect(dialog).toHaveCount(0, { timeout: 15_000 });

      let after = await readDoc(conn, "data_mapping", MAPPING);
      expect(after.revision).toBe(before.revision);
      expect(after.content_hash).toBe(before.content_hash);

      // ② 确认：允许写库，但修订号最多前进一位
      await saveBtn.click();
      await expect(dialog).toBeVisible({ timeout: 40_000 });
      const note = await dialogBody.innerText();
      expect(note.trim().length).toBeGreaterThan(0);
      await dialog.locator(".modal-foot button").last().click();
      await expect(dialog).toHaveCount(0, { timeout: 60_000 });

      after = await readDoc(conn, "data_mapping", MAPPING);
      const delta = Number(after.revision) - Number(before.revision);
      expect([0, 1]).toContain(delta);
      if (delta === 0) {
        expect(after.content_hash).toBe(before.content_hash);
      } else {
        expect(after.content_hash).not.toBe(before.content_hash);
      }
    } finally {
      if (before) await restoreDoc(conn, before);
      await conn.end();
    }
  });

  test("TC-12 已发布版本整页只读且接口拒绝写入", async ({ page, request }) => {
    const conn = await connectQa();
    let version = null;
    try {
      version = await readVersionStatus(conn);
      expect(version.status).toBe("draft");

      await setVersionStatus(conn, version.id, "published");

      await page.goto(PAGE);
      await expect(page.locator(".notice.warn").first()).toContainText(
        "产品配置和字段映射只读",
        { timeout: 25_000 }
      );

      // 保存按钮禁用
      const saveBtn = page.locator(".fm-save");
      if (await saveBtn.count()) {
        await expect(saveBtn).toBeDisabled();
      }

      // 后端同样拒绝
      const doc = await readDoc(conn, "data_mapping", MAPPING);
      const response = await request.put(
        env.apiBase + "/rule-documents/" + encodeURIComponent(doc.id),
        { data: { body: doc.body, baseRevision: doc.revision } }
      );
      expect(response.status()).toBe(409);
      const payload = await response.json();
      expect(String(payload.error || "")).toContain("已发布");
    } finally {
      if (version) await setVersionStatus(conn, version.id, version.status);
      await conn.end();
    }
  });

  test("TC-13 映射文档与页面基线一致", async ({ page }) => {
    const conn = await connectQa();
    try {
      const doc = await readDoc(conn, "data_mapping", MAPPING);
      expect(doc).not.toBeNull();

      const mappings = doc.body.mappings || [];
      expect(mappings.length).toBe(135);

      const sources = new Set();
      mappings.forEach((item) => item && item.source_field && sources.add(item.source_field));
      expect(sources.size).toBe(124);

      // 页面同源：产品字段库数量与库中一致
      await openFields(page);
      const toolbar = await page.locator(".fm-toolbar").innerText();
      expect(toolbar).toMatch(/产品字段库\s*127/);

      // 页面上的目标字段总数与筛选芯片自洽（芯片渲染晚于工具栏，需显式等待）
      await expect(page.locator(".fm-map-toolbar .fm-seg button")).toHaveCount(8, { timeout: 25_000 });
      const chips = await page.locator(".fm-map-toolbar .fm-seg button").allInnerTexts();
      const normalized = chips.map((item) => item.replace(/\s+/g, ""));
      expect(normalized).toContain("全部41");
      expect(normalized).toContain("已配置31");
      expect(normalized).toContain("系统/规则输出10");
      expect(31 + 10).toBe(41);
    } finally {
      await conn.end();
    }
  });
});
