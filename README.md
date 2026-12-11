# 计量工作台框架

通用壳：登录和权限、侧栏、右下角对话、确认后再跑计算、系统管理。  
领域页面和监管计算不在本仓库；用「示例记录」和 `example` 步证明闭环还能用。

生成代码前先读 `AGENTS.md`。加业务前先读 `CONTENT.md`（要补哪些文件和表）。

## 目录

| 路径 | 作用 |
| --- | --- |
| `client/` | Vue 页面、菜单。说明见 `client/README.md` |
| `server/` | Koa `/api`。说明见 `server/README.md` |
| `sql/` | `001_schema.sql` 建表，`002_seed.sql` 灌数 |
| `agent/` | 对话总控和计算流水线。说明见 `agent/README.md` |
| `knowledge/` | 领域规则槽。对照示例在 `local/` 和 `weknora/` |
| `samples/` | 示例源文件，给 `example` 步用 |
| `qa/` | 壳的自动化测例 |
| `app.py` | Flask：`/health`、`/health/qa`、`/api/agent/chat` |
| `CONTENT.md` | 往这个壳上加一个领域时要准备什么 |

## 运行

端口：前端 5173、Koa 8780、Flask 8766。库名 `app`。pm2 进程名是 **`app-agent`** 和 **`app-api`**（不是旧的 `rwa-agent` / `rwa-api`）。

首次：

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env                 # 填 MYSQL_*；对话再填 MODEL_API_KEY；知识库填 WEKNORA_*
npm install -g pm2

cd client && npm install
cd ../server && npm install && cp .env.example .env   # 只需 PORT / AGENT_URL

mysql -u root -p < sql/001_schema.sql
mysql -u root -p < sql/002_seed.sql
```

日常：

```bash
./start.sh                    # pm2 拉起 app-agent(8766) 和 app-api(8780)
cd client && npm run dev      # http://127.0.0.1:5173
pm2 logs app-agent
pm2 restart app-agent         # 改过任何 Python 后必须执行
```

`pm2 restart app-agent` 是硬性的：`agent/llm/graph.py` 的图在首次调用时构建，不重启就还是旧的。

命令行试算（不经过对话）：

```bash
python -m agent.core.pipeline.pipeline samples/demo.txt
```

演示账号 `admin` / `kit2026`。

## 三个进程和请求怎么走

| 进程 | 入口 | 端口 | pm2 名 |
| --- | --- | --- | --- |
| Vite | `client/` | 5173 | 不用 pm2，本机 `npm run dev` |
| Koa | `server/src/index.js` | 8780 | `app-api` |
| Flask | `app.py` | 8766 | `app-agent` |

- 页面按钮 → `POST /api/...` → Vite 代理 → Koa → MySQL
- 右下角 AI → `POST /api/agent/chat` → Koa 转发到 Flask `8766` → `agent.llm.graph.reply`

计算只发生在 `agent/`。`registry.ENABLED` 里没有的步骤会停住，不要补一个数让流水线继续。
