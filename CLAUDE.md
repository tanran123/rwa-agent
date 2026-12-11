# CLAUDE.md

写代码前先读 `AGENTS.md`。冲突时以它为准。加领域前读 `CONTENT.md`。

- 只写本轮打开过的名字。缺了就停下来写出缺的名字。
- 分层：页面 → `client/README.md`；接口/库表 → `server/README.md`（列名以 `sql/001_schema.sql` 为准）；计算 → `agent/README.md`；规则包 → `knowledge/README.md`。
- 跨层顺序：库表 → 接口 → 前端 API → 页面和菜单。计算步骤按 `agent/README.md`。
- 计算只发生在 `agent/`。不要在前端或 Koa 里另写一套结果。

## 常用命令

首次安装（Python 智能体 + 两个 Node 服务）：

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env                      # 填 MYSQL_*；对话填 MODEL_API_KEY；知识库填 WEKNORA_*
npm install -g pm2

cd client && npm install
cd ../server && npm install && cp .env.example .env   # PORT / AGENT_URL
```

数据库（先建表，再灌数据）：

```bash
mysql -u root -p < sql/001_schema.sql
mysql -u root -p < sql/002_seed.sql
```

日常运行：

```bash
./start.sh                    # pm2 拉起 app-agent(8766) 和 app-api(8780)
cd client && npm run dev      # 前端 http://127.0.0.1:5173
pm2 logs app-agent
pm2 restart app-agent         # 改过任何 Python 后必须执行
```

`pm2 restart app-agent` 是硬性的：`agent/llm/graph.py` 的图在首次调用时构建，不重启就还是旧的。

其它：

```bash
python -m agent.core.pipeline.pipeline samples/demo.txt [结果.txt]   # 示例计算，在仓库根目录执行
cd qa && npm test                                                        # 壳的自动化测例，先起独立 QA 栈
```

`client` 和 `server` 的 `package.json` 里只有 `dev`/`start`/`build`。QA 在 `qa/package.json`。

## 三个进程和请求怎么走

| 进程 | 入口 | 端口 | 作用 |
| --- | --- | --- | --- |
| Vite | `client/` | 5173 | 前端开发服务，把 `/api` 代理到 8780 |
| Koa | `server/src/index.js` | 8780 | 全部 `/api/*` 接口，读 MySQL。pm2 名 `app-api` |
| Flask | `app.py` | 8766 | 智能体对话。pm2 名 `app-agent` |

浏览器的两条路径：

- 页面按钮 → `POST /api/...` → Vite 代理 → Koa → MySQL。
- 右下角 AI → `POST /api/agent/chat` → Koa **原样转发**到 `http://127.0.0.1:8766` → Flask 调 `agent.llm.graph.reply`。Koa 侧不实现智能体。

登录：`admin` / `kit2026`。库名 `app`。库地址、模型密钥、知识库都写在仓库根 `.env`；`server/.env` 只留端口。不要提交。
