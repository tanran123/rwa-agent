export const AGENT_PAGES = [
  { path: "/", title: "总览" },
  { path: "/sample", title: "示例记录" },
  { path: "/tasks", title: "任务工作台" }
];

export const AGENT_FORMS = [
  {
    path: "/sample",
    id: "item",
    title: "示例记录",
    fields: [
      { key: "name", label: "名称" },
      { key: "note", label: "备注" }
    ]
  },
  {
    path: "/tasks",
    id: "task",
    title: "新建任务",
    fields: [
      { key: "name", label: "名称" },
      { key: "sourcePath", label: "源文件路径" }
    ]
  }
];

export function apisFor(path) {
  if (path === "/sample") return ["GET /items", "PUT /items/:id"];
  if (path === "/tasks") return ["GET /tasks", "POST /tasks"];
  return [];
}
