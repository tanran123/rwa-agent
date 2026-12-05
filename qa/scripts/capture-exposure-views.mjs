import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const ROOT = path.resolve(process.cwd(), "..");
const OUT = path.join(ROOT, "output", "screenshots", "监管规则配置管理");
const BASE = process.env.QA_WEB_BASE_URL || "http://127.0.0.1:5173";
const CHROME = process.env.QA_CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const user = { id: "1", username: "admin", name: "管理员", roleId: "1", roleName: "超级管理员", orgs: [], menus: ["*"] };

fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: fs.existsSync(CHROME) ? CHROME : undefined, headless: true });
const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
await context.addInitScript((payload) => {
  try { localStorage.setItem("rwa-auth-v1", JSON.stringify({ user: payload, at: Date.now() })); } catch { /* ignore */ }
}, user);
const page = await context.newPage();
await page.goto(BASE + "/exposure-config?jurisdiction=HK&version=HK-SA-2026.1", { waitUntil: "domcontentloaded", timeout: 60_000 });
await page.waitForTimeout(2500);

for (const [key, label] of [["matrix", "分类矩阵"], ["flow", "规则流程图"], ["json", "JSON 配置"]]) {
  await page.getByRole("button", { name: label, exact: true }).click();
  await page.waitForTimeout(1800);
  const file = path.join(OUT, "09-" + label + ".png");
  await page.screenshot({ path: file, fullPage: true });
  console.log("OK", label, "→", file);
}
await browser.close();
