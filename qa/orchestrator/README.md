# QA Task Orchestrator

双 Claude Code 协同测试的任务编排层。Phase 1 提供环境隔离、Worktree、指纹与自检；Phase 2 提供任务、缺陷与回归。

## 命令

```bash
node qa/orchestrator/cli.mjs doctor
node qa/orchestrator/cli.mjs doctor --json
node qa/orchestrator/cli.mjs doctor --repair          # 清理残留任务锁

node qa/orchestrator/cli.mjs worktree ensure --sha <40位SHA>
node qa/orchestrator/cli.mjs worktree status
node qa/orchestrator/cli.mjs worktree remove

node qa/orchestrator/cli.mjs fingerprint --worktree ../rwa-agent-qa

# 候选版本：从工作区生成不影响分支/索引的快照提交
node qa/orchestrator/cli.mjs candidate create --snapshot --module M01 --note "..."
node qa/orchestrator/cli.mjs candidate create --sha <40位SHA> --module M01

# 任务
node qa/orchestrator/cli.mjs task create --goal "测试 M01 监管规则配置模块" \
  --module M01 --candidate CAND-xxxxxxxxxxxx --autonomy A0 --budget 5
node qa/orchestrator/cli.mjs task start <taskId> --engine claude|deterministic
node qa/orchestrator/cli.mjs task status <taskId> [--json]
node qa/orchestrator/cli.mjs task approve <taskId> --scope RUN --token <token>
node qa/orchestrator/cli.mjs task cancel <taskId>
node qa/orchestrator/cli.mjs task report <taskId>

# 缺陷与回归
node qa/orchestrator/cli.mjs defect list [--status OPEN]
node qa/orchestrator/cli.mjs defect show <defectId>
node qa/orchestrator/cli.mjs regression create --defect <defectId> --sha <SHA>
```

## 环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `RWA_QA_WORKTREE` | `<repo-parent>/rwa-agent-qa` | QA Worktree 路径 |
| `RWA_QA_EVIDENCE_ROOT` | `qa/reports/agent-tasks` | 任务证据根目录 |
| `RWA_QA_STORE` | `qa/manager/data/store.json` | 权威 Store（唯一数据源） |
| `QA_ENV_FILE` | `qa/.env.qa` | Worktree 启动 QA 栈时指向主工作区 |
| `QA_PYTHON_BIN` | `<repo>/.venv/bin/python` | Python 解释器覆盖 |
| `RWA_QA_DEBUG` | 空 | 出错时打印堆栈 |

## 引擎

- `deterministic`：编排器按确定性计划直接调用 `run-case.mjs`，不启动 LLM；用于回归与低成本验证。
- `claude`：启动 QA Claude Code（`claude -p`），由 qa-lead 按计划执行；同一任务一个会话、一个预算。

证据：`qa/reports/agent-tasks/<taskId>/`；worktree 内 `qa/reports/agent-tasks` 软链到主工作区，保证 Agent 用相对路径写入也能落到主证据目录。

## 安全约束

- 编排器只操作 Git/进程/证据，不改业务代码；
- 任务并发 1（`qa/.runtime/orchestrator.lock`）；
- 被测版本必须绑定完整 40 位 SHA；
- 运行前后业务树指纹不一致 → 任务 `INVALID`。

## 测试

```bash
node --test --test-reporter=spec qa/claude/test/*.test.mjs
```
