import { test, expect } from "@playwright/test";
import { installAuth } from "../../fixtures/auth.js";
import { env } from "../../fixtures/env.js";
import { connectQa, readDoc, restoreDoc } from "../../fixtures/qaDb.js";

/**
 * M01 规则页面 · 写路径深度（P1）
 *
 * 覆盖权重规则、缓释规则、产品专属规则的增改删，以及同一文档并发保存的乐观锁。
 * 必须 QA_M01_P1_WRITE_TESTS=1；所有测试数据用 QA-P1- 前缀并在 finally 清理。
 */

const WRITE = process.env.QA_M01_P1_WRITE_TESTS === "1";
const VERSION = "HK-SA-2026.1";
const Q = "?jurisdiction=HK&version=" + encodeURIComponent(VERSION);
const SUFFIX = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);

async function api(pathname, { method = "GET", body } = {}) {
  const response = await fetch(env.apiBase + pathname, {
    method,
    headers: { "content-type": "application/json", "x-rwa-user": "qa-p1" },
    body: body == null ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  return { status: response.status, data };
}

async function remove(pathname) {
  try { await api(pathname, { method: "DELETE" }); } catch { /* ignore */ }
}

test.describe("M01 规则页面 · 写路径深度", () => {
  test.skip(!WRITE, "需要 QA_M01_P1_WRITE_TESTS=1");
  test.describe.configure({ timeout: 120_000 });

  test.beforeEach(async ({ page }) => {
    await installAuth(page);
  });

  test("P1-WRITE-01 旧权重写接口已停写（架构门禁）", async () => {
    const id = "QA-P1-W-" + SUFFIX;
    const result = await api("/weight-rules", {
      method: "POST",
      body: { id, cls: "QA-P1-CLS-" + SUFFIX, cond: "QA", rw: "100%", pri: 999, bank: "", basis: "QA" },
    });
    expect(result.status).toBe(409);
    expect(String(result.data?.error || result.data?.message || "")).toContain("旧配置体系已停止写入");
  });

  test("P1-WRITE-02 旧缓释写接口已停写（架构门禁）", async () => {
    const result = await api("/crm", {
      method: "POST",
      body: {
        id: "QA-P1-CRM-" + SUFFIX, type: "QA", tool: "QA", substitute: "collateral", floorParam: "",
        constraints: { maturity: false, currency: false, correlation: false }, pri: 999,
      },
    });
    expect(result.status).toBe(409);
    expect(String(result.data?.error || result.data?.message || "")).toContain("旧配置体系已停止写入");
  });

  test("P1-WRITE-03 旧产品专属规则写接口已停写（架构门禁）", async () => {
    const result = await api("/product-rules", {
      method: "POST",
      body: {
        id: "QA-P1-PR-" + SUFFIX, product: "hk_corp_loan", name: "QA_P1_RULE", label: "QA",
        priority: 999, version: VERSION, when: "QA", targetClass: "CORPORATE", targetSub: "",
        weight: "100%", clause: "", status: "draft",
      },
    });
    expect(result.status).toBe(409);
    expect(String(result.data?.error || result.data?.message || "")).toContain("旧配置体系已停止写入");
  });

  test("P1-CONC-01 并发保存同一规则文档：一个成功、一个 409（已知缺陷）", async () => {
    test.fail(true, "DEF-20261206-0005：并发保存两个请求都成功，乐观锁非原子");
    const conn = await connectQa();
    let before = null;
    try {
      before = await readDoc(conn, "exposure_classification", "STC_EXPOSURE_CLASSIFICATION");
      expect(before).not.toBeNull();
      const makeBody = (suffix) => {
        const body = JSON.parse(JSON.stringify(before.body));
        body.title = String(body.title || "") + suffix;
        return body;
      };
      const path = "/rule-documents/" + encodeURIComponent(before.id);
      const [a, b] = await Promise.all([
        api(path, { method: "PUT", body: { body: makeBody("-CONC-A"), baseRevision: before.revision } }),
        api(path, { method: "PUT", body: { body: makeBody("-CONC-B"), baseRevision: before.revision } }),
      ]);
      expect([a.status, b.status].sort()).toEqual([200, 409]);
      const rejected = a.status === 409 ? a : b;
      expect(String(rejected.data?.error || rejected.data?.message || "")).toContain("刷新");
    } finally {
      if (before) await restoreDoc(conn, before);
      await conn.end();
    }
  });
});
