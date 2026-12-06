import { test, expect } from "@playwright/test";
import { installAuth } from "../../fixtures/auth.js";
import { env } from "../../fixtures/env.js";

/**
 * M01 规则页面 · P1 剩余项
 *
 * - P1-WRITE-05 决策树建/删页签（写，需 QA_M01_P1_WRITE_TESTS=1）
 * - P1-WRITE-06 规则助手草稿确认/丢弃（本地模拟，不写库）
 * - P1-PERM-01 接口身份头缺失探针（观察项）
 * - P1-ERR-01 接口不可用时页面降级
 */

const WRITE = process.env.QA_M01_P1_WRITE_TESTS === "1";
const VERSION = "HK-SA-2026.1";
const Q = "?jurisdiction=HK&version=" + encodeURIComponent(VERSION);
const SUFFIX = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);

async function post(pathname, body) {
  return fetch(env.apiBase + pathname, {
    method: "POST",
    headers: { "content-type": "application/json", "x-rwa-user": "qa-p1" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
}

test.describe("M01 规则页面 · P1 剩余项", () => {
  test.beforeEach(async ({ page }) => {
    await installAuth(page);
  });

  test("P1-WRITE-05 旧决策树写接口已停写（架构门禁）", async ({ page }) => {
    const label = "QA-P1 树 " + SUFFIX;
    const response = await post("/exposure-tree/copy", { label, version: VERSION });
    expect(response.status).toBe(409);
    const payload = await response.json();
    expect(String(payload.error || payload.message || "")).toContain("旧配置体系已停止写入");

    await page.goto("/tree" + Q);
    await expect(page.locator(".notice.danger")).toHaveCount(0);
    await expect(page.locator(".section-tabs")).toBeVisible({ timeout: 30_000 });
    await page.locator(".section-tabs .section-tab", { hasText: "添加" }).first().click();
    const input = page.locator(".section-add");
    await expect(input).toBeVisible();
    await input.fill(label);
    await input.press("Enter");
    await expect(page.locator("main")).toContainText("旧配置体系已停止写入", { timeout: 20_000 });
    expect(page.url()).not.toContain(encodeURIComponent(label));
  });

  test("P1-WRITE-06 规则助手：播放脚本 → 确认保存为本地草稿，不写规则", async ({ page }) => {
    const writes = [];
    page.on("request", (request) => {
      if (["POST", "PUT", "DELETE", "PATCH"].includes(request.method()) && request.url().includes("/api/")) {
        writes.push(request.method() + " " + request.url());
      }
    });
    await page.goto("/assistant" + Q);
    await expect(page.locator(".notice.danger")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "对话式规则配置" })).toBeVisible({ timeout: 20_000 });

    await page.getByRole("button", { name: /播放模拟对话/ }).click();
    await expect(page.getByRole("button", { name: /确认并保存规则/ })).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: /确认并保存规则/ }).click();
    await expect(page.locator(".notice.ok")).toContainText("草稿已确认", { timeout: 10_000 });
    await expect(page.locator(".notice.ok")).toContainText("监管分类决策树没有被改写");
    expect(writes, "规则助手保存不应写规则库：" + writes.join(" ; ")).toEqual([]);
  });

  test("P1-PERM-01 接口身份头缺失探针（观察项）", async () => {
    const versions = await fetch(env.apiBase + "/rule-versions", { signal: AbortSignal.timeout(10_000) });
    expect(versions.status).toBe(200);
    const orgs = await fetch(env.apiBase + "/orgs", { signal: AbortSignal.timeout(10_000) });
    expect(orgs.status).toBe(200);
    // 观察：服务端仅从 X-RWA-User/请求体读取操作人，未看到身份校验中间件。
    // 若生产依赖网关鉴权，需要把网关纳入测试范围。
  });

  test("P1-ERR-01 接口不可用时页面降级，不白屏", async ({ page }) => {
    await page.route("**/api/exposure-overview**", (route) => route.abort());
    await page.goto("/exposure-config" + Q);
    await expect(page.locator(".notice.danger")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(".notice.danger")).not.toBeEmpty();
    await expect(page.locator("main")).toBeVisible();
    await expect(page.locator(".xp-tabs")).toHaveCount(0);
  });
});
