# QA

测的是壳：登录、导航、健康检查、隔离守卫、`example` 流水线。矩阵见 `TEST_PLAN.md`。

独立栈端口 **5174 / 8781 / 8767**，库 **`app_qa`**。不要对演示栈 5173 / 8780 / 8766 跑。

## 目录

| 路径 | 作用 |
| --- | --- |
| `tests/e2e/` | Playwright：`login.spec.js`、`navigation.spec.js` |
| `tests/api/` | `health.test.js`、`items-write.test.js` |
| `tests/unit/` | `guard.test.js` |
| `tests/python/` | `test_pipeline.py` |
| `fixtures/` | `env.js`、`auth.js`、`guard.js` |
| `scripts/` | 起停独立栈、灌 `app_qa` |
| `handoff/` | 缺陷移交单槽 |
| `.env.example` | 复制为 `.env.qa` |

命令都在 **`qa/`** 里执行（`npm test` 用的是本目录 `package.json`，不是仓库根目录）：

```bash
cd qa
cp .env.example .env.qa          # 填 QA_MYSQL_PASSWORD
mysql -u root -p -e "CREATE DATABASE IF NOT EXISTS app_qa DEFAULT CHARSET utf8mb4;"
QA_DB_SETUP_CONFIRM=YES npm run setup:test-db
npm install
npx playwright install chromium
npm run stack:start:web
npm test
npm run stack:stop
```

`setup:test-db` 读取仓库根目录的 `sql/001_schema.sql` 和 `002_seed.sql`，把库名从 `app` 改写成 `app_qa` 再灌进去。
