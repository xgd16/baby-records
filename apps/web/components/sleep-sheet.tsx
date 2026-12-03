"use client";

import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { durationLabel, fromDateTimeInput, toDateTimeInput } from "@/lib/format";
import { springSnappy } from "@/lib/motion";
import { DateTimeField } from "./antd-fields";
import { CheckIcon } from "./icons";
import { Sheet } from "./ui";

/** 开始时间可选的「多久以前」快捷项。 */
const startOffsets = [
  { minutes: 0, label: "现在" },
  { minutes: 10, label: "10 分钟前" },
  { minutes: 30, label: "30 分钟前" },
  { minutes: 60, label: "1 小时前" },
  { minutes: 120, label: "2 小时前" },
];

/** 结束时间可选的「多久以前」快捷项。 */
const endOffsets = [
  { minutes: 0, label: "现在" },
  { minutes: 5, label: "5 分钟前" },
  { minutes: 15, label: "15 分钟前" },
  { minutes: 30, label: "30 分钟前" },
  { minutes: 60, label: "1 小时前" },
];

/** 生成「N 分钟前」对应的日期时间输入值。 */
function inputFromMinutesAgo(minutes: number): string {
  return toDateTimeInput(new Date(Date.now() - minutes * 60_000));
}

/** 计算起止时间相差的分钟数；结束不晚于开始时返回 0。 */
function minutesBetween(start: string | null | undefined, end: string): number {
  if (!start) return 0;
  const startMs = new Date(start).getTime();
  const endMs = new Date(end).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) return 0;
  return Math.max(1, Math.round((endMs - startMs) / 60_000));
}

/** 一行「N 分钟前」快捷按钮，点一下即可填入对应时间。 */
function OffsetChips({
  options,
  onPick,
  disabled,
}: {
  options: { minutes: number; label: string }[];
  onPick: (minutes: number) => void;
  disabled?: boolean;
}) {
  return (
    <div className="hide-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
      {options.map((option) => (
        <button
          key={option.minutes}
          type="button"
          disabled={disabled}
          onClick={() => onPick(option.minutes)}
          className="tap shrink-0 rounded-full border border-line bg-surface px-3 py-1.5 text-[12px] font-medium text-muted disabled:opacity-50"
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** 抽屉内的错误提示，没有错误时不渲染。 */
function SheetError({ message }: { message: string }) {
  if (!message) return null;
  return (
    <p className="rounded-2xl bg-coral-soft px-4 py-3 text-[13px] text-coral-strong">
      {message}
    </p>
  );
}

/** 开始睡眠抽屉：可选开始时间，支持补记最近 24 小时内的睡眠。 */
export function SleepStartSheet({
  open,
  onClose,
  onStart,
  onManualRecord,
}: {
  open: boolean;
  onClose: () => void;
  /** 抛错时会在抽屉里展示，不会关闭。 */
  onStart: (startedAt: Date) => Promise<void>;
  onManualRecord?: () => void;
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    // oxlint-disable-next-line react/set-state-in-effect -- 打开时按当前时间重置
    setValue(inputFromMinutesAgo(0));
    setError("");
    setSubmitting(false);
  }, [open]);

  /** 校验开始时间（不能在未来、最多补记 24 小时）后提交。 */
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    const iso = fromDateTimeInput(value);
    if (!iso) {
      setError("请选择开始时间");
      return;
    }
    const started = new Date(iso);
    const now = Date.now();
    if (started.getTime() > now + 5 * 60_000) {
      setError("开始时间不能在未来");
      return;
    }
    if (now - started.getTime() > 24 * 60 * 60_000) {
      setError("最多只能补记 24 小时内的睡眠");
      return;
    }
    setSubmitting(true);
    try {
      await onStart(started);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "开始计时失败");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="开始睡眠"
      subtitle="选一个开始时间，已经睡着多久也能补上"
    >
      <form onSubmit={submit} className="space-y-4">
        <div>
          <p className="mb-1.5 text-[12px] font-medium text-muted">开始时间</p>
          <DateTimeField
            value={value}
            onChange={setValue}
            title="选择开始睡眠时间"
          />
        </div>

        <OffsetChips
          options={startOffsets}
          onPick={(minutes) => setValue(inputFromMinutesAgo(minutes))}
          disabled={submitting}
        />

        <SheetError message={error} />

        <motion.button
          type="submit"
          disabled={submitting}
          whileTap={{ scale: 0.97 }}
          transition={springSnappy}
          className="btn-primary w-full"
        >
          <CheckIcon size={18} />
          {submitting ? "正在开始…" : "开始计时"}
        </motion.button>

        {onManualRecord ? (
          <button
            type="button"
            onClick={onManualRecord}
            className="tap w-full py-1 text-center text-[12px] text-muted"
          >
            已经醒了？手动补一条睡眠记录
          </button>
        ) : null}
      </form>
    </Sheet>
  );
}

/** 结束睡眠抽屉：既可结束计时，也可修改已有记录的结束时间。 */
export function SleepEndSheet({
  open,
  onClose,
  onSubmit,
  startedAt,
  defaultEndedAt,
  mode,
}: {
  open: boolean;
  onClose: () => void;
  /** 抛错时会在抽屉里展示，不会关闭。 */
  onSubmit: (endedAt: Date) => Promise<void>;
  startedAt?: string | null;
  defaultEndedAt?: string | null;
  mode: "stop" | "adjust";
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    // oxlint-disable-next-line react/set-state-in-effect -- 打开时按当前状态重置
    setValue(
      defaultEndedAt ? toDateTimeInput(new Date(defaultEndedAt)) : inputFromMinutesAgo(0),
    );
    setError("");
    setSubmitting(false);
  }, [open, defaultEndedAt]);

  // 根据当前选择实时计算时长，用于界面提示。
  const minutes = minutesBetween(startedAt, value);

  /** 校验结束时间（不能在未来、必须晚于开始时间）后提交。 */
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    const iso = fromDateTimeInput(value);
    if (!iso) {
      setError("请选择结束时间");
      return;
    }
    const ended = new Date(iso);
    const now = Date.now();
    if (ended.getTime() > now + 5 * 60_000) {
      setError("结束时间不能在未来");
      return;
    }
    if (startedAt) {
      const startMs = new Date(startedAt).getTime();
      if (!Number.isNaN(startMs) && ended.getTime() <= startMs) {
        setError("结束时间必须晚于开始时间");
        return;
      }
    }
    setSubmitting(true);
    try {
      await onSubmit(ended);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={mode === "stop" ? "结束睡眠" : "改结束时间"}
      subtitle={
        mode === "stop"
          ? "宝宝其实已经醒了？把结束时间改成真正醒来的时刻"
          : "调整后睡眠时长会按新的结束时间重新计算"
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <div>
          <p className="mb-1.5 text-[12px] font-medium text-muted">结束时间</p>
          <DateTimeField
            value={value}
            onChange={setValue}
            title="选择结束睡眠时间"
          />
        </div>

        <OffsetChips
          options={endOffsets}
          onPick={(minutes) => setValue(inputFromMinutesAgo(minutes))}
          disabled={submitting}
        />

        <div className="rounded-2xl bg-butter-soft/70 px-4 py-3 text-[13px] text-butter-strong">
          {minutes > 0
            ? `这次睡眠约 ${durationLabel(minutes)}`
            : "选择结束时间后会自动计算睡眠时长"}
        </div>

        <SheetError message={error} />

        <motion.button
          type="submit"
          disabled={submitting}
          whileTap={{ scale: 0.97 }}
          transition={springSnappy}
          className="btn-primary w-full"
        >
          <CheckIcon size={18} />
          {submitting
            ? "正在保存…"
            : mode === "stop"
              ? "结束并保存"
              : "保存结束时间"}
        </motion.button>
      </form>
    </Sheet>
  );
}
