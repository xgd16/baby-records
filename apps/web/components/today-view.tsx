"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { motion } from "motion/react";
import { api } from "@/lib/api";
import { alertDialog } from "@/lib/dialog";
import { deleteEntryWithUndo } from "@/lib/entry-actions";
import { enqueueEntry, isOfflineFailure, removeQueued } from "@/lib/offline";
import { useCached } from "@/lib/use-cached";
import { springSnappy, springSoft } from "@/lib/motion";
import {
  durationLabel,
  durationMinutes,
  entryMeta,
  formatAmount,
  kindLabels,
  relativeTime,
  timeLabel,
} from "@/lib/format";
import type {
  CreateEntryInput,
  Entry,
  EntryKind,
  FeedingPrediction,
  Summary,
  TimerItem,
} from "@/lib/types";
import {
  BathIcon,
  BottleIcon,
  ChevronRightIcon,
  ClockIcon,
  DiaperIcon,
  MoonIcon,
  RefreshIcon,
  SparklesIcon,
  SproutIcon,
} from "./icons";
import { EntryRow } from "./entry-row";
import { AnimatedNumber } from "./motion";
import { SleepEndSheet, SleepStartSheet } from "./sleep-sheet";
import { EmptyState, SectionTitle } from "./ui";
import { formatElapsed, TimerCard } from "./timer-card";

/** 把分钟数转成时长文案，非正数统一显示为 0 分。 */
function statDuration(minutes: number): string {
  if (!minutes || minutes <= 0) return "0 分";
  return durationLabel(minutes);
}

/** 每半分钟更新一次当前时间，让倒计时和「多久之前」保持实时。 */
function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** 下次喂养预估：按最近几次间隔推算，过期太久则隐藏以免误导。 */
function NextFeeding({ prediction }: { prediction: FeedingPrediction }) {
  const now = useNow();
  const next = new Date(prediction.next_at).getTime();
  if (Number.isNaN(next)) return null;

  const diff = next - now;
  const minutes = Math.max(1, Math.round(Math.abs(diff) / 60_000));
  const overdue = diff < 0;
  // 若最后一顿距现在已超过两个预期间隔，说明可能漏记了一顿。
  // 此时展示过期的预估时间只会造成干扰，直接隐藏卡片。
  if (overdue && minutes > prediction.expected_interval_minutes * 2) return null;
  const late = overdue && minutes > prediction.expected_interval_minutes;

  return (
    <div className="mt-3 rounded-2xl bg-surface/65 px-3 py-2.5">
      <div className="flex items-baseline gap-2">
        <span className="flex items-center gap-1 text-[11px] font-medium text-coral-strong">
          <ClockIcon size={12} />
          预计下次
        </span>
        <span className="display text-[18px] font-semibold leading-none tabular-nums text-ink">
          {timeLabel(prediction.next_at)}
        </span>
        <span
          className={`ml-auto text-[11px] ${
            overdue ? "text-coral-strong" : "text-muted"
          }`}
        >
          {overdue ? `已过 ${durationLabel(minutes)}` : `${durationLabel(minutes)}后`}
        </span>
      </div>
      <p className="mt-1.5 text-[10px] leading-4 text-muted">
        参考最近 {prediction.sample_size} 次间隔，大约每{" "}
        {durationLabel(prediction.expected_interval_minutes)}一次 · 常见{" "}
        {timeLabel(prediction.earliest_at)}–{timeLabel(prediction.latest_at)}
        {prediction.confidence === "low" ? " · 记录还不多，仅供参考" : ""}
        {late ? " · 可能已经饿了" : ""}
      </p>
    </div>
  );
}

/** 上次喂养卡片：展示时间、方式与侧边提示，并提供「按上次再记一笔」。 */
function LastFeeding({
  entry,
  prediction,
  onRepeat,
  repeating = false,
}: {
  entry?: Entry | null;
  prediction?: FeedingPrediction | null;
  onRepeat?: () => void;
  repeating?: boolean;
}) {
  if (!entry) {
    return (
      <div className="card flex items-center gap-4 p-4">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-coral-soft text-coral">
          <BottleIcon size={24} />
        </div>
        <div>
          <p className="text-[12px] text-muted">上次喂养</p>
          <p className="mt-1 text-[16px] font-medium text-ink">还没有记录</p>
          <p className="mt-0.5 text-[12px] text-muted">点上面的喂养，记第一顿；记几次后会自动估算下次</p>
        </div>
      </div>
    );
  }

  const meta = entryMeta(entry);
  const method = String(entry.data?.method ?? "");
  const sideHint =
    method === "left breast"
      ? "上次是左侧"
      : method === "right breast"
        ? "上次是右侧"
        : "";

  return (
    <div className="card relative overflow-hidden bg-coral-soft p-4">
      <div className="absolute -right-5 -top-6 h-24 w-24 rounded-full bg-coral/10" />
      <div className="relative flex items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-1.5 text-[12px] font-medium text-coral-strong">
            <BottleIcon size={14} />
            上次喂养
          </p>
          <p className="display mt-2 text-[26px] font-semibold leading-none text-ink">
            {relativeTime(entry.started_at)}
          </p>
          <p className="mt-2 text-[13px] text-ink/70">{meta.title}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {sideHint ? (
              <span className="inline-flex rounded-full bg-surface/70 px-2.5 py-1 text-[11px] font-medium text-coral">
                {sideHint}
              </span>
            ) : null}
            {onRepeat ? (
              <button
                type="button"
                onClick={onRepeat}
                disabled={repeating}
                className="tap inline-flex items-center gap-1 rounded-full bg-surface/80 px-3 py-1 text-[11px] font-medium text-coral-strong disabled:opacity-50"
              >
                <RefreshIcon size={12} />
                {repeating ? "记录中…" : "按上次再记一笔"}
              </button>
            ) : null}
          </div>
        </div>
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-surface/70 text-coral">
          <BottleIcon size={24} />
        </div>
      </div>
      {prediction ? <NextFeeding prediction={prediction} /> : null}
    </div>
  );
}

/** 小型摘要卡：展示某一类记录的上次时间与标题。 */
function MiniLast({
  label,
  entry,
  icon: Icon,
  tone,
}: {
  label: string;
  entry?: Entry | null;
  icon: typeof BottleIcon;
  tone: string;
}) {
  return (
    <div className="card-flat p-3.5">
      <div className="flex items-center gap-2">
        <span className={`flex h-8 w-8 items-center justify-center rounded-xl ${tone}`}>
          <Icon size={16} />
        </span>
        <span className="text-[12px] text-muted">{label}</span>
      </div>
      <p className="mt-2.5 text-[15px] font-medium text-ink">
        {entry ? relativeTime(entry.started_at) : "还没有记录"}
      </p>
      {entry ? (
        <p className="mt-0.5 truncate text-[12px] text-muted">
          {entryMeta(entry).title}
        </p>
      ) : null}
    </div>
  );
}

/** 今日统计卡片：数值与补充说明。 */
function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  icon: typeof BottleIcon;
  tone: string;
}) {
  return (
    <div className="card p-3.5">
      <div className="flex items-center justify-between">
        <span className="text-[12px] text-muted">{label}</span>
        <span className={`flex h-7 w-7 items-center justify-center rounded-xl ${tone}`}>
          <Icon size={15} />
        </span>
      </div>
      <p className="display mt-2 text-[22px] font-semibold leading-none text-ink">
        {value}
      </p>
      {hint ? <p className="mt-1 text-[11px] text-muted">{hint}</p> : null}
    </div>
  );
}

/** 用「服务端秒数 + 本地时间差」算实时时长，切后台回来也不会少算。 */
function useTimerSeconds(item: TimerItem | undefined): number {
  const [baseline, setBaseline] = useState<{
    id: string;
    seconds: number;
    at: number;
  } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const id = item?.timer.id ?? "";
  const serverSeconds = item?.elapsed_seconds ?? 0;
  const running = item?.timer.status === "running";

  useEffect(() => {
    if (!id) return;
    // oxlint-disable-next-line react/set-state-in-effect -- 服务端 elapsed 变化时同步本地计时基线
    setBaseline({ id, seconds: serverSeconds, at: Date.now() });
    // oxlint-disable-next-line react/set-state-in-effect -- 同步本地时钟
    setNow(Date.now());
  }, [id, serverSeconds]);

  useEffect(() => {
    if (!running) return;
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [running]);

  if (!item) return 0;
  if (!running) return serverSeconds;
  if (!baseline || baseline.id !== id) return serverSeconds;
  return baseline.seconds + Math.max(0, Math.floor((now - baseline.at) / 1000));
}

/** 长按 500ms 触发 onLongPress；短按仍走原生 click，键盘也照常可用。 */
function useLongPress(onLongPress?: () => void, delay = 500) {
  const timer = useRef<number | null>(null);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);

  const cancel = useCallback(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    origin.current = null;
  }, []);

  return {
    handlers: {
      onPointerDown(event: ReactPointerEvent) {
        if (event.pointerType === "mouse" && event.button !== 0) return;
        fired.current = false;
        origin.current = { x: event.clientX, y: event.clientY };
        timer.current = window.setTimeout(() => {
          timer.current = null;
          fired.current = true;
          navigator.vibrate?.(8);
          onLongPress?.();
        }, delay);
      },
      onPointerMove(event: ReactPointerEvent) {
        if (!origin.current) return;
        const moved = Math.hypot(
          event.clientX - origin.current.x,
          event.clientY - origin.current.y,
        );
        if (moved > 10) cancel();
      },
      onPointerUp: cancel,
      onPointerCancel: () => {
        fired.current = false;
        cancel();
      },
      onPointerLeave: cancel,
      onContextMenu(event: ReactMouseEvent) {
        event.preventDefault();
      },
    },
    consumeClick() {
      // fired 仅在长按时置位，这里读取后清空，避免同一次长按再触发 click。
      const wasLongPress = fired.current;
      fired.current = false;
      return wasLongPress;
    },
  };
}

/** 快捷记录块：短按打开表单，长按直接按上次内容记一笔。 */
function QuickTile({
  label,
  note,
  icon: Icon,
  tone,
  onClick,
  onLongPress,
  busy = false,
  active = false,
  activeLabel,
  longPressHint,
}: {
  label: string;
  note: string;
  icon: typeof BottleIcon;
  tone: string;
  onClick: () => void;
  onLongPress?: () => void;
  busy?: boolean;
  active?: boolean;
  activeLabel?: string;
  longPressHint?: string;
}) {
  const press = useLongPress(onLongPress);
  return (
    <motion.button
      type="button"
      {...press.handlers}
      onClick={(event) => {
        if (press.consumeClick()) {
          event.preventDefault();
          return;
        }
        onClick();
      }}
      disabled={busy}
      whileTap={{ scale: 0.92 }}
      whileHover={{ y: -2 }}
      transition={springSnappy}
      title={onLongPress ? (longPressHint ?? "长按直接记一笔") : undefined}
      aria-description={onLongPress ? (longPressHint ?? "长按可直接记录") : undefined}
      style={{ touchAction: "manipulation" }}
      className={`relative flex select-none flex-col items-center justify-center gap-1.5 rounded-[22px] border px-2 py-3.5 [-webkit-touch-callout:none] ${
        active ? "border-butter shadow-[0_8px_20px_rgba(226,178,80,0.18)]" : "border-line"
      } ${tone} disabled:opacity-60`}
    >
      {active ? (
        <span
          aria-hidden
          className="absolute right-2 top-2 h-1.5 w-1.5 animate-pulse rounded-full bg-butter"
        />
      ) : null}
      <Icon size={22} />
      <span className="text-[13px] font-semibold">{active ? (activeLabel ?? label) : label}</span>
      <span className={`text-[10px] ${active ? "tabular-nums" : ""}`}>{note}</span>
    </motion.button>
  );
}

/** 睡眠专用快捷块：计时中显示实时时长，长按可选择开始或结束时间。 */
function SleepQuickTile({
  timer,
  busy,
  onClick,
  onLongPress,
}: {
  timer?: TimerItem;
  busy: boolean;
  onClick: () => void;
  onLongPress: () => void;
}) {
  const seconds = useTimerSeconds(timer);
  return (
    <QuickTile
      label="睡眠"
      note={timer ? formatElapsed(seconds) : "小睡 / 夜"}
      icon={MoonIcon}
      tone="bg-butter-soft text-butter-strong"
      active={!!timer}
      activeLabel="睡眠中"
      onClick={onClick}
      onLongPress={onLongPress}
      longPressHint={timer ? "长按选择结束时间" : "长按选择开始时间"}
      busy={busy}
    />
  );
}

/** 「开始计时」胶囊按钮。 */
function TimerChip({
  label,
  icon: Icon,
  tone,
  busy,
  onClick,
}: {
  label: string;
  icon: typeof BottleIcon;
  tone: string;
  busy: boolean;
  onClick: () => void;
}) {
  return (
    <motion.button
      type="button"
      onClick={onClick}
      disabled={busy}
      whileTap={{ scale: 0.94 }}
      transition={springSnappy}
      className="tap flex items-center gap-1.5 rounded-full border border-line bg-surface/70 py-1.5 pl-1.5 pr-3 text-[12px] font-medium text-ink/75 disabled:opacity-50"
    >
      <span className={`flex h-6 w-6 items-center justify-center rounded-full ${tone}`}>
        <Icon size={13} />
      </span>
      {label}
    </motion.button>
  );
}

/** 今日视图：快捷记录、计时入口、今日统计与最近记录。 */
export function TodayView({
  summary,
  onQuick,
  onOpenAI,
  onOpenTimeline,
  onEdit,
  onRefresh,
  onToast,
  readOnly = false,
  online = true,
  installSlot,
}: {
  summary: Summary;
  onQuick: (kind: EntryKind) => void;
  onOpenAI: () => void;
  onOpenTimeline: () => void;
  onEdit?: (entry: Entry) => void;
  onRefresh?: () => void;
  onToast?: (
    message: string,
    action?: { label: string; run: () => void | Promise<void> },
  ) => void;
  readOnly?: boolean;
  online?: boolean;
  /** 安装到桌面提示，只在移动端和平板展示。 */
  installSlot?: ReactNode;
}) {
  const { today, last, recent } = summary;
  const [starting, setStarting] = useState<EntryKind | null>(null);
  const [quickSaving, setQuickSaving] = useState<EntryKind | null>(null);
  // 计时状态使用 15 秒短缓存，开始/结束等操作后立即刷新。
  const { data: timerData, refresh: refreshTimers } = useCached(
    `timers:${summary.child.id}`,
    () => api.timers(summary.child.id),
    { ttl: 15_000 },
  );
  const timers: TimerItem[] = timerData?.items ?? [];
  const loadTimers = useCallback(async () => {
    await refreshTimers();
  }, [refreshTimers]);

  // 只取未结束的睡眠计时，其余计时单独展示。
  const sleepTimer = timers.find(
    (item) => item.timer.kind === "sleep" && item.timer.status !== "stopped",
  );
  const otherTimers = timers.filter((item) => item.timer.kind !== "sleep");
  const [sleepBusy, setSleepBusy] = useState(false);
  const [sleepStartOpen, setSleepStartOpen] = useState(false);
  const [sleepEndOpen, setSleepEndOpen] = useState(false);
  const [sleepEndTarget, setSleepEndTarget] = useState<{
    timer?: TimerItem;
    entry?: Entry;
  } | null>(null);

  /** 开始非睡眠计时（喂养 / 趴趴 / 泵奶）。 */
  async function startTimer(kind: EntryKind) {
    if (starting) return;
    setStarting(kind);
    try {
      await api.createTimer({ child_id: summary.child.id, kind });
      await loadTimers();
    } catch (e) {
      void alertDialog((e as Error).message);
    } finally {
      setStarting(null);
    }
  }

  /** 开始睡眠计时，可指定过去的开始时间；提示中带撤销入口。 */
  async function startSleep(startedAt?: Date) {
    if (sleepBusy) throw new Error("正在处理，请稍候");
    setSleepBusy(true);
    try {
      const res = await api.createTimer({
        child_id: summary.child.id,
        kind: "sleep",
        started_at: startedAt?.toISOString(),
      });
      await loadTimers();
      onToast?.(
        startedAt
          ? `已开始睡眠 · ${timeLabel(res.timer.started_at)}`
          : "睡眠已开始",
        {
          label: "撤销",
          run: async () => {
            try {
              await api.discardTimer(res.timer.id);
              await loadTimers();
              onToast?.("已撤销");
            } catch (e) {
              onToast?.(e instanceof Error ? e.message : "撤销失败");
            }
          },
        },
      );
    } finally {
      setSleepBusy(false);
    }
  }

  /** 立即开始睡眠：只读或离线时拒绝，并说明离线限制。 */
  async function startSleepNow() {
    if (readOnly || sleepBusy) return;
    if (!online) {
      onToast?.("离线时不能开始计时，先手动记一笔吧");
      return;
    }
    try {
      await startSleep();
    } catch (e) {
      void alertDialog(e instanceof Error ? e.message : "开始计时失败");
    }
  }

  /** 结束睡眠计时，可传入自定义结束时间，返回生成的记录。 */
  async function stopSleep(timer: TimerItem, endedAt?: Date) {
    const res = await api.stopTimer(
      timer.timer.id,
      endedAt ? { ended_at: endedAt.toISOString() } : undefined,
    );
    await loadTimers();
    onRefresh?.();
    return res.entry;
  }

  /** 睡眠记下后提示时长，并提供「改结束时间」入口。 */
  function showSleepStopped(entry: Entry) {
    const minutes = Math.max(1, durationMinutes(entry));
    onToast?.(`睡眠已记下 · ${durationLabel(minutes)}`, {
      label: "改结束时间",
      run: () => {
        setSleepEndTarget({ entry });
        setSleepEndOpen(true);
      },
    });
  }

  /** 立即结束当前睡眠计时。 */
  async function stopSleepNow() {
    if (!sleepTimer || sleepBusy) return;
    setSleepBusy(true);
    try {
      const entry = await stopSleep(sleepTimer);
      showSleepStopped(entry);
    } catch (e) {
      void alertDialog(e instanceof Error ? e.message : "结束计时失败");
    } finally {
      setSleepBusy(false);
    }
  }

  /** 提交睡眠结束时间：计时中则结束计时，已生成记录则修改其结束时间。 */
  async function submitSleepEnd(endedAt: Date) {
    const target = sleepEndTarget;
    if (!target) return;
    if (target.timer) {
      setSleepBusy(true);
      try {
        const entry = await stopSleep(target.timer, endedAt);
        showSleepStopped(entry);
      } finally {
        setSleepBusy(false);
      }
      return;
    }
    if (target.entry) {
      await api.updateEntry(target.entry.id, {
        ended_at: endedAt.toISOString(),
      });
      onRefresh?.();
      onToast?.("结束时间已更新");
    }
  }

  /** 睡眠块短按：计时中则结束，否则立即开始。 */
  function handleSleepClick() {
    if (readOnly) return;
    if (sleepTimer) {
      void stopSleepNow();
      return;
    }
    void startSleepNow();
  }

  /** 睡眠块长按：计时中选结束时间，未计时则选开始时间。 */
  function handleSleepLongPress() {
    if (readOnly || sleepBusy) return;
    if (!online) {
      onToast?.("离线时不能开始计时，先手动记一笔吧");
      return;
    }
    if (sleepTimer) {
      setSleepEndTarget({ timer: sleepTimer });
      setSleepEndOpen(true);
      return;
    }
    setSleepStartOpen(true);
  }

  const sleepEndStartedAt =
    sleepEndTarget?.timer?.timer.started_at ??
    sleepEndTarget?.entry?.started_at ??
    null;
  const sleepEndDefault = sleepEndTarget?.entry?.ended_at ?? null;

  /** 长按快速记录的 payload：喂养沿用上次时长与奶量，尿布沿用上次标记，其他默认 15 分钟。 */
  function quickPayload(kind: EntryKind): CreateEntryInput | null {
    const now = new Date();
    const previous = last[kind] ?? null;

    if (kind === "feeding") {
      if (!previous) return null;
      let started = now;
      let ended: Date | null = null;
      if (previous.ended_at) {
        const duration = Math.max(
          0,
          new Date(previous.ended_at).getTime() -
            new Date(previous.started_at).getTime(),
        );
        started = new Date(now.getTime() - duration);
        ended = now;
      }
      return {
        child_id: summary.child.id,
        kind,
        started_at: started.toISOString(),
        ended_at: ended ? ended.toISOString() : null,
        amount: previous.amount,
        unit: previous.unit || "ml",
        data: { ...previous.data },
      };
    }

    if (kind === "diaper") {
      return {
        child_id: summary.child.id,
        kind,
        started_at: now.toISOString(),
        ended_at: null,
        data: previous ? { ...previous.data } : { wet: true, solid: false },
      };
    }

    const durationMs = 15 * 60_000;
    return {
      child_id: summary.child.id,
      kind,
      started_at: new Date(now.getTime() - durationMs).toISOString(),
      ended_at: now.toISOString(),
      data: {},
    };
  }

  /** 根据拼好的 payload 生成快捷记录的提示文案。 */
  function quickMessage(kind: EntryKind, payload: CreateEntryInput): string {
    if (kind === "feeding") {
      const formula =
        typeof payload.data?.formula_amount === "number"
          ? payload.data.formula_amount
          : null;
      if (formula !== null && formula > 0) {
        return `已按上次记下：亲喂 + 奶粉 ${formatAmount(formula)}ml`;
      }
      const breastMilk =
        typeof payload.data?.breast_milk_amount === "number"
          ? payload.data.breast_milk_amount
          : null;
      if (breastMilk !== null && breastMilk > 0) {
        return `已按上次记下：亲喂 + 母乳 ${formatAmount(breastMilk)}ml`;
      }
      const amount =
        payload.amount != null
          ? `${formatAmount(payload.amount)} ${payload.unit || ""}`.trim()
          : "";
      return amount ? `已按上次记下：喂养 ${amount}` : "已按上次记下：喂养";
    }
    if (kind === "diaper") {
      const data = payload.data ?? {};
      const wet = data.wet === true;
      const solid = data.solid === true;
      return `已记下：尿布（${
        wet && solid ? "湿+便" : wet ? "湿" : solid ? "便" : "未标记"
      }）`;
    }
    return `已记下：${kindLabels[kind]} 15 分钟`;
  }

  /** 长按保存：在线直接创建，离线或网络失败时转入队列，均支持撤销。 */
  async function saveQuick(kind: EntryKind) {
    if (readOnly || quickSaving) return;
    const payload = quickPayload(kind);
    if (!payload) {
      // 没有上次喂养可参考时，回到表单自己填。
      onQuick(kind);
      return;
    }
    setQuickSaving(kind);
    const message = quickMessage(kind, payload);
    const undoQueued = (id: string) => {
      removeQueued(id);
      onToast?.("已撤销");
    };

    try {
      if (!online) {
        const item = enqueueEntry(payload);
        onToast?.("已离线保存，联网后自动同步", {
          label: "撤销",
          run: () => undoQueued(item.id),
        });
        return;
      }
      try {
        const result = await api.createEntry(payload);
        onRefresh?.();
        onToast?.(message, {
          label: "撤销",
          run: async () => {
            try {
              await api.deleteEntry(result.entry.id);
              onRefresh?.();
              onToast?.("已撤销");
            } catch {
              onToast?.("撤销失败，请重试");
            }
          },
        });
      } catch (error) {
        if (isOfflineFailure(error)) {
          const item = enqueueEntry(payload);
          onToast?.("网络不可用，已离线保存", {
            label: "撤销",
            run: () => undoQueued(item.id),
          });
          return;
        }
        onToast?.(error instanceof Error ? error.message : "保存失败");
      }
    } finally {
      setQuickSaving(null);
    }
  }

  return (
    <div className="stagger space-y-5 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0">
      <div className="space-y-5">
        {readOnly ? (
          <div className="card flex items-center gap-3 p-3.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-sky-soft text-sky">
              <SproutIcon size={20} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-medium text-ink">
                只读成员
              </span>
              <span className="mt-0.5 block text-[11px] text-muted">
                可以查看宝宝的全部记录，记录和修改请让照护者来。
              </span>
            </span>
          </div>
        ) : null}

        {!readOnly && otherTimers.length > 0 ? (
          <div className="space-y-3">
            <SectionTitle>计时中</SectionTitle>
            {otherTimers.map((item) => (
              <TimerCard
                key={item.timer.id}
                item={item}
                onUpdated={loadTimers}
                onCompleted={() => {
                  void loadTimers();
                  onRefresh?.();
                }}
              />
            ))}
          </div>
        ) : null}

        {!readOnly ? (
          <>
            <div className="grid grid-cols-4 gap-2">
              <QuickTile
                label="喂养"
                note="奶 / 辅食"
                icon={BottleIcon}
                tone="bg-coral-soft text-coral-strong"
                onClick={() => onQuick("feeding")}
                onLongPress={() => void saveQuick("feeding")}
                busy={quickSaving === "feeding"}
              />
              <QuickTile
                label="尿布"
                note="湿 / 便"
                icon={DiaperIcon}
                tone="bg-sky-soft text-sky-strong"
                onClick={() => onQuick("diaper")}
                onLongPress={() => void saveQuick("diaper")}
                busy={quickSaving === "diaper"}
              />
              <SleepQuickTile
                timer={sleepTimer}
                busy={sleepBusy}
                onClick={handleSleepClick}
                onLongPress={handleSleepLongPress}
              />
              <QuickTile
                label="趴趴"
                note="抬头 / 玩"
                icon={SproutIcon}
                tone="bg-sage-soft text-sage-strong"
                onClick={() => onQuick("tummy_time")}
                onLongPress={() => void saveQuick("tummy_time")}
                busy={quickSaving === "tummy_time"}
              />
            </div>
            <p className="mt-1.5 text-center text-[10px] text-muted/70">
              睡眠点一下开始、再点结束 · 长按睡眠可选时间 · 长按其他块直接记一笔
            </p>
          </>
        ) : null}

        <motion.div
          key={last.feeding?.id ?? "empty"}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={springSoft}
        >
          <LastFeeding
            entry={last.feeding}
            prediction={summary.feeding_prediction}
            onRepeat={
              readOnly ? undefined : () => void saveQuick("feeding")
            }
            repeating={quickSaving === "feeding"}
          />
        </motion.div>

        {!readOnly ? (
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[12px] text-muted">
            <button
              type="button"
              onClick={() => onQuick("bath")}
              className="tap -my-1.5 flex items-center gap-1 py-1.5"
            >
              <BathIcon size={13} />
              洗澡
              {(summary.today.bath_count ?? 0) > 0
                ? ` · 今天 ${summary.today.bath_count} 次`
                : ""}
            </button>
            <button
              type="button"
              onClick={() => onQuick("pumping")}
              className="tap -my-1.5 flex items-center gap-0.5 py-1.5"
            >
              更多记录 · 泵奶 / 用药 / 备注 / 测量
              <ChevronRightIcon size={14} />
            </button>
            <button
              type="button"
              onClick={onOpenAI}
              className="tap -my-1.5 flex items-center gap-1 py-1.5"
            >
              <SparklesIcon size={13} />
              AI 说一句
            </button>
          </div>
        ) : null}

        {!readOnly && online ? (
          <div className="space-y-2">
            <p className="text-[12px] font-medium text-muted">开始计时</p>
            <div className="flex flex-wrap gap-2">
              <TimerChip
                label="喂养"
                icon={BottleIcon}
                tone="bg-coral-soft text-coral-strong"
                busy={starting === "feeding"}
                onClick={() => void startTimer("feeding")}
              />
              <TimerChip
                label="趴趴"
                icon={SproutIcon}
                tone="bg-sage-soft text-sage-strong"
                busy={starting === "tummy_time"}
                onClick={() => void startTimer("tummy_time")}
              />
              <TimerChip
                label="泵奶"
                icon={BottleIcon}
                tone="bg-sky-soft text-sky-strong"
                busy={starting === "pumping"}
                onClick={() => void startTimer("pumping")}
              />
            </div>
          </div>
        ) : !readOnly ? (
          <p className="flex items-center gap-1.5 px-1 text-[12px] text-muted">
            <ClockIcon size={14} />
            离线时不能开始计时，先手动记一笔，联网后会自动恢复。
          </p>
        ) : null}

      </div>

      <div className="space-y-5">
        <div>
          <SectionTitle>今天</SectionTitle>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-2">
            {/* 奶量提示区分实测值与亲喂估算，后者仅供参考。 */}
            <StatCard
              label="喂养"
              value={<AnimatedNumber value={today.feeding_count} suffix=" 次" />}
              hint={
                today.feeding_amount > 0
                  ? `${formatAmount(today.feeding_amount)} ml${
                      (today.feeding_estimated_amount ?? 0) > 0
                        ? ` · 含亲喂估算 ${formatAmount(today.feeding_estimated_amount)} ml`
                        : ""
                    }`
                  : "还没记录奶量"
              }
              icon={BottleIcon}
              tone="bg-coral-soft text-coral"
            />
            <StatCard
              label="睡眠"
              value={statDuration(today.sleep_minutes)}
              hint={`${today.nap_count} 次小睡`}
              icon={MoonIcon}
              tone="bg-butter-soft text-butter"
            />
            <StatCard
              label="尿布"
              value={<AnimatedNumber value={today.diaper_count} suffix=" 次" />}
              hint="今天换下的"
              icon={DiaperIcon}
              tone="bg-sky-soft text-sky"
            />
            <StatCard
              label="趴趴"
              value={<AnimatedNumber value={today.tummy_minutes} suffix=" 分" />}
              hint="累计时间"
              icon={SproutIcon}
              tone="bg-sage-soft text-sage"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <MiniLast
            label="上次尿布"
            entry={last.diaper}
            icon={DiaperIcon}
            tone="bg-sky-soft text-sky"
          />
          <MiniLast
            label="上次便便"
            entry={last.poop}
            icon={DiaperIcon}
            tone="bg-coral-soft text-coral"
          />
          <MiniLast
            label="上次睡眠"
            entry={last.sleep}
            icon={MoonIcon}
            tone="bg-butter-soft text-butter"
          />
          <MiniLast
            label="上次洗澡"
            entry={last.bath}
            icon={BathIcon}
            tone="bg-sky-soft text-sky"
          />
        </div>

        <div>
          <SectionTitle
            action={
              <button
                type="button"
                onClick={onOpenTimeline}
                className="flex items-center gap-0.5 text-[12px] text-muted"
              >
                查看全部
                <ChevronRightIcon size={14} />
              </button>
            }
          >
            最近
          </SectionTitle>
          {recent.length === 0 ? (
            <EmptyState
              icon={<SproutIcon size={28} />}
              title="还没有记录"
              description="从第一顿奶开始吧，之后这里会变成宝宝的一天。"
            />
          ) : (
            <div className="card divide-y divide-line px-4">
              {recent.slice(0, 4).map((entry) => (
                <EntryRow
                  key={entry.id}
                  entry={entry}
                  onEdit={readOnly ? undefined : onEdit}
                  onDelete={
                    readOnly
                      ? undefined
                      : (item) =>
                          void deleteEntryWithUndo(item, {
                            onChanged: onRefresh,
                            onToast,
                          })
                  }
                />
              ))}
            </div>
          )}
        </div>

        {installSlot ? <div className="lg:hidden">{installSlot}</div> : null}
      </div>

      <SleepStartSheet
        open={sleepStartOpen}
        onClose={() => setSleepStartOpen(false)}
        onStart={startSleep}
        onManualRecord={() => {
          setSleepStartOpen(false);
          onQuick("sleep");
        }}
      />

      <SleepEndSheet
        open={sleepEndOpen}
        onClose={() => setSleepEndOpen(false)}
        onSubmit={submitSleepEnd}
        startedAt={sleepEndStartedAt}
        defaultEndedAt={sleepEndDefault}
        mode={sleepEndTarget?.entry ? "adjust" : "stop"}
      />
    </div>
  );
}
