"use client";

import { useCallback, useEffect, useState } from "react";
import {
  normalizePath,
  pathForTab,
  tabFromPath,
  TAB_TITLES,
  type Tab,
} from "./routes";

/**
 * 基于 History API 的轻量顶层路由。
 *
 * 每个导航项对应真实路径（/timeline、/stats 等），因此刷新、浏览器前进/后退、
 * 深链和“在新标签页打开”都能正常工作，无需引入路由依赖。
 */
export function useTabRoute() {
  const [tab, setTab] = useState<Tab>(() =>
    typeof window === "undefined"
      ? "today"
      : (tabFromPath(window.location.pathname) ?? "today"),
  );

  useEffect(() => {
    const onPopState = () => {
      setTab(tabFromPath(window.location.pathname) ?? "today");
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // 未知路径回落到 today；别名和结尾斜杠在地址栏里规范化，不新增历史记录。
  useEffect(() => {
    const known = tabFromPath(window.location.pathname);
    const canonical = pathForTab(known ?? tab);
    if (window.location.pathname !== canonical) {
      window.history.replaceState(null, "", canonical);
    }
  }, [tab]);

  useEffect(() => {
    document.title =
      tab === "today" ? "小芽 · 宝宝手账" : `小芽 · ${TAB_TITLES[tab]}`;
  }, [tab]);

  const navigate = useCallback(
    (next: Tab, options: { replace?: boolean } = {}) => {
      setTab(next);
      const path = pathForTab(next);
      const current = window.location.pathname;
      if (normalizePath(current) === path) {
        if (current !== path) {
          window.history.replaceState(null, "", path);
        }
        return;
      }
      if (options.replace) {
        window.history.replaceState(null, "", path);
      } else {
        window.history.pushState(null, "", path);
      }
    },
    [],
  );

  return { tab, navigate };
}
