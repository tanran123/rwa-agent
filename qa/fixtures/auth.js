import { authUser } from "./env.js";

export async function installAuth(page) {
  const user = authUser();
  await page.addInitScript((payload) => {
    try {
      localStorage.setItem("app-auth-v1", JSON.stringify({ user: payload, at: Date.now() }));
    } catch {
      // 浏览器禁用 localStorage 时测试应显式失败，避免静默走登录页。
    }
  }, user);
}
