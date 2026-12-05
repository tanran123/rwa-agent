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

## 安全约束

- 编排器只操作 Git/进程/证据，不改业务代码；
- 任务并发 1（`qa/.runtime/orchestrator.lock`）；
- 被测版本必须绑定完整 40 位 SHA；
- 运行前后业务树指纹不一致 → 任务 `INVALID`。

## 测试

```bash
node --test --test-reporter=spec qa/claude/test/*.test.mjs
```
