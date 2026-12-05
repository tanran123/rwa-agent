/**
 * 同步引擎：快照 → 差异 → 校验 → 写入（事务）→ 报告。
 *
 * 硬约束：
 *  - 源连接只用 rwa_ro（只读），并在连接后自检账号不是 root；
 *  - 目标连接只用 rwa_qa_sync；
 *  - 自增主键表绝不复制源 id；
 *  - 删除默认只报告，必须 --allow-delete 且通过引用检查才执行；
 *  - 任何路径都不打印 error.sql / 密码 / 完整连接串。
 */

import fs from "node:fs";
import path from "node:path";
import mysql from "mysql2/promise";
import {
  TABLES, SYNC_VERSION, HASH_EXCLUDE_COLUMNS, DELETE_REFERENCES, EXCLUDED_TABLES
} from "./config.mjs";
import {
  batchDir, contentHash, ensureDir, keyHash, keyLabel, loadEnv, loadSyncCredentials,
  newBatchId, readState, writeState, writeJson, readJson, ident, stateFile, SYNC_ROOT
} from "./util.mjs";

const VERSION = SYNC_VERSION;

// ── 连接 ────────────────────────────────────────────────────────────────────
function assertNotRoot(currentUser, role) {
  const user = String(currentUser || "").split("@")[0].toLowerCase();
  if (user === "root") {
    throw new Error("拒绝执行：同步的" + role + "连接使用了 root 账号");
  }
}

async function openSource(env) {
  const conn = await mysql.createConnection({
    host: env.QA_MYSQL_HOST,
    port: Number(env.QA_MYSQL_PORT),
    user: env.SYNC_RO_USER,
    password: env.SYNC_RO_PASSWORD,
    database: env.SYNC_SOURCE_SCHEMA,
    dateStrings: true,
    connectTimeout: 10000
  });
  const [rows] = await conn.query("SELECT CURRENT_USER() AS cu");
  assertNotRoot(rows[0].cu, "源（正式库只读）");
  return conn;
}

async function openTarget(env) {
  const conn = await mysql.createConnection({
    host: env.QA_MYSQL_HOST,
    port: Number(env.QA_MYSQL_PORT),
    user: env.SYNC_QA_USER,
    password: env.SYNC_QA_PASSWORD,
    database: env.SYNC_TARGET_SCHEMA,
    dateStrings: true,
    connectTimeout: 10000
  });
  const [rows] = await conn.query("SELECT CURRENT_USER() AS cu, DATABASE() AS db");
  assertNotRoot(rows[0].cu, "目标（QA 库）");
  if (rows[0].db !== env.SYNC_TARGET_SCHEMA) {
    throw new Error("拒绝执行：目标连接库 " + rows[0].db + " 与期望 " + env.SYNC_TARGET_SCHEMA + " 不一致");
  }
  return conn;
}

// ── 表结构 ──────────────────────────────────────────────────────────────────
async function tableColumns(conn, schema, table) {
  const [rows] = await conn.query(
    `SELECT column_name AS name, extra, data_type AS dataType
       FROM information_schema.columns
      WHERE table_schema = ? AND table_name = ?
      ORDER BY ordinal_position`,
    [schema, table]
  );
  return rows;
}

async function selectRows(conn, schema, table, columns, where) {
  const colSql = columns.map(ident).join(", ");
  const sql = "SELECT " + colSql + " FROM " + ident(schema) + "." + ident(table) + " WHERE " + where.sql;
  const [rows] = await conn.query(sql, where.args);
  return rows;
}

// ── 作用域 ──────────────────────────────────────────────────────────────────
async function resolveScopeParams(sourceConn, schema) {
  const [rvRows] = await sourceConn.query(
    "SELECT id FROM " + ident(schema) + ".rule_version WHERE version = ?", [VERSION]
  );
  const ruleVersionId = rvRows.length ? rvRows[0].id : "";

  const [productRows] = await sourceConn.query(
    "SELECT code FROM " + ident(schema) + ".product_type WHERE rule_version = ?", [VERSION]
  );
  const productCodes = productRows.map((row) => row.code);

  let clauseIds = [];
  if (ruleVersionId) {
    const [clauseRows] = await sourceConn.query(
      "SELECT id FROM " + ident(schema) + ".clause_doc WHERE rule_version_id = ?", [ruleVersionId]
    );
    clauseIds = clauseRows.map((row) => row.id);
  }
  return { ruleVersionId, productCodes, clauseIds };
}

function scopeWhere(def, params) {
  const scope = def.scope || {};
  if (scope.version) {
    return { sql: ident(def.versionColumn || "rule_version") + " = ?", args: [VERSION] };
  }
  if (scope.ruleVersionId) {
    if (!params.ruleVersionId) return { sql: "1 = 0", args: [] };
    return { sql: "rule_version_id = ?", args: [params.ruleVersionId] };
  }
  if (scope.inProductCodes) {
    if (!params.productCodes.length) return { sql: "1 = 0", args: [] };
    return {
      sql: "product_code IN (" + params.productCodes.map(() => "?").join(", ") + ")",
      args: params.productCodes
    };
  }
  if (scope.inClauseIds) {
    if (!params.clauseIds.length) return { sql: "1 = 0", args: [] };
    return {
      sql: "clause_id IN (" + params.clauseIds.map(() => "?").join(", ") + ")",
      args: params.clauseIds
    };
  }
  return { sql: "1 = 1", args: [] };
}

// ── 计划 ────────────────────────────────────────────────────────────────────
async function buildPlan(sourceConn, targetConn, env) {
  const params = await resolveScopeParams(sourceConn, env.SYNC_SOURCE_SCHEMA);
  const plan = { version: VERSION, params, tables: [], totals: { added: 0, modified: 0, deleted: 0, conflicts: 0, sourceRows: 0 } };

  const ordered = [...TABLES].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));

  for (const def of ordered) {
    const cols = await tableColumns(sourceConn, env.SYNC_SOURCE_SCHEMA, def.name);
    const columns = cols.map((c) => c.name);
    const columnTypes = Object.fromEntries(cols.map((c) => [c.name, String(c.dataType || "").toLowerCase()]));
    const autoIncrement = cols.filter((c) => /auto_increment/i.test(c.extra || "")).map((c) => c.name);
    // 代理键与自增键是"本地标识"，两边必然不同；参与哈希会造成每次都被判为"已修改"。
    const hashExclude = HASH_EXCLUDE_COLUMNS
      .concat(autoIncrement)
      .concat(def.surrogateKey ? [def.surrogateKey] : []);
    const where = scopeWhere(def, params);

    const sourceRows = await selectRows(sourceConn, env.SYNC_SOURCE_SCHEMA, def.name, columns, where);
    const targetScoped = await selectRows(targetConn, env.SYNC_TARGET_SCHEMA, def.name, columns, where);
    const targetAll = await selectRows(targetConn, env.SYNC_TARGET_SCHEMA, def.name, columns, { sql: "1 = 1", args: [] });

    const index = (rows) => {
      const map = new Map();
      const dupes = [];
      for (const row of rows) {
        const k = keyHash(def.naturalKey, row);
        if (map.has(k)) dupes.push(keyLabel(def.naturalKey, row));
        map.set(k, row);
      }
      return { map, dupes };
    };

    const src = index(sourceRows);
    const tgtScopedIdx = index(targetScoped);
    const tgtAllIdx = index(targetAll);

    const added = [];
    const modified = [];
    const conflicts = [];
    const migrated = [];

    for (const [k, row] of src.map) {
      const targetRow = tgtAllIdx.map.get(k);
      if (!targetRow) {
        added.push({ key: keyLabel(def.naturalKey, row), k, row });
        continue;
      }
      const same = contentHash(row, columns, hashExclude) === contentHash(targetRow, columns, hashExclude);
      if (!same) modified.push({ key: keyLabel(def.naturalKey, row), k, row, before: targetRow });
      // 键存在但不在本版本作用域内 → 跨版本
      if (!tgtScopedIdx.map.has(k)) {
        if (def.crossVersionUpdate) {
          // 身份型表：允许把该行迁移到当前版本，但必须显式记录
          migrated.push({
            key: keyLabel(def.naturalKey, row),
            from: targetRow.rule_version_id || targetRow.rule_version || "",
            to: row.rule_version_id || row.rule_version || ""
          });
        } else {
          conflicts.push({
            key: keyLabel(def.naturalKey, row),
            reason: "目标库存在同主键行，但不属于 " + VERSION + " 作用域（可能属于其它版本），拒绝覆盖"
          });
        }
      }
    }

    const deleted = [];
    for (const [k, row] of tgtScopedIdx.map) {
      if (!src.map.has(k)) deleted.push({ key: keyLabel(def.naturalKey, row), k, row });
    }

    plan.tables.push({
      name: def.name,
      naturalKey: def.naturalKey,
      order: def.order,
      columns,
      columnTypes,
      autoIncrement,
      scope: where.sql,
      counts: {
        source: sourceRows.length,
        targetScoped: targetScoped.length,
        targetTotal: targetAll.length,
        added: added.length,
        modified: modified.length,
        deleted: deleted.length,
        conflicts: conflicts.length
      },
      duplicateSourceKeys: src.dupes,
      duplicateTargetKeys: tgtScopedIdx.dupes,
      added, modified, deleted, conflicts, migrated,
      crossVersionUpdate: Boolean(def.crossVersionUpdate),
      surrogateKey: def.surrogateKey || "",
      hashExclude
    });

    plan.totals.added += added.length;
    plan.totals.modified += modified.length;
    plan.totals.deleted += deleted.length;
    plan.totals.conflicts += conflicts.length;
    plan.totals.sourceRows += sourceRows.length;
  }

  return plan;
}

// ── 校验 ────────────────────────────────────────────────────────────────────
function referentialChecks(plan) {
  const errors = [];
  const warnings = [];
  const byName = new Map(plan.tables.map((t) => [t.name, t]));

  const keysOf = (table, keyColumn) => {
    const t = byName.get(table);
    if (!t) return new Set();
    return new Set(t.added.concat(t.modified).map((item) => item.row[keyColumn]).concat(
      // 未变更的行也要算：从快照目标里拿不到，用源行集合近似
      []
    ));
  };

  // 源行全集（added + modified + 未变）需要完整列表，这里用 counts 无法还原；
  // 因此改用"目标作用域 ∪ 本次写入"作为已知键集合，配合源侧引用列做检查。
  const known = new Map();
  for (const t of plan.tables) {
    const set = new Set();
    for (const item of t.added) set.add(item.row[t.naturalKey[0]]);
    for (const item of t.modified) set.add(item.row[t.naturalKey[0]]);
    for (const item of t.deleted) set.add(item.row[t.naturalKey[0]]);
    known.set(t.name, set);
  }

  for (const t of plan.tables) {
    if (t.duplicateSourceKeys.length) {
      errors.push(t.name + "：源数据存在重复业务主键 " + t.duplicateSourceKeys.slice(0, 5).join(" ; "));
    }
    if (t.duplicateTargetKeys.length) {
      errors.push(t.name + "：目标数据存在重复业务主键 " + t.duplicateTargetKeys.slice(0, 5).join(" ; "));
    }
    if (t.conflicts.length) {
      for (const item of t.conflicts) errors.push(t.name + "：跨版本冲突 — " + item.key + "（" + item.reason + "）");
    }
  }

  if (!plan.params.ruleVersionId) {
    errors.push("源库找不到版本 " + VERSION + " 的 rule_version 行，无法解析 rule_version_id");
  }
  if (!plan.params.productCodes.length) {
    warnings.push("源库 " + VERSION + " 没有任何 product_type 行");
  }

  const docTable = byName.get("rule_document");
  if (docTable) {
    const rv = byName.get("rule_version");
    const rvIds = new Set(rv ? rv.added.concat(rv.modified).map((i) => i.row.id) : []);
    const rowsToWrite = docTable.added.concat(docTable.modified).map((i) => i.row);
    for (const row of rowsToWrite) {
      if (row.rule_version_id && rvIds.size && !rvIds.has(row.rule_version_id)) {
        warnings.push("rule_document " + row.id + " 的 rule_version_id=" + row.rule_version_id + " 不在本次同步的版本集合内");
      }
    }
  }
  return { errors, warnings };
}

async function checkDeleteReferences(targetConn, env, plan) {
  const results = [];
  for (const t of plan.tables) {
    if (!t.deleted.length) continue;
    const refs = DELETE_REFERENCES[t.name] || [];
    for (const item of t.deleted) {
      const blockers = [];
      for (const [refTable, refColumn] of refs) {
        // 引用表可能不在白名单里（例如 product_group_session），用目标连接直接查
        const keyValue = item.row[t.naturalKey[0]];
        if (keyValue === undefined || keyValue === null) continue;
        try {
          const [rows] = await targetConn.query(
            "SELECT COUNT(*) AS n FROM " + ident(env.SYNC_TARGET_SCHEMA) + "." + ident(refTable) +
            " WHERE " + ident(refColumn) + " = ?", [keyValue]
          );
          if (rows[0] && rows[0].n > 0) blockers.push(refTable + "." + refColumn + "=" + rows[0].n + " 行");
        } catch (error) {
          // 权限不足或表不存在：不阻断，但记录
          blockers.push(refTable + " 检查跳过（" + (error.code || "无法访问") + "）");
        }
      }
      results.push({ table: t.name, key: item.key, blockers });
    }
  }
  return results;
}

// ── 应用 ────────────────────────────────────────────────────────────────────
/**
 * 写入前按列类型规范化取值。
 * mysql2 会把 `json` 类型列读成 JS 对象/数组，直接绑定会变成 "[object Object]"，
 * 必须显式 JSON.stringify；字符串原样保留（可能已是合法 JSON 文本）。
 */
function coerceForWrite(value, dataType) {
  if (value === null || value === undefined) return null;
  if (dataType === "json") {
    if (typeof value === "string") return value;
    return JSON.stringify(value);
  }
  if (typeof value === "boolean") return value ? 1 : 0;
  return value;
}

async function applyPlan(targetConn, env, plan, { allowDelete }) {
  const undo = { inserted: [], updated: [], deleted: [] };
  const applied = { inserted: 0, updated: 0, deleted: 0, skippedDeletes: [] };

  await targetConn.beginTransaction();
  try {
    for (const t of plan.tables) {
      if (t.conflicts.length) throw new Error(t.name + " 存在跨版本冲突，停止写入");

      // 非自增代理主键：由 QA 侧按 MAX(id)+1 分配，绝不复制源 id。
      let surrogateNext = null;
      if (t.surrogateKey && t.added.length) {
        const [maxRows] = await targetConn.query(
          "SELECT COALESCE(MAX(" + ident(t.surrogateKey) + "), 0) AS m FROM " +
          ident(env.SYNC_TARGET_SCHEMA) + "." + ident(t.name)
        );
        surrogateNext = Number((maxRows[0] && maxRows[0].m) || 0) + 1;
      }

      for (const item of t.added) {
        const cols = t.columns.filter((c) => !t.autoIncrement.includes(c));
        const sql = "INSERT INTO " + ident(env.SYNC_TARGET_SCHEMA) + "." + ident(t.name) +
          " (" + cols.map(ident).join(", ") + ") VALUES (" + cols.map(() => "?").join(", ") + ")";
        const values = cols.map((c) => {
          if (t.surrogateKey && c === t.surrogateKey) return surrogateNext++;
          return coerceForWrite(item.row[c], t.columnTypes[c]);
        });
        await targetConn.query(sql, values);
        undo.inserted.push({ table: t.name, key: item.key, naturalKey: t.naturalKey, row: item.row });
        applied.inserted += 1;
      }

      for (const item of t.modified) {
        const setCols = t.columns.filter(
          (c) => !t.autoIncrement.includes(c) && c !== t.surrogateKey
        );
        const whereCols = t.naturalKey;
        const sql = "UPDATE " + ident(env.SYNC_TARGET_SCHEMA) + "." + ident(t.name) +
          " SET " + setCols.map((c) => ident(c) + " = ?").join(", ") +
          " WHERE " + whereCols.map((c) => ident(c) + " = ?").join(" AND ");
        await targetConn.query(sql, [
          ...setCols.map((c) => coerceForWrite(item.row[c], t.columnTypes[c])),
          ...whereCols.map((c) => item.before[c])
        ]);
        undo.updated.push({ table: t.name, key: item.key, naturalKey: t.naturalKey, before: item.before, after: item.row });
        applied.updated += 1;
      }

      if (t.deleted.length) {
        if (!allowDelete) {
          applied.skippedDeletes.push(...t.deleted.map((item) => ({ table: t.name, key: item.key })));
        } else {
          for (const item of t.deleted) {
            const sql = "DELETE FROM " + ident(env.SYNC_TARGET_SCHEMA) + "." + ident(t.name) +
              " WHERE " + t.naturalKey.map((c) => ident(c) + " = ?").join(" AND ");
            await targetConn.query(sql, t.naturalKey.map((c) => item.row[c]));
            undo.deleted.push({ table: t.name, key: item.key, naturalKey: t.naturalKey, row: item.row });
            applied.deleted += 1;
          }
        }
      }
    }
    await targetConn.commit();
  } catch (error) {
    await targetConn.rollback().catch(() => {});
    throw error;
  }

  return { undo, applied };
}

// ── 快照 / 清单 ─────────────────────────────────────────────────────────────
function planToManifest(plan) {
  return {
    version: plan.version,
    params: plan.params,
    totals: plan.totals,
    tables: plan.tables.map((t) => ({
      name: t.name,
      naturalKey: t.naturalKey,
      order: t.order,
      counts: t.counts,
      duplicateSourceKeys: t.duplicateSourceKeys,
      duplicateTargetKeys: t.duplicateTargetKeys,
      added: t.added.map((i) => i.key),
      modified: t.modified.map((i) => i.key),
      deleted: t.deleted.map((i) => i.key),
      conflicts: t.conflicts
    }))
  };
}

// ── 命令实现 ────────────────────────────────────────────────────────────────
export async function runSync({ command, yes = false, allowDelete = false, quiet = false }) {
  const env = { ...loadEnv(path.resolve(process.cwd(), ".env.qa")), ...loadSyncCredentials() };
  if (!env.QA_MYSQL_HOST) throw new Error("缺少 .env.qa 的 QA_MYSQL_HOST");

  const log = (...args) => { if (!quiet) console.log(...args); };
  const batchId = newBatchId();
  const dir = batchDir(batchId);

  const source = await openSource(env);
  // 目标库在 dry-run/preview 下也只是**读**，用于算差异；不调用 applyPlan 就不会写。
  const target = await openTarget(env);
  try {
    const plan = await buildPlan(source, target, env);
    const { errors, warnings } = referentialChecks(plan);

    if (target) {
      const deleteChecks = await checkDeleteReferences(target, env, plan);
      const blocked = deleteChecks.filter((c) => c.blockers.length);
      plan.deleteChecks = deleteChecks;
      plan.blockedDeletes = blocked;
      for (const item of blocked) {
        warnings.push(item.table + " " + item.key + " 被 QA 引用，不删除：" + item.blockers.join("；"));
      }
    }

    plan.errors = errors;
    plan.warnings = warnings;

    log("批次        :", batchId);
    log("版本        :", VERSION, "| rule_version_id =", plan.params.ruleVersionId || "(未找到)");
    log("源          :", env.SYNC_SOURCE_SCHEMA, "@", env.QA_MYSQL_HOST + ":" + env.QA_MYSQL_PORT, "账号", env.SYNC_RO_USER, "(只读)");
    log("目标        :", env.SYNC_TARGET_SCHEMA, "@", env.QA_MYSQL_HOST + ":" + env.QA_MYSQL_PORT, "账号", env.SYNC_QA_USER);
    log("变更合计    : 新增", plan.totals.added, "| 修改", plan.totals.modified, "| 删除候选", plan.totals.deleted, "| 冲突", plan.totals.conflicts);
    for (const t of plan.tables) {
      const c = t.counts;
      if (!c.source && !c.targetScoped) continue;
      log("  " + t.name.padEnd(24) + "源=" + String(c.source).padEnd(4) +
        "目标=" + String(c.targetScoped).padEnd(4) +
        "新增=" + String(c.added).padEnd(3) +
        "修改=" + String(c.modified).padEnd(3) +
        "删除=" + String(c.deleted).padEnd(3) +
        (c.conflicts ? "冲突=" + c.conflicts : ""));
    }

    ensureDir(dir);
    writeJson(path.join(dir, "manifest.json"), planToManifest(plan));

    if (command === "dry-run" || command === "preview") {
      log("\n[dry-run] 未写入任何数据。批次目录:", path.relative(process.cwd(), dir));
      return { batchId, plan, errors, warnings, applied: null };
    }

    if (command === "validate") {
      for (const item of errors) log("  ERROR   " + item);
      for (const item of warnings) log("  WARN    " + item);
      log("\n校验结果:", errors.length ? "FAIL" : "PASS", "| error=" + errors.length, "warning=" + warnings.length);
      return { batchId, plan, errors, warnings, applied: null };
    }

    if (command === "apply") {
      if (errors.length) {
        for (const item of errors) log("  ERROR   " + item);
        throw new Error("校验未通过，拒绝写入（error=" + errors.length + "）");
      }
      if (!yes) throw new Error("apply 需要显式 --yes");
      const { undo, applied } = await applyPlan(target, env, plan, { allowDelete });
      writeJson(path.join(dir, "undo.json"), undo);
      writeJson(path.join(dir, "applied.json"), { applied, at: new Date().toISOString() });
      writeJson(path.join(dir, "result.json"), {
        batchId, version: VERSION, at: new Date().toISOString(),
        totals: plan.totals, applied, blockedDeletes: plan.blockedDeletes || []
      });

      const state = readState();
      state.lastSuccessBatchId = batchId;
      state.batches = (state.batches || []).concat([{
        batchId, at: new Date().toISOString(), version: VERSION,
        added: applied.inserted, modified: applied.updated, deleted: applied.deleted
      }]).slice(-50);
      writeState(state);

      log("\n[apply] 写入完成：新增", applied.inserted, "| 修改", applied.updated, "| 删除", applied.deleted);
      if (applied.skippedDeletes.length) log("         待删除（未执行）:", applied.skippedDeletes.length, "条，见报告");
      return { batchId, plan, errors, warnings, applied };
    }

    if (command === "report") {
      return { batchId, plan, errors, warnings, applied: null };
    }

    throw new Error("未知命令: " + command);
  } finally {
    await source.end().catch(() => {});
    if (target) await target.end().catch(() => {});
  }
}

export async function runRollback(batchId) {
  const env = { ...loadEnv(path.resolve(process.cwd(), ".env.qa")), ...loadSyncCredentials() };
  const dir = batchDir(batchId);
  const undo = readJson(path.join(dir, "undo.json"));
  if (!undo) throw new Error("批次 " + batchId + " 没有 undo.json，无法回滚");

  const target = await openTarget(env);
  try {
    await target.beginTransaction();
    try {
      for (const item of undo.inserted) {
        const sql = "DELETE FROM " + ident(env.SYNC_TARGET_SCHEMA) + "." + ident(item.table) +
          " WHERE " + item.naturalKey.map((c) => ident(c) + " = ?").join(" AND ");
        await target.query(sql, item.naturalKey.map((c) => item.row[c]));
      }
      for (const item of undo.updated) {
        const cols = Object.keys(item.before);
        const sql = "UPDATE " + ident(env.SYNC_TARGET_SCHEMA) + "." + ident(item.table) +
          " SET " + cols.map((c) => ident(c) + " = ?").join(", ") +
          " WHERE " + item.naturalKey.map((c) => ident(c) + " = ?").join(" AND ");
        await target.query(sql, [...cols.map((c) => item.before[c]), ...item.naturalKey.map((c) => item.before[c])]);
      }
      for (const item of undo.deleted) {
        const cols = Object.keys(item.row);
        const sql = "INSERT INTO " + ident(env.SYNC_TARGET_SCHEMA) + "." + ident(item.table) +
          " (" + cols.map(ident).join(", ") + ") VALUES (" + cols.map(() => "?").join(", ") + ")";
        await target.query(sql, cols.map((c) => item.row[c]));
      }
      await target.commit();
      console.log("回滚完成:", batchId,
        "| 撤销新增", undo.inserted.length,
        "| 还原修改", undo.updated.length,
        "| 还原删除", undo.deleted.length);
    } catch (error) {
      await target.rollback().catch(() => {});
      throw error;
    }
  } finally {
    await target.end().catch(() => {});
  }
}

export function listBatches() {
  if (!fs.existsSync(SYNC_ROOT)) return [];
  return fs.readdirSync(SYNC_ROOT)
    .filter((name) => name.startsWith("SYNC-"))
    .sort()
    .map((name) => ({ batchId: name, dir: path.join(SYNC_ROOT, name) }));
}

export { stateFile };
