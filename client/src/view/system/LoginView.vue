<script setup>
import { ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { loginSession } from "@/api/admin";
import { setSession } from "@/utils/auth";

const router = useRouter();
const route = useRoute();
const username = ref("");
const password = ref("");
const remember = ref(true);
const showPassword = ref(false);
const error = ref("");
const busy = ref(false);

const demo = [
  { u: "admin", p: "kit2026", n: "管理员", r: "超级管理员" }
];

function fill(item) {
  username.value = item.u;
  password.value = item.p;
  error.value = "";
}

async function submit() {
  if (busy.value) return;
  error.value = "";
  if (!username.value.trim() || !password.value) {
    error.value = "请输入用户名和密码";
    return;
  }
  busy.value = true;
  try {
    const data = await loginSession({
      username: username.value.trim(),
      password: password.value,
      device: navigator.userAgent,
      remember: remember.value
    });
    setSession(data, remember.value);
    const redirect = typeof route.query.redirect === "string" ? route.query.redirect : "/";
    router.replace(redirect === "/login" ? "/" : redirect);
  } catch (err) {
    error.value = err.message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="login-page">
    <section class="lg-brand">
      <div class="lg-brand-top">
        <span class="dl-wordmark lg-wordmark-light">Deloitte<span>.</span></span>
        <span class="lg-brand-name">计量工作台框架</span>
      </div>
      <div class="lg-hero">
        <div class="lg-kicker">通用壳</div>
        <h1>壳、权限、对话和一条示例计算</h1>
        <p>这是计量工作台框架。领域规则和向导不在这里。登录后可以改示例记录、建一条任务，右下角对话能填当前页或确认一次示例计算。</p>
        <div class="lg-points">
          <div><span>页面壳</span><em>侧栏、登录、系统管理和右下角对话是留下的框架。领域页用示例记录代替。</em></div>
          <div><span>确认计算</span><em>给出已有文件路径后，智能体先停住。确认后才跑 ENABLED 里的 example 步。</em></div>
          <div><span>权限与留痕</span><em>角色控制可见菜单，登录、配置变更和模型调用均留记录。</em></div>
        </div>
      </div>
      <div class="lg-brand-foot">
        <span>演示环境 · 业务数据为模拟数据</span>
        <span>v1.0</span>
      </div>
    </section>

    <section class="lg-panel">
      <div class="lg-card">
        <div class="lg-card-head">
          <span class="dl-wordmark lg-wordmark-sm">Deloitte<span>.</span></span>
          <div>
            <h2>登录工作台</h2>
            <p>使用平台账号进入框架预览</p>
          </div>
        </div>
        <form class="lg-form" @submit.prevent="submit">
          <label class="lg-label" for="loginUser">用户名</label>
          <div class="lg-input">
            <span>@</span>
            <input id="loginUser" v-model="username" type="text" autocomplete="username" placeholder="请输入用户名" />
          </div>
          <label class="lg-label" for="loginPass">密码</label>
          <div class="lg-input">
            <span>••</span>
            <input id="loginPass" v-model="password" :type="showPassword ? 'text' : 'password'" autocomplete="current-password" placeholder="请输入密码" />
            <button type="button" class="lg-eye" @click="showPassword = !showPassword">{{ showPassword ? "隐藏" : "显示" }}</button>
          </div>
          <div class="lg-row">
            <label class="lg-check"><input v-model="remember" type="checkbox" /> 记住登录状态</label>
            <span class="lg-help">忘记密码请联系管理员</span>
          </div>
          <p v-if="error" class="lg-error">{{ error }}</p>
          <button type="submit" class="btn primary lg-submit" :disabled="busy">{{ busy ? "正在登录" : "登录" }}</button>
        </form>

        <div class="lg-demo">
          <div class="lg-demo-h"><b>演示账号</b><span>点击填入，密码随账号带出</span></div>
          <button v-for="item in demo" :key="item.u" type="button" class="lg-demo-row" @click="fill(item)">
            <span class="lg-av">{{ item.n.slice(0, 1) }}</span>
            <span class="lg-demo-b"><b>{{ item.n }}，{{ item.r }}</b><em>{{ item.u }} / {{ item.p }}</em></span>
            <span class="lg-demo-u">填入</span>
          </button>
        </div>
        <p class="lg-foot">登录会写入登录日志。账号或所属角色停用后无法登录。生产环境应由服务端会话与密钥托管替代本机演示登录。</p>
      </div>
    </section>
  </div>
</template>
