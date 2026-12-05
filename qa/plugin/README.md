# dsh-plugin-rwa-qa-manager

RWA Intelligent QA Manager 0.7.0-P1：schema v4 底座 + M01 垂直切片 + 定时资产治理扫描。

## 定位

- **Host + Client**：Host 注册 Agent 工具与只读 JSON API；Client 注册 DSH 侧栏图标和主面板工作台。
- **数据源**：复用 `qa/manager/data/store.json`，不新建第二套数据库。
- **不执行测试**：执行仍由 `qa/scripts/`、Playwright、node:test、pytest 承担；插件只登记、审批、追溯和报告。
- **不改业务代码**：只读写 `qa/manager/data/store.json`，不碰 `client/`、`server/`、`agent/`、`sql/`。

## 工具

| 工具 | 作用 |
| --- | --- |
| `rwa_qa_ping` | 健康检查 |
| `rwa_qa_project_inspect` | 项目、模块、store 路径、Git 状态、安全 QA 环境、实体计数 |
| `rwa_qa_module_list` | 模块清单 |
| `rwa_qa_requirement_list` | 需求清单（按模块/状态） |
| `rwa_qa_requirement_create` | 创建 BR/FR/TR/NFR 需求（DRAFT） |
| `rwa_qa_requirement_approve` | 0.6.0-B 起禁用；APPROVED 只走本人确认 |
| `rwa_qa_requirement_update` | 更新需求字段；已批准需求回到 PROPOSED |
| `rwa_qa_testpoint_list` | 测试点清单（按模块/状态/维度） |
| `rwa_qa_testpoint_propose` | 提出测试点（PROPOSED） |
| `rwa_qa_testpoint_review` | 复核测试点（REVIEWED） |
| `rwa_qa_testpoint_approve` | 0.6.0-B 起禁用；APPROVED 只走本人确认 |
| `rwa_qa_testpoint_update` | 更新测试点字段；已批准测试点回到 REVIEWED |
| `rwa_qa_case_list` | 案例清单（按模块/状态/优先级/测试点） |
| `rwa_qa_case_generate` | 生成详细案例（PROPOSED） |
| `rwa_qa_case_update` | 更新允许的案例字段；已批准案例会退回 REVIEWED |
| `rwa_qa_case_review` | 复核案例（REVIEWED；缺字段会拒绝） |
| `rwa_qa_case_approve` | 0.6.0-B 起禁用；APPROVED 只走本人确认 |
| `rwa_qa_case_automate` | 登记自动化脚本（脚本必须存在），状态变 AUTOMATED |
| `rwa_qa_proposal_create` | Agent 创建编辑建议（不直接改资产） |
| `rwa_qa_proposal_list` | 列出编辑建议 |
| `rwa_qa_governance_scan` | 运行 P1 Asset Governance Agent；只写事件/任务/门禁 |
| `rwa_qa_baseline_candidate` | 从通过门禁的资产生成 Candidate Baseline |
| `rwa_qa_trace_matrix` | 需求 → 测试点 → 案例 → 自动化 追溯矩阵 |
| `rwa_qa_coverage_gaps` | 覆盖缺口清单 |
| `rwa_qa_case_report` | 生成 Markdown 质量报告 |
| `rwa_qa_run_record` | 记录一次执行摘要（不执行测试） |

## 数据模型

读取/写回 `qa/manager/data/store.json`，并补以下新字段（缺省时自动补空）：

- 需求：`type`（BR/FR/TR/NFR）、`description`、`acceptanceCriteria`、`parentRequirementId`、`owner`、`relatedCode`、`version`、`status`。
- 测试点：`objective`、`scenario`、`dimension`、`priority`、`riskLevel`、`sourceEvidence`、`expectedCoverage`、`statusHistory`。
- 案例：`objective`、`riskLevel`、`preconditions`、`testData`、`steps`、`expectedResults`、`assertions`、`testLayers`、`businessReferences`、`evidenceRequirements`、`caseVersion`、`automationStatus`、`automationScriptStatus`、`approval`、`statusHistory`。
- 审批：`store.approvals[]`；案例版本：`store.caseVersions[]`。

兼容现有 manager CLI 的字段：`requirementIds`、`testpointIds`、`automation`、`status`、`priority` 等。

## 状态口径

- 需求：`DRAFT → PROPOSED → UNDER_REVIEW → APPROVED`（插件当前实现 `DRAFT → APPROVED`，其余状态可由 CLI/后续工具补齐）。
- 测试点：`PROPOSED → REVIEWED → APPROVED`，`DEPRECATED` 终止。
- 案例：`PROPOSED → REVIEWED → APPROVED → AUTOMATED`，`DEPRECATED` 终止。
- `BLOCKED` 不是案例生命周期状态；它是执行条件/结果，用 `blockedReason` 记录。
- 只有 `APPROVED`/`AUTOMATED` 案例可以登记自动化；`rwa_qa_case_approve` 要求 `approved_by=user`，Agent 不能自批。

## 安装

在 DSH 中通过 Plugin Manager 安装本目录（绝对路径）：

```text
plugin_manager action=install_bundle target=/absolute/path/to/rwa-agent/qa/plugin
```

安装后 `list_plugins` 显示 `rwa-qa-manager` 为 `active`；0.7.0-P1.4 包含 26 个 `rwa_qa_*` 工具、R1 工作台、schema v4、编辑/建议、本人确认令牌、P1 事件/任务/Context Pack 基础和定时资产治理扫描。Host 端改动需要重启 DSH 加载。

> 插件读取的是**当前会话工作目录**下的 `qa/manager/data/store.json`。如果找不到，请从 RWA 仓库根目录打开会话，或先执行 `node qa/manager/cli.mjs init`。

## 当前安装状态

- 包：`dsh-plugin-rwa-qa-manager@0.7.0-p1.13`
- 已通过 `plugin_manager install_bundle` 安装到 desktop profile
- 状态：0.7.0-P1.4.1 已安装 applied；store 保持 schema v4（未新增集合）
- P1.4.1 修正：调度器在 `timer + workingDirectory` 作用域内解析工作目录，避免启动时找不到 store.json
- 安装后调用 `rwa_qa_ping` 复验版本；Host 端改动需要重启 DSH 加载
- 旧的 `dsh-plugin-rwa-qa-0.1.3.tgz` 是历史包，不是当前版本

## 测试

```bash
cd qa/plugin
npm test
```

测试覆盖 domain、工作台只读 API、治理诊断、M01 清单、迁移、备份/恢复、文件锁、expectedVersion 和定时扫描幂等；当前 **64/64 通过**，不需要 DSH 运行时。

## 0.6.0-A1：store 迁移 dry-run

```bash
cd qa/plugin
npm run store:migrate -- --dry-run
```

输出：

- `qa/manager/data/backups/<UTC>-pre-migration-dry-run.json` 及其 `.meta.json`；
- `qa/reports/store-migration-0.6.0-a-dry-run.md`；
- `qa/manager/data/migrations/<UTC>-dry-run.json`。

dry-run 只增加 schema/版本/确认状态元数据，不改任何业务字段，不写 `store.json`。

A2 已完成，`--yes` 已启用；当前 store 已经是 schema v3，再执行会幂等。

## 0.6.0-A2：schema v3 写入底座

已实现：

- `store.json` schema `1 → 3`：增加 `confirmations`、`operations`、`proposals`、`testpointVersions` 等；
- 现有 6 个 APPROVED 实体标记 `LEGACY_UNVERIFIED`，不伪造审批；
- 写前自动备份 + sha256 metadata；
- 跨进程 `.store.lock` + 进程内队列；
- 统一 `mutateStore` 写入口；
- `expectedVersion` 冲突返回 `QA_VERSION_CONFLICT`（工具参数 `expected_version`）；
- `operations` 审计（action/source/actor/target/前后版本/前后 hash）；
- 恢复演练：备份可恢复到临时文件，sha256 一致。

命令：

```bash
npm run store:backup -- --list
npm run store:backup -- --backup --reason manual
npm run store:backup -- --restore <backup-id> --to /tmp/restore-drill.json
npm run store:verify
```

迁移记录：

- [applied](qa/reports/store-migration-0.6.0-a-applied.md)
- [dry-run](qa/reports/store-migration-0.6.0-a-dry-run.md)

## 安全

- `rwa_qa_project_inspect` 只返回 `.env.qa` 的 URL、版本、库名等非敏感字段，不返回密码/Token。
- `rwa_qa_case_automate` 只接受**工作区内已存在**的脚本路径。
- 所有写操作通过 `qa/manager/data/store.json` 原子写入（tmp + rename），进程内串行化。
- 不连接 MySQL、不执行 Playwright、不修改业务代码。


## 0.6.0-B：编辑与 AI 建议

已实现：

- 需求 / 测试点 / 案例结构化编辑；
- `PATCH /api/rwa-qa/{requirements|testpoints|cases}/:id`，必须带 `expectedVersion`；
- 409 `QA_VERSION_CONFLICT`，不覆盖别人版本；
- 案例/测试点 `POST .../review`，字段不完整会拒绝；
- Agent 工具 `rwa_qa_proposal_create` / `rwa_qa_proposal_list`；
- 工作台「建议」页：Diff、逐条应用/拒绝；
- 应用建议只产生 `PROPOSED/REVIEWED`，**不会写 `APPROVED`**；
- Agent 的 `rwa_qa_*_approve` 在 B 阶段被禁用，返回 `QA_AGENT_APPROVAL_FORBIDDEN`；
- 所有写操作走 A2 的备份/锁/审计。

写接口必须带：

```http
X-RWA-QA-Write: 1
Content-Type: application/json
```

```json
{ "patch": { "title": "..." }, "expectedVersion": 3, "note": "workbench edit" }
```

> B 阶段没有审批入口；`APPROVED` 留到 0.6.0-C 的本人确认 + 一次性令牌。

## 0.6.0-C（M01 切片）：本人确认

已实现：

- `POST /api/rwa-qa/confirmations/issue`：签发一次性令牌，绑定 target/version/hash，5 分钟有效；
- `POST /api/rwa-qa/confirmations/confirm`：服务端校验令牌/版本/哈希，写 `APPROVED` + `confirmations[]`；
- `confirmedBy` 固定 `user`，不从请求体取；
- 时间/来源/前后哈希/备注入账；
- 工作台详情「本人确认」按钮 + 确认弹窗；
- Agent 的三个 `*_approve` 仍禁用；
- 令牌复用、过期、内容变化都会失效。

C 阶段只做 M01 垂直切片：`M01-TP-02` + `M01-TC-02`。不做全量 M01 Wave 1–4。

## P1.4：定时资产治理扫描（已安装）

P1.4 在 P1.3 基础上增加定时扫描：不再依赖手动调用 `rwa_qa_governance_scan`，Host 会按时间桶自动产生事件、任务和质量门禁。

- 运行在 Host 的 `ctx.timer` 上，随插件卸载而释放；
- 默认每 6 小时扫描一次 M01；启动时若当前时间桶未扫描，立即补一次；
- 同一模块、同一时间桶只扫描一次（eventKey 幂等），重复 tick 或 Host 重启不会重复建任务；
- 只写 `events` / `agentTasks` / `agentRuns` / `qualityGates` 元数据，不改需求、测试点、案例内容；
- 事件完成后状态为 `DONE`，失败为 `FAILED`，不再停留在 `NEW`。

环境变量：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `RWA_QA_SCAN_ENABLED` | `1` | 是否启用定时扫描 |
| `RWA_QA_SCAN_MODULES` | `M01` | 逗号分隔模块，如 `M01,M03` |
| `RWA_QA_SCAN_INTERVAL_MS` | `21600000` | 扫描周期，最小 60000 |
| `RWA_QA_SCAN_TICK_MS` | `60000` | 调度器检查间隔，最小 15000 |
| `RWA_QA_SCAN_MAX_CASES` | `50` | 单次扫描案例上限 |
| `RWA_QA_SCAN_ON_START` | `1` | Host 启动时是否补扫当前时间桶 |

外部 cron / CI 也可以直接跑一次：

```bash
npm run scan:scheduled
npm run scan:scheduled -- --force --module M01
```

P1.2 已跑 M01 扫描（历史记录）：

```text
17 案例 + 18 测试点
CANDIDATE: case:M01-TC-02, testpoint:M01-TP-02
REVIEW: 33
Candidate Baseline: BASE-mx8f30qd-93da
baselineItems: 2
```

只写事件/任务/门禁/基线元数据，未改案例内容；没有 APPROVED Baseline。
P1.3 的 AI Ops 首页保留，并新增「定时扫描」卡片：模块、待执行/已执行、上次扫描、下次计划、调度器错误。

只读 dry-run：

```bash
npm run schema:v4:dry-run
```

输出：

```text
qa/reports/schema-v4-dry-run.md
qa/manager/data/migrations/<UTC>-schema-v4-dry-run.json
```

已执行：

```bash
npm run schema:v4:apply -- --yes
```

结果：schema `3 → 4`，新增 8 个集合，业务指纹一致；迁移前备份：

```text
qa/manager/data/backups/2026-12-04T03-10-48-007Z-pre-schema-v4.json
```

报告：

- [schema-v4-dry-run.md](../reports/schema-v4-dry-run.md)
- [schema-v4-applied.md](../reports/schema-v4-applied.md)

## 测试工作台（0.6.0-C）

除 26 个 Agent 工具外，0.7.0-P1.4 提供 **DSH 内嵌治理工作台**、schema v4 底座、编辑抽屉、建议页、质量门禁、Candidate Baseline 和定时扫描：

- 左侧栏 `sidebar.panellist` 增加 `RWA QA` 图标；
- 中央 `main` 面板 key `rwa-qa` 渲染完整工作台；
- Host 通过 `ctx.webServer.register` 暴露 `/api/rwa-qa/*` 只读 JSON API；
- 客户端用同源 `fetch('api/rwa-qa/...')` 读取，不连接 MySQL、不读本地文件。

工作台页签：

```text
AI Ops | 总览 | 需求 | 测试点 | 案例 | 追溯 | 缺口 | 治理 | 建议 | M01 清单 | 报告
```

R1 范围：只读看板、列表、详情抽屉、追溯矩阵、缺口分类、治理任务、M01 清单、Markdown 报告；支持搜索/筛选/排序/分页/深链接。0.6.0-C 在 B 之上增加一次性确认令牌、确认账本和本人确认 UI；只有 REVIEWED 对象可经令牌写 APPROVED。

### 工作台 API

```text
GET /api/rwa-qa/ops
GET /api/rwa-qa/schedules
GET /api/rwa-qa/snapshot?module=
GET /api/rwa-qa/requirements?module=&q=&status=&priority=&limit=&offset=
GET /api/rwa-qa/testpoints?module=&q=&status=&priority=&dimension=&limit=&offset=
GET /api/rwa-qa/cases?module=&q=&status=&priority=&limit=&offset=
GET /api/rwa-qa/trace?module=
GET /api/rwa-qa/gaps?module=
GET /api/rwa-qa/governance?module=
GET /api/rwa-qa/m01-checklist
GET /api/rwa-qa/report?module=
GET /api/rwa-qa/entity?type=&id=
```

### 深链接

工作台使用 hash 记录状态，可直接复制分享：

```text
#rwa-qa?module=M01&tab=cases&id=M01-TC-01&q=四视图
```

页面右上角「复制链接」会把当前 module/tab/筛选/详情一起复制。

### 构建客户端 half

```bash
cd qa/plugin
npm run build:client
```

客户端源码在 `src/client/index.jsx`，构建产物是 `lib/client.js`。`lib/client.js` 必须是 DSH 的 `window.__ModuleLoader__.load({ id, factory })` 格式，不能直接打包成普通 ESM。

`package.json` 的 `dsh.client` 必须是：

```json
{
  "platform": "web",
  "inject": ["dsh-desktop-workbenches"]
}
```

`dsh.client.inject` 是**必需**的，且必须包含 `dsh-desktop-workbenches`；缺失时客户端 half 不会进入模块图。

### 安装与刷新

```text
plugin_manager action=install_bundle target=/absolute/path/to/rwa-agent/qa/plugin
```

0.4.0 同时改了 Host 和 Client：Host API 需要 **重启 DSH** 才会由新进程加载；客户端 half 需要页面重新启动。只刷新页面可能只加载客户端 half，Host 仍是旧进程。请**重启 DSH**后再打开工作台。

如果图标没有出现：

1. 确认 `list_plugins` 中 `rwa-qa-manager` 为 active；
2. 确认 `qa/plugin/lib/client.js` 以 `window.__ModuleLoader__.load` 开头；
3. 刷新页面查看浏览器 Console 是否有客户端模块加载错误；
4. 确认安装的是 0.4.0（`rwa_qa_ping` 返回 `rwa-qa-manager 0.4.0`）。
