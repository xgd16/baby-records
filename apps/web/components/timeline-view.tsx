"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { api } from "@/lib/api";
import { deleteEntryWithUndo } from "@/lib/entry-actions";
import { dateLabel } from "@/lib/format";
import { springSnappy, springSoft } from "@/lib/motion";
import type { Entry, EntryKind } from "@/lib/types";
import { useCached } from "@/lib/use-cached";
import { EntryRow } from "./entry-row";
import { CloseIcon, SearchIcon, SproutIcon } from "./icons";
import { EmptyState, Spinner } from "./ui";

/** 记录类型的筛选标签。 */
const filters: { value: EntryKind | "all"; label: string }[] = [
  { value: "all", label: "全部" },
  { value: "feeding", label: "喂养" },
  { value: "diaper", label: "尿布" },
  { value: "sleep", label: "睡眠" },
  { value: "tummy_time", label: "趴趴" },
  { value: "bath", label: "洗澡" },
  { value: "pumping", label: "泵奶" },
  { value: "medication", label: "用药" },
  { value: "note", label: "备注" },
  { value: "measurement", label: "测量" },
];

/** 时间线页：按日期分组展示记录，支持搜索、类型筛选和删除撤销。 */
export function TimelineView({
  childId,
  refreshKey,
  canWrite = false,
  onEdit,
  onChanged,
  onToast,
}: {
  childId: string;
  refreshKey: number;
  canWrite?: boolean;
  onEdit?: (entry: Entry) => void;
  onChanged?: () => void;
  onToast?: (
    message: string,
    action?: { label: string; run: () => void | Promise<void> },
  ) => void;
}) {
  const [filter, setFilter] = useState<EntryKind | "all">("all");
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  // 搜索词 250ms 防抖，避免每敲一个字就发一次请求。
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [query]);
  const searching = debounced.length > 0;
  const { data, loading, error, refresh } = useCached(
    searching ? `entries:search:${childId}:${debounced}` : `entries:${childId}`,
    () =>
      api.entries({
        childId,
        limit: 200,
        q: searching ? debounced : undefined,
      }),
    { revision: refreshKey, ttl: searching ? 120_000 : 60_000 },
  );
  const entries = useMemo<Entry[]>(() => data?.items ?? [], [data]);

  // 按选中的类型过滤记录。
  const filtered = useMemo(
    () => (filter === "all" ? entries : entries.filter((e) => e.kind === filter)),
    [entries, filter],
  );

  // 按本地日期分组，渲染每日手账分区。
  const groups = useMemo(() => {
    const map = new Map<string, Entry[]>();
    for (const entry of filtered) {
      const list = map.get(entry.local_date) ?? [];
      list.push(entry);
      map.set(entry.local_date, list);
    }
    return Array.from(map.entries());
  }, [filtered]);

  /** 删除记录（先移到回收站），并在提示条里提供撤销入口。 */
  async function remove(entry: Entry) {
    await deleteEntryWithUndo(entry, {
      onChanged: async () => {
        await refresh();
        onChanged?.();
      },
      onToast,
    });
  }

  return (
    <div className="space-y-4">
      <div className="relative">
        <SearchIcon
          size={16}
          className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"
        />
        <input
          type="text"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="搜备注、药名、奶量或日期"
          aria-label="搜索记录"
          enterKeyHint="search"
          className="w-full rounded-full border border-line bg-surface py-2.5 pl-10 pr-10 text-[13px] text-ink outline-none transition-colors placeholder:text-muted/70 focus:border-coral"
        />
        {query ? (
          <button
            type="button"
            onClick={() => setQuery("")}
            aria-label="清空搜索"
            className="tap absolute right-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-muted"
          >
            <CloseIcon size={16} />
          </button>
        ) : null}
      </div>

      <div className="hide-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 pb-1 md:mx-0 md:flex-wrap md:overflow-visible md:px-0">
        {filters.map((item) => {
          const active = filter === item.value;
          return (
            <motion.button
              key={item.value}
              type="button"
              onClick={() => setFilter(item.value)}
              whileTap={{ scale: 0.94 }}
              transition={springSnappy}
              className={`relative shrink-0 rounded-full border px-3.5 py-2 text-[12px] font-medium ${
                active
                  ? "border-transparent text-coral-strong"
                  : "border-line bg-surface text-muted"
              }`}
            >
              {/* 共用 layoutId，让高亮块在标签之间滑动 */}
              {active ? (
                <motion.span
                  layoutId="timeline-filter"
                  transition={springSnappy}
                  className="absolute inset-0 rounded-full border border-coral bg-coral-soft"
                />
              ) : null}
              <span className="relative">{item.label}</span>
            </motion.button>
          );
        })}
      </div>

      {loading ? <Spinner label="正在翻手账" /> : null}

      {searching && !loading && !error ? (
        <p className="text-[11px] text-muted">
          找到 {data?.total ?? 0} 条
          {data && data.total > entries.length
            ? `，显示最近 ${entries.length} 条`
            : ""}
        </p>
      ) : null}

      {error && !data ? (
        <div className="card p-4 text-[13px] text-coral">{error}</div>
      ) : null}

      {!loading && !error && groups.length === 0 ? (
        <EmptyState
          icon={<SproutIcon size={28} />}
          title={
            searching
              ? "没有找到相关记录"
              : filter === "all"
                ? "还没有记录"
                : "这个分类还没有记录"
          }
          description={
            searching
              ? "换一个关键词试试，也可以输入日期，比如 2026-11-23。"
              : "回到今日，点一个记录块，几秒钟就好。"
          }
        />
      ) : null}

      <motion.div layout className="space-y-5 lg:grid lg:grid-cols-2 lg:items-start lg:gap-5 lg:space-y-0">
        {groups.map(([date, items]) => (
          <motion.section
            layout
            key={date}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={springSoft}
          >
            <div className="mb-2 flex items-center justify-between">
              <h3 className="display text-[15px] font-semibold text-ink">
                {dateLabel(date)}
              </h3>
              <span className="text-[11px] text-muted">{items.length} 条</span>
            </div>
            <motion.div layout className="card divide-y divide-line px-4">
              <AnimatePresence initial={false}>
                {items.map((entry) => (
                  <EntryRow
                    key={entry.id}
                    entry={entry}
                    onEdit={canWrite ? onEdit : undefined}
                    onDelete={canWrite ? (item) => void remove(item) : undefined}
                  />
                ))}
              </AnimatePresence>
            </motion.div>
          </motion.section>
        ))}
      </motion.div>
    </div>
  );
}
