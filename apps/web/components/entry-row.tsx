"use client";

import { useState } from "react";
import { Dropdown } from "antd";
import { ActionSheet } from "antd-mobile";
import { motion } from "motion/react";
import {
  dateTimeLabel,
  entryMeta,
  timeRangeLabel,
} from "@/lib/format";
import type { Entry, EntryKind } from "@/lib/types";
import { useMediaQuery } from "@/lib/use-media";
import {
  BathIcon,
  BottleIcon,
  DiaperIcon,
  EditIcon,
  MoonIcon,
  MoreIcon,
  NoteIcon,
  ScaleIcon,
  SproutIcon,
  TrashIcon,
} from "./icons";

/** 各记录类型对应的图标、底色和文字颜色。 */
const styles: Record<
  EntryKind,
  { icon: typeof BottleIcon; bg: string; color: string }
> = {
  feeding: { icon: BottleIcon, bg: "bg-coral-soft", color: "text-coral" },
  diaper: { icon: DiaperIcon, bg: "bg-sky-soft", color: "text-sky" },
  sleep: { icon: MoonIcon, bg: "bg-butter-soft", color: "text-butter" },
  tummy_time: { icon: SproutIcon, bg: "bg-sage-soft", color: "text-sage" },
  bath: { icon: BathIcon, bg: "bg-sky-soft", color: "text-sky" },
  pumping: { icon: BottleIcon, bg: "bg-coral-soft", color: "text-coral" },
  medication: { icon: NoteIcon, bg: "bg-sage-soft", color: "text-sage" },
  note: { icon: NoteIcon, bg: "bg-butter-soft", color: "text-butter" },
  measurement: { icon: ScaleIcon, bg: "bg-sky-soft", color: "text-sky" },
};

/** 取记录的修改时间；创建和更新时间相差不足 1 秒时视为未修改。 */
function editedAt(entry: Entry): string {
  const created = Date.parse(entry.created_at);
  const updated = Date.parse(entry.updated_at);
  if (!Number.isFinite(created) || !Number.isFinite(updated)) return "";
  if (updated - created < 1000) return "";
  return dateTimeLabel(entry.updated_at);
}

/** 记录行支持的操作。 */
type EntryAction = "edit" | "delete";

/** 时间线中的单条记录：展示概要信息，并按平台提供修改/删除入口。 */
export function EntryRow({
  entry,
  onEdit,
  onDelete,
}: {
  entry: Entry;
  onEdit?: (entry: Entry) => void;
  onDelete?: (entry: Entry) => void;
}) {
  const meta = entryMeta(entry);
  const style = styles[entry.kind] ?? styles.note;
  const Icon = style.icon;
  const detail = entry.kind === "note" ? "" : meta.detail || entry.note;
  const edited = editedAt(entry);
  const mobile = useMediaQuery("(max-width: 767px)");
  const [menuOpen, setMenuOpen] = useState(false);

  // 根据传入的回调决定有哪些可用操作。
  const actions: { key: EntryAction; label: string; danger?: boolean }[] = [];
  if (onEdit) actions.push({ key: "edit", label: "修改" });
  if (onDelete) actions.push({ key: "delete", label: "删除", danger: true });

  /** 关闭菜单后执行对应操作。 */
  function run(action: EntryAction) {
    setMenuOpen(false);
    if (action === "edit") onEdit?.(entry);
    else onDelete?.(entry);
  }

  // 移动端用 ActionSheet，桌面端用 Dropdown 展示同一组操作。
  const menuButton =
    actions.length > 0 ? (
      mobile ? (
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label="记录操作"
          className="tap -mr-1 flex h-8 w-8 items-center justify-center rounded-full text-muted"
        >
          <MoreIcon size={19} />
        </button>
      ) : (
        <Dropdown
          trigger={["click"]}
          placement="bottomRight"
          menu={{
            items: [
              ...(onEdit
                ? [{ key: "edit", label: "修改", icon: <EditIcon size={16} /> }]
                : []),
              ...(onDelete
                ? [
                    {
                      key: "delete",
                      label: "删除",
                      danger: true,
                      icon: <TrashIcon size={16} />,
                    },
                  ]
                : []),
            ],
            onClick: ({ key }) => run(key as EntryAction),
          }}
        >
          <button
            type="button"
            aria-label="记录操作"
            className="tap -mr-1 flex h-8 w-8 items-center justify-center rounded-full text-muted transition-colors hover:bg-line/60 hover:text-ink"
          >
            <MoreIcon size={19} />
          </button>
        </Dropdown>
      )
    ) : null;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, height: 0, paddingTop: 0, paddingBottom: 0 }}
      transition={{ duration: 0.18, ease: "easeOut" }}
      className="flex items-center gap-3 py-3"
    >
      <div
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${style.bg} ${style.color}`}
      >
        <Icon size={20} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[14px] font-medium text-ink">{meta.title}</p>
        {detail ? (
          <p className="mt-0.5 truncate text-[12px] text-muted">{detail}</p>
        ) : null}
        {edited ? (
          <p className="mt-1 text-[10px] tabular-nums text-muted/80">
            修改于 {edited}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        <span className="text-[11px] tabular-nums text-muted">
          {timeRangeLabel(entry)}
        </span>
        {menuButton}
      </div>

      {mobile ? (
        <ActionSheet
          visible={menuOpen}
          actions={actions.map((action) => ({
            key: action.key,
            text: action.label,
            danger: action.danger,
            onClick: () => run(action.key),
          }))}
          cancelText="取消"
          onClose={() => setMenuOpen(false)}
          onMaskClick={() => setMenuOpen(false)}
        />
      ) : null}
    </motion.div>
  );
}
