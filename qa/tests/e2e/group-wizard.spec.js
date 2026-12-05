import { test, expect } from "@playwright/test";
import { installAuth, installMockSessions } from "../../fixtures/auth.js";
import { env, productWorkbenchUrl } from "../../fixtures/env.js";
import { assertLegalDecision } from "../../fixtures/decision-types.js";

const storageKey = "rwa.productGroupWizard." + env.version + "." + env.family;

/**
 * 往 localStorage 注入一份只读提案快照。
 *
 * 决策类型必须是产品真实枚举（fixtures/decision-types.json 镜像自
 * agent/llm/capabilities/product_group.py），否则测的是一个永远不可能出现的状态。
 */
async function seedReadOnlyProposal(page) {
  let snapshot = null;
  for (let index = 0; index < 20 && !snapshot; index += 1) {
    snapshot = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) || "null"), storageKey);
    if (!snapshot) await page.waitForTimeout(200);
  }
  if (!snapshot) return false;
  const first = (snapshot.plan || [])[0];
  if (!first) return false;

  const decisions = [
    {
      targetField: "exposure_type",
      targetLabel: "暴露类型",
      targetRequired: true,
      decisionType: "reuse",
      standardField: { name: "EXPOSURE_TYPE", label: "暴露类型" },
      mapping: { targetField: "exposure_type", sourceField: "EXPOSURE_TYPE", mappingType: "direct" },
      dictionary: null,
      confidence: 0.9,
      reason: "QA 只读冒烟基线"
    },
    {
      targetField: "product_family",
      targetLabel: "产品族",
      targetRequired: true,
      decisionType: "default",
      defaultValue: env.family,
      standardField: null,
      mapping: {
        targetField: "product_family",
        mappingType: "constant",
        defaultValue: env.family
      },
      dictionary: null,
      confidence: 0.85,
      reason: "QA 只读冒烟基线"
    },
    {
      targetField: "in_scope_flag",
      targetLabel: "是否纳入STC信用风险计量范围",
      targetRequired: false,
      decisionType: "skip",
      standardField: null,
      mapping: null,
      dictionary: null,
      confidence: 0.9,
      reason: "QA 只读冒烟基线"
    },
    {
      targetField: "loan_purpose",
      targetLabel: "融资用途",
      targetRequired: false,
      decisionType: "missing",
      standardField: null,
      mapping: null,
      dictionary: null,
      confidence: 0.3,
      reason: "QA 只读冒烟基线"
    }
  ];

  // 夹具自检：任何非法类型在这里就抛错，而不是等产品去归一化。
  for (const decision of decisions) assertLegalDecision(decision);

  const proposal = {
    id: "QA-READONLY-PROPOSAL",
    summary: "QA 只读冒烟基线",
    groupPurpose: first.description || "",
    decisions,
    standardFields: [],
    mappings: [],
    newDictionaries: [],
    newStandardGroups: [],
    missing: [],
    fieldNotes: [],
    suggestions: [],
    warnings: []
  };
  snapshot.proposals = { ...(snapshot.proposals || {}), [first.id]: proposal };
  snapshot.selections = {
    ...(snapshot.selections || {}),
    [first.id]: { decisions: decisions.map((item) => item.targetField), fields: [], mappings: [], dictionaries: [] }
  };
  snapshot.statuses = { ...(snapshot.statuses || {}), [first.id]: "proposal_ready" };
  snapshot.messages = [];
  snapshot.currentIndex = 0;
  snapshot.activeTarget = "";
  snapshot.overrides = { ...(snapshot.overrides || {}), [first.id]: {} };

  await page.addInitScript(({ key, data }) => {
    try { localStorage.setItem(key, JSON.stringify(data)); } catch { /* page will show empty state */ }
  }, { key: storageKey, data: snapshot });
  await page.reload();

  // 注入是否真的生效：读回提案 id，避免"注入静默失败但仍然渲染出空态"被当成通过。
  const injected = await page.evaluate(
    ({ key, id }) => {
      const data = JSON.parse(localStorage.getItem(key) || "null");
      return Boolean(data && data.proposals && data.proposals[id] && data.proposals[id].id === "QA-READONLY-PROPOSAL");
    },
    { key: storageKey, id: first.id }
  );
  return injected;
}

/** 读取当前提案的稳定指纹，用于比较筛选前后是否被改动。 */
async function proposalDigest(page) {
  return page.evaluate((key) => {
    const data = JSON.parse(localStorage.getItem(key) || "null");
    const proposals = (data && data.proposals) || {};
    return JSON.stringify(proposals);
  }, storageKey);
}

test.describe("分组生成向导：只读冒烟", () => {
  test.beforeEach(async ({ page }) => {
    if (!env.mockSession) test.skip(true, "只读冒烟要求 QA_MOCK_SESSION=1，避免写业务会话");
    await installAuth(page);
    await installMockSessions(page);
  });

  test("产品工作台打开分组计划和字段决策表", async ({ page }) => {
    await page.goto(productWorkbenchUrl());
    await expect(page.locator(".notice.danger")).toHaveCount(0);

    const assistantButton = page.getByRole("button", { name: "智能助手", exact: true });
    await expect(assistantButton).toBeVisible();
    await assistantButton.click();

    await expect(page.locator(".wzl")).toBeVisible();
    await expect(page.locator(".wzl-card").first()).toBeVisible();
    await expect(page.locator(".wzl-title")).toContainText("分组计划");

    expect(await seedReadOnlyProposal(page)).toBeTruthy();
    await page.getByRole("button", { name: "智能助手", exact: true }).click();
    await expect(page.locator(".wzl-card").first()).toBeVisible();
    await page.locator(".wzl-card").first().click();
    await expect(page.locator("[data-row-target]").first()).toBeVisible();
    await expect(page.locator(".wzs")).toBeVisible();
    await expect(page.locator(".wzf")).toBeVisible();
  });

  test("分组计划筛选与汇总筛选不改变提案", async ({ page }) => {
    await page.goto(productWorkbenchUrl());
    await page.getByRole("button", { name: "智能助手", exact: true }).click();
    await expect(page.locator(".wzl-card").first()).toBeVisible();
    expect(await seedReadOnlyProposal(page)).toBeTruthy();

    await page.getByRole("button", { name: "智能助手", exact: true }).click();
    await expect(page.locator(".wzl-card").first()).toBeVisible();

    // 1) 计划筛选：待处理 ≤ 全部，切回全部恢复原数量
    const allCount = await page.locator(".wzl-card").count();
    await page.locator(".wzl-tabs button", { hasText: "待处理" }).click();
    expect(await page.locator(".wzl-card").count()).toBeLessThanOrEqual(allCount);
    await page.locator(".wzl-tabs button", { hasText: "全部" }).click();
    expect(await page.locator(".wzl-card").count()).toBe(allCount);

    // 2) 决策表：记住筛选前的行数与提案指纹
    await page.locator(".wzl-card").first().click();
    await expect(page.locator("[data-row-target]").first()).toBeVisible();
    const rowsBefore = await page.locator("[data-row-target]").count();
    const digestBefore = await proposalDigest(page);
    expect(rowsBefore).toBeGreaterThan(0);

    // 3) 依次点遍所有汇总筛选（点两次回到原态）
    const summaryTabs = page.locator(".wzs-item");
    const tabCount = await summaryTabs.count();
    for (let index = 0; index < tabCount; index += 1) {
      await summaryTabs.nth(index).click();
      await summaryTabs.nth(index).click();
    }

    // 4) 真正断言"没有被改变"：行数与提案内容都要一致
    expect(await page.locator("[data-row-target]").count()).toBe(rowsBefore);
    expect(await proposalDigest(page)).toBe(digestBefore);
  });

  test("等待态有阶段反馈和停止入口", async ({ page }) => {
    // 让流式请求挂住，制造真实的等待态；否则永远进不了 pending 分支。
    let requestSeen = false;
    let aborted = false;
    await page.route("**/product-standard/assist/group/stream", async (route) => {
      requestSeen = true;
      await new Promise((resolve) => setTimeout(resolve, 1500));
      try {
        await route.fulfill({
          status: 200,
          contentType: "text/event-stream",
          body: "event: status\ndata: {\"stage\":\"answering\"}\n\n"
        });
      } catch {
        // 客户端已经点了停止并 abort，这里报错属预期。
        aborted = true;
      }
    });
    page.on("requestfailed", (request) => {
      if (request.url().includes("/assist/group/stream")) aborted = true;
    });

    await page.goto(productWorkbenchUrl());
    await page.getByRole("button", { name: "智能助手", exact: true }).click();
    await page.locator(".wzl-card").first().click();

    const textarea = page.locator(".pgc-form textarea");
    await expect(textarea).toBeVisible();
    await textarea.fill("本组有哪些监管字段？");
    await page.locator(".pgc-send").click();

    // 等待态：停止入口必须出现（Composer 侧或 RunStrip 侧）。
    const stopButton = page.locator(".pgcv-cancel, .pgr-stop").first();
    await expect(stopButton).toBeVisible({ timeout: 10_000 });
    expect(requestSeen).toBeTruthy();

    await stopButton.click();
    await expect(page.locator(".pgcv-cancel, .pgr-stop")).toHaveCount(0, { timeout: 10_000 });

    // 停止必须真的中断请求，而不是只把按钮藏起来。
    await expect.poll(() => aborted, { timeout: 10_000 }).toBeTruthy();
  });
});
