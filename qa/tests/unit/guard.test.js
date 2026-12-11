import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { assertStackIdentity, IsolationError, qaRuntimeRoot } from "../../fixtures/guard.js";

const runtimeRoot = qaRuntimeRoot();

function koaIdentity(overrides = {}) {
  return {
    reachable: true,
    status: 200,
    ok: true,
    data: { app: "koa", db: "app_qa", readOnly: 0, host: "qa-host", ...overrides }
  };
}

function flaskIdentity(overrides = {}) {
  return {
    reachable: true,
    status: 200,
    ok: true,
    data: {
      app: "flask",
      output: path.join(runtimeRoot, "output"),
      runtime: path.join(runtimeRoot, "output", "runtime"),
      checkpoint: path.join(runtimeRoot, "output", "runtime", "checkpoints.sqlite"),
      store: path.join(runtimeRoot, "output", "runtime", "store.sqlite"),
      traces: path.join(runtimeRoot, "output", "traces"),
      workbooks: path.join(runtimeRoot, "output", "workbooks"),
      ...overrides
    }
  };
}

function probe({ koa = koaIdentity(), flask = flaskIdentity(), anyReachable = true } = {}) {
  return { koa, flask, anyReachable, runtimeRoot };
}

test("守卫：合法 QA 身份通过", () => {
  const previous = process.env.QA_MYSQL_DATABASE;
  process.env.QA_MYSQL_DATABASE = "app_qa";
  try {
    const details = assertStackIdentity(probe(), { requireWriteSafe: true });
    assert.equal(details.koa.db, "app_qa");
  } finally {
    if (previous === undefined) delete process.env.QA_MYSQL_DATABASE;
    else process.env.QA_MYSQL_DATABASE = previous;
  }
});

test("守卫：Koa 连演示库 app 必须被拒绝", () => {
  assert.throws(
    () => assertStackIdentity(probe({ koa: koaIdentity({ db: "app" }) }), { requireWriteSafe: false }),
    (error) => error instanceof IsolationError && /禁止的库/.test(error.message)
  );
});

test("守卫：Koa 连正式库 rwa 必须被拒绝", () => {
  assert.throws(
    () => assertStackIdentity(probe({ koa: koaIdentity({ db: "rwa" }) }), { requireWriteSafe: false }),
    (error) => error instanceof IsolationError && /禁止的库/.test(error.message)
  );
});

test("守卫：库名不像测试库时拒绝", () => {
  assert.throws(
    () => assertStackIdentity(probe({ koa: koaIdentity({ db: "prod_main" }) })),
    (error) => error instanceof IsolationError && /不像独立测试库/.test(error.message)
  );
});

test("守卫：Koa 未启用 QA 探针（404）时拒绝", () => {
  const koa = { reachable: true, status: 404, ok: false, data: { error: "not found" } };
  assert.throws(
    () => assertStackIdentity(probe({ koa })),
    (error) => error instanceof IsolationError && /未启用 QA 探针/.test(error.message)
  );
});

test("守卫：Koa 不可达时拒绝而不是放行", () => {
  const koa = { reachable: false, status: 0, ok: false, data: null, error: "connect ECONNREFUSED" };
  assert.throws(
    () => assertStackIdentity(probe({ koa })),
    (error) => error instanceof IsolationError && /Koa 不可达/.test(error.message)
  );
});

test("守卫：Flask 运行目录不在 QA 根下时拒绝", () => {
  const flask = flaskIdentity({ runtime: "/tmp/not-qa/output/runtime" });
  assert.throws(
    () => assertStackIdentity(probe({ flask })),
    (error) => error instanceof IsolationError && /未落在/.test(error.message)
  );
});

test("守卫：写路径要求库名与 QA_MYSQL_DATABASE 一致", () => {
  const previous = process.env.QA_MYSQL_DATABASE;
  process.env.QA_MYSQL_DATABASE = "app_qa_other";
  try {
    assert.throws(
      () => assertStackIdentity(probe(), { requireWriteSafe: true }),
      (error) => error instanceof IsolationError && /不一致/.test(error.message)
    );
    assert.doesNotThrow(() => assertStackIdentity(probe(), { requireWriteSafe: false }));
  } finally {
    if (previous === undefined) delete process.env.QA_MYSQL_DATABASE;
    else process.env.QA_MYSQL_DATABASE = previous;
  }
});

test("守卫：写路径拒绝只读 MySQL", () => {
  assert.throws(
    () => assertStackIdentity(probe({ koa: koaIdentity({ readOnly: 1 }) }), { requireWriteSafe: true }),
    (error) => error instanceof IsolationError && /只读模式/.test(error.message)
  );
});

test("守卫：QA 运行时根目录默认是 qa/.runtime", () => {
  assert.ok(runtimeRoot.endsWith(path.join("qa", ".runtime")), runtimeRoot);
});
