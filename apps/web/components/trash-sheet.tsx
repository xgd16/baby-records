"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { confirmDialog } from "@/lib/dialog";
import {
  dateLabel,
  dateTimeLabel,
  entryMeta,
  kindLabels,
  timeRangeLabel,
} from "@/lib/format";
import type { TrashedEntry } from "@/lib/types";
import { useCached } from "@/lib/use-cached";
import { RestoreIcon, SproutIcon, TrashIcon } from "./icons";
import { EmptyState, Sheet, Spinner } from "./ui";

/** 回收站抽屉：列出已删除记录，支持恢复或彻底删除。 */
export function TrashSheet({
  open,
  childId,
  onClose,
  onChanged,
  onToast,
}: {
  open: boolean;
  childId: string;
  onClose: () => void;
  onChanged?: () => void;
  onToast?: (
    message: string,
    action?: { label: string; run: () => void | Promise<void> },
  ) => void;
}) {
  const {
    data,
    loading,
    error,
    refresh,
  } = useCached(
    // 抽屉关闭时不发请求。
    open ? `trash:${childId}` : null,
    () => api.trashEntries({ childId, limit: 200 }),
    { ttl: 30_000 },
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const items: TrashedEntry[] = data?.items ?? [];

  /** 恢复单条记录，成功后刷新列表并通知上层。 */
  async function restore(entry: TrashedEntry) {
    if (busyId) return;
    setBusyId(entry.id);
    try {
      await api.restoreEntry(entry.id);
      await refresh();
      onChanged?.();
      onToast?.(`${kindLabels[entry.kind]}记录已恢复`);
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : "恢复失败");
    } finally {
      setBusyId(null);
    }
  }

  /** 彻底删除单条记录，操作不可撤销。 */
  async function purge(entry: TrashedEntry) {
    if (busyId) return;
    const ok = await confirmDialog({
      title: "彻底删除这条记录？",
      content: "删除后无法恢复，也不会再出现在回收站。",
      confirmText: "彻底删除",
      danger: true,
    });
    if (!ok) return;
    setBusyId(entry.id);
    try {
      await api.purgeEntry(entry.id);
      await refresh();
      onToast?.(`${kindLabels[entry.kind]}记录已彻底删除`);
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : "删除失败");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="回收站"
      subtitle="删除的记录会先放在这里，可以恢复或彻底删除"
    >
      {loading && !data ? <Spinner label="正在打开回收站" /> : null}

      {error && !data ? (
        <div className="card p-4 text-[13px] text-coral">{error}</div>
      ) : null}

      {!loading && !error && items.length === 0 ? (
        <EmptyState
          icon={<SproutIcon size={28} />}
          title="回收站是空的"
          description="时间线里删除的记录，会先出现在这里。"
        />
      ) : null}

      <div className="space-y-3">
        {items.map((entry) => {
          const meta = entryMeta(entry);
          const busy = busyId === entry.id;
          return (
            <div
              key={entry.id}
              className="rounded-[22px] border border-line bg-surface px-4 py-3.5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-muted">
                    {kindLabels[entry.kind]} · {dateLabel(entry.local_date)}{" "}
                    {timeRangeLabel(entry)}
                  </p>
                  <p className="mt-1 truncate text-[14px] font-medium text-ink">
                    {meta.title}
                  </p>
                  {meta.detail ? (
                    <p className="mt-0.5 truncate text-[12px] text-muted">
                      {meta.detail}
                    </p>
                  ) : null}
                  <p className="mt-1 text-[10px] tabular-nums text-muted/80">
                    删除于 {dateTimeLabel(entry.deleted_at)}
                  </p>
                </div>
              </div>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void restore(entry)}
                  className="tap flex items-center gap-1.5 rounded-full bg-sage-soft px-3.5 py-2 text-[12px] font-medium text-sage-strong disabled:opacity-60"
                >
                  <RestoreIcon size={15} />
                  恢复
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void purge(entry)}
                  className="tap flex items-center gap-1.5 rounded-full bg-coral-soft px-3.5 py-2 text-[12px] font-medium text-coral-strong disabled:opacity-60"
                >
                  <TrashIcon size={15} />
                  彻底删除
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </Sheet>
  );
}
