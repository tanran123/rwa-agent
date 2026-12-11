# 加领域时要准备什么

本仓库是壳。下面按「必须有的配置」和「加一个业务模块要落哪些文件」写。没有列出的名字不要编。

## 1. 本机配置（跑起来）

| 文件 | 必填 | 说明 |
| --- | --- | --- |
| `.env` | `MYSQL_HOST` / `MYSQL_DATABASE` / `MYSQL_PASSWORD` | 库地址和账号。演示库名 `app`。对话另填 `MODEL_API_KEY`；`MODEL_NAME`、`MODEL_PROVIDER` / `MODEL_BASE_URL` 可选。登录后「大模型配置」优先于模型这几项。外部知识库用 `WEKNORA_BASE_URL`、`WEKNORA_API_KEY`（没有就不填） |
| `server/.env` | 否 | 只留 `PORT=8780`、`AGENT_URL=http://127.0.0.1:8766`。不要把库地址写在这里 |
| `qa/.env.qa` | 跑 QA 才需要 | 库名必须是 `app_qa`，端口 5174/8781/8767。QA 进程里的 `MYSQL_*` 由脚本从这份改写，不会用演示库 |

不要把这三份提交到 Git。

## 2. 演示数据（已经有一份）

| 内容 | 现在是什么 | 换成领域时 |
| --- | --- | --- |
| 库 `app` | `sql/001_schema.sql` | 新表先改这个文件，列名以下划线为准 |
| 种子 | `sql/002_seed.sql`：辖区 `DEMO`、机构 `demo-org`、示例记录 `item-1`、管理员 | 换成真实辖区/机构/账号；密码只存 SHA-256 |
| 示例文件 | `samples/demo.txt` | 领域计算用的样例输入 |
| 本地规则 | `knowledge/local/示例规则.md`、`示例参数.json` | 换成领域条款和键 |
| 外部知识库 | `knowledge/weknora/weknora.py` | 在同目录补请求；密钥仍用根 `.env` 的 `WEKNORA_*` |
| 对话技能 | `agent/llm/skills/local-rules/SKILL.md` | 新技能照这份写，并登记 `DIALOGUE` |
| 计算步 | `agent/steps/example/`、`agent/llm/prompts/agents/example/AGENTS.md` | 新步照这份写，跑通后再进 `ENABLED` |
| 页面 | `client/src/view/sample/ItemsView.vue` | 新页照这份写 |

## 3. 加一个领域页面（配置/主数据）

按这个顺序，一层只改一层：

1. `sql/001_schema.sql` 加表
2. `server/src/index.js` 加 `router.get` / `put`，在路由函数里把列名转成驼峰
3. `client/src/api/*.js` 路径和后端相同，不要自己加 `/api`
4. `client/src/view/...` 页面：照 `client/src/view/sample/ItemsView.vue`（`AsyncView`、`panel`、`tbl`、`useAgentForm`）
5. `client/src/utils/nav.js` 和 `client/src/router/index.js` 路径必须一致
6. `server/src/admin.js` 的 `MENUS` 加上菜单 id，否则权限页看不到
7. `client/src/utils/agentCatalog.js` 登记这一页的 path、form、fields，对话才能填表

页面只用接口响应里出现过的键。库里有、响应里没有的列，页面不能直接读。

## 4. 加一个计算步骤

1. `agent/steps/<名字>/program.py`：`NAME`、`DETAIL`、`status()`、`run(context)`。缺路径就设 `stopped` / `stop_reason`，不要估算
2. `agent/llm/prompts/agents/<名字>/AGENTS.md`：开头 `description`，正文是这一步的提示，不要写回 Python 字符串
3. `agent/steps/__init__.py` 的 `ORDER` 追加（监管/业务顺序，只用于展示）
4. `program.run` 能用真实输入跑通后，才把名字写入 `agent/core/pipeline/registry.py` 的 `ENABLED`
5. `agent/tools/steps.py` 增加计算工具，并在 `agent/tools/__init__.py` 的 `tools` 列表里导出。需要确认时在 `agent/llm/agents/chat.py` 的 `interrupt_on` 登记工具名（当前已有 `run_example`）
6. `agent/llm/skills/calculation-order/SKILL.md` 写明当前 `ENABLED`。新的对话技能照 `local-rules` 另开目录，把名字追加进 `DIALOGUE`

没有进 `ENABLED` 的步骤，不要在对话、工具或前端补一个系数让流水线继续。

## 5. 不要放在前端或 Koa 里的东西

- 任何「算出来的金额」或系数
- 第二套 axios / 路由 / Vuex
- `.vue` 里的 `axios` / `fetch`
- 密钥

## 6. 本壳刻意没有的能力（要的话另开一轮）

JSON 规则文档与版本发布快照、分组助手 + SSE 会话、公式引擎、QA Manager / orchestrator / Claude 插件。
