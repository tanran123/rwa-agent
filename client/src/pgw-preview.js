import { createApp } from "vue";
import PgwPreview from "./PgwPreview.vue";
import "./assets/main.css";
createApp(PgwPreview).mount("#app");
setTimeout(() => {
  const button = document.querySelector(".wzw-empty .wz-btn.primary") || document.querySelector(".pgw-empty-proposal .btn.primary");
  if (button) button.click();
}, 700);
