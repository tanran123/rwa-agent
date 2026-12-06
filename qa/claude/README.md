# QA Claude Code 配置包

供第二个 Claude Code 会话（QA）使用。开发会话不加载本目录。

## 组成

```text
qa/claude/
  QA-ROLE.md                  # 角色提示（--append-system-prompt）
  settings.qa.json            # 无人值守：严格权限 + hooks
  settings.interactive.json   # 交互式：放宽执行命令，仍禁止改业务代码
  policy.json                 # 自主等级 A0-A3 与审批矩阵
  bin/qa-agent                # 白名单命令封装
  hooks/
    guard-paths.mjs           # PreToolUse：写路径/命令/密钥守卫
    audit-tool.mjs            # PostToolUse：工具审计
    session-facts.mjs         # SessionStart：注入任务事实
  plugin/                     # --plugin-dir 加载
    .claude-plugin/plugin.json
    agents/                   # 7 个专业 Agent
    skills/                   # 9 个 Skill
  agents.json                 # 由 scripts/build-agents.mjs 生成
  scripts/build-agents.mjs
```

## 生成 agents.json

```bash
node qa/claude/scripts/build-agents.mjs
node qa/claude/scripts/build-agents.mjs --check   # 只校验是否最新
```

## 启动（无人值守）

由 `qa/orchestrator` 调用；手工验证可执行：

```bash
cd <QA_WORKTREE>
claude -p "只做一件事：运行 ./qa/claude/bin/qa-agent health 并汇报结果" \
  --plugin-dir qa/claude/plugin \
  --agents qa/claude/agents.json \
  --settings qa/claude/settings.qa.json \
  --append-system-prompt "$(cat qa/claude/QA-ROLE.md)" \
  --permission-mode dontAsk \
  --permission-prompts none \
  --output-format stream-json --verbose
```

## 启动（交互式）

```bash
cd <QA_WORKTREE>
claude --plugin-dir qa/claude/plugin \
  --agents qa/claude/agents.json \
  --settings qa/claude/settings.interactive.json \
  --append-system-prompt "$(cat qa/claude/QA-ROLE.md)"
```

## 权限原则

- 默认拒绝：未显式放行的工具调用在 `dontAsk` 下自动拒绝；
- 写入只允许 `qa/reports/agent-tasks/`、`qa/drafts/`、`qa/handoff/`；
- 业务代码、测试代码、密钥文件全部 deny；
- Hook 是第二层，最终裁判是编排器的运行前后 Git 指纹校验。

## 在 VS Code 中使用

VS Code 的 Claude 扩展**侧边栏会话不会带** `--plugin-dir` / `--agents` / `--settings`，因此加载不到本目录的 QA 角色、Agent、Skill 和 Hook。QA 功能请在 VS Code 的**集成终端**里启动。

### 方式一：命令面板运行 Task

1. `Cmd/Ctrl+Shift+P`；
2. 输入 `Tasks: Run Task`；
3. 选择：
   - `QA: 环境自检`
   - `QA: 启动只读 QA Claude Code`
   - `QA: 启动写路径 QA Claude Code`
   - `QA: 版本管理只读用例`
   - `QA: 版本管理写路径用例`

Task 定义在 `.vscode/tasks.json`。

### 方式二：集成终端

```bash
# 只读 QA 会话
bash qa/claude/bin/qa-claude

# 允许写路径用例（只操作 QA-版本管理- 临时版本）
QA_VERSION_WRITE_TESTS=1 bash qa/claude/bin/qa-claude

# 无头模式
QA_LAUNCH_HEADLESS=1 bash qa/claude/bin/qa-claude -p "测试 /versions ..."

# 只看将要执行的命令
QA_LAUNCH_DRY_RUN=1 bash qa/claude/bin/qa-claude
```

启动脚本会创建本次证据目录 `qa/reports/agent-tasks/VER-<时间戳>/`，并注入 `RWA_QA_TASK_ID`、`RWA_QA_EVIDENCE_DIR`、`RWA_QA_STORE`。

### 在 QA 会话里可以直接这样说

```text
测试 /versions 银行 Bank Return 监管规则配置管理。
先运行 ./qa/claude/bin/qa-agent health；
再执行 tests/e2e/versions.spec.js；
结果按业务可读格式写 report.md 和 business-report.md。
只读，不要修改业务代码和测试代码。
```

### 不建议的做法

不要为了在侧边栏里用 QA 功能，把 `qa/claude/settings.qa.json` 和 Hook 合并到开发窗口的项目 `.claude/settings.json`。那会把“业务代码只读 + 禁止 git 写操作”的限制加到开发会话上。QA 和开发应使用两个独立会话：开发用侧边栏/普通 `claude`，QA 用集成终端 + `qa-claude`。
