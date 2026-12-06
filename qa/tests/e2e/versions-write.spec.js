import crypto from "node:crypto";
import { test, expect } from "@playwright/test";
import { installAuth } from "../../fixtures/auth.js";
import { env } from "../../fixtures/env.js";
import { connectQa } from "../../fixtures/qaDb.js";

/**
 * 银行 Bank Return 监管规则配置管理（/versions）写路径用例。
 *
 * 安全约束：
 *  - 必须显式设置 QA_VERSION_WRITE_TESTS=1 才执行；
 *  - 只创建/操作名称以 "QA-版本管理-" 开头的临时版本；
 *  - 每个用例 finally 清理；afterAll 再兜底清理；
 *  - 不发布、不停用、不删除任何业务版本；
 *  - 发布阻断用例先调用校验接口，校验通过则跳过，绝不真的发布。
 */

const WRITE = process.env.QA_VERSION_WRITE_TESTS === "1";
const PREFIX = "QA-版本管理-";
const SUFFIX = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);

function api(pathname, { method = "GET", body } = {}) {
  return fetch(env.apiBase + pathname, {
    method,
    headers: { "content-type": "application/json" },
    body: body == null ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20_000)
  }).then(async (response) => {
    const text = await response.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
    return { status: response.status, data };
  });
}

async function listVersions() {
  const result = await api("/rule-versions");
  expect(result.status).toBe(200);
  return result.data;
}

async function deleteVersion(id) {
  return api("/rule-versions/" + encodeURIComponent(id), { method: "DELETE" });
}

function fixturePayload(suffix) {
  return {
    id: "rv-qa-ver-" + suffix,
    jurisdiction: "HK",
    version: "QA-HK-" + suffix,
    name: PREFIX + suffix,
    ruleType: "资本充足率",
    effectiveFrom: "2026-01-01",
    effectiveTo: null,
    status: "draft",
    institution: "香港分行",
    rulesetFile: "ruleset_hk.json",
    publishedAt: "",
    author: "QA 自动化",
    changelog: "QA 写路径测试临时版本",
    actor: "qa-automation"
  };
}

async function cleanupStaleVersions() {
  const rows = await listVersions();
  const stale = rows.filter((row) => row.name.startsWith(PREFIX) || row.id.startsWith("rv-qa-ver-"));
  const deleted = [];
  for (const row of stale) {
    const result = await deleteVersion(row.id);
    if (result.status === 200) deleted.push(row.id);
    else console.error("删除残留测试版本失败：", row.id, result.status, JSON.stringify(result.data));
  }
  const left = (await listVersions()).filter((row) => row.name.startsWith(PREFIX) || row.id.startsWith("rv-qa-ver-")).length;
  return { deleted: deleted.length, left };
}

let fixture = null;
let fixtureDeleted = false;
let baselineCount = 0;

test.describe("M01 /versions 版本管理 · 写路径", () => {
  test.skip(!WRITE, "需要 QA_VERSION_WRITE_TESTS=1");
  test.describe.configure({ mode: "serial", timeout: 120_000 });

  test.beforeAll(async () => {
    const cleaned = await cleanupStaleVersions();
    if (cleaned.left) throw new Error("存在无法清理的测试版本：" + cleaned.left);
    const result = await api("/rule-versions", { method: "POST", body: fixturePayload(SUFFIX) });
    expect(result.status).toBe(200);
    fixture = result.data;
    baselineCount = (await listVersions()).length;
  });

  test.afterAll(async () => {
    if (fixture && !fixtureDeleted) {
      const result = await deleteVersion(fixture.id);
      if (result.status !== 200) console.error("清理 fixture 失败：", result.status, JSON.stringify(result.data));
    }
    const cleaned = await cleanupStaleVersions();
    if (cleaned.left) console.error("仍有测试版本残留：", cleaned.left);
  });

  test.beforeEach(async ({ page }) => {
    await installAuth(page);
  });

  test("TC-V06 新建版本保存并进入工作台，列表可见", async ({ page }) => {
    const name = PREFIX + "UI-" + SUFFIX;
    const autoVersion = "HK-" + new Date().getFullYear() + "." + (new Date().getMonth() + 1) + "." + new Date().getDate();
    const rows = await listVersions();
    test.skip(rows.some((row) => row.version === autoVersion), "当日自动版本号已被占用，跳过 UI 新建用例（避免影响现有数据）");

    let createdId = "";
    try {
      await page.goto("/versions");
      await page.locator(".dl-cta").click();
      await expect(page).toHaveURL(/\/versions\/new\/workbench/, { timeout: 20_000 });
      await expect(page.getByRole("heading", { name: "新建监管规则版本" })).toBeVisible({ timeout: 20_000 });

      await page.getByLabel("规则名称").fill(name);
      await page.getByRole("button", { name: "保存并进入工作台" }).click();

      // 注意：/versions/new/workbench 也匹配普通正则；必须等 URL 真正从 new 切走。
      await page.waitForURL((url) => /^\/versions\/[^/]+\/workbench$/.test(url.pathname) && url.pathname !== "/versions/new/workbench", { timeout: 30_000 });
      const match = page.url().match(/\/versions\/([^/]+)\/workbench/);
      createdId = match ? decodeURIComponent(match[1]) : "";
      expect(createdId).not.toBe("");
      await expect(page.locator("h1")).toContainText("监管规则维护工作台");

      await page.goto("/versions");
      await page.locator(".dl-search input").fill(name);
      await expect(page.locator(".dl-table tbody tr")).toHaveCount(1, { timeout: 20_000 });
      await expect(page.locator(".dl-table tbody .dl-name")).toHaveText(name);
    } finally {
      if (createdId) {
        const result = await deleteVersion(createdId);
        expect(result.status).toBe(200);
      }
    }
  });

  test("TC-V07 规则名称为空时拒绝保存", async ({ page }) => {
    const before = (await listVersions()).length;
    await page.goto("/versions");
    await page.locator(".dl-cta").click();
    await expect(page.getByRole("heading", { name: "新建监管规则版本" })).toBeVisible({ timeout: 20_000 });

    await page.getByRole("button", { name: "保存并进入工作台" }).click();
    await expect(page.locator(".notice.danger")).toContainText("规则名称不能为空", { timeout: 10_000 });
    await expect(page).toHaveURL(/\/versions\/new\/workbench/);

    await page.getByRole("button", { name: "取消" }).click();
    await expect(page).toHaveURL(/\/versions$/, { timeout: 20_000 });
    expect((await listVersions()).length).toBe(before);
  });

  test("TC-V08 空版本发布被校验阻断，状态保持草稿", async ({ page }) => {
    const validation = await api("/rule-versions/" + encodeURIComponent(fixture.id) + "/validate", { method: "POST" });
    expect(validation.status).toBe(200);
    test.skip(validation.data?.ok === true, "空版本校验通过，为避免真的发布，跳过发布阻断用例");

    await page.goto("/versions/" + encodeURIComponent(fixture.id) + "/workbench");
    await expect(page.locator("h1")).toContainText("监管规则维护工作台", { timeout: 30_000 });

    await page.getByRole("button", { name: "发布", exact: true }).click();
    await page.locator(".modal-dialog.confirm .modal-foot button", { hasText: "发布" }).click();
    await expect(page.locator(".notice.danger")).toContainText(/不能发布|阻断/, { timeout: 20_000 });

    const rows = await listVersions();
    expect(rows.find((row) => row.id === fixture.id)?.status).toBe("draft");
  });

  test("TC-V09 临时版本可停用，再启用恢复草稿", async ({ page }) => {
    await page.goto("/versions");
    await page.locator(".dl-search input").fill(fixture.name);
    await expect(page.locator(".dl-table tbody tr")).toHaveCount(1, { timeout: 20_000 });

    await page.locator(".dl-table tbody .dl-ops button", { hasText: "停用" }).click();
    await page.locator(".modal-dialog.confirm .modal-foot button", { hasText: "停用" }).click();
    await expect(page.locator(".dl-table tbody .dl-status")).toContainText("已停用", { timeout: 20_000 });
    expect((await listVersions()).find((row) => row.id === fixture.id)?.status).toBe("disabled");

    await page.locator(".dl-table tbody .dl-ops button", { hasText: "启用" }).click();
    await page.locator(".modal-dialog.confirm .modal-foot button", { hasText: "启用" }).click();
    await expect(page.locator(".dl-table tbody .dl-status")).toContainText("草稿", { timeout: 20_000 });
    expect((await listVersions()).find((row) => row.id === fixture.id)?.status).toBe("draft");
  });

  test("TC-V10 未引用临时版本可以删除，列表恢复", async ({ page }) => {
    await page.goto("/versions");
    await page.locator(".dl-search input").fill(fixture.name);
    await expect(page.locator(".dl-table tbody tr")).toHaveCount(1, { timeout: 20_000 });

    await page.locator(".dl-table tbody .dl-ops button", { hasText: "删除" }).click();
    await page.locator(".modal-dialog.confirm .modal-foot button", { hasText: "删除" }).click();
    await expect(page.locator(".dl-table tbody .dl-empty")).toContainText("没有符合筛选条件的版本", { timeout: 20_000 });

    const rows = await listVersions();
    expect(rows.some((row) => row.id === fixture.id)).toBe(false);
    fixtureDeleted = true;
    expect(rows.length).toBe(baselineCount - 1);
  });

  test("TC-V12 被规则文档引用的版本不能删除", async () => {
    const suffix = SUFFIX + "-ref";
    const version = await api("/rule-versions", { method: "POST", body: fixturePayload(suffix) });
    expect(version.status).toBe(200);
    const target = version.data;
    const docId = "qa-ref-doc-" + suffix;
    const conn = await connectQa();
    try {
      const body = { name: "QA_REF_" + suffix };
      await conn.query(
        `INSERT INTO rule_document
           (id, jurisdiction, rule_version, kind, name, doc_version, status, title, body, updated_at,
            rule_version_id, revision, updated_by, content_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        [
          docId, "HK", target.version, "exposure_classification", body.name, "0.0.1", "DRAFT",
          "QA reference document", JSON.stringify(body), new Date().toISOString().slice(0, 19).replace("T", " "),
          target.id, "qa-automation", crypto.createHash("sha256").update(JSON.stringify(body)).digest("hex")
        ]
      );

      const blocked = await deleteVersion(target.id);
      expect(blocked.status).toBe(400);
      expect(String(blocked.data?.error || blocked.data?.message || JSON.stringify(blocked.data))).toContain("引用");

      await conn.query("DELETE FROM rule_document WHERE id = ?", [docId]);
      const deleted = await deleteVersion(target.id);
      expect(deleted.status).toBe(200);
    } finally {
      await conn.query("DELETE FROM rule_document WHERE id = ?", [docId]).catch(() => {});
      await deleteVersion(target.id).catch(() => {});
      await conn.end();
    }
  });

  test("TC-V11 重复版本编号被拒绝", async () => {
    const suffix = SUFFIX + "-dup";
    const first = await api("/rule-versions", { method: "POST", body: fixturePayload(suffix) });
    expect(first.status).toBe(200);
    let secondId = "";
    try {
      const payload = fixturePayload(suffix + "-2");
      payload.version = first.data.version;
      const second = await api("/rule-versions", { method: "POST", body: payload });
      if (second.status === 200) secondId = second.data.id;
      expect(second.status).toBe(400);
      expect(String(second.data?.error || second.data?.message || JSON.stringify(second.data))).toContain("版本编号已存在");
    } finally {
      if (secondId) await deleteVersion(secondId);
      await deleteVersion(first.data.id);
    }
  });

  test("TC-V11B 并发重复版本编号只允许一个成功（已知缺陷：缺少数据库唯一索引）", async () => {
    // 修复复核（2026-12-06）：顺序创建/更新已被应用层拦截；但 qa 库尚未应用
    // uk_rule_version_version，并发创建仍会双双成功。数据库迁移后本用例应意外通过，
    // 届时移除 test.fail 标注。
    test.fail(true, "待数据库唯一索引迁移：并发创建仍可重复");

    const suffix = SUFFIX + "-race";
    const created = [];
    try {
      for (let i = 0; i < 3; i += 1) {
        const version = "QA-RACE-" + suffix + "-" + i;
        const a = { ...fixturePayload(suffix + "-a-" + i), id: "rv-qa-race-a-" + suffix + "-" + i, version, name: PREFIX + "并发复核-A-" + suffix + "-" + i };
        const b = { ...fixturePayload(suffix + "-b-" + i), id: "rv-qa-race-b-" + suffix + "-" + i, version, name: PREFIX + "并发复核-B-" + suffix + "-" + i };
        const [ra, rb] = await Promise.all([
          api("/rule-versions", { method: "POST", body: a }),
          api("/rule-versions", { method: "POST", body: b }),
        ]);
        if (ra.status === 200) created.push(a.id);
        if (rb.status === 200) created.push(b.id);
        expect([ra.status, rb.status].sort()).toEqual([200, 400]);
      }
    } finally {
      for (const id of created) await deleteVersion(id);
    }
  });
});
