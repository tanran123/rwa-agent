# 信用风险 RWA

生成代码之前先读 `AGENTS.md`。它约定编程助手怎么和下面这些说明协作：先读本文件判断功能属于前端、后端还是智能体，再打开对应目录里的 `README.md`，按清单落文件。Cursor 会通过 `.cursor/skills/rwa-codegen/` 走同一套步骤。DeepSeek 或其他助手打开本仓库时，也从 `AGENTS.md` 开始。

加功能时直接说想要的效果，一两句就够。右下角的 AI 在其他页面只做权重计算。在暴露分类规则页，页签上添加会先复制通用。对话先说明当前规则，确认后再问要不要保存，保存后才画到画布。每个产品的对话单独保留。

## 目录

| 路径 | 作用 |
| --- | --- |
| `client/` | Vue 前端。页面、菜单、调用接口。说明见 `client/README.md`。 |
| `server/` | Koa 接口，读 MySQL。说明见 `server/README.md`。 |
| `sql/` | 库表。`001_schema.sql` 建表，`002_seed.sql` 灌数；已有库执行 `003_product_group_agent.sql` 补分组智能配置表。表的用途写在后端说明里。 |
| `agent/` | 计算智能体。总控、流水线、底稿页和市场风险公式见 `agent/README.md`。 |
| `knowledge/` | 规则库。本地规则在 `local/`，微信知识库对话在 `weknora/`。说明见 `knowledge/README.md`。 |
| `app.py` | Flask。把 `/api/agent/chat`、`/api/rules/chat` 交给 Python，并提供底稿和规则库接口。 |
| `langgraph.json` | LangGraph 应用配置。图是 `agent/llm/graph.py` 的 `agent`。 |
| `output/` | 每次计算写出的留痕和结果工作簿。不提交。 |
| `tools/build-seed.mjs` | 从 `server/data/master_data.cjs` 和分类 JSON 重新生成 `sql/002_seed.sql`。 |
| `tools/import-liquidity.mjs` | 把 `server/data/liquidity.v1.0.0.json` 的流动性产品、标准字段、规则、参数表和名单导入某个监管规则版本。默认香港当前版本；`--reset` 先清空该版本的流动性配置。 |
| `tools/import-rulesets.mjs` | 把 `docs/信用风险规则/` 下的香港 STC 分类规则、风险权重、8 套字段映射、产品注册、参数表和名单导入某个监管版本，写入 `rule_document`、`rule_parameter_table`、`rule_list`。用法：`node tools/import-rulesets.mjs --version HK-SA-2026.1 --jurisdiction HK`。 |
| `tools/migrate-data-standards.mjs` | 从产品注册、分类/权重规则和映射文档生成版本级 `data_standard` 文档，并给标准字段、规则字段、映射补 `standard_code` / `source_standard` / `target_standard`，同时把 `source_type: enum` 归一为 `string`。默认 dry-run；确认后加 `--apply`。用法：`node tools/migrate-data-standards.mjs --version HK-SA-2026.1 [--validate|--apply]`。 |
| `tools/debug_step5.py` | 离线逐笔调试第五步暴露分类：打印规则文档、字段映射、facts、规则步骤和状态。用法见文件开头。 |
| `tools/simulate_step5.py` | 模拟 8 个产品类型、28 笔债项，调用第五步分类并核对期望结果；留痕写在 `output/traces/step5/SIM-STEP5/`。 |
| `tools/test_wizard.mjs` | 按向导顺序串行调用 Koa：上传、应用产品与映射、执行第五步分类、可选写入批次并读取结果明细。 |
| `tools/test_refine_scope.mjs` | 校验分组工作流的局部调整只重生成点名字段：用测试基线逐条运行单字段/多字段/系统字段用例，检查未点名字段、标准字段和映射是否保持不变。需要 Koa、Flask 和 admin 的大模型配置。用法：`node tools/test_refine_scope.mjs [--case single-default]`。 |
| `tools/test_group_session.mjs` | 校验分组会话：两轮连续对话共用同一 `sessionId` 和 LangGraph `thread_id`、问答轮不泄漏上一轮提案、分组会话隔离、旧客户端自动补会话；`SESSION_ID=...` 验证进程重启后继续同一会话，`RESUME_SESSION_ID=...` 验证批准后按同一线程恢复。需要 Koa、Flask 和 admin 的大模型配置。 |
| `ecosystem.config.cjs`、`start.sh` | 用 PM2 启动智能体和接口。 |
| `使用说明.md` | 同事克隆、导入数据库并启动的步骤。 |

## 分类规则和计算结果

分类规则和试算底稿放在权重这一步旁边。每次跑出来的文件写到仓库根目录 `output/`。

| 放哪里 | 内容 |
| --- | --- |
| `agent/subagents/weight/knowledge/` | 分类规则。计算读 `权重法风险暴露分类.json`。 |
| `agent/subagents/weight/samples/` | 试算底稿。 |
| `output/traces/` | 计算留痕，JSON 和 Markdown。 |
| `output/workbooks/` | 试算底稿算完后的结果工作簿。 |

底稿不在 `agent/subagents/weight/` 里面时，结果工作簿写在那个文件旁边，文件名是 `工作簿名_风险暴露分类.xlsx`。留痕仍写到 `output/traces/`。整表计算在仓库根目录执行 `python -m agent.core.pipeline.pipeline 工作簿.xlsx`，走 `agent/subagents/weight/calc/`。底稿页走 `agent/subagents/weight/paper/`，读同目录 `底稿模型计算.json`。

## 请求怎么走

页面按钮走接口：浏览器 `POST /api/...`，Vite 转到 `http://127.0.0.1:8780`，Koa 查 MySQL 或读文件。

右下角 AI 走智能体：页面 `POST /api/agent/chat`，Koa 转到 `http://127.0.0.1:8766/api/agent/chat`，Flask 调用 `agent.llm.graph.reply`。暴露分类规则页改走 `POST /api/exposure-tree/propose`：先说明规则，给出修改后由用户确认，再询问是否保存。保存走 `POST /api/exposure-tree/save`。规则助手是另一条：`POST /api/rules/chat`，问的是微信知识库，不是计算子智能体。

## 加功能时怎么说

用户只需要说效果，可以是一句片段，例如「条款也从右边弹出来」「EAD 要能新建，还能试算」。不必写菜单、接口或表名。

编程助手自己对上现有页面、接口和库表，再改代码。源文件里没有的字段、权重、条款号或金额，停下来写出缺的名字，不要编一个填上。

## 一个功能改哪里

说的是页面、菜单、筛选、表格：只改 `client/`。需要新数据时再加 `server/` 的路由；要落库时再改 `sql/`。

说的是列表、保存、导出、批次：改 `server/src/index.js`，查询放在现有模块或新建 `server/src/` 下的一个文件。前端在 `client/src/api/` 加对应函数。

说的是风险暴露权重、转换系数、缓释、风险加权资产汇总：改 `agent/subagents/` 里对应的那一步。分类规则只改 `agent/subagents/weight/knowledge/权重法风险暴露分类.json`。不要在前端或接口里另写一套权重。

说的是本地规则包：改 `knowledge/local/`。说的是规则对话或微信知识库：改 `knowledge/weknora/`。

跨两层时按这个顺序生成文件：库表、接口、前端 API、页面和菜单。智能体步骤不经过这四步，按 `agent/README.md` 单独加目录。

## 不要做的事

不要编造权重、条款号或金额。空字段或对不上的字段保持不命中。`ccf`、`crm`、`rwa` 还没进计算名单时，不要补一个数让流水线继续。

密钥只放在仓库根目录 `.env` 的 `MODEL_API_KEY`（旧的 `DASHSCOPE_API_KEY` 名称仍兼容），数据库密码只放在 `server/.env`。这两份文件不要提交，也不要写进回复。

## 运行

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
npm install -g pm2

cd client && npm install
cd ../server && npm install
cd .. && ./start.sh
cd client && npm run dev
```

`./start.sh` 拉起 `rwa-agent`（http://127.0.0.1:8766）和 `rwa-api`（http://127.0.0.1:8780），并交给 PM2 常驻。进程退出会自动再拉起；本机登录后也会再拉起。前端开发地址默认 http://127.0.0.1:5173 。改了 Python 之后执行 `pm2 restart rwa-agent`。改了 Koa 之后执行 `pm2 restart rwa-api`。
