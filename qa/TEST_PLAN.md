# RWA QA 测试矩阵

状态说明（六态）：`PASS` 全部执行且全部通过；`FAIL` 存在失败；`BLOCKED` 关键用例未通过或环境不可用；`NOT_VERIFIED` 无报告/报告过期；`PARTIAL` 有通过但存在跳过；另单列 `SKIPPED` / `XFAILED` / `TODO`。

> 本表反映"用例是否已实现"，不等于"当前环境是否通过"。环境相关结论以 `reports/summary.json` 为准。

## 1. Vue E2E（`tests/e2e/`）

| 模块 | 测试点 | 文件 | 状态 |
| --- | --- | --- | --- |
| 登录/权限 | 未登录跳转、表单校验 | `login.spec.js` | PASS（历史） |
| 登录/权限 | 真实登录（测试库） | `login.spec.js` | **BLOCKED**（`QA_LOGIN_TESTS` 未开） |
| 主要页面 | `/versions`、`/product-config` 带数据锚点 | `navigation.spec.js` | 已实现，**待 QA 栈实跑** |
| 主要页面 | `/exposure-config`、`/tasks`、`/liquidity-config` | `navigation.spec.js` | 仅冒烟，**未验证数据**（无稳定锚点） |
| 版本管理（`/versions`） | 标题/汇总/地区筛选/搜索/空态/新建入口/维护入口 | `versions.spec.js` | **PASS**（5/5，QA 栈实跑；业务说明见 `test-cases/module-01-version-management-test-cases.md`） |
| 版本管理写路径（`/versions`） | 新建保存/必填/发布阻断/停用启用/删除/引用保护/重复编号/并发重复 | `versions-write.spec.js` | **8 PASS**（顺序与并发重复均已修复；需 `QA_VERSION_WRITE_TESTS=1`；详见写路径报告与修复复核） |
| 版本管理发布链路 W1（`/versions`） | 发布成功/已发布只读/撤回/停用/API绕过/任务约束/引用全类型/并发 | `versions-w1.spec.js` | **8 PASS + 1 BLOCKED**（3 个缺陷已验证修复；TC-V13 缺完整配置版本；需 `QA_VERSION_W1_TESTS=1`；详见 W1 报告） |
| M01 规则页面只读（条款/机构/权重/通用分类/产品线路/缓释/决策树/助手） | 列表、筛选、搜索、详情、图表、脚本 | `module01-rule-pages.spec.js` | **8 PASS**（详见 `test-cases/module-01-rule-pages-test-cases.md`） |
| M01 规则页面写路径（条款/机构） | 机构新建编辑删除、条款草稿创建、必填、重名 | `module01-rule-pages-write.spec.js` | **4 PASS + 1 已知缺陷**（`DEF-20261206-0004`；需 `QA_M01_RULE_WRITE_TESTS=1`；详见 M01 规则页报告） |
| M01 规则页面数据一致性 | 条款/机构/权重/产品线路/缓释/决策树/助手与接口一致 | `module01-rule-pages-data.spec.js` | **7 PASS**（详见 M01 规则页报告） |
| M01 规则页面数据源深度 | 分类文档/参数表/决策树与源一致 | `module01-rule-pages-data-deep.spec.js` | **3 PASS**（详见 P1 报告） |
| M01 规则页面写路径深度 | 旧写接口门禁 + 并发保存 | `module01-rule-pages-write-deep.spec.js` | **3 PASS + 1 已知缺陷**（`DEF-20261206-0005`；需 `QA_M01_P1_WRITE_TESTS=1`；详见 P1 报告） |
| M01 规则页面 P1 剩余项 | 决策树门禁/规则助手/鉴权探针/错误降级 | `module01-rule-pages-p1-more.spec.js` | **4 PASS**（详见 P1 报告） |
| M01 V3.5 规则文档写路径 | risk_weight/data_standard/product_registry 保存还原；data_mapping 结构缺陷 | `module01-v35-doc-write.spec.js` | **2 PASS + 1 已知缺陷**（`DEF-20261206-0007`；需 `QA_M01_V35_WRITE_TESTS=1`；详见 V3.5 报告） |
| M04 字段映射覆盖审计 | 47 案例映射与基线审计 | `test-cases/module-04-field-mapping-coverage-audit.md` | **39 COVERED / 4 PARTIAL / 4 NOT COVERED**；现有 34 条 21 PASS / 13 FAIL（基线漂移） |
| 敞口划分（`/exposure-config`）只读 | 四视图/版本上下文/权重渲染/抽屉/无写操作/无文档降级 | `module01-exposure.spec.js` | **10 PASS + 1 已知缺陷**（OBS-M01-01 表达式权重；详见 `test-cases/module-01-exposure-config-test-cases.md`） |
| 敞口划分写路径（`/exposure-config`） | 校验/保存/已发布只读/乐观锁/缓存/引用完整性/兜底 | `module01-exposure-write.spec.js` | **7 PASS** |
| 敞口划分半配置（`/exposure-config`） | 只有分类没有权重 | `module01-exposure-gaps.spec.js` | **1 PASS**（需 `QA_M01_EXPOSURE_GAP_TESTS=1`；详见敞口划分报告） |
| 分组生成向导 | 计划、决策表、筛选前后提案不变 | `group-wizard.spec.js` | 已实现，**待 QA 栈实跑** |
| 分组生成向导 | 等待态与停止入口（真实触发流式请求） | `group-wizard.spec.js` | 已实现，**待 QA 栈实跑** |
| CAR 计算 | 计量向导、分类、权重、EAD、CRM、批次 | 未实现 | **BLOCKED**：pipeline registry 缺 `program`（`DEF-20261206-0006`） |
| LCR / HQLA / 报表 | — | 未实现 | NOT_VERIFIED（本阶段不扩展） |

E2E 前置：`tests/e2e/global-setup.js` 调用 `assertStackOrThrow()`，QA 栈不可达或身份不对时整轮不执行。

## 2. Koa API（`tests/api/`）

| 能力 | 测试点 | 文件 | 状态 |
| --- | --- | --- | --- |
| 健康 | `/health`、`/bootstrap`、产品结构（含字段级断言） | `health.test.js` | 已实现，走守卫 |
| 隔离 | `/health/qa` 身份校验（拒绝正式库） | `guard.js` + `tests/unit/guard.test.js` | **PASS**（单测锁定） |
| SSE 解析（产品） | 服务端 `server/src/sse.js` 全帧型 | `sse-server.test.js` | **PASS** |
| SSE 解析（产品） | 前端 `client/src/api/sse.js` 全帧型 | `sse-client.test.js` | **PASS** |
| SSE 一致性 | 服务端 / 前端 / 夹具三方一致 | `sse-consistency.test.js` | **PASS** |
| SSE 解析（harness） | QA 夹具自身解析器 | `sse.test.js` | PASS（仅自测，不计产品覆盖） |
| MySQL 契约 | 表存在、scope 索引、只读契约 | `db-contract.test.js` | **BLOCKED**（需 QA 库） |
| Session scope | 错误 group 返回 409 | `session-contract.test.js` | **BLOCKED**（需 QA 库） |
| Session 归属 | 同 owner 放行、异 owner 拒绝、空 owner 拒绝 | `tests/unit/session-owner.test.js` | **PASS**（语义锁定） |
| Session 权限矩阵 | GET / messages / sync / close × owner / 非 owner / 匿名 | `session-security.test.js` | **BLOCKED**（需 QA 库） |
| Session 防复用 | 唯一 Owner + `createdAt===updatedAt` 双条件 | `session-contract.test.js` | **BLOCKED**（需 QA 库） |
| 契约一致性 | 会话/提案 mock 字段 ⊆ 真实响应 | `contract-parity.test.js` | **BLOCKED**（需 QA 库） |
| 真实 SSE 链路 | 顺序、完整性、会话结束 | `live-sse.test.js` | **BLOCKED**（需 QA 库 + live 模型） |
| 单 Session 运行锁 | 运行中第二次请求 409 | 未实现 | 待补（且锁本身仅单进程有效） |
| Watchdog | 75 秒空闲中止、失败落库、释放锁 | 未实现 | 待补（需要可控上游） |

## 3. Flask / LangGraph（`tests/python/`）

| 能力 | 测试点 | 文件 | 状态 |
| --- | --- | --- | --- |
| 意图分类 | answer / refine / review / propose / auto 回退 | `test_intent_hk.py` | PASS（1 条 `xfail(strict=True)` 记录规则兜底边界） |
| Workflow 路由 | 五种意图 + composite + resume 旁路 | `test_graph_routing.py` | PASS |
| Proposal | merge、selection、diff、NO_NEW_FIELDS | `test_proposal_merge.py` | PASS |
| Review | 系统字段映射、必填缺失 | `test_proposal_merge.py` | PASS |
| 默认值归一化 | reuse+direct → default+constant | `test_decision_normalization.py` | PASS |
| 决策类型一致性 | QA 镜像 == 产品枚举 | `test_decision_type_parity.py` | PASS |
| 香港规则契约 | 规则文档节点存在 | `test_hk_rules_reference.py` | PASS |
| Checkpoint 只读 | QA 检查点可读且不写生产 | `test_sqlite_checkpoint.py` | **BLOCKED**（QA 检查点无快照） |
| Context Pack / 恢复 / 异常 | — | 未实现 | 待补 |

## 4. 香港规则与计算

| 规则 | 测试点 | 状态 |
| --- | --- | --- |
| 风险暴露分类 | CLS 节点契约 | 文档契约 PASS；计算 NOT_VERIFIED |
| 风险权重 | RW100-10 / RW100-20 / RW110-19 / RW110-20 | 文档契约 PASS；计算 NOT_VERIFIED |
| EAD / CRM / CAR / LCR / HQLA | 数值基准 | **NOT_VERIFIED**（本阶段明确不扩展） |

## 5. SSE 专项

| 编号 | 测试点 | 状态 |
| --- | --- | --- |
| SSE-01 | 事件顺序 | PASS（服务端 + 前端 + 一致性三方覆盖） |
| SSE-02 | 事件完整性 | PASS（同上） |
| SSE-03 | 首个事件响应时间 | 待补（需可控上游） |
| SSE-04 | 心跳/注释 | PASS（三方覆盖） |
| SSE-05 | 正常结束 | BLOCKED（需 QA 栈 + live） |
| SSE-06 | 上游异常 | 待补（需 mock 上游） |
| SSE-07 | 用户中断 | 已实现 E2E 用例，待 QA 栈实跑 |
| SSE-08 | 超时 | 待补（需可控上游） |
| SSE-09 | Session 锁 | 待补（需 QA 库 + 可控上游） |
| SSE-10 | 连接释放 | 待补（需 QA 库 + 可控上游） |

## 6. 下一批实现顺序

1. 人工执行 `scripts/provision-qa-db.sql` + `setup-test-db.mjs`，建 `rwa_qa` 与受限账号；
2. `npm run stack:start`，用 `npm run isolation:probe` 确认双身份；
3. 复验本表所有 `BLOCKED` 项（Session 矩阵优先，因为业务侧 owner 校验尚未经真实请求验证）；
4. 标定 E2E 的数据锚点（`/exposure-config`、`/tasks`、`/liquidity-config`）；
5. 用可控 mock 上游补齐 SSE-03/06/08/09/10；
6. 为 CAR/LCR/HQLA 建立固定输入 + 人工复核预期 + 容差。
