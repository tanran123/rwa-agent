/**
 * 截取“监管规则配置管理”模块的所有主要子界面。
 *
 * 使用方式：
 *   cd qa
 *   node scripts/capture-rule-config-screens.mjs
 *
 * 输出：
 *   output/screenshots/监管规则配置管理/
 */
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const ROOT = path.resolve(process.cwd(), "..");
const OUT = path.join(ROOT, "output", "screenshots", "监管规则配置管理");
const BASE = process.env.QA_WEB_BASE_URL || "http://127.0.0.1:5173";
const CHROME = process.env.QA_CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const user = {
  id: "1",
  username: process.env.QA_USERNAME || "admin",
  name: process.env.QA_USER_NAME || "管理员",
  roleId: "1",
  roleName: "超级管理员",
  orgs: [],
  menus: ["*"]
};

const pages = [
  ["01-版本列表", "/versions"],
  ["02-监管规则维护工作台", "/versions/rv-hk-2026-1/workbench"],
  ["03-机构", "/orgs"],
  ["04-监管条款库", "/clauses"],
  ["05-产品标准字段配置", "/product-config"],
  ["06-产品配置工作台-产品组信息", "/product-workbench/LOAN/info?entry=0&jurisdiction=HK&version=HK-SA-2026.1"],
  ["07-产品配置工作台-标准字段与映射", "/product-workbench/LOAN/fields?entry=0&jurisdiction=HK&version=HK-SA-2026.1"],
  ["08-产品配置工作台-规则预览", "/product-workbench/LOAN/rules?entry=0&jurisdiction=HK&version=HK-SA-2026.1"],
  ["09-敞口划分", "/exposure-config?jurisdiction=HK&version=HK-SA-2026.1"],
  ["10-通用暴露分类规则", "/generic"],
  ["11-产品线路", "/exposure"],
  ["12-信用风险缓释", "/crm"],
  ["13-产品专属暴露分类规则", "/product-rules"],
  ["14-暴露分类规则", "/tree"],
  ["15-风险权重", "/weights"],
  ["16-自然语言规则配置助手", "/assistant"],
  ["17-EAD计算规则配置", "/ead"],
  ["18-信用转换系数", "/ccf"],
  ["19-信用风险缓释配置", "/crm-config"],
  ["20-流动性产品管理", "/liquidity-config"],
  ["21-流动性产品配置-概览", "/liquidity-products/BOND_CORP?tab=overview&jurisdiction=HK&version=HK-SA-2026.1"],
  ["22-流动性产品配置-配置向导", "/liquidity-products/BOND_CORP?tab=guide&jurisdiction=HK&version=HK-SA-2026.1"],
  ["23-流动性产品配置-产品组", "/liquidity-products/BOND_CORP?tab=groups&jurisdiction=HK&version=HK-SA-2026.1"],
  ["24-流动性产品配置-标准字段", "/liquidity-products/BOND_CORP?tab=fields&jurisdiction=HK&version=HK-SA-2026.1"],
  ["25-流动性产品配置-规则配置", "/liquidity-products/BOND_CORP?tab=rules&jurisdiction=HK&version=HK-SA-2026.1"],
  ["26-流动性产品配置-规则预览", "/liquidity-products/BOND_CORP?tab=preview&jurisdiction=HK&version=HK-SA-2026.1"],
  ["27-清单与参数", "/liquidity-params"]
];

fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: fs.existsSync(CHROME) ? CHROME : undefined,
  headless: true
});
const context = await browser.newContext({
  viewport: { width: 1600, height: 1000 },
  deviceScaleFactor: 1
});
await context.addInitScript((payload) => {
  try {
    localStorage.setItem("rwa-auth-v1", JSON.stringify({ user: payload, at: Date.now() }));
  } catch {
    // ignore
  }
}, user);
const page = await context.newPage();
page.setDefaultTimeout(60_000);

const results = [];
for (const [name, url] of pages) {
  const target = BASE + url;
  const file = path.join(OUT, name + ".png");
  try {
    await page.goto(target, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page.waitForTimeout(2200);
    await page.screenshot({ path: file, fullPage: true });
    const title = await page.title();
    results.push({ name, url, file, title, ok: true });
    console.log("OK", name, "→", file);
  } catch (error) {
    results.push({ name, url, file, ok: false, error: error.message });
    console.log("FAIL", name, error.message);
    try {
      await page.screenshot({ path: file, fullPage: true });
    } catch {
      // ignore
    }
  }
}

fs.writeFileSync(path.join(OUT, "index.json"), JSON.stringify({ base: BASE, capturedAt: new Date().toISOString(), pages: results }, null, 2));
await browser.close();
console.log("目录:", OUT);
