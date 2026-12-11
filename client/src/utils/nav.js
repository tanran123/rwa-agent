export const NAV = [
  { id: "home", label: "总览", path: "/" },
  {
    id: "config",
    label: "示例配置",
    items: [{ id: "sample", label: "示例记录", path: "/sample" }]
  },
  {
    id: "run",
    label: "示例任务",
    items: [{ id: "tasks", label: "任务工作台", path: "/tasks" }]
  },
  {
    id: "system",
    label: "系统管理",
    items: [
      { id: "sys-users", label: "用户管理", path: "/system/users" },
      { id: "sys-roles", label: "角色管理", path: "/system/roles" },
      { id: "sys-perms", label: "权限管理", path: "/system/permissions" },
      { id: "sys-logs", label: "操作日志", path: "/system/logs" },
      { id: "sys-llm", label: "大模型配置", path: "/system/llm" },
      { id: "sys-tokens", label: "Token 调用", path: "/system/tokens" }
    ]
  }
];

export function menuPath(path) {
  const p = String(path || "");
  if (p.indexOf("/system/") === 0) return p;
  if (p.indexOf("/tasks") === 0) return "/tasks";
  if (p.indexOf("/sample") === 0) return "/sample";
  return p;
}

export const MENU_BY_PATH = {
  "/": "home",
  "/sample": "sample",
  "/tasks": "tasks",
  "/system/users": "sys-users",
  "/system/roles": "sys-roles",
  "/system/permissions": "sys-perms",
  "/system/logs": "sys-logs",
  "/system/llm": "sys-llm",
  "/system/tokens": "sys-tokens"
};

export function menuIdFor(path) {
  return MENU_BY_PATH[menuPath(path)] || MENU_BY_PATH[path] || "";
}
