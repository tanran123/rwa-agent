# 前端

Vue 3 + Vue Router + Vuex + axios。开发服务把 `/api` 代理到 `http://127.0.0.1:8780`。

本目录只放页面和调用，不放计算公式。页面请求走 `src/api/`，路径不要自己加 `/api`。

## 目录

| 路径 | 作用 |
| --- | --- |
| `src/App.vue` | 侧栏、页头、`AgentDock`、登录分流、`ConfirmDialog` |
| `src/router/index.js` | 路由和权限守卫。路径必须和 `utils/nav.js` 一致 |
| `src/utils/nav.js` | 左侧菜单 |
| `src/utils/auth.js` | 本机会话，键名 `app-auth-v1` |
| `src/utils/agentCatalog.js` | 对话能填的当前页表单 |
| `src/store/index.js` | `GET /bootstrap` 灌进的辖区、机构、版本 |
| `src/composables/useContext.js` | 页面读 `session` |
| `src/composables/useAgentForm.js` | 当前页表单登记给对话 |
| `src/composables/usePick.js` | 列表勾选 |
| `src/api/` | `request.js`、`sample.js`、`admin.js`、`agent.js`、`bootstrap.js` |
| `src/view/DashboardView.vue` | 总览 `/` |
| `src/view/sample/` | 示例页。新页面照 `ItemsView.vue` |
| `src/view/system/` | 登录、用户、角色、权限、日志、大模型、Token |
| `src/components/AsyncView.vue` | 加载壳，属性只有 `load` |
| `src/components/ConfirmDialog.vue` | 计算确认 |
| `src/components/Drawer.vue` | 侧栏抽屉 |

当前菜单：`/`、`/sample`、`/tasks`，以及 `/system/users|roles|permissions|logs|llm|tokens`。

新页面：`AsyncView`、`panel`、`tbl`。不要在 `.vue` 里写 `axios` / `fetch`。
