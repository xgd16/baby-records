import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  // 插件：React 支持（含开发期 Fast Refresh）与 Tailwind CSS v4 的 Vite 集成。
  plugins: [react(), tailwindcss()],
  resolve: {
    // 路径别名：@ 指向本文件所在的 apps/web 目录，简化组件与样式引用。
    alias: {
      "@": fileURLToPath(new URL(".", import.meta.url)),
    },
  },
  // 开发服务器：监听 3000 端口，把 /api 请求转发到本地 Go 后端。
  server: {
    port: 3000,
    proxy: {
      "/api": "http://127.0.0.1:8080",
    },
  },
  // 预览服务器：监听 3001 端口，同样代理 /api，用于本地验证构建产物。
  preview: {
    port: 3001,
    proxy: {
      "/api": "http://127.0.0.1:8080",
    },
  },
  // 构建配置：产物输出到 dist；放宽单块体积告警阈值至 1500 kB。
  build: {
    outDir: "dist",
    chunkSizeWarningLimit: 1500,
  },
});
