# 框架 QA 测试矩阵

状态：`PASS` / `FAIL` / `BLOCKED`（栈未起）/ 写路径需 `QA_LOGIN_TESTS=1` 或 `QA_DB_TESTS=1`。

## 1. Vue E2E（`tests/e2e/`）

| 模块 | 测试点 | 文件 |
| --- | --- | --- |
| 登录 | 未登录跳转、必填校验 | `login.spec.js` |
| 登录 | 真实登录 | `login.spec.js`（`QA_LOGIN_TESTS=1`） |
| 导航 | `/` `/sample` `/tasks` `/system/users` 加载且无 `.notice.danger` | `navigation.spec.js` |

E2E 前置：`global-setup.js` 调用 `assertStackOrThrow()`。栈不可达或连到 `kit` / `rwa` 正式库时整轮不执行。

## 2. Koa API（`tests/api/`）

| 能力 | 文件 |
| --- | --- |
| `/health`、Flask `/health`、`/bootstrap`、`/items`、`/tasks` | `health.test.js` |
| `PUT /items/:id` | `items-write.test.js`（`QA_DB_TESTS=1`） |

## 3. 单元（`tests/unit/`）

| 能力 | 文件 |
| --- | --- |
| 隔离守卫拒绝 `kit` / `rwa`、拒绝非 QA 路径 | `guard.test.js` |

## 4. 流水线（`tests/python/`）

| 能力 | 文件 |
| --- | --- |
| `ENABLED` 只有 `example`；对 `samples/demo.txt` 计数并写到 QA output | `test_pipeline.py` |

## 5. 不在本预览里的东西

根目录 `qa/plugin/`、`orchestrator/`、`manager/`、Claude 插件、以及 `module01-*` / 版本管理 / 分组向导，
