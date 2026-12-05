#!/usr/bin/env node
/**
 * SessionStart：把本次任务的事实注入上下文。
 * stdout 会作为额外上下文提供给模型。
 */
import path from 'node:path'

const facts = [
  '## QA 会话事实（由 session-facts hook 注入）',
  '',
  '- 任务编号：' + (process.env.RWA_QA_TASK_ID || '未绑定（交互式会话）'),
  '- 被测版本 appSha：' + (process.env.RWA_QA_APP_SHA || '未绑定'),
  '- 测试工程 harnessSha：' + (process.env.RWA_QA_HARNESS_SHA || '未绑定'),
  '- 仓库根目录：' + (process.env.CLAUDE_PROJECT_DIR || process.cwd()),
  '- 证据目录：' + (process.env.RWA_QA_EVIDENCE_DIR || path.join(process.cwd(), 'qa', 'reports', 'agent-tasks', '_unbound')),
  '- QA Web：http://127.0.0.1:5174',
  '- QA API：http://127.0.0.1:8781/api',
  '- QA Agent：http://127.0.0.1:8767',
  '- QA 数据库：rwa_qa（禁止 rwa）',
  '',
  '禁区：`client/`、`server/`、`agent/`、`sql/`、`knowledge/`、`docs/`、`app.py`、`qa/tests/`、`qa/fixtures/`、`qa/scripts/`、`qa/plugin/`、`qa/manager/`。',
  '允许写：`qa/reports/agent-tasks/`、`qa/drafts/`、`qa/handoff/`。',
  '结论只能来自真实执行；没有证据必须写 NOT_VERIFIED。',
].join('\n')

process.stdout.write(facts + '\n')
process.exit(0)
