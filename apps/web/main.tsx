import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "antd-mobile/es/global";
import { AntdProvider } from "@/components/antd-provider";
import { MotionProvider } from "@/components/motion";
import { PwaInit } from "@/components/pwa";
import AppShell from "@/components/app-shell";
import "@/styles/globals.css";

// 应用入口：把根组件挂载到页面的 #root 节点并启动渲染。
// 由外到内依次用 StrictMode（开发期副作用检查）、AntdProvider（antd-mobile 全局配置）
// 和 MotionProvider（动画上下文）包裹应用；PwaInit 只负责注册 Service Worker，
// AppShell 才是实际的页面外壳。
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AntdProvider>
      <MotionProvider>
        <PwaInit />
        <AppShell />
      </MotionProvider>
    </AntdProvider>
  </StrictMode>,
);
