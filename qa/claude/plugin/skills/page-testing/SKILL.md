---
name: page-testing
description: 执行页面层测试，验证路由、渲染、交互与状态，收集截图、trace 和控制台日志。
---

# page-testing

## 输入

- `plan.json` 中的 UI 案例
- 已有 Playwright spec 与选择器契约
- QA 栈（5174/8781/8767）

## 过程

1. 先跑 `./qa/claude/bin/qa-agent health`，确认 Koa/Flask 身份与 runtime 路径。
2. 执行：
   - 全量：`./qa/claude/bin/qa-agent test e2e`
   - 单案例：`./qa/claude/bin/qa-agent case run --case <id> --mode <formal|daily>`
3. 失败时收集：`run.json`、`playwright.json`、截图、`trace.zip`、控制台日志。
4. 每个案例结果写到 `$RWA_QA_EVIDENCE_DIR/cases/<caseId>/`。
5. 写路径用例必须还原数据，失败也要还原。

## 判定

- 通过必须来自断言，不来自“页面能打开”；
- 无稳定数据锚点的页面只做冒烟，结果标注“未验证数据”；
- 环境不可用 → BLOCKED，不改判。

## 安全边界

- 不修改 spec、选择器、业务代码；
- 不对 8780/8766 跑任何用例；
- 不把 skipped/todo 计入通过。
