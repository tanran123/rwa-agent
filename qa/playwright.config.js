import path from "node:path";
import { defineConfig } from "@playwright/test";
import dotenv from "dotenv";

dotenv.config({ path: path.resolve(process.cwd(), ".env.qa") });

const chromePath = process.env.QA_CHROME_PATH || "";
const launchOptions = chromePath ? { executablePath: chromePath } : {};

// 与 scripts/summarize.mjs 共用同一个报告目录，避免 QA_REPORT_DIR 只对一半脚本生效。
const reportsDir = path.resolve(process.cwd(), process.env.QA_REPORT_DIR || "reports");

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.spec.js",
  fullyParallel: false,
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 15_000 },
  outputDir: path.join(reportsDir, "test-results"),
  reporter: [
    ["list"],
    ["json", { outputFile: path.join(reportsDir, "playwright.json") }],
    ["html", { outputFolder: path.join(reportsDir, "html"), open: "never" }]
  ],
  globalSetup: "./tests/e2e/global-setup.js",
  use: {
    baseURL: process.env.QA_WEB_BASE_URL || "http://127.0.0.1:5173",
    headless: true,
    channel: process.env.QA_BROWSER_CHANNEL || undefined,
    launchOptions,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
    viewport: { width: 1440, height: 900 }
  }
});
