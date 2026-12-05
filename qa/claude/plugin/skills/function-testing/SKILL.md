---
name: function-testing
description: 执行接口、SSE、权限与数据契约测试，验证状态码、字段、错误码、幂等和隔离。
---

# function-testing

## 输入

- `plan.json` 中的 API/规则案例
- `qa/fixtures/contracts/`
- `sql/001_schema.sql`
- QA 库 `rwa_qa`

## 过程

1. `./qa/claude/bin/qa-agent health`。
2. `./qa/claude/bin/qa-agent test api`。
3. 重点检查：
   - 状态码与错误码；
   - 字段契约（真实响应 ⊇ mock 契约）；
   - SSE 顺序、完整性、心跳、结束；
   - 会话 owner 矩阵（同 owner 放行、异 owner 拒绝、匿名拒绝）；
   - 库/表/索引/作用域。
4. 每项失败保留请求、响应摘要、日志。

## 输出

- `$RWA_QA_EVIDENCE_DIR/cases/<caseId>/run.json`
- 失败时附 `api-response.json`（脱敏）

## 安全边界

- 不拼接 SQL；不直连数据库执行写操作；
- 不读 `.env`；
- 不把环境错误判成接口缺陷。
