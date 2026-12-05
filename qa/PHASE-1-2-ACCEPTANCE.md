# Phase 0–2 实施与验收记录

| 项 | 内容 |
| --- | --- |
| 日期 | 2026-12-05 |
| 范围 | Phase 0 纳管、Phase 1 隔离与权限、Phase 2 编排与自主执行 |
| 被测版本（实测） | 工作区快照 `e116fe19…` / `55b177a1…` / `3eaae6ac…`（候选快照机制） |
| 代码提交 | `9c60b5a`（Phase 0）、`4a8286e`（Phase 1）、`5aa8f49`（Phase 2） |
| 结论 | Phase 0/1/2 的验收项全部通过；缺陷/回归仅完成实现，未做端到端演练（属 Phase 3） |

## 1. 交付物

```text
qa/claude/
  QA-ROLE.md、settings.qa.json、settings.interactive.json、policy.json
  bin/qa-agent、bin/health.mjs、bin/store-query.mjs
  hooks/guard-paths.mjs、audit-tool.mjs、session-facts.mjs
  plugin/.claude-plugin/plugin.json
  plugin/agents/*.md（7 个）
  plugin/skills/*/SKILL.md（9 个）
  agents.json、scripts/build-agents.mjs
  test/hooks.test.mjs（12 条）

qa/orchestrator/
  cli.mjs、README.md
  lib/{doctor,worktree,fingerprint,candidate,plan,stack,runner,launcher,evidence,tasks,defects,store-bridge,policy,lock,git,paths,util}.mjs
  scripts/{schema-v5-dry-run,schema-v5-apply}.mjs
  prompts/{task,regression,defect}.md
  test/plan.test.mjs（5 条）

qa/drafts/、qa/handoff/、qa/oracle/（占位）、qa/PHASE-1-2-ACCEPTANCE.md
```

## 2. 验证结果

| 验收项 | 结果 | 证据 |
| --- | --- | --- |
| `qa/` 已纳管，Worktree 能检出测试工程 | PASS | `git ls-files qa` = 153+；worktree 检出 `qa/README.md` |
| `doctor` 环境自检 | PASS | 13 项全部 PASS（Node/Git/QA 栈/Claude CLI/插件/Hook/Store/锁） |
| Claude 插件格式 | PASS | `claude plugin validate qa/claude/plugin`：9 skills + 7 agents，Validation passed |
| Hook 安全单测 | PASS 12/12 | 业务写入、测试写入、密钥读取、git 写操作、mysql、重定向写入均被拒 |
| 编排器计划单测 | PASS 5/5 | 正式/日常选择、排除原因、覆盖率、回归过滤、指纹比较 |
| 插件回归 | PASS 64/64 | `cd qa/plugin && npm test` |
| QA 栈隔离 | PASS | Worktree 栈：Koa `db=rwa_qa`，Flask 全部路径在 `<worktree>/qa/.runtime` |
| 业务代码只读（真实会话） | PASS | Write `client/src/App.vue` 被权限拒绝；`echo hacked > client/src/App.vue` 被 Hook 拒绝；工作区无变化 |
| 指纹绑定 | PASS | 报告记录完整 `appSha` 与 `businessTreeHash`，运行前后一致 |
| 无证据不判 PASS | PASS | 未执行案例记 `NOT_VERIFIED`；报告明确“非正式” |
| 自然语言 → 计划 → 执行 → 报告 | PASS | 见第 3 节任务记录 |
| 正式结论需人工令牌 | 实现 | A3 的 `FORMAL_CONCLUSION` 检查已实现；本轮未做正式批次 |

## 3. 实测任务

| 任务 | 引擎 | 角色 | 结果 | 成本 | 说明 |
| --- | --- | --- | --- | ---: | --- |
| `QAT-20261205-0001` | deterministic | A0 日常检查 | PASS 2/2 | $0 | TC-01、TC-04；验证执行、证据、六态报告 |
| `QAT-20261205-0002` | claude | A0 日常检查 | PASS 2/2 | $2.46 | 首次真实 QA 会话；发现证据目录权限问题 |
| `QAT-20261205-0003` | claude | A0 日常检查 | PASS 2/2 | $2.08 | 证据目录改为 Worktree 软链；仍存在绝对路径尝试 |
| `QAT-20261205-0004` | claude | A0 日常检查 | PASS 2/2 | $2.85 | 提示词改为相对路径；会话完成报告 |

证据目录：`qa/reports/agent-tasks/<taskId>/`（本地产物，未提交）。
每个任务包含：`plan.json`、`plan.md`、`cases/<caseId>/<runId>/case.json`、截图/trace、`claude/stream.jsonl`、`tool-audit.jsonl`、`report.md`、`summary.json`。

## 4. 关键实现决定

1. **候选快照**：被测业务改动尚未正式提交时，`candidate create --snapshot` 用临时索引生成提交对象（`refs/qa/candidates/<sha>`），不改分支、索引和工作区。任务绑定该 40 位 SHA。
2. **Store 版本**：已安装 DSH 插件 0.7.0-p1.13 固定 `schemaVersion=4`，因此不改 `schemaVersion`，新增 `orchestratorSchemaVersion=5` 与 `qaTasks`/`qaTaskEvents`/`defects` 三个增量集合。
3. **证据目录**：Worktree 内 `qa/reports/agent-tasks` 软链到主工作区；QA 会话使用项目内相对路径写入，既能通过权限规则，又落到主证据目录。
4. **双引擎**：`deterministic` 用于稳定回归与低成本验证；`claude` 用于自主理解/执行/分析。两者共用同一计划、执行器、证据与六态汇总。
5. **权限四层**：`permissions.deny`、PreToolUse Hook、正式任务可选的 `chmod a-w`、运行前后业务树指纹。最终以指纹为准。

## 5. 已知限制

| 限制 | 影响 | 下一步 |
| --- | --- | --- |
| 业务代码仍是未提交改动 | 只能用候选快照绑定 SHA；快照不等于分支提交 | 开发完成正式提交后，用 `candidate create --sha` |
| Claude 会话仍会尝试绝对路径/复合命令 | 产生少量拒绝与额外轮次，成本约 $2–3/2 案例 | 继续收紧提示词；评估 `//绝对路径` 规则 |
| 缺陷与回归未端到端演练 | 代码路径存在，未经真实失败验证 | Phase 3 注入已知缺陷演练 |
| `qa/oracle/` 为占位 | 计算类无独立基准 | Phase 4 |
| DSH 工作台未接入任务视图 | 任务只能通过 CLI 查看 | Phase 4 插件 v0.8 |
| 并发固定 1 | 不能并行跑多个任务 | 保持；需要时按库/端口分片 |
| 模型成本波动 | 单任务 $2–3 | 默认预算 5，硬上限 20 |

## 6. 使用方式

```bash
# 自检
node qa/orchestrator/cli.mjs doctor

# 从当前工作区生成候选快照
node qa/orchestrator/cli.mjs candidate create --snapshot --module M01 --note "说明"

# 建任务（A0 只读，无需审批）
node qa/orchestrator/cli.mjs task create --goal "测试 M01 监管规则配置模块" \
  --module M01 --candidate CAND-xxxxxxxxxxxx --autonomy A0 --budget 5

# 执行（确定性或 Claude 自主）
node qa/orchestrator/cli.mjs task start <taskId> --engine deterministic
node qa/orchestrator/cli.mjs task start <taskId> --engine claude

# 查看
node qa/orchestrator/cli.mjs task status <taskId>
node qa/orchestrator/cli.mjs task report <taskId>
```

## 7. 下一阶段（Phase 3）

1. 注入一个已知缺陷，验证发现 → 缺陷单 → handoff → 修复 → 新 SHA 回归 → 关闭；
2. 练习 A1/A3 审批令牌与正式结论；
3. 补充失败分类与回归对比报告；
4. 再进入 Phase 4 的 DSH 工作台与 oracle。
