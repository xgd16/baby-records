"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * 订阅一个媒体查询。桌面/平板布局用它决定浮层的动画和拖拽行为。
 * 服务端渲染时一律返回 false，首帧后再按真实视口校正。
 */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const mql = window.matchMedia(query);
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    [query],
  );

  const getSnapshot = useCallback(() => {
    if (typeof window === "undefined") return false;
    return window.matchMedia(query).matches;
  }, [query]);

  // 服务端快照固定为 false，保证同构渲染的首帧一致，挂载后再按真实视口校正。
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}
