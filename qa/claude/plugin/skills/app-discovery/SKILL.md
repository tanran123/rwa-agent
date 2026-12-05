---
name: app-discovery
description: 理解被测模块的页面、路由、接口、数据表、规则与计算入口，产出可追溯的应用映射和未覆盖清单。只读，不执行测试。
---

# app-discovery

## 输入

- 目标模块（M01–M10）与自然语言目标
- `qa/manager/data/store.json` 中的需求/测试点/案例摘要
- 源码：`client/src/`、`server/src/`、`agent/`、`sql/001_schema.sql`
- 规则：`docs/信用风险规则/`、`knowledge/`

## 过程

1. 读 `client/src/router/index.js`，确认目标页面、路由、页内页签与 `meta.sections`。
2. 读 `server/src/index.js`，确认相关接口、入参、返回字段、错误码。
3. 读 `sql/001_schema.sql`，确认页面字段落到哪些表/列。
4. 读 `agent/core/pipeline/registry.py` 与 `agent/subagents/`，确认哪些计算步骤真正启用。
5. 读 `docs/信用风险规则/` 与 `knowledge/`，确认规则来源、参数表、名单。
6. 对照 `qa/tests/` 列出已有自动化覆盖。
7. 写出未实现、无稳定数据锚点、无自动化用例的部分。

## 输出

`$RWA_QA_EVIDENCE_DIR/discovery.md`，包含：

- 页面/路由/页签
- 页面 → 接口 → 表 → 规则 的映射
- 已有测试覆盖
- 未实现/未覆盖清单
- 不确定项（明确标注“未核实”）

## 安全边界

- 只读；不启动服务；不执行测试；不写业务代码。
- 不把源码实现当作正确预期。
- 不访问 `.env`、生产库、8780/8766。
