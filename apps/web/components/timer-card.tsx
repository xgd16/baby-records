"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { api } from "@/lib/api";
import { alertDialog, confirmDialog } from "@/lib/dialog";
import { springSnappy, springSoft } from "@/lib/motion";
import type { TimerItem } from "@/lib/types";
import { BottleIcon, ClockIcon, MoonIcon, PauseIcon, PlayIcon, SproutIcon, StopIcon } from "./icons";

/** 返回计时类型对应的文案、图标和配色。 */
function kindMeta(kind: string) {
  switch (kind) {
    case "feeding":
      return { label: "喂养", icon: BottleIcon, tone: "bg-coral-soft text-coral" };
    case "sleep":
      return { label: "睡眠", icon: MoonIcon, tone: "bg-butter-soft text-butter" };
    case "tummy_time":
      return { label: "趴趴", icon: SproutIcon, tone: "bg-sage-soft text-sage" };
    case "pumping":
      return { label: "泵奶", icon: BottleIcon, tone: "bg-sky-soft text-sky" };
    default:
      return { label: kind, icon: ClockIcon, tone: "bg-surface text-muted" };
  }
}

/** 把秒数格式化成 M:SS，超过一小时则用 H:MM:SS。 */
export function formatElapsed(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  }
  return `${m}:${String(sec).padStart(2, "0")}`;
}

/** 单个计时器卡片：支持暂停、继续、结束保存和放弃。 */
export function TimerCard({
  item,
  onUpdated,
  onCompleted,
}: {
  item: TimerItem;
  onUpdated: () => void;
  onCompleted: () => void;
}) {
  // 用「服务端秒数 + 本地时间差」计算，后台挂起后回来不会少算。
  const [baseline, setBaseline] = useState(() => ({
    seconds: item.elapsed_seconds,
    at: Date.now(),
  }));
  const [now, setNow] = useState(() => Date.now());
  const [loading, setLoading] = useState(false);
  const [showStop, setShowStop] = useState(false);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState(item.timer.note || "");

  const timer = item.timer;
  const meta = useMemo(() => kindMeta(timer.kind), [timer.kind]);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- 服务端 elapsed 变化时同步本地计时基线
    setBaseline({ seconds: item.elapsed_seconds, at: Date.now() });
    setNow(Date.now());
  }, [item.elapsed_seconds]);

  useEffect(() => {
    if (timer.status !== "running") return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [timer.status]);

  // 运行中：服务端基线秒数加上本地经过的秒数。
  const elapsed =
    timer.status === "running"
      ? baseline.seconds + Math.max(0, Math.floor((now - baseline.at) / 1000))
      : baseline.seconds;

  /** 暂停计时，并用服务端返回的秒数重置本地基线。 */
  async function pause() {
    setLoading(true);
    try {
      const res = await api.pauseTimer(timer.id);
      setBaseline({ seconds: res.elapsed_seconds, at: Date.now() });
      setNow(Date.now());
      onUpdated();
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }

  /** 继续计时，并重新同步本地基线。 */
  async function resume() {
    setLoading(true);
    try {
      const res = await api.resumeTimer(timer.id);
      setBaseline({ seconds: res.elapsed_seconds, at: Date.now() });
      setNow(Date.now());
      onUpdated();
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }

  /** 结束并保存：喂养/泵奶可附带奶量，所有类型都可填写备注。 */
  async function stop() {
    setLoading(true);
    try {
      const data: { amount?: number; unit?: string; note?: string } = {};
      if (timer.kind === "feeding" || timer.kind === "pumping") {
        if (amount.trim()) {
          const num = Number(amount.trim());
          if (!Number.isNaN(num)) {
            data.amount = num;
            data.unit = "ml";
          }
        }
      }
      if (note.trim()) {
        data.note = note.trim();
      }
      await api.stopTimer(timer.id, data);
      setShowStop(false);
      onCompleted();
    } catch (e) {
      console.error(e);
      void alertDialog((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  /** 放弃计时，不生成任何记录。 */
  async function discard() {
    const ok = await confirmDialog({
      title: "放弃这个计时器？",
      content: "不会保存这次的计时记录。",
      confirmText: "放弃",
      danger: true,
    });
    if (!ok) return;
    setLoading(true);
    try {
      await api.discardTimer(timer.id);
      onUpdated();
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }

  const Icon = meta.icon;

  return (
    <div className="card relative overflow-hidden p-4">
      <div className="absolute -right-6 -top-8 h-28 w-28 rounded-full bg-coral/8" />
      <div className="relative flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className={`relative flex h-12 w-12 items-center justify-center rounded-2xl ${meta.tone}`}>
            {timer.status === "running" ? (
              <motion.span
                aria-hidden
                className="absolute inset-0 rounded-2xl border-2 border-current"
                initial={{ opacity: 0.45, scale: 1 }}
                animate={{ opacity: 0, scale: 1.35 }}
                transition={{ duration: 1.8, repeat: Infinity, ease: "easeOut" }}
              />
            ) : null}
            <Icon size={22} />
          </span>
          <div>
            <p className="text-[12px] text-muted">正在计时 · {meta.label}</p>
            <p className="display mt-1 text-[34px] font-semibold leading-none tabular-nums text-ink">
              {formatElapsed(elapsed)}
            </p>
            <p className="mt-1 text-[11px] text-muted">
              {timer.status === "running" ? "进行中" : timer.status === "paused" ? "已暂停" : "已停止"}
            </p>
          </div>
        </div>
        <div className="flex flex-col items-end gap-2">
          {timer.status === "running" ? (
            <button
              type="button"
              onClick={pause}
              disabled={loading}
              className="tap flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-[12px] text-ink"
            >
              <PauseIcon size={14} />
              暂停
            </button>
          ) : timer.status === "paused" ? (
            <button
              type="button"
              onClick={resume}
              disabled={loading}
              className="tap flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-[12px] text-ink"
            >
              <PlayIcon size={14} />
              继续
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setShowStop((v) => !v)}
            disabled={loading}
            className="tap flex items-center gap-1.5 rounded-full bg-coral px-3 py-1.5 text-[12px] font-medium text-paper"
          >
            <StopIcon size={14} />
            结束并保存
          </button>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {showStop ? (
          <motion.div
            key="stop-panel"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={springSoft}
            className="overflow-hidden"
          >
            <div className="mt-4 space-y-3 rounded-[22px] border border-line bg-surface/80 p-3.5">
              {(timer.kind === "feeding" || timer.kind === "pumping") ? (
                <label className="block">
                  <span className="text-[12px] text-muted">奶量（可选）</span>
                  <div className="mt-1.5 flex items-center gap-2 rounded-2xl border border-line bg-paper px-3">
                    <input
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      inputMode="decimal"
                      placeholder="例如 90"
                      className="w-full bg-transparent py-2.5 text-[14px] text-ink outline-none"
                    />
                    <span className="text-[12px] text-muted">ml</span>
                  </div>
                </label>
              ) : null}
              <label className="block">
                <span className="text-[12px] text-muted">备注（可选）</span>
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="简单记一下..."
                  className="mt-1.5 w-full rounded-2xl border border-line bg-paper px-3 py-2.5 text-[14px] text-ink outline-none"
                />
              </label>
              <div className="flex items-center gap-2">
                <motion.button
                  type="button"
                  onClick={stop}
                  disabled={loading}
                  whileTap={{ scale: 0.96 }}
                  transition={springSnappy}
                  className="flex-1 rounded-full bg-coral px-4 py-2.5 text-center text-[13px] font-medium text-paper"
                >
                  保存记录
                </motion.button>
                <motion.button
                  type="button"
                  onClick={discard}
                  disabled={loading}
                  whileTap={{ scale: 0.96 }}
                  transition={springSnappy}
                  className="rounded-full border border-line px-4 py-2.5 text-[13px] text-muted"
                >
                  放弃
                </motion.button>
              </div>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
