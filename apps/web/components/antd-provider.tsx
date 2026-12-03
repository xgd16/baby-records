"use client";

import { useEffect, useState } from "react";
import { App, ConfigProvider } from "antd";
import zhCN from "antd/locale/zh_CN";
import dayjs from "dayjs";
import "dayjs/locale/zh-cn";
import { DialogHost } from "@/lib/dialog";

dayjs.locale("zh-cn");

/** 日间模式的 antd 主题变量。 */
const dayTokens = {
  colorPrimary: "#f27059",
  colorError: "#d9534f",
  colorBgBase: "#fff9f0",
  colorTextBase: "#2b2723",
  colorBgContainer: "#ffffff",
  colorBgElevated: "#ffffff",
  colorBorder: "#ede3d6",
  colorSplit: "#ede3d6",
  colorTextPlaceholder: "#766c62",
  borderRadius: 14,
  controlHeight: 44,
  fontFamily: "var(--font-body)",
};

/** 夜间模式的 antd 主题变量。 */
const nightTokens = {
  colorPrimary: "#ff8a72",
  colorError: "#ff7b72",
  colorBgBase: "#171418",
  colorTextBase: "#f4ede4",
  colorBgContainer: "#221e23",
  colorBgElevated: "#2b262c",
  colorBorder: "#332c33",
  colorSplit: "#332c33",
  colorTextPlaceholder: "#a79e96",
  // 日期/时间选择器的选中与 hover 背景由 antd 的控件 token 推导；
  // 夜间只换基础色时它仍是浅色，会出现浅底浅字。
  controlItemBgActive: "#3a2624",
  controlItemBgActiveHover: "#4a2e2b",
  controlItemBgHover: "#2b262c",
  borderRadius: 14,
  controlHeight: 44,
  fontFamily: "var(--font-body)",
};

/**
 * antd v6 版本的主题与中文本地化。
 * 日夜模式通过 html[data-theme="night"] 同步，表单和弹窗跟着换色。
 */
export function AntdProvider({ children }: { children: React.ReactNode }) {
  const [night, setNight] = useState(false);

  // 监听 html[data-theme] 的变化，让 antd 表单与弹窗跟随日夜模式切换。
  useEffect(() => {
    const root = document.documentElement;
    const sync = () => setNight(root.dataset.theme === "night");
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);

  return (
    <ConfigProvider
      locale={zhCN}
      button={{ autoInsertSpace: false }}
      theme={{
        cssVar: {},
        hashed: false,
        token: night ? nightTokens : dayTokens,
        components: {
          Modal: { borderRadiusLG: 24 },
        },
      }}
    >
      <App component={false}>
        <DialogHost />
        {children}
      </App>
    </ConfigProvider>
  );
}
