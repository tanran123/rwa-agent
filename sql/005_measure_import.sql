-- 信用风险 RWA 计量向导 V1.1：模板导入批次、导入行和数据血缘。
-- 已有库执行一次；新库可继续使用 001_schema.sql 后再执行本文件。

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS measure_import_batch (
  id VARCHAR(40) NOT NULL PRIMARY KEY,
  task_id VARCHAR(32) NOT NULL DEFAULT '',
  sub_id VARCHAR(32) NOT NULL DEFAULT '',
  rule_version_id VARCHAR(40) NOT NULL DEFAULT '',
  version VARCHAR(40) NOT NULL DEFAULT '',
  jurisdiction CHAR(2) NOT NULL DEFAULT '',
  snapshot_id VARCHAR(40) NOT NULL DEFAULT '',
  template_id VARCHAR(80) NOT NULL DEFAULT '',
  template_fingerprint CHAR(64) NOT NULL DEFAULT '',
  selected_products_json JSON NULL,
  product_by_sheet_json JSON NULL,
  file_name VARCHAR(255) NOT NULL DEFAULT '',
  file_hash CHAR(64) NOT NULL DEFAULT '',
  file_path VARCHAR(500) NOT NULL DEFAULT '',
  status VARCHAR(24) NOT NULL DEFAULT 'validated',
  row_count INT NOT NULL DEFAULT 0,
  success_count INT NOT NULL DEFAULT 0,
  error_count INT NOT NULL DEFAULT 0,
  warning_count INT NOT NULL DEFAULT 0,
  summary_json JSON NULL,
  created_by VARCHAR(80) NOT NULL DEFAULT '',
  created_at VARCHAR(32) NOT NULL DEFAULT '',
  updated_at VARCHAR(32) NOT NULL DEFAULT '',
  KEY idx_measure_import_batch_scope (version, jurisdiction, snapshot_id),
  KEY idx_measure_import_batch_task (task_id, sub_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS measure_import_row (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  import_batch_id VARCHAR(40) NOT NULL DEFAULT '',
  sheet_name VARCHAR(80) NOT NULL DEFAULT '',
  excel_row INT NOT NULL DEFAULT 0,
  loan_id VARCHAR(80) NOT NULL DEFAULT '',
  product_family VARCHAR(48) NOT NULL DEFAULT '',
  product_code VARCHAR(48) NOT NULL DEFAULT '',
  raw_json LONGTEXT,
  normalized_json LONGTEXT,
  issues_json LONGTEXT,
  status VARCHAR(16) NOT NULL DEFAULT 'ok',
  KEY idx_measure_import_row_batch (import_batch_id, excel_row)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- measure_batch：模板导入批次和幂等键。
SET @sql = (
  SELECT IF(
    COUNT(*) = 0,
    'ALTER TABLE measure_batch ADD COLUMN import_batch_id VARCHAR(40) NOT NULL DEFAULT '''' AFTER engine_version',
    'SELECT 1'
  )
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'measure_batch' AND column_name = 'import_batch_id'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(
    COUNT(*) = 0,
    'ALTER TABLE measure_batch ADD COLUMN template_id VARCHAR(80) NOT NULL DEFAULT '''' AFTER import_batch_id',
    'SELECT 1'
  )
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'measure_batch' AND column_name = 'template_id'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(
    COUNT(*) = 0,
    'ALTER TABLE measure_batch ADD COLUMN template_fingerprint CHAR(64) NOT NULL DEFAULT '''' AFTER template_id',
    'SELECT 1'
  )
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'measure_batch' AND column_name = 'template_fingerprint'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(
    COUNT(*) = 0,
    'ALTER TABLE measure_batch ADD COLUMN request_id VARCHAR(80) NOT NULL DEFAULT '''' AFTER template_fingerprint',
    'SELECT 1'
  )
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'measure_batch' AND column_name = 'request_id'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(
    COUNT(*) = 0,
    'ALTER TABLE measure_batch ADD KEY idx_measure_batch_import (import_batch_id)',
    'SELECT 1'
  )
  FROM information_schema.statistics
  WHERE table_schema = DATABASE() AND table_name = 'measure_batch' AND index_name = 'idx_measure_batch_import'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
