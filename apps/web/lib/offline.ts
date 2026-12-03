import { ApiError, api } from "./api";
import type { CreateEntryInput } from "./types";

const QUEUE_KEY = "baby-offline-queue";
const QUEUE_EVENT = "baby:queue";

/** 离线队列里的一条待补交记录。 */
export interface QueuedEntry {
  id: string;
  payload: CreateEntryInput;
  createdAt: string;
}

/** 浏览器是否在线；服务端渲染或无法判断时按在线处理。 */
export function isOnline(): boolean {
  if (typeof navigator === "undefined") return true;
  return navigator.onLine !== false;
}

/** 从 localStorage 读取队列，过滤掉结构损坏的条目。 */
function readQueue(): QueuedEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is QueuedEntry =>
        !!item &&
        typeof item.id === "string" &&
        typeof item.createdAt === "string" &&
        !!item.payload &&
        typeof item.payload === "object",
    );
  } catch {
    return [];
  }
}

/** 写回队列并派发变更事件，让组件和其他标签页同步。 */
function writeQueue(items: QueuedEntry[]) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(QUEUE_KEY, JSON.stringify(items));
  window.dispatchEvent(new Event(QUEUE_EVENT));
}

/** 读取当前离线队列。 */
export function queueEntries(): QueuedEntry[] {
  return readQueue();
}

/** 返回离线队列里的记录条数。 */
export function queueSize(): number {
  return readQueue().length;
}

/** 把一条记录加入离线队列，优先用 crypto.randomUUID 生成 id。 */
export function enqueueEntry(payload: CreateEntryInput): QueuedEntry {
  const item: QueuedEntry = {
    id:
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    payload,
    createdAt: new Date().toISOString(),
  };
  writeQueue([...readQueue(), item]);
  return item;
}

/** 按 id 从离线队列中移除一条记录。 */
export function removeQueued(id: string) {
  writeQueue(readQueue().filter((item) => item.id !== id));
}

/** 订阅队列变更（同页事件与跨标签页 storage 事件），返回取消订阅函数。 */
export function subscribeQueue(listener: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener(QUEUE_EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(QUEUE_EVENT, listener);
    window.removeEventListener("storage", listener);
  };
}

/** 一次补交的结果：成功数、丢弃数、剩余数。 */
export interface SyncResult {
  synced: number;
  skipped: number;
  remaining: number;
}

/**
 * 按入队顺序补交记录。遇到网络/会话/服务端错误立即停下，避免丢失数据；
 * 4xx 校验错误直接丢弃（重试也不会成功），计入 skipped。
 */
export async function syncQueue(): Promise<SyncResult> {
  if (!isOnline()) {
    return { synced: 0, skipped: 0, remaining: queueSize() };
  }
  const items = readQueue();
  let synced = 0;
  let skipped = 0;

  for (const item of items) {
    try {
      await api.createEntry(item.payload);
      removeQueued(item.id);
      synced += 1;
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 0 || error.status === 401 || error.status >= 500) {
          break;
        }
        removeQueued(item.id);
        skipped += 1;
        continue;
      }
      break;
    }
  }

  return { synced, skipped, remaining: queueSize() };
}

/** 请求失败是否意味着“服务端不可达/离线”，而不是校验错误。 */
export function isOfflineFailure(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 0 || error.gateway);
}
