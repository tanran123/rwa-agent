# RWA QA Manager · Phase 0 设计文档

> 对应 PRD《RWA QA Manager V1.0》第十九章 Phase 0 交付物。
> 本文只记录**已在本机核实**的事实与据此得出的设计；未核实的部分单独标注为"待核实"。

| 项 | 内容 |
| --- | --- |
| 文档版本 | v0.1（Phase 0） |
| 编写日期 | 2026-12-03 |
| 核实环境 | DSH Desktop，插件包版本 `0.2.2-rc.1`，cordis `~4.1.0` |
| 现有 QA 工程 | `qa/`，已沉淀 3 个模块 68 个自动化用例 |

---

## 1. Phase 0 目标与结论

### 1.1 本阶段要回答的三个问题

1. 本机 DeepSeek Harness 到底支持什么样的插件？
2. 现有 RWA QA 工程处在什么状态？
3. PRD 的六层架构能否落到这套插件机制上？

### 1.2 结论摘要

| 问题 | 结论 |
| --- | --- |
| 插件形态 | 基于 **cordis** 的"一切都是插件"：插件是 npm 包，导出 `name` / `inject` / `apply(ctx)` |
| 工具注册 | `ctx.tools.register(defineTool({...}))`，工具名是**扁平标识符**（如 `read_file`） |
| 持久化 | 有独立的存储子系统包（`dsh-storage` 系列），插件不自己造存储 |
| 可视化 | Web 端是**客户端插件**体系（slot 机制），不是服务端渲染页面 |
| 现有 QA 基础 | 68 个用例、4 个 spec、同步/隔离/报告脚本齐备，可直接作为动态测试的输入 |
| PRD 可落地性 | **可以落地**，但有两处必须按 DSH 实际约束改写（工具命名、工作台形态） |

---

## 2. 已核实的技术事实

### 2.1 本机插件生态系统

从 `app.asar` 中枚举到 200+ 个 `@deepseek-ai/dsh-*` 包，与本项目直接相关的有：

| 包 | 用途 |
| --- | --- |
| `dsh-tools` | 工具注册与执行流水线（`defineTool`） |
| `dsh-tool-*` | 内置工具实现，可作参考样例 |
| `dsh-storage` / `dsh-storage-json` / `dsh-storage-domain` | 持久化 |
| `dsh-session` / `dsh-session-persistence` | 会话与日志 |
| `dsh-client-ui-*` | Web 客户端 UI 插件 |
| `dsh-client-ui-plugin-manager` / `dsh-plugin-manager` | 插件安装与管理 |
| `dsh-jobs` | 后台长任务 |
| `cordis` + `cordis-plugin-loader` / `-hmr` | 插件装载与热更新 |

### 2.2 工具的最小形态（官方"工具编写参考"原文要点）

```ts
import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'my-tool'
export const inject = ['tools']

export function apply(ctx: Context) {
  ctx.tools.register(defineTool({
    name: 'read_file',
    description: 'Read a file from disk.',
    parameters: { path: { type: 'string', required: true, description: 'Absolute path' } },
    output: { schema: { type: 'string' }, render: (_a, v) => [{ type: 'text', text: v }] },
    async execute(args, exec) { /* args 已按 schema 校验并类型化 */ },
  }))
}
```

**四条硬约束**（来自官方文档）：

1. **注册即副作用**：dispose 插件即注销工具，不需要手动清理。
2. **`execute` 只返回规范 JSON 值**；模型可见文本由 `output.render` 生成，不能返回内容块。
3. **必须遵守 `exec.signal`**；取消时抛 `AbortError`，不要替换成普通 Error。
4. **预期失败抛带稳定 `code` 的 `HarnessError` 子类**，错误码由仓库统一规则约定。

### 2.3 长任务与 UI

- 长任务：`ctx.jobs.start({ kind, label, owner: exec.agent, run })`，配套 `job_kill` / 输出环。
- 工具结果卡片：`presentCall` / `presentResult` 返回 `card` 渲染意图（`generic` / `terminal` / `diff` / `read` / `search` / `web`）。
- **Web 端不消费 `presentCall/presentResult`**：内置 Web Client 通过 keyed slot `tool.call.toolview` 注册自己的视图，由客户端插件实现。

> 这意味着 PRD 第十四章的"插件工作台"必须做成**客户端插件**，而不是服务端页面。

### 2.4 现有 QA 工程现状（本仓库 `qa/`）

| 项 | 现状 |
| --- | --- |
| 自动化用例 | 68 个（模块 01：17、模块 02：16、模块 03：35），全部通过 |
| 测试层次 | Playwright E2E + 直接连 QA 库的断言 + 接口层断言 |
| 隔离手段 | `/health/qa` 探针、`rwa_qa` 独立库、`RWA_OUTPUT_DIR` 独立运行时目录 |
| 数据还原 | `sync:dry-run` / `sync:apply` 单向镜像 + 用例级还原 |
| 报告 | 3 份模块报告 + 2 份测试点/案例文档，含缺陷与待确认清单 |
| 已知缺口 | 需求→用例无编号关联；用例分散在各 spec；无执行记录库；无缺陷库 |

**这正是 PRD 想解决的问题域**，也说明 Phase 1 不是从零开始，而是把已有资产"登记入库"。

---

## 3. PRD 与本机能力的差异（必须调整的两处）

### 3.1 工具命名：不能带点号

PRD 第十五章使用 `qa.requirement.analyze` 这类命名。

**实际约束**：工具名是扁平标识符（`read_file`、`todo_write`），点号不是合法标识符风格。

**调整方案**：采用 `qa_` 前缀 + 下划线，例如：

| PRD 名称 | 实际工具名 |
| --- | --- |
| `qa.project.inspect` | `qa_project_inspect` |
| `qa.requirement.analyze` | `qa_requirement_analyze` |
| `qa.case.generate` | `qa_case_generate` |
| `qa.change.analyze` | `qa_change_analyze` |

语义与参数 Schema 不变，仅命名风格适配。**这是一个需要你确认的改动。**

### 3.2 工作台：是客户端插件，不是服务端页面

PRD 第十四章的工作台有 12 个导航区。在 DSH 里这属于客户端插件（slot 注册 + 组件），与"Host 侧工具"是两个不同的包。

**调整方案**：拆成两个包

- `dsh-plugin-rwa-qa`（Host）：工具 + 存储 + 业务逻辑
- `dsh-plugin-rwa-qa-client`（Client）：工作台界面

Phase 1 可以**先只做 Host + 命令行/对话式**，工作台推迟到 Phase 4（PRD 本身也是这么排的）。

---

## 4. 架构设计

### 4.1 分层映射

| PRD 层 | 落地形态 |
| --- | --- |
| 第一层 项目与需求管理 | Host 插件：`qa_project_*` / `qa_requirement_*` 工具 + 存储 |
| 第二层 测试设计管理 | Host 插件：`qa_plan_*` / `qa_testpoint_*` / `qa_case_*` |
| 第三层 动态测试智能 | Host 插件 + 调用模型：`qa_change_*` / `qa_impact_*` / `qa_coverage_*` |
| 第四层 自动化执行 | **适配器**：复用现有 `qa/` 工程（Playwright / node / pytest），不重写测试 |
| 第五层 测试质量管理 | Host 插件：`qa_evidence_*` / `qa_defect_*` |
| 第六层 报告与分析 | Host 插件生成 Markdown/JSON，工作台展示 |

**关键取舍**：第四层**不新建测试框架**。PRD 要求"统一管理 Playwright、Node、Python、数据库和 E2E"，现有 `qa/` 已经具备这五种能力，插件只负责**调度与登记**，不重新实现执行器。

### 4.2 数据存放

| 数据 | 位置 | 理由 |
| --- | --- | --- |
| 需求、测试点、案例、计划、执行记录、缺陷 | DSH 存储（插件域） | 属产品数据，需跨会话持久 |
| 用例与代码的关联、变更快照 | DSH 存储 | 结构化 |
| 测试证据（截图、trace、日志） | 仓库 `qa/reports/` 下按 run_id 归档 | 体积大，不进库 |
| 自动化脚本 | 仓库 `qa/tests/` | 与代码同生命周期 |

> PRD 第十六章要求"不能只存储在 Harness 会话上下文里"——本设计满足。

---

## 5. 数据模型（Phase 1 子集）

PRD 列出 25 个实体。Phase 1 只建**闭环最小集**（8 个），其余按阶段追加：

| 实体 | Phase 1 | 说明 |
| --- | --- | --- |
| `qa_project` | ✅ | 1 条（RWA 项目） |
| `qa_module` | ✅ | 10 条（M01–M10，PRD 第三章） |
| `qa_requirement` | ✅ | BR/FR/TR/NFR |
| `qa_requirement_version` | ✅ | 需求变更留痕 |
| `qa_testpoint` | ✅ | 测试点 |
| `qa_test_case` | ✅ | 案例（含 automation_script 指针） |
| `qa_case_version` | ✅ | 案例版本 |
| `qa_trace_link` | ✅ | 需求↔测试点↔案例↔脚本 多对多 |
| `qa_test_plan` | Phase 2 | |
| `qa_test_run` / `qa_test_result` | Phase 2 | |
| `qa_evidence` / `qa_defect` | Phase 2 | |
| `qa_code_change` / `qa_dynamic_proposal` | Phase 3 | |

**已确定的关系约束**：

- 案例必须至少关联一个测试点（PRD 5.4 覆盖分析的判据）。
- 测试点必须至少关联一个已批准需求，否则列为"无依据测试点"。
- 案例版本不可覆盖，只能追加。

---

## 6. Phase 1 范围（建议的最小闭环）

### 6.1 目标

对**一个**模块（建议 M01 监管规则配置）跑通：

```
录入需求 → 拆测试点 → 建案例 → 审核批准 → 追踪矩阵 → 覆盖缺口
```

### 6.2 交付物

| 交付 | 形态 |
| --- | --- |
| 插件包 | `dsh-plugin-rwa-qa`（Host） |
| 工具 | `qa_project_inspect` / `qa_module_*` / `qa_requirement_*` / `qa_testpoint_*` / `qa_case_*` / `qa_trace_matrix` / `qa_coverage_gaps` |
| 数据 | 8 张实体表（DSH 存储域） |
| 存量导入 | 把模块 01 的 18 个测试点 + 17 个用例导入为正式资产 |
| 报告 | `qa_case_report` 生成 Markdown 追踪矩阵与覆盖缺口 |

### 6.3 明确不做

- 不做工作台（Phase 4）
- 不做代码变更感知（Phase 3）
- 不做自动化执行调度（Phase 2）
- **不改现有 `qa/` 工程的任何测试代码**，只做引用登记

### 6.4 验收对照（PRD 第二十章 15 条）

| PRD 验收项 | Phase 1 如何满足 |
| --- | --- |
| 1 识别当前 RWA 项目 | `qa_project_inspect` 读仓库信息 |
| 2 识别现有 QA 环境 | 读 `qa/.env.qa` 与栈脚本（不输出密钥） |
| 3 维护业务模块清单 | `qa_module_*` |
| 4 建立 BR/FR | `qa_requirement_create` |
| 5 维护需求版本 | `qa_requirement_version` |
| 6 拆解测试点 | `qa_testpoint_propose` |
| 7 生成详细案例 | `qa_case_generate` |
| 8 维护案例版本 | `qa_case_version` |
| 9 审核需求/测试点/案例 | 状态机 + `qa_*_approve` |
| 10 追踪矩阵 | `qa_trace_matrix` |
| 11 识别未覆盖需求 | `qa_coverage_gaps` |
| 12 保存所有管理状态 | DSH 存储域 |
| 13 会话重启后恢复进度 | 同上（不依赖会话上下文） |
| 14 不修改业务代码 | Phase 1 无写入 `client/` `server/` `agent/` |
| 15 不影响正式环境 | 只读仓库与 QA 配置 |

---

## 7. 风险与待确认

### 7.1 待核实（Phase 1 开工前必须先读）

| 项 | 为什么必须 |
| --- | --- |
| 插件包骨架与构建方式 | `docs/cookbook/adding-a-package.zh.md` 已定位，尚未细读 |
| 存储域 API（`dsh-storage-domain`） | 决定实体表怎么定义、迁移怎么做 |
| 客户端插件与工作台页注册 | Phase 4 才需要，但影响前期目录规划 |
| 插件安装方式 | 本机有 Plugin Manager；需确认本地 `.tgz` 安装路径与重启要求 |

### 7.2 需要你确认的决策

1. **工具命名**：接受 `qa_requirement_analyze` 这种扁平命名吗？（PRD 写的是 `qa.requirement.analyze`）
2. **Phase 1 模块选择**：用 M01 监管规则配置做试点，还是换一个？
3. **存量导入口径**：模块 01 的 18 个测试点直接入库，还是先按新流程重新梳理一遍？
4. **工作台时机**：认可"Phase 1 只做 Host + 对话式，工作台延后"吗？

### 7.3 我建议的推进顺序

1. 读透 `adding-a-package` + 存储域 API（半天）
2. 搭最小插件骨架：1 个工具 `qa_ping` + 1 张表，装进本机验证能跑通（半天）
3. 再按 Phase 1 范围铺开

**第 2 步是关键验证点**：在确认插件能被 Plugin Manager 装上并出现在工具列表之前，不做任何业务开发。

---

## 7.4 插件打包实测结果（阻塞，非代码问题）

Phase 1 开工前按要求先做"最小骨架验证"，结果如下。

### 已跑通的

| 步骤 | 结果 |
| --- | --- |
| 用 `npm pack` 打出 bundle | ✅ |
| `plugin_manager install_bundle` 识别为 bundle | ✅ 首次报 `not-bundle`，补 `dsh.bundle.patch` 后通过 |
| 包被 pnpm 安装进 generation | ✅ 每次都在 300ms 内完成 |

### 卡住的

无论插件内容多简单，激活阶段都报同一个错：

```
dsh: warning: 1 entry did not activate
rwa-qa (dsh-plugin-rwa-qa): JsonSchemaError: unsupported JSON schema:
schema.required is not supported by the value schema DSL
```

为定位问题，依次排除了以下可能：

| 假设 | 验证方式 | 结论 |
| --- | --- | --- |
| 我的 `output.schema` 写了 `required` | 删掉 `required` 重试 | ❌ 仍报错 |
| 输出对象 schema 触发的 | 改成 `{ type: 'string' }` | ❌ 仍报错 |
| 参数 schema 触发的 | 改成 `parameters: {}` | ❌ 仍报错 |
| 工具注册触发的 | `apply` 改为空函数，不注册任何工具 | ❌ 仍报错 |
| 导出方式不对 | 改成 `export default function apply(){}` | ❌ 仍报错 |
| 清单字段多余 | 按可用插件 `dsh-find-plugin` 重写（去掉 `exports` / `private`） | ❌ 仍报错 |
| 版本缓存 | 0.1.0 → 0.1.3 逐版重试 | ❌ 仍报错 |

**结论**：错误与插件代码无关——空插件同样失败。问题出在插件管理器的 generation/激活流程，
属于平台侧，需要 DSH 侧协助或换安装路径（如手工加入 profile 的 bundles 与 pnpm overrides，
但那不是受支持的路径，且会被管理器的 generation 覆盖）。

### 环境状态

- profile 未被污染：`package.json` 中 bundles 仍为 18 个，无 `rwa` 条目；
- 失败产生的 9 个 staging generation 已清理。

### 后续两条路

1. **等待平台侧**：把上述复现步骤与错误提交给 DSH，确认 `value schema DSL` 的校验入口；
2. **先交付功能**：把同一套数据模型与流程做成命令行工具（已完成，见 §7.5），
   待插件能装上后，业务逻辑可原样迁移——工具层只是把 CLI 函数包成 `defineTool`。

## 7.5 已交付的可运行核心（命令行版）

因插件阻塞，Phase 1–3 的核心能力先以命令行形式落地，位置 `qa/manager/`：

| 阶段 | 命令 | 说明 |
| --- | --- | --- |
| Phase 1 | `init` / `import-docs` / `req` / `tp` / `case` / `trace` / `gaps` | 需求、测试点、案例、追溯矩阵、覆盖缺口 |
| Phase 2 | `run record` / `run list` | 执行记录与证据索引 |
| Phase 3 | `change analyze` | Git 变更 → 业务模块 → 动态提案（ADD/KEEP） |
| 报告 | `report` | 生成质量报告 |

实测结果：

```
追溯矩阵 · M01
需求              测试点   案例   自动化
M01-BR-001[A]     18       17     2/17

变更分析（base=HEAD）：44 个变更文件，命中 3 个业务模块
  [ADD]  M09 — 该模块无任何案例，变更无法被覆盖
  [ADD]  M04 — 有案例但没有自动化脚本，只能人工回归
  [KEEP] M01 — 建议直接回归：M01-TC-01, M01-TC-04
```

存量导入：38 个测试点、84 个案例（M01 / M03 / M04）。

## 8. 与现有 QA 工程的关系

| 现有资产 | 在新体系中的角色 |
| --- | --- |
| `qa/tests/e2e/module0*.spec.js` | 自动化脚本，被 `qa_test_case.automation_script` 引用 |
| `qa/test-cases/module-0*-test-points.md` | 测试点来源（Phase 1 导入） |
| `qa/test-cases/module-0*-test-cases.md` | 案例来源（Phase 1 导入） |
| `qa/reports/module-0*-report.md` | 缺陷与结论来源 |
| `qa/scripts/sync/*` | Phase 2 执行器的数据隔离依赖 |
| `qa/scripts/rebind-qa-accounts.mjs` | Phase 2 环境预检查的一部分 |

**不重复建设**：测试执行、隔离、还原、证据收集继续由现有 `qa/` 承担；插件只做登记、调度、追踪。

---

## 9. 参考来源

| 内容 | 来源 |
| --- | --- |
| 插件生态与包清单 | 本机 `app.asar` 枚举 |
| 工具约定 | https://raw.githubusercontent.com/deepseek-ai/deepseek-harness/master/docs/cookbook/adding-a-tool.zh.md |
| Cordis 五概念 | https://raw.githubusercontent.com/deepseek-ai/deepseek-harness/master/docs/cordis-primer.zh.md |
| 包与骨架 | `docs/cookbook/adding-a-package.zh.md`（待细读） |
| 现有 QA 状态 | 本仓库 `qa/`（3 份模块报告、68 个用例） |

---

## 10. Phase 1 实施结果（2026-12-03）

### 10.1 已交付

| 项 | 内容 |
| --- | --- |
| 插件目录 | `qa/plugin/` |
| 包名 / 版本 | `dsh-plugin-rwa-qa-manager` / `0.5.0` |
| 形态 | Host 插件（`defineTool` + `ctx.tools.register`） |
| 数据源 | 复用 `qa/manager/data/store.json`，不新建第二套数据库 |
| 工具前缀 | `rwa_qa_*`（原因见 §10.4） |
| 工具数量 | 22 个（项目/模块/需求/测试点/案例/审批/追溯/缺口/报告/运行记录） |
| 单测 | `cd qa/plugin && npm test`，16/16 通过（含工作台 API） |
| 打包 | `npm pack` 生成 `dsh-plugin-rwa-qa-manager-0.5.0.tgz` |

工具清单：

```text
rwa_qa_ping
rwa_qa_project_inspect
rwa_qa_module_list
rwa_qa_requirement_list / create / update / approve
rwa_qa_testpoint_list / propose / update / review / approve
rwa_qa_case_list / generate / update / review / approve / automate
rwa_qa_trace_matrix
rwa_qa_coverage_gaps
rwa_qa_case_report
rwa_qa_run_record
```

### 10.2 实现内容

- `src/store.mjs`：store 定位、加载/原子保存、进程内串行写、ID 生成、Git 信息、安全 QA 环境读取、脚本存在性校验。
- `src/domain.mjs`：需求/测试点/案例状态机、审批记录、案例哈希、案例版本、追溯矩阵、覆盖缺口、Markdown 报告、运行记录。
- `src/index.js`：22 个 `defineTool` 注册，统一 JSON/文本输出，统一从 `ctx.workingDirectory.ensure(exec.agent)` 解析仓库根目录。
- `test/domain.test.js`：需求、测试点、案例、审批哈希失效、自动化登记、脚本缺失 6 组测试。
- `README.md`：工具说明、状态口径、安装与安全说明。

### 10.3 安装结果

`plugin_manager install_bundle` 安装 `dsh-plugin-rwa-qa-manager@0.5.0` 成功：

```text
application: restart-required
reason: module-comparison
```

安装返回 `restart-required`（module comparison），但随后复核：

- `plugin_manager list_plugins` 显示 `include:rwa-qa-manager` 为 `active`；
- 0.4.0 源码/安装包包含 **22 个 `rwa_qa_*` 工具**和**只读工作台**；工作台客户端 half 在页面启动时加载；安装/更新后需要重启 DSH，Host API 与客户端 half 才会一起生效。

因此插件实际已激活并通过 HMR 注册工具；`restart-required` 只表示模块比较未完成。为稳妥起见，仍建议重启 DSH 后再复验一次。安装后清理了诊断用的临时 bundle（`-min`、`-tool`、`-schema`、`-diag`、`-ping`、`-text`），profile 中只保留 `dsh-plugin-rwa-qa-manager`。

### 10.4 工具前缀为什么改成 `rwa_qa_*`

原计划使用 `qa_*`。用 `qa_*` 安装时，激活阶段报：

```text
rwa-qa (dsh-plugin-rwa-qa): JsonSchemaError: unsupported JSON schema:
schema.required is not supported by the value schema DSL
```

用同一份代码、只把包名和工具名改成 `diag_qa_*` 后，安装成功（`restart-required`）；单独注册 `qa_ping` 也能成功。说明**当前代码的 tool schema 本身是合法**的，不是通用的 schema 问题；最可能是原 `qa_*` 工具组合在激活时命中了旧的工具注册/缓存冲突，报错信息具有误导性。为避免再次命中，正式包改用 `dsh-plugin-rwa-qa-manager` + `rwa_qa_*`。这是命名适配，不改变业务语义。

### 10.5 重启后的验证步骤

1. （建议）重启 DSH，确保加载最新 0.5.0 生成。
2. 调用 `rwa_qa_ping`，应返回 `rwa_qa_ping ok (rwa-qa-manager 0.5.0)`。
3. 调用 `rwa_qa_project_inspect`，应返回项目、M01–M10、store 路径、Git 状态和实体计数。
4. 调用 `rwa_qa_coverage_gaps`，应返回现有 84 条案例/38 个测试点的缺口。
5. 再用 `rwa_qa_requirement_*` / `rwa_qa_testpoint_*` / `rwa_qa_case_*` 落地 M01 Stage 1 的测试点与案例。

> 0.5.0 已安装并 applied；工具、Host API 与工作台客户端 half 都需要重启 DSH 后完全生效。


### 10.6 只读工作台 MVP（0.4.0）

| 项 | 内容 |
| --- | --- |
| 形态 | DSH 客户端插件 half + Host JSON API |
| 左侧栏 | `sidebar.panellist`，id `rwa-qa`，order 30，label `RWA QA` |
| 主面板 | `main`，key `rwa-qa` |
| Host API | `/api/rwa-qa/*`，通过 `ctx.webServer.register({ kind: 'prefix' })` 注册 |
| 客户端入口 | `src/client/index.jsx` → 构建为 `lib/client.js` |
| 构建格式 | `window.__ModuleLoader__.load({ id, factory })`，React external |
| `dsh.client` | `{ platform: "web", inject: ["dsh-desktop-workbenches"] }`；`inject` 必需 |
| 页签 | 总览 / 需求 / 测试点 / 案例 / 追溯 / 缺口 / 报告 |
| MVP 范围 | 只读；不做编辑、审批按钮、执行、证据、缺陷 |
| 数据 | 复用 `qa/manager/data/store.json`，不新建数据库 |

Host API（只读）：

```text
GET /api/rwa-qa/health
GET /api/rwa-qa/snapshot?module=
GET /api/rwa-qa/modules
GET /api/rwa-qa/requirements?module=&status=
GET /api/rwa-qa/testpoints?module=&status=&dimension=
GET /api/rwa-qa/cases?module=&status=&priority=&testpointId=
GET /api/rwa-qa/trace?module=
GET /api/rwa-qa/gaps?module=
GET /api/rwa-qa/report?module=
GET /api/rwa-qa/entity?type=&id=
```

客户端构建：

```bash
cd qa/plugin
npm run build:client
```

安装后需要**重启 DSH**：Host API 由新 Host 进程加载；Web GUI 重新打开后客户端 half 注册侧栏图标和主面板。重启后左侧栏应出现 `RWA QA` 图标；若没有，查看浏览器 Console 是否有客户端模块加载错误。

> 当前工作台只读；审批写入仍走 Agent 工具（`rwa_qa_*_approve`，`approved_by=user` + 用户二次确认）。编辑/审批 UI 是下一阶段。
>
> **0.5.0 单用户决策**：取消 RBAC、多级审批、通知、实时协作；改为“AI 提议 → 本人审核 → 本人确认 → 生效”，保留版本/备份/操作来源/乐观锁。详见 `qa/reports/qa-manager-050-single-user-design.md`。Agent 不应直接写 `APPROVED`。


### 10.7 0.5.0 R1：单用户治理工作台（只读）

| 项 | 内容 |
| --- | --- |
| 版本 | `0.5.0` |
| 范围 | 只读治理工作台；不做编辑/审批/执行 |
| 页签 | 总览 / 需求 / 测试点 / 案例 / 追溯 / 缺口 / 治理 / M01 清单 / 报告 |
| 搜索筛选 | ID/标题/目标搜索；状态/优先级/维度筛选；排序；分页 |
| 深链接 | `#rwa-qa?module=M01&tab=cases&id=M01-TC-01&q=四视图` |
| 治理诊断 | 缺口根因分类、全量字段工作量、治理任务列表、M01 清单 |
| 详情增强 | 缺失字段、确认状态、关联治理任务、结构化步骤/断言 |
| 新增 API | `/governance`、`/m01-checklist`；列表支持 `q/status/priority/dimension/sort/limit/offset` |
| 测试 | 16/16（domain + API + 治理 + M01 清单） |
| 安装 | 0.5.0 已安装 applied；需重启 DSH 加载 Host API 与客户端 half |

> R1 仍是只读；R2 才做编辑、本人确认、版本/备份/乐观锁。


### 10.8 0.6.0-A2：schema v3 数据安全底座

| 项 | 内容 |
| --- | --- |
| 版本 | `0.6.0-a.2` |
| Store | schema `1 → 3`，新增 `confirmations/operations/proposals/testpointVersions` |
| 历史批准 | 6 个实体标 `LEGACY_UNVERIFIED`，不伪造审批 |
| 写入 | `mutateStore`：文件锁 → 写前备份 → 修改 → operations 审计 → 原子写 |
| 恢复 | `restoreBackup`，恢复前自动备份当前；恢复演练 sha256 一致 |
| 乐观锁 | `expectedVersion` → `QA_VERSION_CONFLICT`（409 语义） |
| 工具 | 8 个写工具增加 `expected_version` 可选参数 |
| 测试 | 25/25 通过 |
| 迁移报告 | `qa/reports/store-migration-0.6.0-a-applied.md` |
| 完成报告 | `qa/reports/qa-manager-060-a2-report.md` |
| 运行 | 已安装 applied；需重启 DSH 加载 v3 写入路径 |

> 重启前不要调用写工具，避免运行中的 0.5.1 把 schema 写回 2。


### 10.9 0.6.0-B：编辑 + AI 建议（不写 APPROVED）

| 项 | 内容 |
| --- | --- |
| 版本 | `0.6.0-b.3` |
| 工具 | 24 个：新增 `rwa_qa_proposal_create` / `rwa_qa_proposal_list` |
| 写 API | `PATCH /requirements|testpoints|cases/:id`，必须 `expectedVersion` |
| 复核 | `POST /testpoints|cases/:id/review` |
| 建议 | `GET /proposals`、`POST /proposals/:id/apply|reject` |
| 编辑 UI | 需求/测试点/案例结构化表单；步骤/断言/数据 JSON 编辑 |
| Diff | proposal before/after 字段级 Diff |
| Agent 边界 | Agent 只能创建 proposal；三个 `*_approve` 工具在 B 阶段禁用 |
| 审批 | **无 APPROVED 写入口**；留到 0.6.0-C |
| 写入安全 | 全部走 A2 的 backup/lock/operations/expectedVersion |
| 测试 | 32/32 |

> B 阶段的应用建议只产生 `PROPOSED` 或 `REVIEWED`；不会写 `APPROVED`。
