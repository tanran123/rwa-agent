import { test, expect } from "@playwright/test";
import { env } from "../../fixtures/env.js";
import { connectQa, readDoc, restoreDoc, readVersionStatus, setVersionStatus, VERSION } from "../../fixtures/qaDb.js";

/**
 * V3.5 规则文档写路径：risk_weight / data_standard / product_registry / data_mapping。
 *
 * 旧 weight-rules、crm、product-rules、exposure-tree 写接口已统一 409；
 * V3.5 的 /rule-documents 才是唯一写入口。本组用“无内容变更保存”验证写权限、
 * 修订号和只读门禁，每条 finally 还原文档/版本。
 *
 * 必须 QA_M01_V35_WRITE_TESTS=1。
 */

const WRITE = process.env.QA_M01_V35_WRITE_TESTS === "1";
const VALID_KINDS = ["risk_weight", "data_standard", "product_registry"];
const ALL_KINDS = [...VALID_KINDS, "data_mapping"];

async function api(pathname, { method = "GET", body } = {}) {
  const response = await fetch(env.apiBase + pathname, {
    method,
    headers: { "content-type": "application/json", "x-rwa-user": "qa-v35" },
    body: body == null ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  return { status: response.status, data };
}

async function docsOf(conn, kind) {
  const [rows] = await conn.query(
    "SELECT name FROM rule_document WHERE rule_version = ? AND kind = ? ORDER BY name",
    [VERSION, kind]
  );
  return rows.map((row) => row.name);
}

test.describe("M01 V3.5 规则文档写路径", () => {
  test.skip(!WRITE, "需要 QA_M01_V35_WRITE_TESTS=1");
  test.describe.configure({ timeout: 180_000 });

  test("P1-V35-01 三类文档保存成功且可还原", async () => {
    const conn = await connectQa();
    const checked = [];
    try {
      for (const kind of VALID_KINDS) {
        const names = await docsOf(conn, kind);
        expect(names.length, kind + " 应至少有一份文档").toBeGreaterThan(0);
        for (const name of names) {
          const before = await readDoc(conn, kind, name);
          expect(before, kind + "/" + name).not.toBeNull();
          const saved = await api("/rule-documents/" + encodeURIComponent(before.id), {
            method: "PUT",
            body: { body: before.body, baseRevision: before.revision },
          });
          expect(saved.status, kind + "/" + name + " 保存应 200").toBe(200);

          const after = await readDoc(conn, kind, name);
          expect(after.revision, kind + "/" + name + " revision+1").toBe(Number(before.revision) + 1);

          await restoreDoc(conn, before);
          const restored = await readDoc(conn, kind, name);
          expect(restored.revision, kind + "/" + name + " revision 已还原").toBe(Number(before.revision));
          expect(restored.title, kind + "/" + name + " title 已还原").toBe(before.title);
          checked.push(kind + "/" + name);
        }
      }
    } finally {
      await conn.end();
    }
    console.log("V3.5 文档写路径通过：", checked.length, "份");
  });

  test("P1-V35-02 已发布版本：四类文档均拒绝写入", async () => {
    const conn = await connectQa();
    let version = null;
    try {
      version = await readVersionStatus(conn);
      expect(version.status).toBe("draft");
      await setVersionStatus(conn, version.id, "published");
      for (const kind of ALL_KINDS) {
        const names = await docsOf(conn, kind);
        const before = await readDoc(conn, kind, names[0]);
        const rejected = await api("/rule-documents/" + encodeURIComponent(before.id), {
          method: "PUT",
          body: { body: before.body, baseRevision: before.revision },
        });
        expect(rejected.status, kind + " 已发布应 409").toBe(409);
        expect(String(rejected.data?.error || rejected.data?.message || "")).toContain("已发布");
        const after = await readDoc(conn, kind, names[0]);
        expect(after.revision, kind + " 已发布 revision 不变").toBe(Number(before.revision));
      }
    } finally {
      if (version) await setVersionStatus(conn, version.id, version.status);
      await conn.end();
    }
  });

  test("P1-V35-03 data_mapping 当前结构校验不通过（已知缺陷 DEF-20261206-0007）", async () => {
    test.fail(true, "DEF-20261206-0007：data_mapping 目标字段不在分类/权重文档中，V3.5 无法保存");
    const conn = await connectQa();
    const results = [];
    try {
      const names = await docsOf(conn, "data_mapping");
      expect(names.length).toBe(8);
      for (const name of names) {
        const before = await readDoc(conn, "data_mapping", name);
        const response = await api("/rule-documents/" + encodeURIComponent(before.id), {
          method: "PUT",
          body: { body: before.body, baseRevision: before.revision },
        });
        results.push({ name, status: response.status, error: String(response.data?.error || response.data?.message || "").slice(0, 200) });
        if (response.status === 200) await restoreDoc(conn, before);
      }
      await test.info().attach("data-mapping-save-results", { body: JSON.stringify(results, null, 2), contentType: "application/json" });
      expect(results.every((item) => item.status === 200), "所有 data_mapping 应可保存").toBe(true);
    } finally {
      await conn.end();
    }
  });
});
