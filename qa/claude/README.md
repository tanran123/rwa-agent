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
