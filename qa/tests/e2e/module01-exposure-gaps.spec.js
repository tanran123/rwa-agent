import crypto from "node:crypto";
import { test, expect } from "@playwright/test";
import { installAuth } from "../../fixtures/auth.js";
import { env } from "../../fixtures/env.js";
import { connectQa } from "../../fixtures/qaDb.js";

/**
 * M01 敞口划分 · 补充缺口（TP-18 半配置版本）
 *
 * 构造一个“只有分类规则、没有风险权重规则”的临时版本，验证页面降级。
 * 必须 QA_M01_EXPOSURE_GAP_TESTS=1；执行后删除临时文档和版本。
 */

const GAP = process.env.QA_M01_EXPOSURE_GAP_TESTS === "1";
const SOURCE_VERSION = "HK-SA-2026.1";
const SUFFIX = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);

function api(pathname, { method = "GET", body } = {}) {
  return fetch(env.apiBase + pathname, {
    method,
    headers: { "content-type": "application/json", "x-rwa-user": "qa-m01" },
    body: body == null ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  }).then(async (response) => {
    const text = await response.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
    return { status: response.status, data };
  });
}

test.describe("M01 敞口划分 · 补充缺口", () => {
  test.skip(!GAP, "需要 QA_M01_EXPOSURE_GAP_TESTS=1");
  test.describe.configure({ timeout: 120_000 });

  test.beforeEach(async ({ page }) => {
    await installAuth(page);
  });

  test("TC-19 半配置版本：只有分类规则、没有风险权重规则", async ({ page }) => {
    let versionId = "";
    let docId = "";
    try {
      const created = await api("/rule-versions", {
        method: "POST",
        body: {
          id: "rv-qa-half-" + SUFFIX,
          jurisdiction: "HK",
          version: "QA-HALF-" + SUFFIX,
          name: "QA-HALF 半配置版本",
          ruleType: "资本充足率",
          effectiveFrom: "2026-01-01",
          effectiveTo: null,
          status: "draft",
          institution: "香港分行",
          rulesetFile: "ruleset_hk.json",
          publishedAt: "",
          author: "QA M01",
          changelog: "TP-18 半配置版本",
          actor: "qa-m01",
        },
      });
      expect(created.status).toBe(200);
      versionId = created.data.id;

      const conn = await connectQa();
      try {
        const [rows] = await conn.query(
          "SELECT * FROM rule_document WHERE rule_version = ? AND kind = 'exposure_classification' LIMIT 1",
          [SOURCE_VERSION]
        );
        expect(rows.length).toBe(1);
        const source = rows[0];
        const body = typeof source.body === "string" ? JSON.parse(source.body) : source.body;
        docId = "QA-HALF-CLS-" + SUFFIX;
        const hash = crypto.createHash("sha256").update(JSON.stringify(body)).digest("hex");
        await conn.query(
          `INSERT INTO rule_document
             (id, jurisdiction, rule_version, kind, name, doc_version, status, title, body, updated_at,
              rule_version_id, revision, updated_by, content_hash)
           VALUES (?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?, ?, ?, 1, 'qa-m01', ?)`,
          [
            docId, "HK", created.data.version, source.kind, source.name, source.doc_version,
            source.title, JSON.stringify(body), new Date().toISOString(), versionId, hash
          ]
        );
      } finally {
        await conn.end();
      }

      await page.goto("/exposure-config?jurisdiction=HK&version=" + encodeURIComponent(created.data.version));
      await expect(page.locator(".notice.warn").first()).toContainText(
        "当前版本还没有同时配置分类规则和风险权重规则",
        { timeout: 20_000 }
      );
      await expect(page.locator(".xp-tabs")).toHaveCount(0);
      await expect(page.locator(".xp-lane")).toHaveCount(0);
      await expect(page.locator(".notice.danger")).toHaveCount(0);
    } finally {
      if (docId) {
        const conn = await connectQa();
        try { await conn.query("DELETE FROM rule_document WHERE id = ?", [docId]); } finally { await conn.end(); }
      }
      if (versionId) await api("/rule-versions/" + encodeURIComponent(versionId), { method: "DELETE" });
    }
  });
});
