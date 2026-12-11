# 智能体

## 分层

| 层 | 路径 | 规则 |
| --- | --- | --- |
| 纯计算 | `agent/core/` | 禁止 import `agent.llm` |
| 模型 | `agent/llm/` | 唯一能发模型请求的地方。工厂是 `llm/client.py`（不要和 `llm/session/client.py` 搞混，后者是页面对话入口 `reply`） |
| 步骤 | `agent/steps/` | 每个名字一个目录，`program.py` 提供 `run`。当前只有 `example` |

对话入口是 `llm/graph.py`（`reply` 转给 `llm/session/client.py`）。图在 `llm/agents/chat.py` 里、按模型配置首次调用时构建。

对话技能只在 `llm/skills/`，名单在 `llm/skills/__init__.py` 的 `DIALOGUE`。当前三份：`calculation-order`、`page-actions`、`local-rules`。`local-rules` 是读 `knowledge/local/` 的对照示例。模型用 `read_file` 读 `/skills/**`。领域技能照 `local-rules` 的 `SKILL.md` 另开目录，并登记进 `DIALOGUE`。

计算工具在 `agent/tools/`：`pipeline_steps`、`run_example`、`recent_calculation`、`page_actions`、`local_rules`。`run_example` 在 `chat.py` 的 `interrupt_on` 里，页面确认后才执行。`local_rules` 只读文件，不用确认。

`registry.ENABLED` 决定哪些步骤真的会执行。当前是 `("example",)`。`steps/__init__.py` 的 `ORDER` 只用于展示，不能调换来代替 ENABLED。

各步提示在 `llm/prompts/agents/<名字>/AGENTS.md`。当前只有 `example`。总控正文是 `llm/prompts/system_prompt.md`。

## 加一步

见根目录 `CONTENT.md` 第 4 节。
