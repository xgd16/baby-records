/**
 * 客户端数据缓存：内存 + localStorage，配合 `useCached` 做 stale-while-revalidate。
 *
 * 规则：
 * - 只缓存读接口，写接口永远直接打服务端；
 * - 每条缓存带 `updatedAt`，UI 可以据此提示"显示的是 X 前的数据"；
 * - 登出 / 401 时整库清空，避免同一台设备换账号后串数据；
 * - localStorage 满了先淘汰最旧的条目，写失败也绝不抛错。
 */

const PREFIX = "baby-cache:v1:";
/** 单条缓存上限，避免 365 天报表把 5MB 配额吃光。 */
const MAX_ENTRY_CHARS = 400_000;
/** 所有缓存加起来的上限，给 token、主题、离线队列留出空间。 */
const MAX_TOTAL_CHARS = 2_000_000;

/** 一条缓存的数据与写入时间。 */
export interface CachedValue<T> {
  data: T;
  /** 写入时间，毫秒时间戳。 */
  updatedAt: number;
}

const memory = new Map<string, CachedValue<unknown>>();
const listeners = new Map<string, Set<() => void>>();

/** 服务端渲染或 localStorage 被禁用时返回 null，缓存退化为纯内存。 */
function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function notify(key: string) {
  const set = listeners.get(key);
  if (!set) return;
  for (const listener of set) listener();
}

// 另一个标签页改了缓存时，本页丢掉内存副本并重新订阅。
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (!event.key || !event.key.startsWith(PREFIX)) return;
    const key = event.key.slice(PREFIX.length);
    memory.delete(key);
    notify(key);
  });
}

/** 同步读取缓存；命中内存直接返回，不会触发 IO 之外的副作用。 */
export function readCache<T>(key: string): CachedValue<T> | null {
  const hit = memory.get(key);
  if (hit) return hit as CachedValue<T>;

  const store = storage();
  if (!store) return null;
  const raw = store.getItem(PREFIX + key);
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as CachedValue<T>;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      typeof parsed.updatedAt !== "number" ||
      !("data" in parsed)
    ) {
      throw new Error("bad cache shape");
    }
    memory.set(key, parsed);
    return parsed;
  } catch {
    store.removeItem(PREFIX + key);
    return null;
  }
}

/** 统计本模块写入缓存的总字符数，不把其他业务键算进来。 */
function totalChars(store: Storage): number {
  let total = 0;
  for (let i = 0; i < store.length; i += 1) {
    const name = store.key(i);
    if (!name || !name.startsWith(PREFIX)) continue;
    total += store.getItem(name)?.length ?? 0;
  }
  return total;
}

/** 按写入时间淘汰最旧的条目，直到腾出 `needed` 个字符。 */
function prune(store: Storage, needed: number) {
  const items: { name: string; at: number; size: number }[] = [];
  for (let i = 0; i < store.length; i += 1) {
    const name = store.key(i);
    if (!name || !name.startsWith(PREFIX)) continue;
    const raw = store.getItem(name) ?? "";
    let at = 0;
    try {
      at = Number(JSON.parse(raw)?.updatedAt) || 0;
    } catch {
      at = 0;
    }
    items.push({ name, at, size: raw.length });
  }
  items.sort((a, b) => a.at - b.at);

  let total = items.reduce((sum, item) => sum + item.size, 0);
  for (const item of items) {
    if (total + needed <= MAX_TOTAL_CHARS) break;
    total -= item.size;
    store.removeItem(item.name);
  }
}

/** 写入缓存并通知订阅者；超限时自动淘汰旧数据。 */
export function writeCache<T>(key: string, data: T): CachedValue<T> {
  const entry: CachedValue<T> = { data, updatedAt: Date.now() };
  memory.set(key, entry);
  notify(key);

  const store = storage();
  if (!store) return entry;

  let payload: string;
  try {
    payload = JSON.stringify(entry);
  } catch {
    return entry;
  }
  if (payload.length > MAX_ENTRY_CHARS) return entry;

  try {
    if (totalChars(store) + payload.length > MAX_TOTAL_CHARS) {
      prune(store, payload.length);
    }
    store.setItem(PREFIX + key, payload);
  } catch {
    try {
      prune(store, payload.length);
      store.setItem(PREFIX + key, payload);
    } catch {
      // 配额仍不够就只留内存，页面照常工作。
    }
  }
  return entry;
}

/** 删除某条缓存的内存与 localStorage 副本，并通知订阅者。 */
export function removeCache(key: string) {
  memory.delete(key);
  storage()?.removeItem(PREFIX + key);
  notify(key);
}

/** 订阅某条缓存的写入，用于多个组件共享同一份数据。 */
export function subscribeCache(key: string, listener: () => void): () => void {
  let set = listeners.get(key);
  if (!set) {
    set = new Set();
    listeners.set(key, set);
  }
  set.add(listener);
  return () => {
    const current = listeners.get(key);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) listeners.delete(key);
  };
}

/** 通知 Service Worker 丢掉 API 运行时缓存（SW 未注册时是空操作）。 */
function clearServiceWorkerCache() {
  if (typeof navigator === "undefined" || !navigator.serviceWorker) return;
  navigator.serviceWorker.controller?.postMessage({ type: "CLEAR_API_CACHE" });
}

/** 清空全部客户端数据缓存：登出、401、切换账号时调用。 */
export function clearClientCache() {
  memory.clear();
  const store = storage();
  if (store) {
    const keys: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const name = store.key(i);
      if (name && name.startsWith(PREFIX)) keys.push(name);
    }
    for (const name of keys) store.removeItem(name);
  }
  for (const key of listeners.keys()) notify(key);
  clearServiceWorkerCache();
}
