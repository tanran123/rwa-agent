import { env } from "./env.js";
import { run } from "./run.js";

/**
 * 所有请求都带本轮唯一的 QA Owner。
 * 不使用 env.username（默认 admin），避免 createOrGetSession 命中真实用户的活动会话。
 */
export function apiHeaders(extra = {}) {
  return {
    "content-type": "application/json",
    "x-rwa-user": run.owner,
    ...extra
  };
}

async function request(pathname, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs || 20_000);
  try {
    const response = await fetch(env.apiBase + pathname, {
      method: options.method || "GET",
      headers: apiHeaders(options.headers),
      body: options.body == null ? undefined : JSON.stringify(options.body),
      signal: controller.signal
    });
    const text = await response.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
    if (!response.ok) {
      const error = new Error("HTTP " + response.status + " " + pathname);
      error.status = response.status;
      error.data = data;
      throw error;
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchJson(pathname, options = {}) {
  return request(pathname, options);
}

export async function fetchText(pathname, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs || 20_000);
  try {
    const response = await fetch(env.apiBase + pathname, {
      method: options.method || "GET",
      headers: apiHeaders(options.headers),
      body: options.body == null ? undefined : JSON.stringify(options.body),
      signal: controller.signal
    });
    return { status: response.status, text: await response.text() };
  } finally {
    clearTimeout(timer);
  }
}

const sessionPath = (sessionId) =>
  "/product-standard/group-sessions/" + encodeURIComponent(sessionId);

export async function createGroupSession({ version = env.version, family = env.family, groupId = env.group } = {}) {
  return request("/product-standard/group-sessions", {
    method: "POST",
    body: { version, family, groupId }
  });
}

export async function getGroupSession(sessionId) {
  return request(sessionPath(sessionId));
}

export async function getGroupSessionMessages(sessionId, after = 0) {
  return request(sessionPath(sessionId) + "/messages" + (after ? "?after=" + after : ""));
}

export async function syncGroupSession(sessionId, body = {}) {
  return request(sessionPath(sessionId) + "/sync", { method: "POST", body });
}

export async function closeGroupSession(sessionId) {
  return request(sessionPath(sessionId) + "/close", { method: "POST", body: {} });
}
