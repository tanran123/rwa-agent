# RWA QA Manager · 命令行版

对应 PRD《RWA QA Manager V1.0》第一至第三章的核心能力，**已可运行**。

## 为什么先做命令行版

按 PRD 的规划，最终形态是 DSH 插件。Phase 0 核实后发现插件打包安装在本机被平台侧问题挡住
（详见 `../rwa-qa-manager-plugin-design.md` §7.4）。为了不阻塞功能建设，先以命令行形式落地
同一套数据模型与业务流程——**数据与逻辑可直接搬进插件**，不需要重写。

## 快速开始

```bash
cd qa/manager

node cli.mjs init          # 建项目 + 10 个业务模块
node cli.mjs import-docs   # 导入 qa/test-cases 下的存量测试点与案例
node cli.mjs trace         # 看追溯矩阵
node cli.mjs gaps          # 看覆盖缺口
```

数据文件：`data/store.json`（单文件 JSON，可入版本库、可 diff）。

## 命令

| 命令 | 作用 |
| --- | --- |
| `init` | 初始化项目与 M01–M10 模块 |
| `import-docs` | 解析 `qa/test-cases/*-test-points.md` 与 `*-test-cases.md`，导入测试点与案例（状态 PROPOSED） |
| `req add --title X --module M01 [--type FR]` | 新建需求 |
| `req list [--module M01]` | 需求清单 |
| `req approve --id <id> [--reason X]` | 批准需求（版本 +1，写入版本记录） |
| `tp list [--module M01]` | 测试点清单 |
| `tp approve --id <id>` | 批准测试点（无关联需求时拒绝） |
| `case list [--module M01]` | 案例清单 |
| `case link --case <id> --tp <id>` | 案例关联测试点 |
| `case automate --case <id> --file <path>` | 登记自动化脚本（文件不存在时拒绝） |
| `case approve --id <id>` | 批准案例 |
| `trace [--module M01]` | 追溯矩阵：需求 → 测试点 → 案例 → 自动化 |
| `gaps [--json]` | 覆盖缺口清单 |
| `run record --spec <path> --status PASS --passed N --evidence <path>` | 记录一次执行 |
| `run list` | 最近执行记录 |
| `change analyze [--base HEAD]` | Git 变更 → 业务模块 → 动态提案 |
| `report` | 生成 `data/quality-report.md` |

## 数据模型

| 实体 | 字段要点 |
| --- | --- |
| project | id / name / path / defaultBranch / qaEnvironment |
| modules | id / name / scope / status（PRD 第三章 M01–M10） |
| requirements | id / type(BR,FR,TR,NFR) / module / status / version / acceptanceCriteria |
| requirementVersions | reqId / version / at / reason / diff |
| testpoints | id / module / title / requirementIds / dimension / status / sourceId |
| cases | id / module / title / requirementIds / testpointIds / automation / status / sourceId |
| runs | runId / spec / status / passed / failed / evidence / recordedAt |
| changes | changeId / base / totalFiles / affectedModules / proposals |

编号规则：**模块前缀 + 原始编号**（如 `M01-TP-01`、`M01-TC-01`），避免不同模块重名。

## 覆盖缺口判定

| 类型 | 判定 |
| --- | --- |
| `REQ_WITHOUT_TESTPOINT` | 已批准需求没有任何测试点 |
| `TESTPOINT_WITHOUT_CASE` | 已批准测试点没有任何有效案例 |
| `CASE_WITHOUT_AUTOMATION` | 有效案例没有自动化脚本 |
| `AUTOMATION_SCRIPT_MISSING` | 登记了脚本但文件不存在 |
| `MODULE_WITHOUT_CASE` | 模块下没有任何案例 |

## 当前导入结果（实测）

| 模块 | 测试点 | 案例 |
| --- | --- | --- |
| M01 监管规则配置（敞口划分） | 18 | 17 |
| M03 产品标准字段配置 | 20 | 20 |
| M04 字段映射（标准字段与映射） | 0 | 47 |
| 合计 | 38 | 84 |

> M04 的 47 个案例来自模块 03 文档，但该文档的测试点用了不同标题层级，未导入——属已知缺口，
> 需在下一步修正解析规则。

## 与现有 `qa/` 工程的关系

- **不重复实现测试执行**：Playwright / node / pytest 仍在 `qa/tests/`，本工具只登记与追踪。
- 自动化脚本以相对仓库根的路径登记，`gaps` 会校验文件是否存在，防止"登记了但已删除"。
- 执行记录 `run record` 由外部执行后手工或脚本写入，Phase 2 可接自动化调度。
