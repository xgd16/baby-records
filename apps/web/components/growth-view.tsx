"use client";

import { useMemo, useState } from "react";
import { motion } from "motion/react";
import { api } from "@/lib/api";
import { alertDialog, confirmDialog } from "@/lib/dialog";
import { useCached } from "@/lib/use-cached";
import { dateLabel } from "@/lib/format";
import { springSoft } from "@/lib/motion";
import type {
  GrowthCurvePoint,
  GrowthData,
  GrowthMetric,
  GrowthMetricKind,
  GrowthPoint,
} from "@/lib/types";
import { ScaleIcon } from "./icons";
import { SectionTitle, Spinner } from "./ui";

const metricOptions: { kind: GrowthMetricKind; label: string }[] = [
  { kind: "weight", label: "体重" },
  { kind: "height", label: "身高" },
  { kind: "head_circumference", label: "头围" },
];

const VIEW_W = 340;
const VIEW_H = 210;
const PAD = { top: 14, right: 12, bottom: 26, left: 38 };
/** 超过 6 个标准差基本可以视为录入错误（单位、少打一位等）。 */
const OUTLIER_Z = 6;

/** z 分数绝对值超过阈值即视为录入错误；没有 z 分数时按正常值处理。 */
function isOutlier(point: GrowthPoint): boolean {
  return point.z != null && Math.abs(point.z) > OUTLIER_Z;
}

/** 数值统一保留一位小数。 */
function fmtValue(value: number): string {
  return value.toFixed(1);
}

/** 按 1/2/5 × 10^n 的整齐步长生成纵轴刻度，避免刻度值杂乱。 */
function niceTicks(min: number, max: number, count = 4): number[] {
  const span = max - min || 1;
  const raw = span / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
  const start = Math.ceil(min / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= max + 1e-9; v += step) {
    ticks.push(Math.round(v * 100) / 100);
  }
  return ticks;
}

/** 把曲线点串成 SVG path：首点用 M 起笔，其余用 L 连线。 */
function linePath(
  points: GrowthCurvePoint[],
  x: (age: number) => number,
  y: (value: number) => number,
): string {
  return points
    .map((p, i) => `${i === 0 ? "M" : "L"}${x(p.age_days).toFixed(1)} ${y(p.value).toFixed(1)}`)
    .join(" ");
}

/** 绘制单个指标的 WHO 参考带与宝宝的测量折线。 */
function GrowthChart({ metric }: { metric: GrowthMetric }) {
  const { points, curves } = metric;
  // 极端值（比如把 33.9 打成 9.3）单独提示，不参与坐标范围计算，
  // 否则一条录入错误会把整条 WHO 参考带压成一条窄缝。
  const chartPoints = useMemo(
    () =>
      points.filter((point) => point.age_days >= 0 && !isOutlier(point)),
    [points],
  );

  const xMax = useMemo(() => {
    const latest = chartPoints.length
      ? chartPoints[chartPoints.length - 1].age_days
      : 0;
    return Math.max(latest + 30, 120);
  }, [chartPoints]);

  const { x, y, yMin, yMax } = useMemo(() => {
    const plotW = VIEW_W - PAD.left - PAD.right;
    const plotH = VIEW_H - PAD.top - PAD.bottom;
    const xs = (age: number) => PAD.left + (age / xMax) * plotW;

    const visible = (curve: GrowthCurvePoint[]) =>
      curve.filter((p) => p.age_days <= xMax);

    const values: number[] = [];
    for (const key of ["p3", "p97"]) {
      for (const p of visible(curves[key] ?? [])) values.push(p.value);
    }
    for (const p of chartPoints) values.push(p.value);
    const min = values.length ? Math.min(...values) : 0;
    const max = values.length ? Math.max(...values) : 1;
    const pad = (max - min || 1) * 0.08;
    const lo = Math.max(0, min - pad);
    const hi = max + pad;
    const ys = (value: number) =>
      PAD.top + (1 - (value - lo) / (hi - lo || 1)) * plotH;

    return { x: xs, y: ys, yMin: lo, yMax: hi };
  }, [chartPoints, curves, xMax]);

  // 外侧参考带：沿 P97 正向、P3 反向闭合，覆盖 WHO 常见范围。
  const bandPath = useMemo(() => {
    const p3 = (curves.p3 ?? []).filter((p) => p.age_days <= xMax);
    const p97 = (curves.p97 ?? []).filter((p) => p.age_days <= xMax);
    if (!p3.length || !p97.length) return "";
    const forward = p97.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.age_days).toFixed(1)} ${y(p.value).toFixed(1)}`);
    const backward = [...p3]
      .reverse()
      .map((p) => `L${x(p.age_days).toFixed(1)} ${y(p.value).toFixed(1)}`);
    return `${forward.join(" ")} ${backward.join(" ")} Z`;
  }, [curves, xMax, x, y]);

  // 内侧参考带：P85 正向加 P15 反向闭合，表示更集中的区间。
  const innerBandPath = useMemo(() => {
    const p15 = (curves.p15 ?? []).filter((p) => p.age_days <= xMax);
    const p85 = (curves.p85 ?? []).filter((p) => p.age_days <= xMax);
    if (!p15.length || !p85.length) return "";
    const forward = p85.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.age_days).toFixed(1)} ${y(p.value).toFixed(1)}`);
    const backward = [...p15]
      .reverse()
      .map((p) => `L${x(p.age_days).toFixed(1)} ${y(p.value).toFixed(1)}`);
    return `${forward.join(" ")} ${backward.join(" ")} Z`;
  }, [curves, xMax, x, y]);

  // 中位数曲线用虚线单独绘制。
  const medianPath = useMemo(() => {
    const p50 = (curves.p50 ?? []).filter((p) => p.age_days <= xMax);
    return p50.length ? linePath(p50, x, y) : "";
  }, [curves, xMax, x, y]);

  // 横轴按月龄标注：按平均 30.44 天/月换算；跨度越小刻度越密（1/3/6/12 个月）。
  const monthsMax = xMax / 30.44;
  const monthStep = monthsMax <= 4 ? 1 : monthsMax <= 13 ? 3 : monthsMax <= 25 ? 6 : 12;
  const xTicks: number[] = [];
  for (let m = 0; m <= monthsMax; m += monthStep) {
    xTicks.push(Math.round(m * 30.44));
  }

  // 纵轴刻度取整齐值；宝宝的测量点按时间顺序连成折线。
  const yTicks = niceTicks(yMin, yMax);
  const valueLine = chartPoints
    .map((p, i) => `${i === 0 ? "M" : "L"}${x(p.age_days).toFixed(1)} ${y(p.value).toFixed(1)}`)
    .join(" ");

  return (
    <svg
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      className="w-full"
      role="img"
      aria-label="成长曲线图"
    >
      {/* WHO 参考带：外层 P3–P97，内层 P15–P85，中线 P50 */}
      {bandPath ? (
        <motion.path
          d={bandPath}
          fill="var(--sage-soft)"
          initial={{ opacity: 0 }}
          animate={{ opacity: 0.9 }}
          transition={{ duration: 0.5 }}
        />
      ) : null}
      {innerBandPath ? (
        <motion.path
          d={innerBandPath}
          fill="var(--sage)"
          initial={{ opacity: 0 }}
          animate={{ opacity: 0.16 }}
          transition={{ duration: 0.5, delay: 0.05 }}
        />
      ) : null}
      {medianPath ? (
        <motion.path
          d={medianPath}
          fill="none"
          stroke="var(--sage)"
          strokeWidth={1.4}
          strokeDasharray="4 3"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.5, delay: 0.1 }}
        />
      ) : null}

      {/* 网格线与纵轴刻度 */}
      {yTicks.map((tick) => (
        <g key={`y${tick}`}>
          <line
            x1={PAD.left}
            x2={VIEW_W - PAD.right}
            y1={y(tick)}
            y2={y(tick)}
            stroke="var(--line)"
            strokeWidth={1}
          />
          <text
            x={PAD.left - 5}
            y={y(tick) + 3}
            textAnchor="end"
            fontSize={9}
            fill="var(--muted)"
          >
            {fmtValue(tick)}
          </text>
        </g>
      ))}

      {/* 横轴月龄刻度 */}
      {xTicks.map((tick) => (
        <text
          key={`x${tick}`}
          x={x(tick)}
          y={VIEW_H - 8}
          textAnchor="middle"
          fontSize={9}
          fill="var(--muted)"
        >
          {tick === 0 ? "出生" : `${Math.round(tick / 30.44)}月`}
        </text>
      ))}

      {/* 宝宝的测量点 */}
      {chartPoints.length > 1 ? (
        <motion.path
          key={`${metric.metric}-${points.length}`}
          d={valueLine}
          fill="none"
          stroke="var(--coral)"
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={{ pathLength: 0, opacity: 0 }}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={{ duration: 0.85, ease: "easeOut", delay: 0.1 }}
        />
      ) : null}
      {chartPoints.map((p, index) => (
        <motion.circle
          key={p.entry_id}
          cx={x(p.age_days)}
          cy={y(p.value)}
          r={3.4}
          fill="var(--coral)"
          stroke="var(--surface)"
          strokeWidth={1.2}
          initial={{ opacity: 0, scale: 0 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ ...springSoft, delay: 0.25 + index * 0.04 }}
          style={{ transformBox: "fill-box", transformOrigin: "center" }}
        >
          <title>
            {`${dateLabel(p.date)} · ${fmtValue(p.value)}${metric.unit}${
              p.percentile != null ? ` · 第 ${Math.round(p.percentile)} 百分位` : ""
            }`}
          </title>
        </motion.circle>
      ))}
    </svg>
  );
}

/** 按百分位给出提示文案与配色：极端值建议就医，边缘值先观察。 */
function percentileTone(percentile: number | null): {
  text: string;
  className: string;
} {
  if (percentile == null) {
    return { text: "暂时算不出百分位", className: "text-muted" };
  }
  const p = percentile;
  // P3–P97 是常见范围，不等于「异常」。单次略高/略低先观察，
  // 只有非常极端的值才用「建议咨询医生」的措辞。
  if (p < 0.5 || p > 99.5) {
    return {
      text: "明显偏离 WHO 参考范围，建议咨询医生",
      className: "text-coral",
    };
  }
  if (p < 3) {
    return {
      text: "略低于 WHO 常见范围（P3），单次测量先观察，下次体检可以问一下医生",
      className: "text-butter",
    };
  }
  if (p > 97) {
    return {
      text: "略高于 WHO 常见范围（P97），单次测量先观察，下次体检可以问一下医生",
      className: "text-butter",
    };
  }
  if (p < 15 || p > 85) {
    return { text: "接近参考范围边缘，继续观察", className: "text-butter" };
  }
  return { text: "在正常范围内", className: "text-sage" };
}

/** 成长曲线页：展示 WHO 参考带与百分位，支持性别设置、校正月龄和测量记录管理。 */
export function GrowthView({
  child,
  refreshKey,
  canWrite,
  onQuickMeasurement,
  onChildUpdated,
}: {
  child: GrowthData["child"];
  refreshKey: number;
  canWrite: boolean;
  onQuickMeasurement: () => void;
  onChildUpdated: () => void;
}) {
  const [metricKind, setMetricKind] = useState<GrowthMetricKind>("weight");
  const [correctedOn, setCorrectedOn] = useState(true);
  const [savingSex, setSavingSex] = useState(false);

  // 预产期晚于出生日期即视为早产，可选择按校正月龄计算或关闭校正。
  const premature =
    !!child.due_date && !!child.birth_date && child.due_date > child.birth_date;
  const corrected = premature ? (correctedOn ? "auto" : "false") : "raw";

  // 缓存键带上校正方式，切换开关时按对应口径重新拉取数据。
  const {
    data,
    loading,
    refresh: load,
  } = useCached(
    `growth:${child.id}:${corrected}`,
    () =>
      api.growth(
        child.id,
        premature ? (correctedOn ? "auto" : "false") : undefined,
      ),
    { revision: refreshKey, ttl: 120_000 },
  );

  const metric = useMemo<GrowthMetric | null>(() => {
    if (!data) return null;
    return data.metrics.find((m) => m.metric === metricKind) ?? null;
  }, [data, metricKind]);

  /** 保存宝宝性别并刷新数据；WHO 曲线分男女，性别是计算百分位的前提。 */
  async function setSex(sex: string) {
    if (savingSex) return;
    setSavingSex(true);
    try {
      await api.updateChild(child.id, { sex });
      onChildUpdated();
      await load();
    } catch (e) {
      void alertDialog((e as Error).message);
    } finally {
      setSavingSex(false);
    }
  }

  /** 二次确认后删除一条测量记录并刷新曲线。 */
  async function removePoint(entryId: string) {
    const ok = await confirmDialog({
      title: "删除这次测量？",
      content: "删除后无法恢复。",
      confirmText: "删除",
      danger: true,
    });
    if (!ok) return;
    try {
      await api.deleteEntry(entryId);
      await load();
    } catch (e) {
      void alertDialog((e as Error).message);
    }
  }

  if (loading && !data) return <Spinner label="正在画成长曲线" />;

  const sexMissing = data?.sex_missing ?? false;
  const recent = metric ? [...metric.points].reverse().slice(0, 5) : [];
  // 离群点单独列出提醒修正；它们已被排除在绘图数据之外。
  const outliers = metric
    ? metric.points.filter((point) => point.age_days >= 0 && isOutlier(point))
    : [];
  const latestOutlier = metric?.latest ? isOutlier(metric.latest) : false;
  // 出生前的测量只保留记录，不参与 WHO 出生后百分位计算。
  const latestPrenatal = metric?.latest ? metric.latest.age_days < 0 : false;
  const prenatalCount = metric
    ? metric.points.filter((point) => point.age_days < 0).length
    : 0;

  return (
    <div className="space-y-4">
      <SectionTitle>成长曲线</SectionTitle>

      {sexMissing ? (
        <div className="card p-4">
          <p className="text-[13px] font-medium text-ink">
            先告诉小芽宝宝是男孩还是女孩
          </p>
          <p className="mt-1 text-[12px] leading-5 text-muted">
            WHO 标准分男女两套曲线，填好后才能算出准确的百分位。
          </p>
          {canWrite ? (
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                disabled={savingSex}
                onClick={() => void setSex("female")}
                className="tap rounded-full border border-line bg-surface px-4 py-2 text-[13px] text-ink"
              >
                女宝宝
              </button>
              <button
                type="button"
                disabled={savingSex}
                onClick={() => void setSex("male")}
                className="tap rounded-full border border-line bg-surface px-4 py-2 text-[13px] text-ink"
              >
                男宝宝
              </button>
            </div>
          ) : (
            <p className="mt-2 text-[12px] text-butter">
              请让家庭管理员在「家庭」页填写性别。
            </p>
          )}
        </div>
      ) : null}

      {premature && data ? (
        <label className="card flex items-center justify-between p-4">
          <span>
            <span className="block text-[13px] font-medium text-ink">
              按校正月龄参考
            </span>
            <span className="mt-0.5 block text-[12px] text-muted">
              早产 {data.correction_days} 天，曲线会向后校正
            </span>
          </span>
          <input
            type="checkbox"
            checked={correctedOn}
            onChange={(e) => setCorrectedOn(e.target.checked)}
            className="h-5 w-9 accent-[var(--coral)]"
          />
        </label>
      ) : null}

      <div className="flex gap-2">
        {metricOptions.map((option) => {
          const active = option.kind === metricKind;
          return (
            <button
              key={option.kind}
              type="button"
              onClick={() => setMetricKind(option.kind)}
              className={`tap flex-1 rounded-full border px-3.5 py-2 text-[13px] font-medium ${
                active
                  ? "border-coral bg-coral-soft text-coral"
                  : "border-line bg-surface text-muted"
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-start">
        <div className="space-y-4">
          {metric && metric.latest ? (
            <div className="card p-4">
              <div className="flex items-end justify-between">
                <div>
                  <p className="text-[12px] text-muted">最近一次</p>
                  <p className="display mt-1 text-[30px] font-semibold leading-none text-ink">
                    {fmtValue(metric.latest.value)}
                    <span className="ml-1 text-[14px] font-medium text-muted">
                      {metric.unit}
                    </span>
                  </p>
                  <p className="mt-2 text-[12px] text-muted">
                    {dateLabel(metric.latest.date)}
                    {data?.corrected ? " · 校正月龄" : ""}
                  </p>
                </div>
                <div className="text-right">
                  <p className="display text-[22px] font-semibold leading-none text-ink">
                    {latestPrenatal
                      ? "—"
                      : metric.latest.percentile != null
                        ? `P${Math.round(metric.latest.percentile)}`
                        : "—"}
                  </p>
                  <p className="mt-1.5 text-[11px] text-muted">
                    {latestPrenatal ? "出生前测量" : "WHO 百分位"}
                  </p>
                </div>
              </div>
              <p
                className={`mt-3 rounded-2xl bg-paper px-3.5 py-2.5 text-[12px] ${
                  latestPrenatal
                    ? "text-muted"
                    : latestOutlier
                      ? "text-coral"
                      : percentileTone(metric.latest.percentile).className
                }`}
              >
                {latestPrenatal
                  ? "这条记录在出生前，WHO 出生后标准从出生当天开始，不计入百分位"
                  : latestOutlier
                    ? "这个数值明显偏离 WHO 参考范围，可能是录入错误，请先检查"
                    : percentileTone(metric.latest.percentile).text}
              </p>
            </div>
          ) : null}

          {metric && outliers.length > 0 ? (
            <div className="card border border-coral/30 bg-coral-soft p-4">
              <p className="text-[13px] font-semibold text-coral">
                有测量值明显偏离 WHO 参考范围
              </p>
              <p className="mt-1 text-[12px] leading-5 text-muted">
                可能是数值少打了一位或单位填错了。这些点没有画进曲线，避免把参考范围压扁：
              </p>
              <ul className="mt-2 space-y-1">
                {outliers.map((point) => (
                  <li key={point.entry_id} className="text-[12px] text-ink">
                    {dateLabel(point.date)} · {fmtValue(point.value)}
                    {metric.unit}
                    <span className="ml-1 text-muted">
                      （{point.z != null && point.z < 0 ? "低于" : "高于"}参考范围）
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-[11px] leading-5 text-muted">
                在时间线里修正这条记录，或在下方「最近测量」里删除，曲线范围会恢复正常。
              </p>
            </div>
          ) : null}

          <div className="card p-3 pb-2">
            {metric && metric.points.length > 0 ? (
              <GrowthChart metric={metric} />
            ) : (
              <div className="flex flex-col items-center px-4 py-8 text-center">
                <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-[22px] bg-sage-soft text-sage">
                  <ScaleIcon size={26} />
                </div>
                <p className="text-[14px] font-medium text-ink">
                  还没有测量记录
                </p>
                <p className="mt-1 max-w-[240px] text-[12px] leading-5 text-muted">
                  记一次体重、身高或头围，这里就会长出参考曲线和百分位。
                </p>
              </div>
            )}
            <div className="mt-1 flex items-center justify-center gap-4 text-[10px] text-muted">
              <span className="flex items-center gap-1">
                <span className="inline-block h-2 w-4 rounded-sm bg-[var(--sage-soft)]" />
                P3–P97
              </span>
              <span className="flex items-center gap-1">
                <span className="inline-block h-2 w-4 rounded-sm bg-[var(--sage)] opacity-40" />
                P15–P85
              </span>
              <span className="flex items-center gap-1">
                <span className="inline-block h-0.5 w-4 bg-[var(--coral)]" />
                宝宝
              </span>
            </div>
            {prenatalCount > 0 ? (
              <p className="mt-1 text-center text-[10px] leading-4 text-muted">
                有 {prenatalCount} 条出生前测量，只保留记录，不计入 WHO 出生后曲线
              </p>
            ) : null}
          </div>
        </div>

        <div className="space-y-4">
          {recent.length > 0 ? (
            <div className="card divide-y divide-line px-4">
              {recent.map((point) => (
                <div
                  key={point.entry_id}
                  className="flex items-center justify-between gap-3 py-3"
                >
                  <div className="min-w-0">
                    <p className="text-[14px] font-medium text-ink">
                      {fmtValue(point.value)} {metric?.unit}
                    </p>
                    <p className="mt-0.5 text-[12px] text-muted">
                      {dateLabel(point.date)}
                      {point.age_days < 0
                        ? " · 出生前测量"
                        : point.percentile != null
                          ? ` · 第 ${Math.round(point.percentile)} 百分位`
                          : ""}
                    </p>
                  </div>
                  {canWrite ? (
                    <button
                      type="button"
                      onClick={() => void removePoint(point.entry_id)}
                      aria-label="删除测量"
                      className="tap shrink-0 rounded-full border border-line px-3 py-1.5 text-[12px] text-muted"
                    >
                      删除
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}

          {canWrite ? (
            <button
              type="button"
              onClick={onQuickMeasurement}
              className="btn-primary w-full"
            >
              <ScaleIcon size={18} />
              记一次测量
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
