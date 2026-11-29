-- 分组生成向导会话题：会话元数据、消息、运行与提案的 session_id。
-- 已有库执行一次；新库直接用 001_schema.sql。

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS product_group_session (
  id VARCHAR(80) NOT NULL PRIMARY KEY,
  session_id VARCHAR(80) NOT NULL,
  rule_version VARCHAR(40) NOT NULL DEFAULT '',
  product_family VARCHAR(48) NOT NULL DEFAULT '',
  group_id VARCHAR(80) NOT NULL DEFAULT '',
  owner VARCHAR(80) NOT NULL DEFAULT '',
  status VARCHAR(16) NOT NULL DEFAULT 'active',
  message_cursor INT NOT NULL DEFAULT 0,
  last_run_id VARCHAR(80) NOT NULL DEFAULT '',
  last_proposal_id VARCHAR(80) NOT NULL DEFAULT '',
  draft_digest VARCHAR(100) NOT NULL DEFAULT '',
  summary_json LONGTEXT,
  created_at VARCHAR(32) NOT NULL DEFAULT '',
  updated_at VARCHAR(32) NOT NULL DEFAULT '',
  UNIQUE KEY uk_product_group_session (session_id),
  KEY idx_product_group_session_scope (rule_version, product_family, group_id, owner, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS product_group_session_message (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  session_id VARCHAR(80) NOT NULL DEFAULT '',
  seq INT NOT NULL DEFAULT 0,
  role VARCHAR(16) NOT NULL DEFAULT '',
  text LONGTEXT,
  kind VARCHAR(32) NOT NULL DEFAULT '',
  run_id VARCHAR(80) NOT NULL DEFAULT '',
  group_id VARCHAR(80) NOT NULL DEFAULT '',
  created_at VARCHAR(32) NOT NULL DEFAULT '',
  KEY idx_product_group_session_message (session_id, seq)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- product_group_run.session_id
SET @sql = (
  SELECT IF(
    COUNT(*) = 0,
    'ALTER TABLE product_group_run ADD COLUMN session_id VARCHAR(80) NOT NULL DEFAULT '''' AFTER id',
    'SELECT 1'
  )
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'product_group_run' AND column_name = 'session_id'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(
    COUNT(*) = 0,
    'ALTER TABLE product_group_run ADD KEY idx_product_group_run_session (session_id)',
    'SELECT 1'
  )
  FROM information_schema.statistics
  WHERE table_schema = DATABASE() AND table_name = 'product_group_run' AND index_name = 'idx_product_group_run_session'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- product_group_proposal.session_id
SET @sql = (
  SELECT IF(
    COUNT(*) = 0,
    'ALTER TABLE product_group_proposal ADD COLUMN session_id VARCHAR(80) NOT NULL DEFAULT '''' AFTER proposal_id',
    'SELECT 1'
  )
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'product_group_proposal' AND column_name = 'session_id'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(
    COUNT(*) = 0,
    'ALTER TABLE product_group_proposal ADD KEY idx_product_group_proposal_session (session_id)',
    'SELECT 1'
  )
  FROM information_schema.statistics
  WHERE table_schema = DATABASE() AND table_name = 'product_group_proposal' AND index_name = 'idx_product_group_proposal_session'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
