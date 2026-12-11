# 后端

Koa 2，前缀 `/api`，默认 `http://127.0.0.1:8780`。计算不在这里，在 `agent/`。

## 目录

| 路径 | 作用 |
| --- | --- |
| `src/index.js` | 全部 HTTP 路由，以及下划线列到驼峰的转换 |
| `src/db.js` | `query(sql, params)`。先读仓库根 `.env` 的 `MYSQL_*`，再读本目录 `.env` 补 `PORT` / `AGENT_URL`。已在进程环境里的键不覆盖（QA 用这个隔离） |
| `src/admin.js` | 登录、用户、角色、菜单、日志、大模型配置、Token 调用记录 |
| `src/requestContext.js` | 请求级 ALS |
| `../sql/001_schema.sql` | 建库建表 |

新路由加在 `index.js`。查询用 `?` 占位，不要拼接 SQL，不要新建第二个连接池。
