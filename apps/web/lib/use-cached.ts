"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  readCache,
  subscribeCache,
  writeCache,
  type CachedValue,
} from "./cache";

/** 同一个 key 的并发请求合并成一次，多个组件共用一份数据。 */
const inflight = new Map<string, Promise<unknown>>();

/** useCached 的行为开关：是否启用、版本号、回前台校验的时间阈值等。 */
export interface UseCachedOptions {
  /** false 时不读也不请求（例如还没登录）。 */
  enabled?: boolean;
  /** 每次变化触发一次后台校验，用于写入后刷新。 */
  revision?: number;
  /** 回到前台时，缓存超过这个时间才重新请求。 */
  ttl?: number;
  /** 回到前台或网络恢复时是否静默校验，默认 true。 */
  revalidateOnFocus?: boolean;
}

/** useCached 返回的数据状态与手动刷新方法。 */
export interface CachedResource<T> {
  /** 当前可用的数据，无缓存时为 null。 */
  data: T | null;
  /** 数据写入时间（毫秒时间戳），0 表示还没有数据。 */
  updatedAt: number;
  /** 首次加载且没有任何缓存时为 true。 */
  loading: boolean;
  /** 有数据但最近一次请求失败，说明看到的是旧数据。 */
  stale: boolean;
  /** 最近一次请求失败的信息，成功时为空字符串。 */
  error: string;
  /** 手动重新请求并写入缓存。 */
  refresh: () => Promise<void>;
}

/**
 * 缓存优先取数：先用内存/localStorage 里的旧数据渲染，再后台请求覆盖。
 * 数据放在外部 store 里，组件通过 `useSyncExternalStore` 订阅，切页面不丢。
 */
export function useCached<T>(
  key: string | null,
  fetcher: () => Promise<T>,
  options: UseCachedOptions = {},
): CachedResource<T> {
  const {
    enabled = true,
    revision = 0,
    ttl = 30_000,
    revalidateOnFocus = true,
  } = options;
  const active = enabled && !!key;

  const subscribe = useCallback(
    (listener: () => void) =>
      key ? subscribeCache(key, listener) : () => undefined,
    [key],
  );
  const getSnapshot = useCallback(
    () => (key ? readCache<T>(key) : null),
    [key],
  );
  const getServerSnapshot = useCallback(() => null, []);

  const cached = useSyncExternalStore<CachedValue<T> | null>(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );

  // 错误只对本次 key 生效，key 变了就自动失效，不需要在 effect 里清空。
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(
    null,
  );
  const error =
    failure && key && failure.key === key ? failure.message : "";

  const fetcherRef = useRef(fetcher);
  useEffect(() => {
    fetcherRef.current = fetcher;
  });

  const updatedAtRef = useRef(0);
  useEffect(() => {
    updatedAtRef.current = cached?.updatedAt ?? 0;
  }, [cached]);

  const load = useCallback(async () => {
    if (!key) return;

    let promise = inflight.get(key) as Promise<T> | undefined;
    if (!promise) {
      promise = fetcherRef.current();
      inflight.set(key, promise);
      void promise
        .catch(() => undefined)
        .then(() => {
          if (inflight.get(key) === promise) inflight.delete(key);
        });
    }

    try {
      const data = await promise;
      writeCache(key, data);
      setFailure(null);
    } catch (err) {
      setFailure({
        key,
        message: err instanceof Error ? err.message : "读取失败",
      });
    }
  }, [key]);

  // 首次挂载、切换 key、revision 变化时后台校验；缓存先顶着，不闪 loading。
  useEffect(() => {
    if (!active) return;
    // 放到下一个任务里，避免 effect 同步触发状态更新（缓存命中时首帧即可用）。
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [active, load, revision]);

  // 回到前台 / 网络恢复时静默校验。
  useEffect(() => {
    if (!active || !revalidateOnFocus) return;

    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - updatedAtRef.current >= ttl) void load();
    };
    const onOnline = () => void load();

    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
    };
  }, [active, revalidateOnFocus, ttl, load]);

  return {
    data: cached?.data ?? null,
    updatedAt: cached?.updatedAt ?? 0,
    loading: active && !cached && !error,
    stale: !!cached && !!error,
    error,
    refresh: load,
  };
}
