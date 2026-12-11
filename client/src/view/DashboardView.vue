<script setup>
const sample = "samples/demo.txt";
</script>

<template>
  <div class="panel">
    <div class="panel-head">
      <h2>框架总览</h2>
      <span>这是通用壳。领域页面用「示例记录」占位，计算用 example 步占位。</span>
    </div>
    <div class="panel-body">
      <p>登录、侧栏、系统管理、右下角对话、确认后再计算，都已接通。</p>
      <p>试对话计算时，给出本机已有文件的绝对路径。仓库里有一份示例：<code>{{ sample }}</code>（相对仓库根目录）。确认后会数行数并在旁边写出结果。</p>
      <p>往这个壳上加业务时，先读根目录 <code>CONTENT.md</code>。</p>
    </div>
  </div>
</template>
