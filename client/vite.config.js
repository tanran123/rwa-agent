import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { fileURLToPath, URL } from "node:url";

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url))
    }
  },
  server: {
    host: "127.0.0.1",
    port: Number(process.env.VITE_PORT) || 5173,
    fs: { allow: [".."] },
    proxy: {
      "/api": process.env.VITE_API_PROXY || "http://127.0.0.1:8780"
    }
  }
});
