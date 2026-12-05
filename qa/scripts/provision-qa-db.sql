-- ============================================================================
-- QA 独立库与受限账号
-- ============================================================================
-- 执行方式：由 DBA/负责人以管理员账号逐段执行，**不要**整文件 source 后不管结果。
-- 本文件不包含 DROP DATABASE / DROP TABLE / TRUNCATE，不触碰 `rwa` 的表结构。
--
-- 执行前必须替换的占位符：
--   __QA_CLIENT_HOST__    QA 服务器/开发机在 MySQL 侧看到的来源地址。
--                         本机实测为 36.112.191.162（见“执行前检查”第 2 条）。
--   __QA_APP_PASSWORD__   Koa 使用的 QA 应用账号密码（只写进 qa/.env.qa，不入库）
--   __QA_MIGRATE_PASSWORD__ 初始化脚本使用的迁移账号密码
--
-- 重要：MySQL 8.0.39 + skip_name_resolve=1，账号 host 必须写**客户端出口 IP**，
-- 不能写 127.0.0.1 —— 写 127.0.0.1 时只有 MySQL 服务器本机才能登录，
-- 从开发机连接会直接 Access denied。
-- ============================================================================


-- ---------------------------------------------------------------------------
-- 执行前检查（只读，先看清现状）
-- ---------------------------------------------------------------------------

-- 1) 确认当前账号与权限（应当看到 CREATE USER / GRANT OPTION，否则无法建账号）
SELECT CURRENT_USER() AS cu, VERSION() AS db_version;
SHOW GRANTS FOR CURRENT_USER();

-- 2) 确认 MySQL 看到的来源地址，用它替换 __QA_CLIENT_HOST__
SELECT SUBSTRING_INDEX(USER(), '@', -1) AS client_host;

-- 3) 确认 rwa_qa 尚不存在（存在则本文件第 1 步变成 no-op，需人工判断是否复用）
SELECT schema_name
  FROM information_schema.schemata
 WHERE schema_name IN ('rwa', 'rwa_qa');

-- 4) 确认同名账号尚不存在（存在则 CREATE USER IF NOT EXISTS 不会改密码）
SELECT user, host FROM mysql.user WHERE user LIKE 'rwa\_qa\_%';


-- ---------------------------------------------------------------------------
-- 步骤 1：创建独立库（不影响 rwa）
--   影响面：仅新增一个 schema。不修改 rwa 的任何对象。
--   幂等：IF NOT EXISTS。
-- ---------------------------------------------------------------------------
CREATE DATABASE IF NOT EXISTS `rwa_qa`
  DEFAULT CHARACTER SET utf8mb4
  DEFAULT COLLATE utf8mb4_unicode_ci;


-- ---------------------------------------------------------------------------
-- 步骤 2：创建两个受限账号（不带任何全局权限、不带 GRANT OPTION）
--   影响面：仅新增账号。不修改 root 或任何既有账号的权限。
--   - rwa_qa_app       只做 DML，供 Koa 运行期使用（最小权限）
--   - rwa_qa_migrator  只做 DDL，仅供 setup-test-db.mjs 建表灌种子时使用
-- ---------------------------------------------------------------------------
-- 认证插件说明：
--   服务器默认是 caching_sha2_password。该插件在**非 TLS** 连接上首次认证时要求
--   客户端获取服务端 RSA 公钥（mysql2 报 PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED），
--   而 server/src/db.js 既没有配 TLS 也没有配 allowPublicKeyRetrieval。
--   因此 QA 账号显式使用 mysql_native_password，与现有客户端能力对齐。
--   代价：认证强度低于 sha256 caching。后续若给 Koa 配好 TLS，
--   应把这里改回默认插件并执行 ALTER USER 迁移。
CREATE USER IF NOT EXISTS 'rwa_qa_app'@'__QA_CLIENT_HOST__'
  IDENTIFIED WITH mysql_native_password BY '__QA_APP_PASSWORD__';

CREATE USER IF NOT EXISTS 'rwa_qa_migrator'@'__QA_CLIENT_HOST__'
  IDENTIFIED WITH mysql_native_password BY '__QA_MIGRATE_PASSWORD__';

-- 若账号此前已存在，CREATE USER IF NOT EXISTS 不会改密码；需要时显式重置：
-- ALTER USER 'rwa_qa_app'@'__QA_CLIENT_HOST__' IDENTIFIED BY '__QA_APP_PASSWORD__';
-- ALTER USER 'rwa_qa_migrator'@'__QA_CLIENT_HOST__' IDENTIFIED BY '__QA_MIGRATE_PASSWORD__';


-- ---------------------------------------------------------------------------
-- 步骤 3：只授予 rwa_qa 范围内的权限（数据库级，不是全局）
--   影响面：仅这两个账号在 rwa_qa 上的权限。不涉及 rwa。
--   幂等：重复 GRANT 是安全的。
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE
   ON `rwa_qa`.* TO 'rwa_qa_app'@'__QA_CLIENT_HOST__';

GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, DROP, ALTER, INDEX, REFERENCES
   ON `rwa_qa`.* TO 'rwa_qa_migrator'@'__QA_CLIENT_HOST__';


-- ---------------------------------------------------------------------------
-- 步骤 4：验证授权结果（只读）
--   期望：两个账号的授权里都**不出现** `rwa`.*，也不出现 ON *.*
-- ---------------------------------------------------------------------------
SHOW GRANTS FOR 'rwa_qa_app'@'__QA_CLIENT_HOST__';
SHOW GRANTS FOR 'rwa_qa_migrator'@'__QA_CLIENT_HOST__';


-- ---------------------------------------------------------------------------
-- 步骤 5（可选，仅在复用旧账号时执行）
--   如果上述 SHOW GRANTS 里意外出现 `rwa`.* 或全局权限，才执行本段撤销。
--   注意：对“本来就没有该授权”的账号执行 REVOKE，MySQL 8.0 会报
--   ERROR 1141 (There is no such grant defined)，从而中断脚本。
--   所以默认注释掉，确认存在越权后再手工取消注释执行。
-- ---------------------------------------------------------------------------
-- REVOKE ALL PRIVILEGES ON `rwa`.* FROM 'rwa_qa_app'@'__QA_CLIENT_HOST__';
-- REVOKE ALL PRIVILEGES ON `rwa`.* FROM 'rwa_qa_migrator'@'__QA_CLIENT_HOST__';


-- ---------------------------------------------------------------------------
-- 不需要 FLUSH PRIVILEGES：CREATE USER / GRANT 会直接刷新内存授权表，
-- 只有直接改 mysql.* 表时才需要 FLUSH。
-- ---------------------------------------------------------------------------


-- ---------------------------------------------------------------------------
-- 步骤 6：验收（用两个 QA 账号分别连接，人工执行）
--   A. 用 rwa_qa_app 连 rwa_qa 执行 SELECT 1            → 应成功
--   B. 用 rwa_qa_app 连 rwa   执行 SELECT 1            → 应被拒绝 (1044/1142)
--   C. 用 rwa_qa_app 执行 CREATE TABLE t (id int)      → 应被拒绝（无 DDL 权限）
--   D. 用 rwa_qa_migrator 连 rwa_qa 执行 CREATE TABLE  → 应成功，随后 DROP
--   E. SHOW GRANTS 输出中不含 `rwa`.* 与 ON *.*
--   F. 正式服务 8780 仍可正常响应（PM2 未受影响）
-- ---------------------------------------------------------------------------
