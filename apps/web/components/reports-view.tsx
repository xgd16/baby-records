"use client";

import { useId, useMemo, useState, type ReactNode } from "react";
import { motion } from "motion/react";
import { api } from "@/lib/api";
import { useCached } from "@/lib/use-cached";
import {
  dateTimeLabel,
  durationLabel,
  formatAmount,
  localDateString,
} from "@/lib/format";
import { easeOut, springSnappy, springSoft } from "@/lib/motion";
import type {
  ReportComparison,
  ReportCounter,
  ReportDay,
  ReportHour,
  ReportQuery,
  ReportRecorder,
  Summary,
} from "@/lib/types";
import {
  BottleIcon,
  ChartIcon,
  DiaperIcon,
  MoonIcon,
  NoteIcon,
  SproutIcon,
} from "./icons";
import { DateField } from "./antd-fields";
import { GrowthView } from "./growth-view";
import { AnimatedNumber } from "./motion";
import { Spinner } from "./ui";

/** 报表页签：概览、各记录类别与成长曲线。 */
type ReportTab =
  | "overview"
  | "feeding"
  | "sleep"
  | "diaper"
  | "tummy"
  | "pumping"
  | "medication"
  | "growth";

/** 统计区间模式：预设天数，「今日」「昨日」或自定义起止日期。 */
type RangeMode = number | "today" | "yesterday" | "custom";

/** 页签配置。 */
const tabs: { key: ReportTab; label: string }[] = [
  { key: "overview", label: "概览" },
  { key: "feeding", label: "喂养" },
  { key: "sleep", label: "睡眠" },
  { key: "diaper", label: "尿布" },
  { key: "tummy", label: "趴趴" },
  { key: "pumping", label: "泵奶" },
  { key: "medication", label: "用药" },
  { key: "growth", label: "成长" },
];

/** 可快捷选择的统计区间。 */
const ranges: { mode: RangeMode; label: string }[] = [
  { mode: "today", label: "今日" },
  { mode: "yesterday", label: "昨日" },
  { mode: 7, label: "近 7 天" },
  { mode: 30, label: "近 30 天" },
  { mode: 90, label: "近 90 天" },
];

/** 展示单项统计指标的卡片。 */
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

/** 把 YYYY-MM-DD 日期转成 M/D 短格式，用于图表横轴。 */
function shortDate(date: string): string {
  const [, month, day] = date.split("-");
  return `${Number(month)}/${Number(day)}`;
}

/** 取指定日期的前一天，返回本地日期字符串。 */
function previousDateString(date = new Date()): string {
  return localDateString(
    new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1),
  );
}

/**
 * 把每日数据按 7 天一组汇总成周数据。
 * 90 根日柱在手机上看不清，长区间因此改为按周展示。
 */
function weeklyDays(days: ReportDay[]): ReportDay[] {
  const buckets: ReportDay[] = [];
  for (let i = 0; i < days.length; i += 7) {
    const chunk = days.slice(i, i + 7);
    const merged: ReportDay = { ...chunk[0] };
    const numeric = merged as unknown as Record<string, number>;
    for (const key of Object.keys(numeric)) {
      if (key === "date") continue;
      numeric[key] = chunk.reduce(
        (sum, day) =>
          sum + Number((day as unknown as Record<string, number>)[key] ?? 0),
        0,
      );
    }
    merged.date = chunk[chunk.length - 1].date;
    buckets.push(merged);
  }
  return buckets;
}

/** 按天堆叠柱状图；series 决定每根柱子由哪些字段叠加。 */
function DayBars({
  days,
  series,
  title,
  hint,
  formatValue,
}: {
  days: ReportDay[];
  series: {
    key: keyof ReportDay;
    label: string;
    tone: string;
  }[];
  title: string;
  hint?: string;
  formatValue?: (value: number) => string;
}) {
  const totals = days.map((day) =>
    series.reduce((sum, item) => sum + Number(day[item.key] ?? 0), 0),
  );
  const max = Math.max(...totals, 1);
  const first = days[0]?.date;
  const last = days[days.length - 1]?.date;
  const middle = days[Math.floor(days.length / 2)]?.date;

  return (
    <div className="card p-4">
      <div className="mb-4 flex items-end justify-between gap-3">
        <div>
          <p className="text-[13px] font-medium text-ink">{title}</p>
          {hint ? <p className="mt-0.5 text-[11px] text-muted">{hint}</p> : null}
        </div>
        <div className="flex items-center gap-2.5">
          {series.map((item) => (
            <span key={item.key} className="flex items-center gap-1 text-[10px] text-muted">
              <span className={`inline-block h-2 w-2 rounded-sm ${item.tone}`} />
              {item.label}
            </span>
          ))}
        </div>
      </div>
      <div className="flex h-28 items-end gap-[2px]">
        {days.map((day, index) => {
          const total = totals[index];
          const height = total > 0 ? Math.max(4, (total / max) * 100) : 2;
          const isToday = index === days.length - 1;
          return (
            <div
              key={day.date}
              className="flex h-full flex-1 flex-col justify-end"
              title={`${day.date}：${series
                .map((item) => {
                  const value = Number(day[item.key] ?? 0);
                  return `${item.label} ${formatValue ? formatValue(value) : value}`;
                })
                .join(" · ")}`}
            >
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: `${height}%`, opacity: isToday ? 1 : 0.55 }}
                transition={{ ...springSoft, delay: index * 0.008 }}
                className="flex w-full flex-col-reverse overflow-hidden rounded-t-[3px]"
              >
                {series.map((item) => {
                  const value = Number(day[item.key] ?? 0);
                  if (value <= 0 || total <= 0) return null;
                  return (
                    <div
                      key={item.key}
                      className={`w-full ${item.tone}`}
                      style={{ height: `${(value / total) * 100}%` }}
                    />
                  );
                })}
              </motion.div>
            </div>
          );
        })}
      </div>
      {days.length > 2 ? (
        <div className="mt-2 flex justify-between text-[10px] text-muted">
          <span>{first ? shortDate(first) : ""}</span>
          {days.length > 7 ? <span>{middle ? shortDate(middle) : ""}</span> : null}
          <span>{last ? shortDate(last) : ""}</span>
        </div>
      ) : null}
    </div>
  );
}

/** 24 小时分布直方图，横轴为 0–23 点。 */
function HourHistogram({
  hours,
  title,
  hint,
  tone,
}: {
  hours: number[];
  title: string;
  hint?: string;
  tone: string;
}) {
  const max = Math.max(...hours, 1);
  return (
    <div className="card p-4">
      <p className="text-[13px] font-medium text-ink">{title}</p>
      {hint ? <p className="mt-0.5 text-[11px] text-muted">{hint}</p> : null}
      <div className="mt-3 flex h-24 items-end gap-[2px]">
        {hours.map((value, hour) => (
          <div
            key={hour}
            className="flex h-full flex-1 flex-col justify-end"
            title={`${String(hour).padStart(2, "0")}:00 · ${value} 次`}
          >
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{
                height:
                  value > 0
                    ? `${Math.max(5, (value / max) * 100)}%`
                    : "2%",
                opacity: value > 0 ? 0.85 : 0.25,
              }}
              transition={{ ...springSoft, delay: hour * 0.01 }}
              className={`w-full rounded-t-[3px] ${tone}`}
            />
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between text-[10px] text-muted">
        <span>0 点</span>
        <span>6 点</span>
        <span>12 点</span>
        <span>18 点</span>
        <span>23 点</span>
      </div>
    </div>
  );
}

/** 取喂养条目的单位：已填则用之，辅食默认 g，其余默认 ml。 */
function feedingUnit(item: ReportCounter, fallback = "ml"): string {
  if (item.unit) return item.unit;
  if (item.key === "solid food") return "g";
  return fallback;
}

/** 按喂养类型返回对应的配色 class。 */
function feedingTone(key: string): string {
  switch (key) {
    case "breast milk":
      return "bg-coral";
    case "formula":
      return "bg-butter";
    case "fortified breast milk":
      return "bg-sage";
    case "solid food":
      return "bg-sky";
    default:
      return "bg-muted";
  }
}

/** 通用明细列表：按条目数量占总量的比例绘制进度条。 */
function Breakdown({
  items,
  total,
  unit,
  tone,
  toneFor,
  emptyText,
}: {
  items: ReportCounter[];
  total: number;
  unit?: string;
  tone: string;
  toneFor?: (key: string) => string;
  emptyText: string;
}) {
  if (items.length === 0) {
    return <p className="text-[12px] text-muted">{emptyText}</p>;
  }
  return (
    <div className="space-y-2.5">
      {items.map((item) => {
        const share = total > 0 ? Math.round((item.count / total) * 100) : 0;
        return (
          <div key={item.key}>
            <div className="flex items-center justify-between text-[12px]">
              <span className="flex items-center gap-1.5 text-ink">
                <span
                  className={`h-2 w-2 rounded-full ${toneFor ? toneFor(item.key) : tone}`}
                />
                {labelForCounter(item.key)}
              </span>
              <span className="text-muted">
                {item.count} 次
                {item.amount
                  ? ` · ${formatAmount(item.amount)}${feedingUnit(item, unit)}`
                  : ""}
              </span>
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-paper">
              <div
                className={`h-full rounded-full ${toneFor ? toneFor(item.key) : tone}`}
                style={{ width: `${Math.max(share, 3)}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * 喂养类型明细卡片。
 * 母乳一栏可能含按亲喂时长估算的奶量，会在卡片上方单独标注。
 */
function FeedingTypesCard({
  items,
  total,
  estimatedAmount = 0,
}: {
  items: ReportCounter[];
  total: number;
  estimatedAmount?: number;
}) {
  return (
    <div className="card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="text-[13px] font-medium text-ink">喂养明细</p>
        <p className="text-[10px] text-muted">按类型拆分</p>
      </div>
      {/* 亲喂按时长估算的奶量并入母乳栏，需显式标注 */}
      {estimatedAmount > 0 ? (
        <p className="mt-1 text-[11px] leading-5 text-muted">
          母乳一栏含按时长估算的 {formatAmount(estimatedAmount)} ml。
        </p>
      ) : null}
      {items.length === 0 ? (
        <p className="mt-3 text-[12px] text-muted">这段时间还没有喂养记录</p>
      ) : (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {items.map((item) => {
            const share = total > 0 ? Math.round((item.count / total) * 100) : 0;
            return (
              <div key={item.key} className="rounded-2xl bg-paper p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[12px] text-muted">
                    <span
                      className={`h-2 w-2 rounded-full ${feedingTone(item.key)}`}
                    />
                    {labelForCounter(item.key)}
                  </span>
                  <span className="text-[11px] text-muted">{share}%</span>
                </div>
                <p className="mt-1 text-[16px] font-medium text-ink">
                  {item.count} 次
                  {(item.amount ?? 0) > 0 ? (
                    <span className="ml-1.5 text-[12px] font-normal text-muted">
                      {formatAmount(item.amount)}
                      {feedingUnit(item)}
                    </span>
                  ) : null}
                </p>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line/60">
                  <div
                    className={`h-full rounded-full ${feedingTone(item.key)}`}
                    style={{
                      width: `${Math.max(share, item.count > 0 ? 3 : 0)}%`,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** 喂养间隔分桶的中文标签。 */
const intervalLabels: Record<string, string> = {
  "<1h": "不到 1 小时",
  "1-2h": "1–2 小时",
  "2-3h": "2–3 小时",
  "3-4h": "3–4 小时",
  "4h+": "4 小时以上",
};

/** 喂养间隔分布：按相邻两次喂养的开始时间分桶。 */
function IntervalBars({
  buckets,
  timedCount,
  avgMinutes,
}: {
  buckets: ReportCounter[];
  timedCount: number;
  avgMinutes: number;
}) {
  const total = buckets.reduce((sum, item) => sum + item.count, 0);
  return (
    <div className="card p-4">
      <p className="text-[13px] font-medium text-ink">隔多久吃一次</p>
      <p className="mt-0.5 text-[11px] text-muted">按相邻两次喂养的开始时间计算</p>
      <div className="mt-3 space-y-2.5">
        {buckets.map((item) => {
          const share =
            item.count > 0 && total > 0
              ? Math.max((item.count / total) * 100, 4)
              : 0;
          return (
            <div key={item.key}>
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-ink">
                  {intervalLabels[item.key] ?? item.key}
                </span>
                <span className="text-muted">
                  {item.count} 次
                  {total > 0
                    ? ` · ${Math.round((item.count / total) * 100)}%`
                    : ""}
                </span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-paper">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${share}%` }}
                  transition={springSoft}
                  className="h-full rounded-full bg-coral"
                />
              </div>
            </div>
          );
        })}
      </div>
      {timedCount > 0 ? (
        <p className="mt-3 text-[11px] text-muted">
          {timedCount} 次记录了结束时间，平均 {durationLabel(avgMinutes)}
        </p>
      ) : null}
    </div>
  );
}

/** 对比卡片的指标名称与格式化方式。 */
const compareLabels: Record<
  string,
  { label: string; format: (value: number) => string }
> = {
  feeding_count: { label: "喂养次数", format: (value) => `${formatAmount(value)} 次` },
  feeding_amount: { label: "喂养奶量", format: (value) => `${formatAmount(value)} ml` },
  sleep_minutes: { label: "睡眠", format: (value) => durationLabel(value) },
  diaper_count: { label: "尿布", format: (value) => `${formatAmount(value)} 次` },
  tummy_minutes: { label: "趴趴", format: (value) => durationLabel(value) },
  pumping_amount: { label: "泵奶", format: (value) => `${formatAmount(value)} ml` },
  bath_count: { label: "洗澡", format: (value) => `${formatAmount(value)} 次` },
};

/** 可绘制走势图的指标字段。 */
type TrendKey =
  | "feeding_amount"
  | "feeding_count"
  | "sleep_minutes"
  | "diaper_count"
  | "tummy_minutes"
  | "pumping_amount";

/** 走势图可切换的指标配置。 */
const trendMetrics: { key: TrendKey; label: string; format: (value: number) => string }[] = [
  { key: "feeding_amount", label: "喂奶量", format: (value) => `${formatAmount(value)} ml` },
  { key: "feeding_count", label: "喂养次数", format: (value) => `${formatAmount(value)} 次` },
  {
    key: "sleep_minutes",
    label: "睡眠",
    format: (value) => (value > 0 ? durationLabel(value) : "0 分"),
  },
  { key: "diaper_count", label: "尿布", format: (value) => `${formatAmount(value)} 次` },
  {
    key: "tummy_minutes",
    label: "趴趴",
    format: (value) => (value > 0 ? durationLabel(value) : "0 分"),
  },
  { key: "pumping_amount", label: "泵奶", format: (value) => `${formatAmount(value)} ml` },
];

/** 从日报或小时数据中取指定趋势指标的值。 */
function trendValue(row: ReportDay | ReportHour, key: TrendKey): number {
  return Number((row as unknown as Record<string, number>)[key] ?? 0);
}

/** 逐项累加，用于把每小时增量换成当日累计曲线。 */
function cumulative(values: number[]): number[] {
  let total = 0;
  return values.map((value) => {
    total += value;
    return total;
  });
}

/** 用三次贝塞尔曲线把数据点连成平滑路径。 */
function smoothPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let path = `M ${points[0].x} ${points[0].y}`;
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    const midX = (previous.x + current.x) / 2;
    path += ` C ${midX} ${previous.y}, ${midX} ${current.y}, ${current.x} ${current.y}`;
  }
  return path;
}

/**
 * 本期与上期的走势对比图。
 * 小时粒度先转成当日累计，纵轴按两期最大值统一缩放。
 */
function CompareTrendChart({
  current,
  previous,
  labels,
  hourly,
  format,
  title,
}: {
  current: number[];
  previous: number[];
  labels: string[];
  hourly: boolean;
  format: (value: number) => string;
  title: string;
}) {
  const gradientId = `trend-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  // 小时数据原本是每小时增量，这里转成从 0 点起的累计值
  const currentValues = hourly ? cumulative(current) : current;
  const previousValues = hourly ? cumulative(previous) : previous;
  const count = Math.max(currentValues.length, previousValues.length);
  const currentPointsValues = Array.from(
    { length: count },
    (_, index) => currentValues[index] ?? 0,
  );
  const previousPointsValues = Array.from(
    { length: count },
    (_, index) => previousValues[index] ?? 0,
  );
  const max = Math.max(...currentPointsValues, ...previousPointsValues, 0);
  const width = 320;
  const height = 132;
  const padX = 5;
  const padTop = 10;
  const padBottom = 12;
  const innerW = width - padX * 2;
  const innerH = height - padTop - padBottom;
  const xFor = (index: number) =>
    count <= 1 ? padX + innerW / 2 : padX + (index / (count - 1)) * innerW;
  const yFor = (value: number) =>
    padTop + innerH - (max > 0 ? (value / max) * innerH : 0);
  const currentPoints = currentPointsValues.map((value, index) => ({
    x: xFor(index),
    y: yFor(value),
  }));
  const previousPoints = previousPointsValues.map((value, index) => ({
    x: xFor(index),
    y: yFor(value),
  }));
  const currentLine = smoothPath(currentPoints);
  const previousLine = smoothPath(previousPoints);
  const area = currentPoints.length
    ? `${currentLine} L ${currentPoints[currentPoints.length - 1].x} ${padTop + innerH} L ${currentPoints[0].x} ${padTop + innerH} Z`
    : "";
  const currentTotal = hourly
    ? currentPointsValues[currentPointsValues.length - 1] ?? 0
    : currentPointsValues.reduce((sum, value) => sum + value, 0);
  const previousTotal = hourly
    ? previousPointsValues[previousPointsValues.length - 1] ?? 0
    : previousPointsValues.reduce((sum, value) => sum + value, 0);
  const hasData = max > 0;

  // 小时粒度固定标 0/6/12/18/23 点，日粒度只标首尾和中点
  const axisLabels = hourly
    ? ["0 点", "6 点", "12 点", "18 点", "23 点"]
    : count <= 2
      ? labels
      : [labels[0], labels[Math.floor(labels.length / 2)], labels[labels.length - 1]];

  return (
    <div className="rounded-2xl bg-paper p-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="flex items-center gap-3 text-[10px] text-muted">
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-coral" />
            本期
          </span>
          <span className="flex items-center gap-1">
            <span className="h-0.5 w-3 rounded-full bg-sky" />
            上期
          </span>
        </div>
        <p className="text-[11px] text-muted">
          {hourly ? "截至 23 点" : "合计"} {format(currentTotal)} · 上期{" "}
          {format(previousTotal)}
        </p>
      </div>

      {hasData ? (
        <div className="mx-auto mt-2 max-w-[520px]">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-auto w-full overflow-visible"
            role="img"
            aria-label={`${title}走势，本期 ${format(currentTotal)}，上期 ${format(previousTotal)}`}
          >
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--coral)" stopOpacity="0.2" />
                <stop offset="100%" stopColor="var(--coral)" stopOpacity="0" />
              </linearGradient>
            </defs>
            {[0, 0.5, 1].map((ratio) => {
              const y = padTop + innerH * (1 - ratio);
              return (
                <line
                  key={ratio}
                  x1={padX}
                  x2={width - padX}
                  y1={y}
                  y2={y}
                  stroke="var(--line)"
                  strokeDasharray="3 4"
                  vectorEffect="non-scaling-stroke"
                />
              );
            })}
            <motion.path
              d={area}
              fill={`url(#${gradientId})`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={easeOut}
            />
            <motion.path
              d={previousLine}
              fill="none"
              stroke="var(--sky)"
              strokeWidth={2}
              strokeDasharray="5 4"
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ ...easeOut, duration: 0.45 }}
            />
            <motion.path
              d={currentLine}
              fill="none"
              stroke="var(--coral)"
              strokeWidth={2.4}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
              initial={{ pathLength: 0, opacity: 0 }}
              animate={{ pathLength: 1, opacity: 1 }}
              transition={{ ...easeOut, duration: 0.55 }}
            />
            {(count <= 7 ? currentPoints : currentPoints.slice(-1)).map((point, index) => (
              <motion.circle
                key={index}
                cx={point.x}
                cy={point.y}
                r={2.4}
                fill="var(--coral)"
                style={{ transformBox: "fill-box", transformOrigin: "center" }}
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                transition={{ ...springSnappy, delay: 0.15 + index * 0.02 }}
              />
            ))}
            <text
              x={width - padX}
              y={Math.max(8, yFor(max) - 4)}
              textAnchor="end"
              fontSize="8"
              fill="var(--muted)"
            >
              {format(max)}
            </text>
          </svg>
          <div className="mt-1 flex justify-between text-[10px] text-muted">
            {axisLabels.map((label, index) => (
              <span key={`${label}-${index}`}>
                {label && label.includes("-") ? shortDate(label) : label}
              </span>
            ))}
          </div>
        </div>
      ) : (
        <p className="mt-4 text-[12px] text-muted">这两个时段还没有可比的数据</p>
      )}
    </div>
  );
}

/**
 * 对比卡片：展示本期与上一个等长周期的差异及走势。
 * 单日且两期都有完整 24 小时点时按小时对比，超过 31 天按周对比，其余按天。
 */
function CompareCard({
  compare,
  daily,
  days,
}: {
  compare: ReportComparison;
  daily: ReportDay[];
  days: number;
}) {
  const [trend, setTrend] = useState<TrendKey>("feeding_amount");
  const metric = trendMetrics.find((item) => item.key === trend) ?? trendMetrics[0];
  // 单日且两期都是完整 24 小时：按小时对比，曲线画成当日累计
  const hourly =
    days === 1 &&
    (compare.current_hours?.length ?? 0) === 24 &&
    (compare.previous_hours?.length ?? 0) === 24;
  // 超过 31 天时按周汇总，避免柱子过密
  const weekly = days > 31 && !hourly;
  const currentDaily = weekly ? weeklyDays(daily) : daily;
  const previousDaily = weekly
    ? weeklyDays(compare.previous_daily ?? [])
    : compare.previous_daily ?? [];
  const currentRows: (ReportDay | ReportHour)[] = hourly
    ? compare.current_hours ?? []
    : currentDaily;
  const previousRows: (ReportDay | ReportHour)[] = hourly
    ? compare.previous_hours ?? []
    : previousDaily;
  const current = currentRows.map((row) => trendValue(row, trend));
  const previous = previousRows.map((row) => trendValue(row, trend));
  const labels = currentDaily.map((day) => day.date);

  return (
    <div className="card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="text-[13px] font-medium text-ink">
          {compare.days === 1 ? "较前一天" : `较上一个 ${compare.days} 天`}
        </p>
        <p className="text-[10px] text-muted">
          {compare.from === compare.to
            ? compare.from
            : `${compare.from} 至 ${compare.to}`}
        </p>
      </div>

      <div className="hide-scrollbar -mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-0.5">
        {trendMetrics.map((item) => {
          const active = trend === item.key;
          return (
            <motion.button
              key={item.key}
              type="button"
              aria-pressed={active}
              onClick={() => setTrend(item.key)}
              whileTap={{ scale: 0.95 }}
              transition={springSnappy}
              className={`shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-medium ${
                active
                  ? "border-coral bg-coral-soft text-coral-strong"
                  : "border-line bg-surface text-muted"
              }`}
            >
              {item.label}
            </motion.button>
          );
        })}
      </div>

      <div className="mt-3">
        <CompareTrendChart
          current={current}
          previous={previous}
          labels={labels}
          hourly={hourly}
          format={metric.format}
          title={metric.label}
        />
        {/* 按当前对比粒度说明统计口径，并提示奶量可能含亲喂估算 */}
        <p className="mt-1.5 text-[10px] leading-4 text-muted">
          {hourly
            ? "从 0 点累计，对比前一日同一时段；奶量会包含家庭页开启的亲喂估算。"
            : weekly
              ? "按周合计对比上一个等长周期；奶量会包含家庭页开启的亲喂估算。"
              : "每天合计对比上一个等长周期；奶量会包含家庭页开启的亲喂估算。"}
        </p>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-3">
        {compare.items.map((item) => {
          const meta = compareLabels[item.key] ?? {
            label: item.key,
            format: (value: number) => String(value),
          };
          const tone =
            item.change === null
              ? "text-muted"
              : item.change >= 0
                ? "text-coral"
                : "text-sky";
          return (
            <div key={item.key} className="rounded-2xl bg-paper p-3">
              <p className="text-[11px] text-muted">{meta.label}</p>
              <p className="mt-1 text-[15px] font-medium text-ink">
                {meta.format(item.current)}
              </p>
              <p className={`mt-0.5 text-[11px] ${tone}`}>
                {item.change === null
                  ? "上期无数据"
                  : `${item.change >= 0 ? "↑" : "↓"} ${Math.abs(item.change)}%`}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** 按记录人展示条数占比；items 为空或 null 时显示空态。 */
function RecorderBars({
  items,
  total,
}: {
  items: ReportRecorder[] | null | undefined;
  total: number;
}) {
  const list = items ?? [];
  if (list.length === 0) {
    return <p className="text-[12px] text-muted">这段时间还没有记录</p>;
  }
  return (
    <div className="space-y-2.5">
      {list.map((item) => {
        const share = total > 0 ? item.count / total : 0;
        return (
          <div key={item.id}>
            <div className="flex items-center justify-between text-[12px]">
              <span className="text-ink">{item.name}</span>
              <span className="text-muted">
                {item.count} 条
                {total > 0 ? ` · ${Math.round(share * 100)}%` : ""}
              </span>
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-paper">
              <div
                className="h-full rounded-full bg-coral"
                style={{ width: `${Math.max(share * 100, item.count > 0 ? 3 : 0)}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** 把统计条目的 key 映射成中文标签，未命中时原样返回。 */
function labelForCounter(key: string): string {
  const labels: Record<string, string> = {
    "breast milk": "母乳",
    formula: "配方奶",
    "fortified breast milk": "强化母乳",
    "solid food": "辅食",
    bottle: "瓶喂",
    "left breast": "左侧亲喂",
    "right breast": "右侧亲喂",
    "both breasts": "双侧亲喂",
    "parent fed": "他人喂",
    "self fed": "自主进食",
    未填写: "未填写",
    yellow: "黄色",
    green: "绿色",
    brown: "棕色",
    black: "黑色",
    red: "红色",
    orange: "橙色",
    white: "白色",
    gray: "灰色",
  };
  return labels[key] ?? key;
}

/**
 * 报表页：按页签展示概览、喂养、睡眠、尿布、趴趴、泵奶、用药与成长的统计。
 * 支持预设区间与自定义日期范围，并可导出当前区间的 CSV。
 */
export function ReportsView({
  childId,
  summary,
  refreshKey,
  canWrite,
  onQuickMeasurement,
  onChildUpdated,
  onToast,
}: {
  childId: string;
  summary: Summary;
  refreshKey: number;
  canWrite: boolean;
  onQuickMeasurement: () => void;
  onChildUpdated: () => void;
  onToast: (message: string) => void;
}) {
  const [tab, setTab] = useState<ReportTab>("overview");
  const [rangeMode, setRangeMode] = useState<RangeMode>("today");
  const [customFrom, setCustomFrom] = useState(() =>
    localDateString(new Date(Date.now() - 6 * 86_400_000)),
  );
  const [customTo, setCustomTo] = useState(() => localDateString());
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");

  // 自定义区间要求起止日期齐全，且结束日期不早于开始日期
  const customInvalid =
    rangeMode === "custom" &&
    (!customFrom || !customTo || customFrom > customTo);
  const todayDate = localDateString();
  const yesterdayDate = previousDateString();
  // 把区间模式转成后端查询参数：自定义用起止日期，其余按天数或单日
  const query: ReportQuery =
    rangeMode === "custom"
      ? { from: customFrom, to: customTo }
      : rangeMode === "today"
        ? { from: todayDate, to: todayDate }
        : rangeMode === "yesterday"
          ? { from: yesterdayDate, to: yesterdayDate }
          : { days: rangeMode };
  const queryKey =
    query.from && query.to ? `${query.from}~${query.to}` : `days:${query.days}`;
  const { data, loading, error } = useCached(
    customInvalid ? null : `reports:v5:${childId}:${queryKey}`,
    () => api.reports(childId, query),
    { revision: refreshKey, ttl: 120_000 },
  );

  // 超过 31 天的日报按周汇总后再画图
  const chartDays = useMemo(() => {
    if (!data) return [];
    return data.daily.length > 31 ? weeklyDays(data.daily) : data.daily;
  }, [data]);

  // 按周汇总时在图表标题上标注粒度，避免误读为每日数据
  const weekly = (data?.daily.length ?? 0) > 31;
  const granularityHint = weekly ? " · 按周汇总" : "";

  // 至少有一类记录的天数，用于计算区间内的记录覆盖率
  const activeDays = useMemo(() => {
    if (!data) return 0;
    return data.daily.filter(
      (day) =>
        day.feeding_count > 0 ||
        day.diaper_count > 0 ||
        day.sleep_minutes > 0 ||
        day.tummy_minutes > 0 ||
        day.pumping_amount > 0 ||
        day.bath_count > 0,
    ).length;
  }, [data]);

  const totals = useMemo(() => {
    if (!data) return null;
    return data.daily.reduce(
      (acc, day) => ({
        feedingCount: acc.feedingCount + day.feeding_count,
        feedingAmount: acc.feedingAmount + day.feeding_amount,
        sleepMinutes: acc.sleepMinutes + day.sleep_minutes,
        diaperWet: acc.diaperWet + day.diaper_wet,
        diaperSolid: acc.diaperSolid + day.diaper_solid,
        tummyMinutes: acc.tummyMinutes + day.tummy_minutes,
        pumpingAmount: acc.pumpingAmount + day.pumping_amount,
        napCount: acc.napCount + day.nap_count,
        bathCount: acc.bathCount + (day.bath_count ?? 0),
      }),
      {
        feedingCount: 0,
        feedingAmount: 0,
        sleepMinutes: 0,
        diaperWet: 0,
        diaperSolid: 0,
        tummyMinutes: 0,
        pumpingAmount: 0,
        napCount: 0,
        bathCount: 0,
      },
    );
  }, [data]);

  const feedingPartsTotal = useMemo(
    () =>
      data?.feeding.by_type.reduce((sum, item) => sum + item.count, 0) ?? 0,
    [data],
  );

  const rangeLabel =
    rangeMode === "custom"
      ? `${customFrom} 至 ${customTo}`
      : ranges.find((range) => range.mode === rangeMode)?.label ?? "";

  const rangeChips = (
    <div className="hide-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-0.5">
      {ranges.map((range) => {
        const active = rangeMode === range.mode;
        return (
          <motion.button
            key={range.mode}
            type="button"
            onClick={() => setRangeMode(range.mode)}
            whileTap={{ scale: 0.95 }}
            transition={springSnappy}
            className={`relative shrink-0 rounded-full border px-3 py-1.5 text-[12px] font-medium ${
              active
                ? "border-transparent text-coral-strong"
                : "border-line bg-surface text-muted"
            }`}
          >
            {active ? (
              <motion.span
                layoutId="report-range"
                transition={springSnappy}
                className="absolute inset-0 rounded-full border border-coral bg-coral-soft"
              />
            ) : null}
            <span className="relative">{range.label}</span>
          </motion.button>
        );
      })}
      <motion.button
        type="button"
        onClick={() => setRangeMode("custom")}
        whileTap={{ scale: 0.95 }}
        transition={springSnappy}
        className={`relative shrink-0 rounded-full border px-3 py-1.5 text-[12px] font-medium ${
          rangeMode === "custom"
            ? "border-transparent text-coral-strong"
            : "border-line bg-surface text-muted"
        }`}
      >
        {rangeMode === "custom" ? (
          <motion.span
            layoutId="report-range"
            transition={springSnappy}
            className="absolute inset-0 rounded-full border border-coral bg-coral-soft"
          />
        ) : null}
        <span className="relative">自定义</span>
      </motion.button>
    </div>
  );

  /** 按当前查询条件导出 CSV，通过临时链接触发下载。 */
  async function exportCsv() {
    if (!data) return;
    setExporting(true);
    setExportError("");
    try {
      const blob = await api.reportsCsv(childId, query);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `小芽报表-${data.range.from}-${data.range.to}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      onToast("CSV 已开始下载");
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : "导出失败，请稍后重试",
      );
    } finally {
      setExporting(false);
    }
  }

  if (loading && !data) return <Spinner label="正在整理这段时间" />;

  return (
    <div className="space-y-4">
      <div className="hide-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-0.5 md:flex-wrap md:overflow-visible">
        {tabs.map((item) => {
          const active = tab === item.key;
          return (
            <motion.button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              whileTap={{ scale: 0.95 }}
              transition={springSnappy}
              className={`relative shrink-0 rounded-full border px-4 py-1.5 text-[13px] font-medium ${
                active
                  ? "border-transparent text-paper"
                  : "border-line bg-surface text-muted"
              }`}
            >
              {active ? (
                <motion.span
                  layoutId="report-tab"
                  transition={springSnappy}
                  className="absolute inset-0 rounded-full bg-ink"
                />
              ) : null}
              <span className="relative">{item.label}</span>
            </motion.button>
          );
        })}
      </div>

      <motion.div
        key={tab}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={easeOut}
        className="space-y-4"
      >
      {tab !== "growth" ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1 basis-full sm:basis-auto">
              {rangeChips}
            </div>
            <button
              type="button"
              onClick={() => void exportCsv()}
              disabled={!data || exporting || customInvalid}
              className="ml-auto shrink-0 rounded-full border border-line bg-surface px-3 py-1.5 text-[12px] font-medium text-ink disabled:opacity-50"
            >
              {exporting ? "导出中…" : "导出 CSV"}
            </button>
          </div>
          {rangeMode === "custom" ? (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center lg:max-w-[520px]">
              <DateField
                value={customFrom}
                onChange={setCustomFrom}
                title="开始日期"
                max={customTo || undefined}
                className="min-w-0 flex-1"
              />
              <span className="hidden shrink-0 text-[12px] text-muted sm:block">
                至
              </span>
              <DateField
                value={customTo}
                onChange={setCustomTo}
                title="结束日期"
                min={customFrom || undefined}
                max={localDateString()}
                className="min-w-0 flex-1"
              />
            </div>
          ) : null}
          {customInvalid ? (
            <p className="text-[11px] text-coral">结束日期不能早于开始日期</p>
          ) : null}
          {exportError ? (
            <p className="text-[11px] text-coral">{exportError}</p>
          ) : null}
        </div>
      ) : null}

      {tab === "growth" ? (
        <GrowthView
          child={summary.child}
          refreshKey={refreshKey}
          canWrite={canWrite}
          onQuickMeasurement={onQuickMeasurement}
          onChildUpdated={onChildUpdated}
        />
      ) : null}

      {!data && tab !== "growth" ? (
        <p className="card p-4 text-[13px] text-coral">
          {customInvalid
            ? "请选择有效的日期范围"
            : error || "读取报表失败，请稍后再试"}
        </p>
      ) : null}

      {data && totals && tab === "overview" ? (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatCard
              label="喂养"
              value={<AnimatedNumber value={data.feeding.count} suffix=" 次" />}
              hint={
                data.feeding.amount > 0
                  ? `${formatAmount(data.feeding.amount)} ml${
                      (data.feeding.estimated_amount ?? 0) > 0
                        ? `（含亲喂估算 ${formatAmount(data.feeding.estimated_amount)}）`
                        : ""
                    } · 日均 ${formatAmount(data.feeding.avg_count_per_day)} 次`
                  : "未记录奶量"
              }
              icon={BottleIcon}
              tone="bg-coral-soft text-coral"
            />
            <StatCard
              label="睡眠"
              value={durationLabel(data.sleep.avg_minutes_per_day)}
              hint={`日均 · 共 ${durationLabel(data.sleep.total_minutes)}`}
              icon={MoonIcon}
              tone="bg-butter-soft text-butter"
            />
            <StatCard
              label="尿布"
              value={<AnimatedNumber value={data.diaper.count} suffix=" 次" />}
              hint={`湿 ${totals.diaperWet} · 便 ${totals.diaperSolid} · 日均 ${formatAmount(data.diaper.count / data.range.days)} 次`}
              icon={DiaperIcon}
              tone="bg-sky-soft text-sky"
            />
            <StatCard
              label="趴趴"
              value={<AnimatedNumber value={totals.tummyMinutes} suffix=" 分" />}
              hint={`${data.tummy.sessions} 次 · 日均 ${Math.round(totals.tummyMinutes / data.range.days)} 分`}
              icon={SproutIcon}
              tone="bg-sage-soft text-sage"
            />
          </div>

          <CompareCard
            compare={data.compare}
            daily={data.daily}
            days={data.range.days}
          />

          <FeedingTypesCard
            items={data.feeding.by_type}
            total={feedingPartsTotal}
            estimatedAmount={data.feeding.estimated_amount ?? 0}
          />

          <div className="grid gap-4 lg:grid-cols-2">
            <DayBars
              days={chartDays}
              title="每日喂养次数"
              hint={`${rangeLabel} · 合计 ${data.feeding.count} 次${granularityHint}`}
              series={[{ key: "feeding_count", label: "喂养", tone: "bg-coral" }]}
            />
            <DayBars
              days={chartDays}
              title="每日奶量"
              hint={`共 ${formatAmount(data.feeding.amount)} ml${
                (data.feeding.estimated_amount ?? 0) > 0
                  ? ` · 其中亲喂估算 ${formatAmount(data.feeding.estimated_amount)} ml`
                  : ""
              } · 日均 ${formatAmount(data.feeding.avg_amount_per_day)} ml${granularityHint}`}
              series={[{ key: "feeding_amount", label: "奶量", tone: "bg-coral" }]}
              formatValue={(value) => `${formatAmount(value)} ml`}
            />
            <DayBars
              days={chartDays}
              title="每日睡眠"
              hint={`日均 ${durationLabel(data.sleep.avg_minutes_per_day)}${granularityHint}`}
              series={[
                { key: "night_minutes", label: "夜间", tone: "bg-butter" },
                { key: "nap_minutes", label: "小睡", tone: "bg-butter/45" },
              ]}
            />
            <DayBars
              days={chartDays}
              title="每日尿布"
              hint={`共 ${data.diaper.count} 次 · 湿 ${totals.diaperWet} · 便 ${totals.diaperSolid}${granularityHint}`}
              series={[{ key: "diaper_count", label: "尿布", tone: "bg-sky" }]}
            />
            <DayBars
              days={chartDays}
              title="每日趴趴"
              hint={`共 ${durationLabel(data.tummy.minutes)} · ${data.tummy.sessions} 次${granularityHint}`}
              series={[{ key: "tummy_minutes", label: "趴趴", tone: "bg-sage" }]}
            />
            <DayBars
              days={chartDays}
              title="每日泵奶"
              hint={
                data.pumping.sessions > 0
                  ? `共 ${formatAmount(data.pumping.amount)} ml · ${data.pumping.sessions} 次${granularityHint}`
                  : "这段时间没有泵奶记录"
              }
              series={[{ key: "pumping_amount", label: "泵奶", tone: "bg-sky" }]}
              formatValue={(value) => `${formatAmount(value)} ml`}
            />
            <div className="card p-4 lg:col-span-2">
              <p className="text-[13px] font-medium text-ink">这段时间的零碎</p>
              <div className="mt-3 grid grid-cols-2 gap-3 text-[12px] md:grid-cols-3">
                <div className="rounded-2xl bg-paper p-3">
                  <p className="text-muted">用药</p>
                  <p className="mt-1 text-[15px] font-medium text-ink">
                    {data.medication.count > 0
                      ? `${data.medication.count} 次`
                      : "没有记录"}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-muted">
                    {data.medication.items[0]?.name || "—"}
                  </p>
                </div>
                <div className="rounded-2xl bg-paper p-3">
                  <p className="text-muted">洗澡</p>
                  <p className="mt-1 text-[15px] font-medium text-ink">
                    {totals.bathCount > 0
                      ? `${totals.bathCount} 次`
                      : "没有记录"}
                  </p>
                  <p className="mt-0.5 text-[11px] text-muted">
                    {totals.bathCount > 0
                      ? `日均 ${formatAmount(totals.bathCount / data.range.days)} 次`
                      : "—"}
                  </p>
                </div>
                <div className="rounded-2xl bg-paper p-3">
                  <p className="text-muted">有记录的天数</p>
                  <p className="mt-1 text-[15px] font-medium text-ink">
                    {activeDays} / {data.range.days} 天
                  </p>
                  <p className="mt-0.5 text-[11px] text-muted">
                    {activeDays > 0
                      ? `覆盖率 ${Math.round((activeDays / data.range.days) * 100)}%`
                      : "这段时间还没有记录"}
                  </p>
                </div>
              </div>
            </div>

            <div className="card p-4 lg:col-span-2">
              <div className="flex items-center justify-between gap-3">
                <p className="text-[13px] font-medium text-ink">谁在记录</p>
                <p className="text-[11px] text-muted">
                  共 {data.recorders?.total ?? 0} 条
                </p>
              </div>
              <div className="mt-3">
                <RecorderBars
                  items={data.recorders?.items}
                  total={data.recorders?.total ?? 0}
                />
              </div>
            </div>
          </div>
        </>
      ) : null}

      {data && tab === "feeding" ? (
        <div className="grid grid-cols-2 gap-3 lg:gap-4">
          <StatCard
            label="总喂养"
            value={`${data.feeding.count} 次`}
            hint={
              data.feeding.amount > 0
                ? `${formatAmount(data.feeding.amount)} ml${
                    (data.feeding.estimated_amount ?? 0) > 0
                      ? `（含亲喂估算 ${formatAmount(data.feeding.estimated_amount)}）`
                      : ""
                  } · 日均 ${formatAmount(data.feeding.avg_count_per_day)} 次`
                : "未记录奶量"
            }
            icon={BottleIcon}
            tone="bg-coral-soft text-coral"
          />
          <StatCard
            label="每次平均"
            value={
              data.feeding.avg_amount > 0
                ? `${formatAmount(data.feeding.avg_amount)} ml`
                : "—"
            }
            hint={
              data.feeding.amount_count > 0
                ? `${data.feeding.amount_count} 次有奶量${
                    (data.feeding.estimated_count ?? 0) > 0
                      ? `（含 ${data.feeding.estimated_count} 次亲喂估算）`
                      : ""
                  } · 日均 ${formatAmount(data.feeding.avg_amount_per_day)} ml`
                : "还没有奶量记录"
            }
            icon={BottleIcon}
            tone="bg-coral-soft text-coral"
          />
          <StatCard
            label="平均间隔"
            value={
              data.feeding.avg_interval_minutes > 0
                ? `${data.feeding.avg_interval_minutes} 分`
                : "—"
            }
            hint={`中位 ${data.feeding.median_interval_minutes || "—"} 分`}
            icon={ChartIcon}
            tone="bg-sage-soft text-sage"
          />
          <StatCard
            label="夜间喂养"
            value={`${data.feeding.night_count} 次`}
            hint={`22–6 点 · ${formatAmount(data.feeding.night_amount)} ml · 每晚 ${formatAmount(data.feeding.night_avg_count)} 次`}
            icon={MoonIcon}
            tone="bg-butter-soft text-butter"
          />

          <div className="col-span-2 lg:col-span-1">
            <HourHistogram
              hours={data.feeding.by_hour}
              title="一天里什么时候吃"
              hint="按开始时间统计，帮助找作息规律"
              tone="bg-coral"
            />
          </div>

          <div className="col-span-2 lg:col-span-1">
            <IntervalBars
              buckets={data.feeding.by_interval}
              timedCount={data.feeding.timed_count}
              avgMinutes={data.feeding.avg_minutes}
            />
          </div>

          <div className="card col-span-2 p-4 lg:col-span-1">
            <p className="mb-3 text-[13px] font-medium text-ink">吃了什么</p>
            <Breakdown
              items={data.feeding.by_type}
              total={feedingPartsTotal}
              unit="ml"
              tone="bg-coral"
              toneFor={feedingTone}
              emptyText="这段时间还没有喂养记录"
            />
            {(data.feeding.estimated_amount ?? 0) > 0 ? (
              <p className="mt-3 text-[11px] leading-5 text-muted">
                母乳一栏含按时长估算的 {formatAmount(data.feeding.estimated_amount)} ml。
              </p>
            ) : null}
          </div>

          <div className="card col-span-2 p-4 lg:col-span-1">
            <p className="mb-1 text-[13px] font-medium text-ink">怎么吃的</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {data.feeding.by_method.length === 0 ? (
                <p className="text-[12px] text-muted">没有记录</p>
              ) : (
                data.feeding.by_method.map((item) => (
                  <span
                    key={item.key}
                    className="rounded-full bg-paper px-3 py-1.5 text-[12px] text-ink"
                  >
                    {labelForCounter(item.key)}
                    <span className="ml-1.5 text-muted">{item.count}</span>
                  </span>
                ))
              )}
            </div>
          </div>
        </div>
      ) : null}

      {data && tab === "sleep" ? (
        <div className="grid grid-cols-2 gap-3 lg:gap-4">
          <StatCard
            label="总睡眠"
            value={durationLabel(data.sleep.total_minutes)}
            hint={`日均 ${durationLabel(data.sleep.avg_minutes_per_day)} · 最长一觉 ${durationLabel(data.sleep.longest_minutes)}`}
            icon={MoonIcon}
            tone="bg-butter-soft text-butter"
          />
          <StatCard
            label="夜间最长"
            value={durationLabel(data.sleep.longest_night_minutes)}
            hint={`夜间共 ${durationLabel(data.sleep.night_minutes)}`}
            icon={MoonIcon}
            tone="bg-butter-soft text-butter"
          />

          <div className="col-span-2 lg:col-span-1">
            <DayBars
              days={chartDays}
              title="每天睡多久"
              hint={`夜间 ${durationLabel(data.sleep.night_minutes)} · 小睡 ${durationLabel(
                data.sleep.nap_minutes,
              )}${granularityHint}`}
              series={[
                { key: "night_minutes", label: "夜间", tone: "bg-butter" },
                { key: "nap_minutes", label: "小睡", tone: "bg-butter/45" },
              ]}
            />
          </div>

          <div className="col-span-2 lg:col-span-1">
            <HourHistogram
              hours={data.sleep.by_hour}
              title="什么时候入睡"
              hint="按每次睡眠的开始时间统计"
              tone="bg-butter"
            />
          </div>

          <StatCard
            label="平均入睡"
            value={data.sleep.avg_bedtime || "—"}
            hint={`平均起床 ${data.sleep.avg_wake || "—"}`}
            icon={MoonIcon}
            tone="bg-butter-soft text-butter"
          />
          <StatCard
            label="夜醒"
            value={`${data.sleep.night_wakings} 次`}
            hint={
              data.sleep.nights > 0
                ? `共 ${data.sleep.nights} 个夜晚 · 每晚约 ${Math.round((data.sleep.night_wakings / data.sleep.nights) * 10) / 10} 次`
                : "还没有夜间睡眠记录"
            }
            icon={ChartIcon}
            tone="bg-sage-soft text-sage"
          />
          <StatCard
            label="小睡"
            value={`${data.sleep.nap_count} 次`}
            hint={`平均 ${durationLabel(data.sleep.avg_nap_minutes)}`}
            icon={MoonIcon}
            tone="bg-butter-soft text-butter"
          />
          <StatCard
            label="夜觉占比"
            value={
              data.sleep.total_minutes > 0
                ? `${Math.round(
                    (data.sleep.night_minutes / data.sleep.total_minutes) * 100,
                  )}%`
                : "—"
            }
            hint="夜间睡眠 / 总睡眠"
            icon={ChartIcon}
            tone="bg-sage-soft text-sage"
          />
        </div>
      ) : null}

      {data && tab === "diaper" ? (
        <>
          <div className="grid grid-cols-3 gap-2 md:gap-3">
            <StatCard
              label="湿"
              value={`${data.diaper.wet} 次`}
              hint={`日均 ${formatAmount(data.diaper.wet / data.range.days)} 次`}
              icon={DiaperIcon}
              tone="bg-sky-soft text-sky"
            />
            <StatCard
              label="便便"
              value={`${data.diaper.solid} 次`}
              hint={`日均 ${formatAmount(data.diaper.solid / data.range.days)} 次`}
              icon={DiaperIcon}
              tone="bg-butter-soft text-butter"
            />
            <StatCard
              label="湿 + 便"
              value={`${data.diaper.both} 次`}
              hint={
                data.diaper.wet > 0
                  ? `占湿尿布 ${Math.round(
                      (data.diaper.both / data.diaper.wet) * 100,
                    )}%`
                  : "—"
              }
              icon={DiaperIcon}
              tone="bg-coral-soft text-coral"
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <DayBars
              days={chartDays}
              title="每天换几次"
              hint={`合计 ${data.diaper.count} 次 · 日均 ${formatAmount(
                data.diaper.count / data.range.days,
              )} 次${granularityHint}`}
              series={[{ key: "diaper_count", label: "尿布", tone: "bg-sky" }]}
            />

            <div className="card p-4">
              <p className="mb-3 text-[13px] font-medium text-ink">便便颜色</p>
              <div className="flex flex-wrap gap-2">
                {data.diaper.by_color.length === 0 ? (
                  <p className="text-[12px] text-muted">没有记录颜色</p>
                ) : (
                  data.diaper.by_color.map((item) => (
                    <span
                      key={item.key}
                      className="flex items-center gap-1.5 rounded-full bg-paper px-3 py-1.5 text-[12px] text-ink"
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-full border border-line"
                        style={{ background: colorDot(item.key) }}
                      />
                      {labelForCounter(item.key)}
                      <span className="text-muted">{item.count}</span>
                    </span>
                  ))
                )}
              </div>
              <p className="mt-3 text-[11px] leading-5 text-muted">
                颜色只是记录，不是判断。黑便、白便、血便请及时咨询医生。
              </p>
            </div>
          </div>
        </>
      ) : null}

      {data && tab === "tummy" ? (
        <>
          <div className="grid grid-cols-3 gap-2 md:gap-3">
            <StatCard
              label="总趴趴"
              value={durationLabel(data.tummy.minutes)}
              hint={`日均 ${Math.round(data.tummy.minutes / data.range.days)} 分`}
              icon={SproutIcon}
              tone="bg-sage-soft text-sage"
            />
            <StatCard
              label="次数"
              value={`${data.tummy.sessions} 次`}
              hint={`平均 ${durationLabel(data.tummy.avg_minutes)}`}
              icon={SproutIcon}
              tone="bg-sage-soft text-sage"
            />
            <StatCard
              label="最长一次"
              value={durationLabel(data.tummy.longest_minutes)}
              hint="单次趴趴时长"
              icon={SproutIcon}
              tone="bg-sage-soft text-sage"
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <DayBars
              days={chartDays}
              title="每天趴多久"
              hint={`共 ${durationLabel(data.tummy.minutes)}${granularityHint}`}
              series={[{ key: "tummy_minutes", label: "趴趴", tone: "bg-sage" }]}
              formatValue={(value) => durationLabel(value)}
            />
            <HourHistogram
              hours={data.tummy.by_hour}
              title="什么时候趴"
              hint="按每次趴趴的开始时间统计"
              tone="bg-sage"
            />
          </div>
        </>
      ) : null}

      {data && tab === "pumping" ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:gap-4">
            <StatCard
              label="总奶量"
              value={
                data.pumping.amount > 0
                  ? `${formatAmount(data.pumping.amount)} ml`
                  : "—"
              }
              hint={`日均 ${formatAmount(data.pumping.amount / data.range.days)} ml`}
              icon={BottleIcon}
              tone="bg-sky-soft text-sky"
            />
            <StatCard
              label="泵奶次数"
              value={`${data.pumping.sessions} 次`}
              hint={
                data.pumping.sessions > 0
                  ? `每次平均 ${formatAmount(data.pumping.avg_amount)} ml`
                  : "这段时间没有泵奶记录"
              }
              icon={BottleIcon}
              tone="bg-sky-soft text-sky"
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <DayBars
              days={chartDays}
              title="每天泵多少"
              hint={
                data.pumping.sessions > 0
                  ? `共 ${formatAmount(data.pumping.amount)} ml${granularityHint}`
                  : "这段时间没有泵奶记录"
              }
              series={[{ key: "pumping_amount", label: "泵奶", tone: "bg-sky" }]}
              formatValue={(value) => `${formatAmount(value)} ml`}
            />
            <HourHistogram
              hours={data.pumping.by_hour}
              title="什么时候泵奶"
              hint="按每次泵奶的开始时间统计"
              tone="bg-sky"
            />
          </div>
        </>
      ) : null}

      {data && tab === "medication" ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:gap-4">
            <StatCard
              label="用药次数"
              value={`${data.medication.count} 次`}
              hint={
                data.medication.items[0]?.name
                  ? `最多：${data.medication.items[0].name}`
                  : "没有记录"
              }
              icon={NoteIcon}
              tone="bg-coral-soft text-coral"
            />
            <StatCard
              label="用过的药"
              value={`${data.medication.items.length} 种`}
              hint="按使用次数排序"
              icon={NoteIcon}
              tone="bg-coral-soft text-coral"
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <DayBars
              days={chartDays}
              title="每天用药"
              hint={`共 ${data.medication.count} 次${granularityHint}`}
              series={[
                { key: "medication_count", label: "用药", tone: "bg-coral" },
              ]}
            />

            <div className="card p-4">
              <p className="mb-3 text-[13px] font-medium text-ink">用药明细</p>
              {data.medication.items.length === 0 ? (
                <p className="text-[12px] text-muted">
                  这段时间没有用药记录
                </p>
              ) : (
                <div className="space-y-3">
                  {data.medication.items.map((item) => (
                    <div
                      key={item.name}
                      className="flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-[13px] text-ink">
                          {item.name}
                        </p>
                        <p className="mt-0.5 text-[11px] text-muted">
                          最近一次{" "}
                          {item.last_at ? dateTimeLabel(item.last_at) : "—"}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-full bg-paper px-2.5 py-1 text-[11px] text-muted">
                        {item.count} 次
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      ) : null}
      </motion.div>
    </div>
  );
}

/** 把便便颜色 key 映射成展示用的圆点色值。 */
function colorDot(key: string): string {
  const colors: Record<string, string> = {
    yellow: "#f2d06b",
    green: "#8fb98f",
    brown: "#a9825f",
    black: "#3b3434",
    red: "#d96a5f",
    orange: "#e8a35c",
    white: "#f4f1ec",
    gray: "#a8a19a",
  };
  return colors[key] ?? "#d8cfc2";
}
