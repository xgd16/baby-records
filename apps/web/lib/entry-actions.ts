"use client";

import { api } from "@/lib/api";
import { confirmDialog } from "@/lib/dialog";
import { kindLabels } from "@/lib/format";
import type { Entry } from "@/lib/types";

type ToastAction = { label: string; run: () => void | Promise<void> };

/** 删除记录（先移入回收站），并在提示条里提供撤销入口。 */
export async function deleteEntryWithUndo(
  entry: Entry,
  {
    onChanged,
    onToast,
  }: {
    onChanged?: () => void | Promise<void>;
    onToast?: (message: string, action?: ToastAction) => void;
  },
) {
  const ok = await confirmDialog({
    title: `删除这条${kindLabels[entry.kind]}记录？`,
    content: "删除后会先移到回收站，之后还能恢复。",
    confirmText: "删除",
    danger: true,
  });
  if (!ok) return;
  try {
    await api.deleteEntry(entry.id);
    await onChanged?.();
    onToast?.(`${kindLabels[entry.kind]}记录已移到回收站`, {
      label: "撤销",
      run: async () => {
        try {
          await api.restoreEntry(entry.id);
          await onChanged?.();
        } catch (err) {
          onToast?.(err instanceof Error ? err.message : "恢复失败");
        }
      },
    });
  } catch (err) {
    onToast?.(err instanceof Error ? err.message : "删除失败");
  }
}
