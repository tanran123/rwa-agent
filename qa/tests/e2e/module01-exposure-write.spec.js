import { test, expect } from "@playwright/test";
import { installAuth } from "../../fixtures/auth.js";
import { env } from "../../fixtures/env.js";
import {
  connectQa, readDoc, readVersionStatus, setVersionStatus, restoreDoc, VERSION
} from "../../fixtures/qaDb.js";

/**
 * 模块 01 · 敞口划分 · 状态构造与写入组
 *
 * 覆盖测试点：TP-10（校验）/ TP-11（保存刷新）/ TP-12（乐观锁）/ TP-13（已发布只读）
 *            / TP-14（缓存）/ TP-15+16（关联完整性）/ TP-17（兜底可见性）
 *
 * 写入走真实 HTTP 接口，断言同时看接口、数据库和页面；每个用例 finally 里还原。
 */

const CLASS_NAME = "STC_EXPOSURE_CLASSIFICATION";
const PAGE = "/exposure-config?jurisdiction=HK&version=" + encodeURIComponent(VERSION);

/** 清掉历史运行可能留下的 -QA / -CACHE 标题后缀，保证写路径从干净基线开始。 */
async function normalizeClassificationTitle() {
  const conn = await connectQa();
  try {
    const doc = await readDoc(conn, "exposure_classification", CLASS_NAME);
    const columnTitle = String((doc && doc.title) || "");
    const bodyTitle = String((doc && doc.body && doc.body.title) || "");
    if (!/(-QA|-CACHE)+$/.test(columnTitle) && !/(-QA|-CACHE)+$/.test(bodyTitle)) return;
    const cleanColumn = columnTitle.replace(/(-QA|-CACHE)+$/g, "");
    const cleanBody = bodyTitle.replace(/(-QA|-CACHE)+$/g, "");
    const body = JSON.parse(JSON.stringify(doc.body));
    body.title = cleanBody || cleanColumn;
    const response = await fetch(env.apiBase + "/rule-documents/" + encodeURIComponent(doc.id), {
      method: "PUT",
      headers: { "content-type": "application/json", "x-rwa-user": "qa-suite" },
      body: JSON.stringify({ body, baseRevision: doc.revision })
    });
    if (!response.ok) throw new Error("清理分类文档标题失败：HTTP " + response.status);
  } finally {
    await conn.end();
  }
}

async function apiPost(request, path, data) {
  return request.post(env.apiBase + path, { data });
}
async function apiPut(request, path, data) {
  return request.put(env.apiBase + path, { data });
}

test.describe("模块 01 敞口划分 · 状态与写入", () => {
  test.describe.configure({ timeout: 120_000 });
  test.beforeAll(normalizeClassificationTitle);
  test.afterAll(normalizeClassificationTitle);

  test.beforeEach(async ({ page }) => {
    await installAuth(page);
  });

  test("TC-11 校验能发现问题且不写库", async ({ request }) => {
    const conn = await connectQa();
    try {
      const before = await readDoc(conn, "exposure_classification", CLASS_NAME);
      expect(before).not.toBeNull();

      // 原样校验应通过
      const ok = await apiPost(request, "/rule-documents/validate", {
        kind: "exposure_classification",
        body: before.body,
        jurisdiction: "HK",
        ruleVersion: VERSION
      });
      expect(ok.status()).toBe(200);
      const okPayload = await ok.json();
      expect(okPayload.ok).toBe(true);

      // 破坏必填结构后应报错
      const broken = JSON.parse(JSON.stringify(before.body));
      broken.name = "lower_case_name";
      const bad = await apiPost(request, "/rule-documents/validate", {
        kind: "exposure_classification",
        body: broken,
        jurisdiction: "HK",
        ruleVersion: VERSION
      });
      expect(bad.status()).toBe(200);
      const badPayload = await bad.json();
      expect(badPayload.ok).toBe(false);
      expect(badPayload.errors.length).toBeGreaterThan(0);
      expect(badPayload.errors.join(" ")).toContain("name");

      // 数据库一字未改
      const after = await readDoc(conn, "exposure_classification", CLASS_NAME);
      expect(after.revision).toBe(before.revision);
      expect(after.content_hash).toBe(before.content_hash);
      expect(after.updated_at).toBe(before.updated_at);
    } finally {
      await conn.end();
    }
  });

  test("TC-12 保存成功后接口与页面都能看到新内容", async ({ request, page }) => {
    const conn = await connectQa();
    let before = null;
    try {
      before = await readDoc(conn, "exposure_classification", CLASS_NAME);

      const next = JSON.parse(JSON.stringify(before.body));
      next.title = String(next.title || "") + "-QA";

      const response = await apiPut(request, "/rule-documents/" + encodeURIComponent(before.id), {
        body: next,
        baseRevision: before.revision
      });
      expect(response.status()).toBe(200);
      const saved = await response.json();
      expect(saved.revision).toBe(Number(before.revision) + 1);

      const after = await readDoc(conn, "exposure_classification", CLASS_NAME);
      expect(after.revision).toBe(Number(before.revision) + 1);
      expect(after.content_hash).not.toBe(before.content_hash);

      // 缓存应已失效：overview 返回新标题
      const overview = await request.get(
        env.apiBase + "/exposure-overview?jurisdiction=HK&version=" + encodeURIComponent(VERSION)
      );
      expect(overview.status()).toBe(200);
      const payload = await overview.json();
      expect(String(payload.classification.title || "")).toContain("-QA");

      // 页面刷新后 JSON 配置里能看到改动
      await page.goto(PAGE);
      await expect(page.locator(".xp-tabs")).toBeVisible({ timeout: 20_000 });
      await page.locator(".xp-tabs button", { hasText: "JSON 配置" }).click();
      await expect(page.locator(".jw-body")).toBeVisible({ timeout: 20_000 });
      await expect(page.locator(".jw-body")).toContainText("-QA", { timeout: 20_000 });
    } finally {
      if (before) await restoreDoc(conn, before);
      await conn.end();
    }
  });

  test("TC-13 已发布版本：接口拒绝写入", async ({ request, page }) => {
    const conn = await connectQa();
    let version = null;
    try {
      version = await readVersionStatus(conn);
      expect(version.status).toBe("draft");
      const doc = await readDoc(conn, "exposure_classification", CLASS_NAME);

      await setVersionStatus(conn, version.id, "published");

      // 页面应显示只读
      await page.goto(PAGE);
      await expect(page.locator(".xp-tabs")).toBeVisible({ timeout: 20_000 });
      await page.locator(".xp-tabs button", { hasText: "JSON 配置" }).click();
      await expect(page.locator(".tag.muted, .tag.warn").filter({ hasText: "已发布只读" })).toBeVisible({ timeout: 20_000 });

      // 接口必须拒绝
      const response = await apiPut(request, "/rule-documents/" + encodeURIComponent(doc.id), {
        body: doc.body,
        baseRevision: doc.revision
      });
      expect(response.status()).toBe(409);
      const payload = await response.json();
      expect(String(payload.error || "")).toContain("已发布");
    } finally {
      if (version) await setVersionStatus(conn, version.id, version.status);
      await conn.end();
    }
  });

  test("TC-14 乐观锁：旧修订号保存被拒绝", async ({ request }) => {
    const conn = await connectQa();
    try {
      const doc = await readDoc(conn, "exposure_classification", CLASS_NAME);
      const stale = Number(doc.revision) - 1;
      const response = await apiPut(request, "/rule-documents/" + encodeURIComponent(doc.id), {
        body: doc.body,
        baseRevision: stale
      });
      expect(response.status()).toBe(409);
      const payload = await response.json();
      expect(String(payload.error || "")).toContain("刷新");

      const after = await readDoc(conn, "exposure_classification", CLASS_NAME);
      expect(after.revision).toBe(doc.revision);
      expect(after.content_hash).toBe(doc.content_hash);
    } finally {
      await conn.end();
    }
  });

  test("TC-15 缓存：写前一致、写后立即失效", async ({ request }) => {
    const conn = await connectQa();
    let before = null;
    try {
      before = await readDoc(conn, "exposure_classification", CLASS_NAME);
      const url = env.apiBase + "/exposure-overview?jurisdiction=HK&version=" + encodeURIComponent(VERSION);

      const first = await (await request.get(url)).json();
      const second = await (await request.get(url)).json();
      // 未写库时两次结果必须一致
      expect(second.classification.title).toBe(first.classification.title);
      expect(second.version.revision).toBe(first.version.revision);

      const next = JSON.parse(JSON.stringify(before.body));
      next.title = String(next.title || "") + "-CACHE";
      const saved = await apiPut(request, "/rule-documents/" + encodeURIComponent(before.id), {
        body: next,
        baseRevision: before.revision
      });
      expect(saved.status()).toBe(200);

      const third = await (await request.get(url)).json();
      expect(String(third.classification.title || "")).toContain("-CACHE");
    } finally {
      if (before) await restoreDoc(conn, before);
      await conn.end();
    }
  });

  test("TC-16 参数表与名单的引用完整性", async () => {
    const conn = await connectQa();
    try {
      const cls = await readDoc(conn, "exposure_classification", CLASS_NAME);
      const wgt = await readDoc(conn, "risk_weight", "STC_RISK_WEIGHT");

      const [tableRows] = await conn.query(
        "SELECT DISTINCT table_id FROM rule_parameter_table WHERE rule_version_id='rv-hk-2026-1' OR rule_version_id=''"
      );
      const [listRows] = await conn.query(
        "SELECT DISTINCT list_id FROM rule_list WHERE rule_version_id='rv-hk-2026-1' OR rule_version_id=''"
      );
      const knownTables = new Set(tableRows.map((row) => row.table_id));
      const knownLists = new Set(listRows.map((row) => row.list_id));

      const collectTables = (doc) => {
        const refs = new Set();
        const scanCond = (cond) => {
          if (!cond || typeof cond !== "object") return;
          if (cond.param_ref) refs.add(String(cond.param_ref).split("#")[0]);
          (cond.all || []).forEach(scanCond);
          (cond.any || []).forEach(scanCond);
          if (cond.not) scanCond(cond.not);
        };
        const scanNode = (node) => {
          if (!node || typeof node !== "object") return;
          if (node.parameter_lookup) refs.add(node.parameter_lookup.table_id);
          scanCond(node.when);
          (node.children || []).forEach(scanNode);
        };
        (doc.fields || []).forEach((field) => {
          (field.parameter_refs || []).forEach((id) => refs.add(String(id).split("#")[0]));
          const derivation = field.derivation;
          if (derivation) {
            [derivation.table_id, derivation.bands_table, derivation.parameter_ref]
              .filter(Boolean)
              .forEach((id) => refs.add(String(id).split("#")[0]));
            (derivation.parameter_refs || []).forEach((id) => refs.add(String(id)));
            scanCond(derivation.when);
            (derivation.cases || []).forEach((item) => scanCond(item.when));
          }
        });
        (doc.rules || []).forEach(scanNode);
        return refs;
      };

      const tables = new Set([...collectTables(cls.body), ...collectTables(wgt.body)]);
      const lists = new Set();
      [cls.body, wgt.body].forEach((doc) => {
        (doc.lists || []).forEach((item) => item && item.list_id && lists.add(item.list_id));
      });

      const missingTables = [...tables].filter((id) => !knownTables.has(id));
      const missingLists = [...lists].filter((id) => !knownLists.has(id));
      expect(missingTables, "引用了库中不存在的参数表：" + missingTables.join(", ")).toEqual([]);
      expect(missingLists, "引用了库中不存在的名单：" + missingLists.join(", ")).toEqual([]);

      // 文档声明的 tables 与库中表应互相覆盖（当前基线：声明 22，库中 23，多出 T_STC_CCF）
      const declared = new Set();
      [cls.body, wgt.body].forEach((doc) => (doc.tables || []).forEach((item) => item.table_id && declared.add(item.table_id)));
      const unusedInDb = [...knownTables].filter((id) => !declared.has(id));
      expect(unusedInDb.sort()).toEqual(["T_STC_CCF"]);
    } finally {
      await conn.end();
    }
  });

  test("TC-17 兜底规则存在，并在三个图形视图可见", async ({ page }) => {
    const conn = await connectQa();
    try {
      const cls = await readDoc(conn, "exposure_classification", CLASS_NAME);
      const wgt = await readDoc(conn, "risk_weight", "STC_RISK_WEIGHT");

      // ① 数据里确实有兜底
      expect(cls.body.otherwise).toBeTruthy();
      expect(cls.body.otherwise.exposure_class).toBe("OTHER");
      expect(wgt.body.otherwise).toBeTruthy();
      expect(wgt.body.otherwise.risk_weight).toBeNull();

      // ② 三个图形视图都显示兜底说明
      await page.goto(PAGE);
      await expect(page.locator(".xp-tabs")).toBeVisible({ timeout: 20_000 });

      for (const view of ["规则全景", "分类矩阵", "规则流程图"]) {
        await page.locator(".xp-tabs button", { hasText: view }).click();
        await page.waitForTimeout(600);
        const body = await page.locator("main").innerText();
        expect(body, view + " 应显示兜底说明").toContain("兜底");
      }

      // ③ 只有 JSON 配置视图能看到 otherwise 原文
      await page.locator(".xp-tabs button", { hasText: "JSON 配置" }).click();
      await expect(page.locator(".jw-body")).toBeVisible({ timeout: 20_000 });
    } finally {
      await conn.end();
    }
  });
});
