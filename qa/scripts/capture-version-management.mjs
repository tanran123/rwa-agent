import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { chromium } from "@playwright/test";

dotenv.config({ path: path.resolve(process.cwd(), ".env.qa") });

const BASE = process.env.QA_WEB_BASE_URL || "http://127.0.0.1:5174";
const CHROME = process.env.QA_CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const QA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(QA_DIR, "reports", "agent-tasks", "ADHOC-versions", "screens");
fs.mkdirSync(OUT, { recursive: true });

const user = { id: "1", username: "admin", name: "管理员", roleId: "1", roleName: "超级管理员", orgs: [], menus: ["*"] };
const browser = await chromium.launch({ executablePath: fs.existsSync(CHROME) ? CHROME : undefined, headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
await context.addInitScript((payload) => {
  try { localStorage.setItem("rwa-auth-v1", JSON.stringify({ user: payload, at: Date.now() })); } catch { /* ignore */ }
}, user);
const page = await context.newPage();

async function shot(name, fullPage = false) {
  const file = path.join(OUT, name + ".png");
  await page.screenshot({ path: file, fullPage });
  console.log("OK", name, "→", file);
}

await page.goto(BASE + "/versions", { waitUntil: "domcontentloaded", timeout: 60_000 });
await page.locator(".dl-page-head h1").waitFor({ timeout: 30_000 });
await page.locator(".dl-table tbody tr").first().waitFor({ timeout: 30_000 });
await page.waitForTimeout(800);
await shot("01-版本列表", true);

await page.locator(".dl-seg button", { hasText: "香港" }).first().click();
await page.waitForTimeout(600);
await shot("02-香港筛选");

await page.locator(".dl-search input").fill("不存在的版本");
await page.waitForTimeout(600);
await shot("03-搜索无结果");

await page.locator(".dl-table tbody .dl-empty button").click();
await page.waitForTimeout(400);
await page.locator(".dl-cta").click();
await page.locator("h3", { hasText: "新建监管规则版本" }).waitFor({ timeout: 30_000 });
await page.waitForTimeout(800);
await shot("04-新建版本工作台", true);

await page.getByRole("button", { name: "取消" }).click();
await page.locator(".dl-table tbody tr").first().waitFor({ timeout: 30_000 });
await page.locator(".dl-table tbody tr").first().locator(".dl-ops button", { hasText: "维护" }).click();
await page.locator("h1", { hasText: "监管规则维护工作台" }).waitFor({ timeout: 30_000 });
await page.waitForTimeout(1200);
await shot("05-版本维护工作台", true);

await browser.close();
