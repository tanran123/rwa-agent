# RWA QA 自动化测试工程

独立测试工程，不修改 `client/`、`server/`、`agent/` 的既有业务语义，也不碰 PM2 与正式数据库。

**安全模型**：QA 必须跑在独立栈（Koa 8781 / Flask 8767 / Vite 5174）上，服务身份由 `/health/qa` 探针查询，**不靠环境变量假定已隔离**。守卫校验不通过时，写路径用例失败、E2E 整轮不执行。

## 技术栈

- Playwright Test + JavaScript：浏览器 E2E；
- Node.js `node:test`：Koa 接口、SSE 解析、会话安全矩阵、报告状态机自测；
- pytest：Flask/LangGraph/Python 纯逻辑与规则契约；
- `mysql2`：独立 MySQL 测试库只读契约；
- Python `sqlite3`：检查点只读校验。

## 目录

```text
qa/
  package.json
  playwright.config.js
  pytest.ini
  conftest.py               # 强制把 agent 输出目录指向 qa/.runtime（隔离关键）
  requirements-qa.txt
  TEST_PLAN.md
  .env.example
  fixtures/
    env.js                  # 环境、URL、香港版本参数
    guard.js                # 隔离守卫：probeStack / assertStackIdentity / gate
    run.js                  # 本轮 runId、唯一 QA Owner、会话登记表
    api.js                  # Koa API 调用（统一带唯一 Owner）
    auth.js                 # Playwright 登录态 + 契约驱动的会话 mock
    sse.js                  # 测试夹具自己的 SSE 解析（harness self-test）
    sse-frames.js           # 三方共用的 SSE 帧夹具
    decision-types.json     # 决策类型镜像（与产品枚举做一致性校验）
    contracts/              # 会话/提案响应字段契约
  tests/
    unit/                   # 报告状态机、隔离守卫、会话归属的纯函数自测
    api/                    # Koa API / SSE / 会话安全矩阵 / 契约一致性
    e2e/                    # Playwright
    python/                 # pytest
  scripts/
    lib/status.mjs          # 六态定义与判定
    lib/parse-playwright.mjs
    lib/parse-junit.mjs     # 区分 skipped / todo / xfailed / blocked
    lib/required.mjs        # 关键用例清单（缺失即 BLOCKED）
    lib/run-context.mjs     # runId、旧报告归档、时效判定
    lib/python.mjs          # pytest 解释器解析
    check-stack.mjs
    check-isolation.mjs     # probe / snapshot / verify
    start-qa-stack.sh       # 起 QA 独立栈（不调用 pm2）
    stop-qa-stack.sh
    setup-test-db.mjs       # 人工触发的独立库初始化
    provision-qa-db.sql     # 建库与受限账号语句（人工执行）
    run-all.mjs             # 归档旧报告 → 跑套件 → 汇总
    summarize.mjs           # 六态汇总
    collect-logs.mjs
    cleanup-test-data.mjs   # 默认 dry-run，SQL 层限定 qa-runner-*
  reports/
```

## 安装

```bash
cd qa
npm install
npx playwright install chromium   # 或设置 QA_CHROME_PATH 使用系统 Chrome
python3 -m venv .venv-qa
source .venv-qa/bin/activate
pip install -r requirements-qa.txt
cp .env.example .env.qa
```

`.env.qa` 不提交，默认输出到 `reports/`（已 gitignore）。

## 启动独立 QA 栈

```bash
# 前置：独立 QA 库与受限账号（人工执行一次）
mysql -u <admin> -p < scripts/provision-qa-db.sql
QA_DB_SETUP_CONFIRM=YES node scripts/setup-test-db.mjs   # 仅在 rwa_qa 上建表灌种子

npm run stack:start          # Koa 8781 + Flask 8767
npm run stack:start:web      # 额外起 Vite 5174（E2E 需要）
npm run stack:stop           # 只按 PID 停止，不触碰 pm2
```

**不要**用 8780/8766 跑任何写路径测试；E2E 的 `globalSetup` 会直接拒绝。

### QA 出口 IP 经常变化时

MySQL 账号是 `user@host`，默认只允许创建时的客户端出口 IP。出口 IP 变化会导致：

```text
ER_ACCESS_DENIED_ERROR
Access denied for user 'rwa_qa_app'@'...'
```

把 QA 应用账号和迁移账号放开到 `%`：

```bash
npm run db:open-public          # 预演：只打印现有账号和执行计划
npm run db:open-public:apply    # 执行：创建/重置 @'%' 账号并删除旧 IP 账号
```

脚本只处理 `QA_MYSQL_USER` 和 `QA_MYSQL_MIGRATE_USER`，不会动 `rwa_ro`、`rwa_qa_sync`，也不会碰正式库 `rwa`。执行后会：

- 创建或重置两个账号的 `@'%'` 版本；
- 只授予 `rwa_qa` 的 DML / DDL 权限；
- 删除这两个账号的旧 IP 来源，避免 MySQL 优先匹配旧 host；
- 用应用账号回连验证；
- 把 `qa/.env.qa` 的 `QA_MYSQL_CLIENT_HOST` 更新为 `%`。

管理员连接参数取自 `server/.env`，执行前请确认它指向 QA 数据库且具备 `CREATE USER` / `GRANT` 权限。

放开到 `%` 后，网络层仍应尽量只放行公司、VPN、CI 的可用范围；如果只能全开，至少使用独立 QA 账号、强密码、限制连接数，并在非测试时段关闭端口。

## 运行

```bash
npm run test:unit     # 报告状态机 / 守卫 / 会话归属（无需服务）
npm run test:api      # Koa 接口、SSE、会话安全矩阵
npm run test:e2e      # Playwright（需要 QA 栈 + 前端）
npm run test:py       # pytest
npm test              # 归档旧报告 → 全部套件 → 六态汇总
npm run report        # 只重算汇总（需先跑过 npm test）
```

## 报告状态（六态）

| 状态 | 含义 |
| --- | --- |
| `PASS` | 全部用例执行且全部通过 |
| `FAIL` | 存在 failed / error |
| `BLOCKED` | 关键用例未通过，或环境不可用 |
| `NOT_VERIFIED` | 无报告 / 报告无法解析 / 报告早于本轮起始 |
| `PARTIAL` | 有通过，但存在 skipped / todo / xfailed |
| 另单列 | `SKIPPED`、`XFAILED`、`TODO` |

聚合优先级：`FAIL > BLOCKED > NOT_VERIFIED > PARTIAL > PASS`。

`npm test` 在整体不是 `PASS` 时返回非零；`run-all` 开跑前会把上一轮产物移入 `reports/.stale/<runId>/`，旧报告不会冒充本轮。

## 数据安全

- **默认不执行任何 MySQL 写操作**；写路径用例必须同时满足 `QA_SESSION_TESTS=1` 与守卫校验。
- 守卫要求 Koa `/health/qa` 报告 `db` 与 `QA_MYSQL_DATABASE` 一致、且库名匹配 `*qa*/*test*/*ci*`。
- 守卫要求 Flask `/health/qa` 的 `runtime` / `traces` / `workbooks` 全部落在 `qa/.runtime/` 下。
- `conftest.py` 强制把 `RWA_OUTPUT_DIR` 指向 `qa/.runtime/output`，pytest 无论从哪启动都不会写正式 checkpoint/store。
- `test_sqlite_checkpoint.py` 在路径指向 `output/` 时**拒绝读取**。
- E2E 默认 `QA_MOCK_SESSION=1`，会话接口被拦截。
- 测试 Owner 为 `qa-runner-<runId>`，与真实账号命名空间隔离；只有本轮登记过的会话才允许关闭。
- `cleanup-test-data.mjs` 默认 dry-run，必须 `--yes`；SQL 层强制 `owner LIKE 'qa-runner-%'`。

## 推荐顺序

1. `npm run test:unit`
2. `npm run stack:start`
3. `npm run isolation:probe`（确认两个身份都正确）
4. `npm run test:api`
5. `npm run stack:start:web` + `npm run test:e2e`
6. `npm test`（出具基线）

## 香港试点参数

```text
QA_VERSION=HK-SA-2026.1
QA_FAMILY=LOAN
QA_JURISDICTION=HK
QA_GROUP=OBLIGOR_PROFILE
```

## 已知限制

- `activeRuns` 运行锁是**进程内** `Set`（`server/src/productGroupSession.js`），多实例 PM2 下不成立；本阶段不测跨进程并发。
- E2E 中 `/exposure-config`、`/tasks`、`/liquidity-config` 只做冒烟（无稳定数据锚点），测试名里已标注"未验证数据"。
- 三方 SSE 解析器均按 `\n\n` 切帧；若上游改发连续 CRLF 帧，多帧会被并成一帧（已在夹具中记录）。
- `collect-logs.mjs` 未接入 `run-all`，落盘不脱敏，使用前请自行确认日志内容。

## 双 Claude Code 协同层（Phase 1/2）

```text
qa/claude/        QA Claude Code 角色、7 Agent、9 Skill、权限与 Hook
qa/orchestrator/  任务编排器：Worktree、指纹、计划、执行、报告、缺陷、回归
qa/handoff/       缺陷移交给开发 Claude Code
qa/drafts/        QA 生成的案例/脚本草案
qa/oracle/        独立计算基准（占位，Phase 4）
```

```bash
node qa/orchestrator/cli.mjs doctor
node qa/orchestrator/cli.mjs task create --goal "测试 M01 监管规则配置模块" --module M01 --snapshot --autonomy A0
node qa/orchestrator/cli.mjs task start <taskId> --engine deterministic
```

## 业务测试文档

业务人员阅读的测试用例与执行报告放在 `qa/test-cases/`：

- 模板：`test-cases/TEMPLATE-业务测试用例与执行报告.md`
- 示例：`test-cases/module-01-version-management-test-cases.md`

要求：业务需求对应、业务说明、逐用例的前置/步骤/预期/实际、执行过程、结果汇总、未覆盖与风险、术语表；技术选择器和接口放附录。
QA 会话的 `test-reporting` Skill 会在证据目录额外生成 `business-report.md`。

## 约束

- 不将生产库 `rwa` 作为 QA 库；
- 不提交 `.env.qa`、MySQL 密码、模型密钥；
- 不直接使用被测函数输出作为预期结果；
- 计算类预期必须来自监管规则、独立计算或人工复核。
