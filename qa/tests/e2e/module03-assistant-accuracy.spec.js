import { test, expect } from "@playwright/test";
import { installAuth } from "../../fixtures/auth.js";
import { connectQa, readDoc, VERSION } from "../../fixtures/qaDb.js";

/**
 * 模块 03 · 智能助手「输入描述」的准确性（慢速套件）
 *
 * 为什么单独成文件：
 *  每次输入都要真正调用一次大模型工作流，实测单次 20s ~ 120s+ 不等，
 *  连续跑多轮时会因网关延迟超过主套件的超时。因此把这三条挪到独立套件，
 * 用更大的超时单独执行，避免拖慢或污染主套件的稳定性。
 *
 * 执行：npx playwright test tests/e2e/module03-assistant-accuracy.spec.js
 */

const PAGE = "/product-workbench/LOAN/fields?entry=0&jurisdiction=HK&version=" + encodeURIComponent(VERSION);
const MAPPING = "LOAN_DATA_MAPPING";

async function askAssistant(page, text, waitMs = 240_000) {
  let sse = "";
  const onResponse = async (response) => {
    if (response.url().includes("/assist/group/workflow")) {
      try {
        sse = await response.text();
      } catch {
        /* 流式响应偶发取不到 */
      }
    }
  };
  page.on("response", onResponse);

  await page.goto(PAGE);
  await expect(page.locator(".fm-toolbar")).toBeVisible({ timeout: 25_000 });
  await page.locator(".fm-pane-btn.fm-pane-assistant").first().click();
  await page.waitForTimeout(700);

  const input = page.locator(".fm-assistant textarea").first();
  await input.click();
  await input.fill(text);
  await input.press("Enter");

  await expect.poll(() => /event: (result|error)/.test(sse), { timeout: waitMs }).toBe(true);
  await page.waitForTimeout(1500);
  page.off("response", onResponse);

  const panel = await page.locator(".fm-assistant").first().innerText();
  return { sse, panel, text };
}

function sseEvent(sse, name) {
  const match = sse.match(new RegExp("event: " + name + "\\ndata: (.+)"));
  return match ? match[1] : "";
}

test.describe("模块 03 · 智能助手输入准确性", () => {
  test.describe.configure({ timeout: 600_000 });

  test.beforeEach(async ({ page }) => {
    await installAuth(page);
  });

  test("TC-35 组内字段指令 → 意图锁定该字段并生成建议（SC-E12 准确性）", async ({ page }) => {
    test.setTimeout(420_000);
    const conn = await connectQa();
    let before = null;
    try {
      before = await readDoc(conn, "data_mapping", MAPPING);

      const result = await askAssistant(page, "把 in_scope_flag 改成直接映射");

      // 协议层：意图应锁定该字段
      const intentRaw = sseEvent(result.sse, "intent");
      expect(intentRaw.length).toBeGreaterThan(0);
      const intent = (JSON.parse(intentRaw).intent) || {};
      expect(intent.type).toBe("local_refine");
      expect(intent.targets).toContain("in_scope_flag");

      // 结果层：应给出可读回答
      const resultRaw = sseEvent(result.sse, "result");
      expect(resultRaw.length).toBeGreaterThan(0);
      const payload = JSON.parse(resultRaw);
      expect(String(payload.message || "").length).toBeGreaterThan(20);
      expect(payload.message).toContain("in_scope_flag");

      // 界面层：应出现"建议已生成"之类的状态变化
      expect(result.panel).toMatch(/建议已生成|分析中|待复核/);

      // 分析阶段不应直接改库（要用户采纳/保存才写）
      const after = await readDoc(conn, "data_mapping", MAPPING);
      expect(after.revision).toBe(before.revision);
      expect(after.content_hash).toBe(before.content_hash);
    } finally {
      await conn.end();
    }
  });

  test("TC-36 组外字段指令 → 识别为回答并说明原因（SC-E12 准确性）", async ({ page }) => {
    test.setTimeout(420_000);
    const result = await askAssistant(page, "把 bank_licensed_flag 改成直接映射");

    const intent = (JSON.parse(sseEvent(result.sse, "intent") || "{}").intent) || {};
    expect(intent.type).toBe("answer");
    expect(intent.targets).toEqual([]);

    const payload = JSON.parse(sseEvent(result.sse, "result") || "{}");
    const message = String(payload.message || "");
    expect(message.length).toBeGreaterThan(20);
    // 回答里应说明"该字段不在当前范围内"
    expect(message).toMatch(/不在|无法|范围/);
  });

  test("TC-37 无关输入 → 保守拒绝；且回答未在界面展示（SC-E14/E16）", async ({ page }) => {
    test.setTimeout(420_000);
    const result = await askAssistant(page, "今天天气怎么样");

    const intent = (JSON.parse(sseEvent(result.sse, "intent") || "{}").intent) || {};
    expect(intent.type).toBe("answer");

    const payload = JSON.parse(sseEvent(result.sse, "result") || "{}");
    const message = String(payload.message || "");
    expect(message.length).toBeGreaterThan(20);
    // 准确性：模型应明确表示无法处理与配置无关的问题
    expect(message).toMatch(/无法|无关|不能/);

    // 缺陷：这段回答没有出现在页面上，用户看不到
    const snippet = message.replace(/[\n#*`]/g, " ").trim().slice(0, 12);
    expect(snippet.length).toBeGreaterThan(0);
    expect(result.panel).not.toContain(snippet);
  });
});
