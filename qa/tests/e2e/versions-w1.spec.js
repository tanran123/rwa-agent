import crypto from "node:crypto";
import { test, expect } from "@playwright/test";
import { installAuth } from "../../fixtures/auth.js";
import { env } from "../../fixtures/env.js";
import { connectQa } from "../../fixtures/qaDb.js";

/**
 * W1：/versions 发布链路与状态机（P0）
 *
 * 安全约束：
 *  - 必须显式设置 QA_VERSION_W1_TESTS=1；
 *  - 只创建/操作 QA-W1- 前缀的临时版本；
 *  - 不发布、不停用、不删除任何业务版本；
 *  - 合成“已发布”状态只用于测试只读/撤回/停用逻辑，不代表真实发布；
 *  - TC-V13 需要完整配置的可发布测试版本；QA 库没有时明确 skip 为 BLOCKED。
 */

const W1 = process.env.QA_VERSION_W1_TESTS === "1";
const PREFIX = "QA-W1-";
const SUFFIX = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);

function api(pathname, { method = "GET", body } = {}) {
  return fetch(env.apiBase + pathname, {
    method,
    headers: { "content-type": "application/json", "x-rwa-user": "qa-w1" },
    body: body == null ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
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

function payload(suffix, overrides = {}) {
  return {
    id: "rv-qa-w1-" + suffix,
    jurisdiction: "HK",
    version: "QA-W1-" + suffix,
    name: PREFIX + suffix,
    ruleType: "资本充足率",
    effectiveFrom: "2026-01-01",
    effectiveTo: null,
    status: "draft",
    institution: "香港分行",
    rulesetFile: "ruleset_hk.json",
    publishedAt: "",
    author: "QA W1",
    changelog: "W1 临时测试版本",
    actor: "qa-w1",
    ...overrides,
  };
}

async function createVersion(suffix, overrides = {}) {
  const result = await api("/rule-versions", { method: "POST", body: payload(suffix, overrides) });
  expect(result.status).toBe(200);
  return result.data;
}

async function deleteVersion(id) {
  return api("/rule-versions/" + encodeURIComponent(id), { method: "DELETE" });
}

async function cleanupVersion(id) {
  try {
    const conn = await connectQa();
    try {
      await conn.query("DELETE FROM rule_config_snapshot_item WHERE snapshot_id IN (SELECT id FROM rule_config_snapshot WHERE rule_version_id = ?)", [id]);
      await conn.query("DELETE FROM rule_config_snapshot WHERE rule_version_id = ?", [id]);
    } finally { await conn.end(); }
  } catch { /* ignore */ }
  return deleteVersion(id);
}

async function cleanupStale() {
  const rows = await listVersions();
  const stale = rows.filter((row) => row.name.startsWith(PREFIX) || row.id.startsWith("rv-qa-w1-"));
  for (const row of stale) await cleanupVersion(row.id);
  const left = (await listVersions()).filter((row) => row.name.startsWith(PREFIX) || row.id.startsWith("rv-qa-w1-"));
  return left;
}

/** 创建临时版本并合成“已发布 + PUBLISHED 快照”状态。 */
async function createSyntheticPublished(suffix) {
  const row = await createVersion(suffix);
  const snapshotId = "QA-W1-SNAP-" + suffix;
  const conn = await connectQa();
  try {
    await conn.query(
      `INSERT INTO rule_config_snapshot
         (id, rule_version_id, jurisdiction, framework, version, snapshot_no, config_hash, status, created_by, created_at)
       VALUES (?, ?, ?, 'CAR', ?, 1, ?, 'PUBLISHED', 'qa-w1', ?)`,
      [snapshotId, row.id, row.jurisdiction, row.version, "0".repeat(64), new Date().toISOString()]
    );
    await conn.query(
      `UPDATE rule_version
          SET status = 'published', config_status = 'PUBLISHED', published_snapshot_id = ?,
              published_at = ?, validated_at = ?, revision = revision + 1, updated_at = ?
        WHERE id = ?`,
      [snapshotId, new Date().toISOString(), new Date().toISOString(), new Date().toISOString(), row.id]
    );
  } finally { await conn.end(); }
  return { row, id: row.id, version: row.version, snapshotId };
}

async function readVersionRow(id) {
  const conn = await connectQa();
  try {
    const [rows] = await conn.query("SELECT * FROM rule_version WHERE id = ?", [id]);
    return rows[0] || null;
  } finally { await conn.end(); }
}

async function snapshotStatus(snapshotId) {
  const conn = await connectQa();
  try {
    const [rows] = await conn.query("SELECT status FROM rule_config_snapshot WHERE id = ?", [snapshotId]);
    return rows[0] ? rows[0].status : "";
  } finally { await conn.end(); }
}

async function uniqueIndexExists() {
  const conn = await connectQa();
  try {
    const [rows] = await conn.query("SHOW INDEX FROM rule_version WHERE Key_name = 'uk_rule_version_version'");
    return rows.length > 0;
  } finally { await conn.end(); }
}

test.describe("M01 /versions 发布链路与状态机 · W1", () => {
  test.skip(!W1, "需要 QA_VERSION_W1_TESTS=1");
  test.describe.configure({ timeout: 120_000 });

  test.beforeAll(async () => {
    const left = await cleanupStale();
    if (left.length) throw new Error("存在无法清理的 W1 测试版本：" + left.length);
  });

  test.afterAll(async () => {
    const left = await cleanupStale();
    if (left.length) console.error("仍有 W1 测试版本残留：", left.length);
  });

  test.beforeEach(async ({ page }) => {
    await installAuth(page);
  });

  test("TC-V13 发布成功与发布快照（BLOCKED：缺少完整配置测试版本）", async () => {
    const rows = await listVersions();
    let candidate = null;
    for (const row of rows) {
      if (row.status !== "draft") continue;
      if (!row.id.startsWith("rv-qa-")) continue; // 只允许测试版本
      const validation = await api("/rule-versions/" + encodeURIComponent(row.id) + "/validate", { method: "POST" });
      if (validation.status === 200 && validation.data?.ok === true) { candidate = row; break; }
    }
    test.skip(!candidate, "QA 库没有完整配置的可发布测试版本；需先准备测试种子或克隆库，TC-V13 暂为 BLOCKED");

    const published = await api("/rule-versions/" + encodeURIComponent(candidate.id) + "/publish", { method: "POST" });
    expect(published.status).toBe(200);
    const snapshotId = published.data?.snapshot?.id || "";
    expect(snapshotId).not.toBe("");
    const row = await readVersionRow(candidate.id);
    expect(row.status).toBe("published");
    expect(row.config_status).toBe("PUBLISHED");
    expect(row.published_snapshot_id).toBe(snapshotId);
    expect(await snapshotStatus(snapshotId)).toBe("PUBLISHED");
    await cleanupVersion(candidate.id);
  });

  test("TC-V14 已发布版本必须只读（接口 + 页面）", async ({ page }) => {
    test.fail(true, "DEF-20261206-0001：已发布版本仍可被接口和页面编辑");
    const target = await createSyntheticPublished(SUFFIX + "-ro");
    try {
      const body = payload(SUFFIX + "-ro", { id: target.id, version: target.version, name: PREFIX + "已发布改名-" + SUFFIX });
      const updated = await api("/rule-versions/" + encodeURIComponent(target.id), { method: "PUT", body });
      expect.soft(updated.status).toBe(400);
      expect.soft(String(updated.data?.error || updated.data?.message || "")).toMatch(/已发布|只读|不能修改/);

      await page.goto("/versions/" + encodeURIComponent(target.id) + "/workbench");
      await expect(page.locator("h1")).toContainText("监管规则维护工作台", { timeout: 30_000 });
      await expect.soft(page.getByRole("button", { name: "编辑版本信息" })).toHaveCount(0);
    } finally {
      await cleanupVersion(target.id);
    }
  });

  test("TC-V15 撤回发布：状态、快照与配置状态", async () => {
    const target = await createSyntheticPublished(SUFFIX + "-wd");
    try {
      const result = await api("/rule-versions/" + encodeURIComponent(target.id) + "/withdraw", { method: "POST" });
      expect(result.status).toBe(200);
      const row = await readVersionRow(target.id);
      expect(row.status).toBe("draft");
      expect(row.config_status).toBe("CONFIGURING");
      expect(row.published_snapshot_id).toBe("");
      expect(await snapshotStatus(target.snapshotId)).toBe("SUPERSEDED");
    } finally {
      await cleanupVersion(target.id);
    }
  });

  test("TC-V16 已发布版本被直接停用时，发布快照必须一致", async () => {
    test.fail(true, "DEF-20261206-0002：停用已发布版本未清理 PUBLISHED 快照和 published_snapshot_id");
    const target = await createSyntheticPublished(SUFFIX + "-dis");
    try {
      const body = payload(SUFFIX + "-dis", { id: target.id, version: target.version, status: "disabled" });
      const result = await api("/rule-versions/" + encodeURIComponent(target.id), { method: "PUT", body });
      expect(result.status).toBe(200);
      const row = await readVersionRow(target.id);
      expect(row.status).toBe("disabled");
      // 一致性要求：停用后不能继续挂着“已发布”快照
      expect(row.published_snapshot_id).toBe("");
      expect(await snapshotStatus(target.snapshotId)).not.toBe("PUBLISHED");
    } finally {
      await cleanupVersion(target.id);
    }
  });

  test("TC-V16b 已被取代版本可被停用并恢复为草稿（观察项）", async () => {
    const row = await createVersion(SUFFIX + "-sup");
    try {
      const conn = await connectQa();
      try {
        await conn.query("UPDATE rule_version SET status = 'superseded' WHERE id = ?", [row.id]);
      } finally { await conn.end(); }

      const disabled = await api("/rule-versions/" + encodeURIComponent(row.id), {
        method: "PUT",
        body: payload(SUFFIX + "-sup", { id: row.id, version: row.version, status: "disabled" }),
      });
      expect(disabled.status).toBe(200);
      expect((await readVersionRow(row.id)).status).toBe("disabled");

      const draft = await api("/rule-versions/" + encodeURIComponent(row.id), {
        method: "PUT",
        body: payload(SUFFIX + "-sup", { id: row.id, version: row.version, status: "draft" }),
      });
      expect(draft.status).toBe(200);
      expect((await readVersionRow(row.id)).status).toBe("draft");
    } finally {
      await cleanupVersion(row.id);
    }
  });

  test("TC-V17 不允许通过接口直接创建/更新为已发布", async () => {
    test.fail(true, "DEF-20261206-0003：接口可直接创建/更新为 published，绕过校验和发布快照");
    const created = await api("/rule-versions", { method: "POST", body: payload(SUFFIX + "-api", { status: "published" }) });
    if (created.status === 200) await cleanupVersion(created.data.id);
    expect(created.status).toBe(400);

    const draft = await createVersion(SUFFIX + "-api-up");
    try {
      const updated = await api("/rule-versions/" + encodeURIComponent(draft.id), {
        method: "PUT",
        body: payload(SUFFIX + "-api-up", { id: draft.id, version: draft.version, status: "published" }),
      });
      expect(updated.status).toBe(400);
    } finally {
      await cleanupVersion(draft.id);
    }
  });

  test("TC-V20 未发布版本不能创建正式计量任务", async () => {
    const row = await createVersion(SUFFIX + "-task");
    try {
      const result = await api("/rwa-tasks", {
        method: "POST",
        body: {
          name: PREFIX + "TASK-" + SUFFIX,
          jurisdiction: "HK",
          version: row.version,
          institution: "香港分行",
          baseDate: "2026-12-31",
        },
      });
      expect(result.status).toBe(400);
      expect(String(result.data?.error || result.data?.message || "")).toMatch(/未发布|还没有发布正式配置快照|规则配置不完整/);
    } finally {
      await cleanupVersion(row.id);
    }
  });

  test("TC-V19 删除引用保护：覆盖全部引用类型", async () => {
    const types = ["product_type", "ead_product_config", "product_exposure_rule", "measure_batch", "rule_document", "rule_config_snapshot", "rwa_task"];
    for (const type of types) {
      const tag = crypto.createHash("sha1").update(SUFFIX + type).digest("hex").slice(0, 8);
      const row = await createVersion(SUFFIX + "-" + tag);
      const conn = await connectQa();
      try {
        if (type === "product_type") {
          await conn.query(
            "INSERT INTO product_type (code,label,icon,color,description,rule_version,onboarding,sample_count,source_system) VALUES (?,?,?,?,?,?,?,?,?)",
            ["QAP" + tag, "QA", "Q", "#000000", "QA reference", row.version, "QA", 0, "QA"]
          );
        } else if (type === "ead_product_config") {
          await conn.query(
            "INSERT INTO ead_product_config (rule_version_id,product_code,needed,reason,side,version,decision_status,revision,status,updated_by,updated_at) VALUES (?,?,1,'',NULL,?,'UNDECIDED',1,'APPROVED','qa-w1',?)",
            [row.id, "QAE" + tag, row.version, new Date().toISOString()]
          );
        } else if (type === "product_exposure_rule") {
          await conn.query(
            "INSERT INTO product_exposure_rule (id,product_code,rule_name,label,priority,version,when_text,target_class,target_sub,weight_text,clause_id,status) VALUES (?,?,?,?,1,?,?,?,?,?,'','ACTIVE')",
            ["QAX" + tag, "QAE" + tag, "QA", "QA", row.version, "QA", "CORPORATE", "", ""]
          );
        } else if (type === "measure_batch") {
          await conn.query(
            "INSERT INTO measure_batch (id,name,institution,jurisdiction,version,base_date,created_at,status,rule_version_id,snapshot_id) VALUES (?,?,?,?,?,?,?,?,?,?)",
            ["QAB" + tag, "QA_W1_BATCH_" + tag, "香港分行", "HK", row.version, "2026-12-31", new Date().toISOString(), "DRAFT", row.id, ""]
          );
        } else if (type === "rule_document") {
          const body = { name: "QA_W1_DOC_" + tag };
          await conn.query(
            `INSERT INTO rule_document
               (id,jurisdiction,rule_version,kind,name,doc_version,status,title,body,updated_at,rule_version_id,revision,updated_by,content_hash)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,1,?,?)`,
            ["QA_DOC_" + tag, "HK", row.version, "exposure_classification", body.name, "0.0.1", "DRAFT", "QA", JSON.stringify(body), new Date().toISOString(), row.id, "qa-w1", crypto.createHash("sha256").update(JSON.stringify(body)).digest("hex")]
          );
        } else if (type === "rule_config_snapshot") {
          await conn.query(
            "INSERT INTO rule_config_snapshot (id,rule_version_id,jurisdiction,framework,version,snapshot_no,config_hash,status,created_by,created_at) VALUES (?,?,?,?,?,1,?,?,?,?)",
            ["QA_SNAP_" + tag, row.id, "HK", "CAR", row.version, "0".repeat(64), "PUBLISHED", "qa-w1", new Date().toISOString()]
          );
        } else if (type === "rwa_task") {
          await conn.query(
            "INSERT INTO rwa_task (id,name,institution,jurisdiction,version,base_date,created_at,updated_at,rule_version_id,snapshot_id) VALUES (?,?,?,?,?,?,?,?,?,?)",
            ["QAT" + tag, "QA_W1_TASK_" + tag, "香港分行", "HK", row.version, "2026-12-31", new Date().toISOString(), new Date().toISOString(), row.id, ""]
          );
        }

        const blocked = await deleteVersion(row.id);
        expect(blocked.status, type + " 应阻止删除").toBe(400);
        expect(String(blocked.data?.error || blocked.data?.message || "")).toContain("引用");
      } finally {
        await conn.query("DELETE FROM product_type WHERE code = ?", ["QAP" + tag]).catch(() => {});
        await conn.query("DELETE FROM ead_product_config WHERE rule_version_id = ? AND product_code = ?", [row.id, "QAE" + tag]).catch(() => {});
        await conn.query("DELETE FROM product_exposure_rule WHERE id = ?", ["QAX" + tag]).catch(() => {});
        await conn.query("DELETE FROM measure_batch WHERE id = ?", ["QAB" + tag]).catch(() => {});
        await conn.query("DELETE FROM rule_document WHERE id = ?", ["QA_DOC_" + tag]).catch(() => {});
        await conn.query("DELETE FROM rule_config_snapshot WHERE id = ?", ["QA_SNAP_" + tag]).catch(() => {});
        await conn.query("DELETE FROM rwa_task WHERE id = ?", ["QAT" + tag]).catch(() => {});
        await conn.end();
        await cleanupVersion(row.id);
      }
    }
  });

  test("TC-V11B 并发重复版本编号：数据库唯一索引存在时才执行", async () => {
    const hasIndex = await uniqueIndexExists();
    test.skip(!hasIndex, "rwa_qa 缺少 uk_rule_version_version；待迁移后执行并发用例");

    const suffix = SUFFIX + "-race";
    const created = [];
    try {
      for (let i = 0; i < 3; i += 1) {
        const version = "QA-W1-RACE-" + suffix + "-" + i;
        const a = payload(suffix + "-a-" + i, { id: "rv-qa-w1-race-a-" + suffix + "-" + i, version, name: PREFIX + "RACE-A-" + suffix + "-" + i });
        const b = payload(suffix + "-b-" + i, { id: "rv-qa-w1-race-b-" + suffix + "-" + i, version, name: PREFIX + "RACE-B-" + suffix + "-" + i });
        const [ra, rb] = await Promise.all([
          api("/rule-versions", { method: "POST", body: a }),
          api("/rule-versions", { method: "POST", body: b }),
        ]);
        if (ra.status === 200) created.push(a.id);
        if (rb.status === 200) created.push(b.id);
        expect([ra.status, rb.status].sort()).toEqual([200, 400]);
      }
    } finally {
      for (const id of created) await cleanupVersion(id);
    }
  });
});
