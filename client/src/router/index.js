import { createRouter, createWebHistory } from 'vue-router'
import DashboardView from '../view/DashboardView.vue'
import ItemsView from '../view/sample/ItemsView.vue'
import TasksView from '../view/sample/TasksView.vue'
import LoginView from '../view/system/LoginView.vue'
import UsersView from '../view/system/UsersView.vue'
import RolesView from '../view/system/RolesView.vue'
import PermissionsView from '../view/system/PermissionsView.vue'
import LogsView from '../view/system/LogsView.vue'
import LlmView from '../view/system/LlmView.vue'
import TokensView from '../view/system/TokensView.vue'
import { currentUser, can } from '@/utils/auth'
import { menuIdFor } from '@/utils/nav'

const routes = [
  { path: '/login', name: 'login', component: LoginView, meta: { public: true, title: '登录', full: true } },
  { path: '/', name: 'dashboard', component: DashboardView, meta: { group: '总览', title: '框架总览', blurb: '这是从 RWA 抽出来的壳。下面两个示例证明对话填表和确认计算还在。' } },
  { path: '/sample', name: 'sample', component: ItemsView, meta: { group: '示例配置', title: '示例记录', blurb: '右下角对话可以改名称和备注，确认后会保存。' } },
  { path: '/tasks', name: 'tasks', component: TasksView, meta: { group: '示例任务', title: '任务工作台', blurb: '新建一条任务。对话里给出文件路径并要求计算时，会先停住等确认。' } },
  { path: '/system/users', name: 'sys-users', component: UsersView, meta: { group: '系统管理', title: '用户管理' } },
  { path: '/system/roles', name: 'sys-roles', component: RolesView, meta: { group: '系统管理', title: '角色管理' } },
  { path: '/system/permissions', name: 'sys-perms', component: PermissionsView, meta: { group: '系统管理', title: '权限管理' } },
  { path: '/system/logs', name: 'sys-logs', component: LogsView, meta: { group: '系统管理', title: '操作日志' } },
  { path: '/system/llm', name: 'sys-llm', component: LlmView, meta: { group: '系统管理', title: '大模型配置' } },
  { path: '/system/tokens', name: 'sys-tokens', component: TokensView, meta: { group: '系统管理', title: 'Token 调用' } }
]

const router = createRouter({
  history: createWebHistory(),
  routes
})

router.beforeEach((to) => {
  if (to.meta.public) return true
  const user = currentUser()
  if (!user) return { path: '/login', query: { redirect: to.fullPath } }
  const menuId = menuIdFor(to.path)
  if (menuId && !can(menuId) && to.path !== '/') return { path: '/' }
  return true
})

export default router
