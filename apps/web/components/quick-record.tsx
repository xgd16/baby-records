"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { api } from "@/lib/api";
import { enqueueEntry, isOfflineFailure, isOnline } from "@/lib/offline";
import { easeOut, springSnappy } from "@/lib/motion";
import {
  fromDateTimeInput,
  formatAmount,
  kindLabels,
  medicationUnitLabel,
  medicationUnits,
  toDateTimeInput,
} from "@/lib/format";
import { ageInDays, estimateBreastfeedAmount } from "@/lib/breastfeed";
import type {
  CreateEntryInput,
  Entry,
  EntryKind,
  MedicationOption,
  UpdateEntryInput,
} from "@/lib/types";
import {
  BathIcon,
  BottleIcon,
  CheckIcon,
  DiaperIcon,
  MoonIcon,
  NoteIcon,
  ScaleIcon,
  SproutIcon,
} from "./icons";
import {
  DateTimeField,
  PickerField,
  TextAreaField,
  TextField,
} from "./antd-fields";
import { Sheet } from "./ui";

/** AI 生成或上次记录带入的表单草稿数据。 */
export type QuickDraft = {
  kind: EntryKind;
  started_at?: string;
  ended_at?: string | null;
  amount?: number | null;
  unit?: string;
  data?: Record<string, unknown>;
  note?: string;
};

/** QuickRecord 的入参与回调。 */
type Props = {
  open: boolean;
  initialKind: EntryKind;
  initialDraft?: QuickDraft | null;
  childId: string;
  childBirthDate?: string;
  /** 家庭设置开启后，亲喂时会即时显示按时长估算的奶量。 */
  predictBreastfeed?: boolean;
  /** 从已有用药记录归纳出的常用药，新输入的药保存后会自动出现在这里。 */
  medications?: MedicationOption[];
  /** 传入记录时进入修改模式，类型固定，只改内容。 */
  entry?: Entry | null;
  onClose: () => void;
  onCreated: (entry: Entry) => void;
  onUpdated?: (entry: Entry) => void;
  onQueued?: (payload: CreateEntryInput) => void;
};

/** 9 类记录的标签页配置。 */
const tabs: {
  kind: EntryKind;
  label: string;
  icon: typeof BottleIcon;
}[] = [
  { kind: "feeding", label: "喂养", icon: BottleIcon },
  { kind: "diaper", label: "尿布", icon: DiaperIcon },
  { kind: "sleep", label: "睡眠", icon: MoonIcon },
  { kind: "tummy_time", label: "趴趴", icon: SproutIcon },
  { kind: "bath", label: "洗澡", icon: BathIcon },
  { kind: "pumping", label: "泵奶", icon: BottleIcon },
  { kind: "medication", label: "用药", icon: NoteIcon },
  { kind: "note", label: "备注", icon: NoteIcon },
  { kind: "measurement", label: "测量", icon: ScaleIcon },
];

const feedingTypes = [
  { value: "breast milk", label: "母乳" },
  { value: "formula", label: "配方奶" },
  { value: "fortified breast milk", label: "强化母乳" },
  { value: "solid food", label: "辅食" },
];

const feedingMethods = [
  { value: "bottle", label: "瓶喂" },
  { value: "left breast", label: "左侧" },
  { value: "right breast", label: "右侧" },
  { value: "both breasts", label: "双侧" },
  { value: "parent fed", label: "他人喂" },
  { value: "self fed", label: "自主进食" },
];

const diaperColors = [
  { value: "", label: "未记录" },
  { value: "yellow", label: "黄色" },
  { value: "green", label: "绿色" },
  { value: "brown", label: "棕色" },
  { value: "black", label: "黑色" },
  { value: "red", label: "红色" },
  { value: "orange", label: "橙色" },
  { value: "white", label: "白色" },
  { value: "gray", label: "灰色" },
];

const bathTypes = [
  { value: "", label: "不记方式" },
  { value: "tub", label: "盆浴" },
  { value: "shower", label: "淋浴" },
  { value: "sponge", label: "擦浴" },
  { value: "hair", label: "洗头" },
];

const measurementTypes = [
  { value: "weight", label: "体重", unit: "kg" },
  { value: "height", label: "身高", unit: "cm" },
  { value: "head_circumference", label: "头围", unit: "cm" },
  { value: "bmi", label: "BMI", unit: "" },
  { value: "temperature", label: "体温", unit: "°C" },
];

/** 宽口径的物理可能范围，只拦截明显的手误/单位错误，不用来评判胖瘦。 */
const measurementLimits: Record<
  string,
  { min: number; max: number; hint: string }
> = {
  weight: { min: 0.2, max: 50, hint: "新生儿一般在 2–4.5 kg" },
  height: { min: 20, max: 160, hint: "新生儿一般在 45–55 cm" },
  head_circumference: { min: 15, max: 65, hint: "新生儿一般在 31–38 cm" },
  bmi: { min: 5, max: 40, hint: "" },
  temperature: { min: 30, max: 45, hint: "一般在 35–42 °C" },
};

/** 校验测量值是否落在宽泛的合理范围，越界时返回提示文案。 */
function measurementError(type: string, value: number): string | null {
  const limit = measurementLimits[type];
  if (!limit || (value >= limit.min && value <= limit.max)) return null;
  const label =
    measurementTypes.find((item) => item.value === type)?.label ?? "测量值";
  return `${label} ${value} 看起来不太对${
    limit.hint ? `，${limit.hint}` : ""
  }。请确认数值和单位。`;
}

/** 常用药按钮文案：药名 + 剂量 + 单位。 */
function medicationOptionLabel(med: MedicationOption): string {
  const dose = formatAmount(med.amount);
  return `${med.name}${dose ? ` · ${dose}${medicationUnitLabel(med.unit)}` : ""}`;
}

const feedingUnits = [
  { value: "ml", label: "ml" },
  { value: "g", label: "g" },
  { value: "oz", label: "oz" },
];

const pumpingUnits = [
  { value: "ml", label: "ml" },
  { value: "oz", label: "oz" },
];

const diaperColorOptions = diaperColors.map((item) => ({
  value: item.value || "none",
  label: item.label,
}));

/** 各类记录的默认开始时间：睡眠往前 1 小时，趴趴/泵奶往前 15 分钟。 */
function defaultStart(kind: EntryKind, now: Date): Date {
  if (kind === "sleep") return new Date(now.getTime() - 60 * 60_000);
  if (kind === "tummy_time" || kind === "pumping") {
    return new Date(now.getTime() - 15 * 60_000);
  }
  return now;
}

/** 只有时段类记录（睡眠 / 趴趴 / 泵奶）默认填结束时间。 */
function defaultEnd(kind: EntryKind, now: Date): Date | null {
  if (kind === "sleep" || kind === "tummy_time" || kind === "pumping") {
    return now;
  }
  return null;
}

/** 按记录类型给出默认单位，测量项随测量类型变化。 */
function defaultUnit(kind: EntryKind, measurement = "weight"): string {
  switch (kind) {
    case "feeding":
    case "pumping":
      return "ml";
    case "medication":
      return "mg";
    case "measurement":
      return measurementTypes.find((item) => item.value === measurement)?.unit ?? "kg";
    default:
      return "";
  }
}

/** 左侧 / 右侧 / 双侧 表示亲喂；瓶喂不是亲喂。 */
function isDirectBreast(feedType: string, method: string): boolean {
  return (
    feedType === "breast milk" &&
    (method === "left breast" ||
      method === "right breast" ||
      method === "both breasts")
  );
}

/** 把已有记录转换成表单草稿，用于编辑模式。 */
function draftFromEntry(entry: Entry): QuickDraft {
  return {
    kind: entry.kind,
    started_at: entry.started_at,
    ended_at: entry.ended_at,
    amount: entry.amount,
    unit: entry.unit,
    data: entry.data,
    note: entry.note,
  };
}

/** 安全读取 data 中的字符串字段，非字符串返回空串。 */
function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** 安全读取 data 中的布尔字段，仅 true 视为选中。 */
function bool(value: unknown): boolean {
  return value === true;
}

/** 单行胶囊选择器。 */
function Chips<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const pillId = useId();
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((option) => {
        const active = option.value === value;
        return (
          <motion.button
            key={option.value || "empty"}
            type="button"
            onClick={() => onChange(option.value)}
            whileTap={{ scale: 0.94 }}
            transition={springSnappy}
            className={`relative rounded-full border px-3.5 py-2 text-[13px] font-medium ${
              active
                ? "border-transparent text-coral-strong"
                : "border-line bg-surface text-muted"
            }`}
          >
            {active ? (
              <motion.span
                layoutId={pillId}
                transition={springSnappy}
                className="absolute inset-0 rounded-full border border-coral bg-coral-soft"
              />
            ) : null}
            <span className="relative">{option.label}</span>
          </motion.button>
        );
      })}
    </div>
  );
}

/** 表单字段标签。 */
function FieldLabel({ children }: { children: React.ReactNode }) {
  return (
    <label className="mb-1.5 block text-[12px] font-medium text-muted">
      {children}
    </label>
  );
}

/** 快速记录面板：9 类记录共用一套表单，支持新建、编辑与离线排队。 */
export function QuickRecord({
  open,
  initialKind,
  initialDraft,
  childId,
  childBirthDate,
  predictBreastfeed = false,
  medications = [],
  entry,
  onClose,
  onCreated,
  onUpdated,
  onQueued,
}: Props) {
  const editing = !!entry;
  const [kind, setKind] = useState<EntryKind>(initialKind);
  const [startedAt, setStartedAt] = useState("");
  const [endedAt, setEndedAt] = useState("");
  const [amount, setAmount] = useState("");
  const [unit, setUnit] = useState("ml");
  const [supplementAmount, setSupplementAmount] = useState("");
  const [supplementType, setSupplementType] = useState("formula");
  const [note, setNote] = useState("");
  const [feedType, setFeedType] = useState("breast milk");
  const [feedMethod, setFeedMethod] = useState("bottle");
  const [wet, setWet] = useState(true);
  const [solid, setSolid] = useState(false);
  const [color, setColor] = useState("");
  const [nap, setNap] = useState(true);
  const [bathType, setBathType] = useState("");
  const [waterTemp, setWaterTemp] = useState("");
  const [milestone, setMilestone] = useState("");
  const [medName, setMedName] = useState("");
  const [measurement, setMeasurement] = useState("weight");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  /** 面板打开或草稿、编辑目标变化时，把表单重置到对应的初始值。 */
  useEffect(() => {
    if (!open) return;
    const draft = entry ? draftFromEntry(entry) : (initialDraft ?? null);
    const nextKind = draft?.kind ?? initialKind;
    const now = new Date();
    const start = draft?.started_at
      ? new Date(draft.started_at)
      : defaultStart(nextKind, now);
    const end = draft?.ended_at
      ? new Date(draft.ended_at)
      : defaultEnd(nextKind, now);
    const data = draft?.data ?? {};
    const nextMeasurement = str(data.measurement) || "weight";

    // oxlint-disable-next-line react/set-state-in-effect -- 打开 Sheet 时按初始值重置表单
    setKind(nextKind);
    setStartedAt(toDateTimeInput(start));
    setEndedAt(end ? toDateTimeInput(end) : "");
    setAmount(draft?.amount != null ? String(draft.amount) : "");
    setUnit(draft?.unit || defaultUnit(nextKind, nextMeasurement));
    const formulaAmount =
      nextKind === "feeding" && typeof data.formula_amount === "number"
        ? data.formula_amount
        : null;
    const breastMilkAmount =
      nextKind === "feeding" && typeof data.breast_milk_amount === "number"
        ? data.breast_milk_amount
        : null;
    setSupplementAmount(
      formulaAmount !== null
        ? String(formulaAmount)
        : breastMilkAmount !== null
          ? String(breastMilkAmount)
          : "",
    );
    setSupplementType(
      breastMilkAmount !== null && formulaAmount === null
        ? "breast milk"
        : "formula",
    );
    setNote(draft?.note ?? "");
    setFeedType(nextKind === "feeding" ? str(data.type) || "breast milk" : "breast milk");
    setFeedMethod(nextKind === "feeding" ? str(data.method) || "bottle" : "bottle");
    setWet(draft ? bool(data.wet) : true);
    setSolid(draft ? bool(data.solid) : false);
    setColor(str(data.color));
    setNap(draft ? bool(data.nap) : true);
    setBathType(nextKind === "bath" ? str(data.type) : "");
    setWaterTemp(
      nextKind === "bath" && typeof data.water_temp === "number"
        ? String(data.water_temp)
        : "",
    );
    setMilestone(str(data.milestone));
    setMedName(str(data.name));
    setMeasurement(nextMeasurement);
    setError("");
    setSubmitting(false);
  }, [open, initialKind, initialDraft, entry]);

  const measurementUnit = useMemo(
    () => measurementTypes.find((item) => item.value === measurement)?.unit ?? "",
    [measurement],
  );

  const directBreast = kind === "feeding" && isDirectBreast(feedType, feedMethod);

  /** 亲喂估算：仅在设置开启、亲喂方式、有效起止时间与出生日期齐全时计算奶量。 */
  const breastfeedEstimate = useMemo(() => {
    if (!predictBreastfeed || !directBreast || !childBirthDate) return null;
    const startIso = fromDateTimeInput(startedAt);
    const endIso = fromDateTimeInput(endedAt);
    if (!startIso || !endIso) return null;
    const start = new Date(startIso);
    const end = new Date(endIso);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
      return null;
    }
    const minutes = Math.max(1, Math.round((end.getTime() - start.getTime()) / 60_000));
    const age = ageInDays(childBirthDate, start);
    if (age === null) return null;
    const amount = estimateBreastfeedAmount(minutes, age);
    if (amount <= 0) return null;
    return { minutes, amount };
  }, [predictBreastfeed, directBreast, childBirthDate, startedAt, endedAt]);

  /** 切换记录类型时重置相关字段与时间默认值。 */
  function selectKind(next: EntryKind) {
    setKind(next);
    setError("");
    // oxlint-disable-next-line react/purity -- 事件处理里取当前时间，不是渲染期
    const now = new Date();
    setStartedAt(toDateTimeInput(defaultStart(next, now)));
    const end = defaultEnd(next, now);
    setEndedAt(end ? toDateTimeInput(end) : "");
    setAmount("");
    setUnit(defaultUnit(next, measurement));
    setSupplementAmount("");
    setSupplementType("formula");
    setBathType("");
    setWaterTemp("");
  }

  /** 常用药中出现但不在预设列表里的单位，追加到单位选项。 */
  const medicationUnitOptions = useMemo(() => {
    const extra = medications
      .map((med) => med.unit)
      .filter(
        (value) => value && !medicationUnits.some((item) => item.value === value),
      )
      .map((value) => ({ value, label: value }));
    return [...medicationUnits, ...extra];
  }, [medications]);

  /** 切换测量项时联动单位，BMI 不带单位。 */
  function selectMeasurement(next: string) {
    setMeasurement(next);
    const nextUnit = measurementTypes.find((item) => item.value === next)?.unit ?? "";
    if (!amount) setUnit(nextUnit);
    else if (next === "bmi") setUnit("");
    else setUnit(nextUnit);
  }

  /** 点选常用药时回填药名、剂量和单位。 */
  function selectMedication(med: MedicationOption) {
    setMedName(med.name);
    setAmount(med.amount > 0 ? formatAmount(med.amount) : "");
    setUnit(
      medicationUnitOptions.some((item) => item.value === med.unit)
        ? med.unit
        : "mg",
    );
    setError("");
  }

  /** 提交表单：按类型校验并组装 data；新建可离线入队，编辑必须在线。 */
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");

    const started = fromDateTimeInput(startedAt);
    if (!started) {
      setError("请选择开始时间");
      return;
    }
    const ended = endedAt ? fromDateTimeInput(endedAt) : null;

    let numericAmount: number | null = null;
    if (amount.trim() !== "") {
      numericAmount = Number(amount);
      if (Number.isNaN(numericAmount) || numericAmount < 0) {
        setError("数量格式不正确");
        return;
      }
    }

    let numericSupplement: number | null = null;
    if (directBreast && supplementAmount.trim() !== "") {
      numericSupplement = Number(supplementAmount);
      if (Number.isNaN(numericSupplement) || numericSupplement <= 0) {
        setError("另外喝的量格式不正确");
        return;
      }
    }
    // 亲喂本身没有毫升数，另外喝的奶粉/母乳单独放在 data 里。
    if (directBreast) {
      numericAmount = null;
    }

    let numericTemp: number | null = null;
    if (kind === "bath" && waterTemp.trim() !== "") {
      numericTemp = Number(waterTemp);
      if (Number.isNaN(numericTemp) || numericTemp < 30 || numericTemp > 45) {
        setError("水温一般在 30–45°C，请确认数值");
        return;
      }
    }

    if (kind === "diaper" && !wet && !solid) {
      setError("至少选择湿或便");
      return;
    }
    if (kind === "medication" && !medName.trim()) {
      setError("请填写药名");
      return;
    }
    if (kind === "note" && !note.trim()) {
      setError("请写点什么");
      return;
    }
    if (kind === "measurement" && numericAmount === null) {
      setError("请填写测量值");
      return;
    }
    if (kind === "measurement" && numericAmount !== null) {
      const message = measurementError(measurement, numericAmount);
      if (message) {
        setError(message);
        return;
      }
    }
    // 时段类记录必须填写结束时间。
    if (
      (kind === "sleep" || kind === "tummy_time" || kind === "pumping") &&
      !ended
    ) {
      setError("请选择结束时间");
      return;
    }
    // 亲喂靠起止时间计算时长，结束时间必填。
    if (directBreast && !ended) {
      setError("请选择亲喂结束时间，记录喂了多久");
      return;
    }

    // 各类型的特有字段放进 data，金额保留在顶层字段。
    const data: Record<string, unknown> = {};
    switch (kind) {
      case "feeding":
        data.type = feedType;
        data.method = feedMethod;
        if (directBreast) {
          if (numericSupplement !== null) {
            if (supplementType === "breast milk") {
              data.breast_milk_amount = numericSupplement;
              data.breast_milk_unit = "ml";
            } else {
              data.formula_amount = numericSupplement;
              data.formula_unit = "ml";
            }
          }
        } else if (numericAmount !== null) {
          data.amount = numericAmount;
          data.unit = unit;
        }
        break;
      case "diaper":
        data.wet = wet;
        data.solid = solid;
        if (color) data.color = color;
        break;
      case "sleep":
        data.nap = nap;
        break;
      case "tummy_time":
        if (milestone.trim()) data.milestone = milestone.trim();
        break;
      case "bath":
        if (bathType) data.type = bathType;
        if (numericTemp !== null) data.water_temp = numericTemp;
        break;
      case "medication":
        data.name = medName.trim();
        break;
      case "measurement":
        data.measurement = measurement;
        break;
      default:
        break;
    }

    const payload: CreateEntryInput = {
      child_id: childId,
      kind,
      started_at: started,
      ended_at: ended,
      amount: numericAmount,
      unit: directBreast ? "" : unit,
      data,
      note: note.trim(),
    };

    setSubmitting(true);
    try {
      // 编辑模式必须在线；离线新建则进入队列。
      if (entry) {
        if (!isOnline()) {
          setError("离线时不能修改记录，请联网后再试");
          return;
        }
        const update: UpdateEntryInput = {
          started_at: payload.started_at,
          ended_at: payload.ended_at ?? null,
          amount: payload.amount ?? null,
          unit: payload.unit,
          data: payload.data,
          note: payload.note,
        };
        const result = await api.updateEntry(entry.id, update);
        onUpdated?.(result.entry);
        return;
      }
      if (!isOnline()) {
        enqueueEntry(payload);
        onQueued?.(payload);
        return;
      }
      const result = await api.createEntry(payload);
      onCreated(result.entry);
    } catch (err) {
      if (!entry && isOfflineFailure(err)) {
        enqueueEntry(payload);
        onQueued?.(payload);
        return;
      }
      setError(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSubmitting(false);
    }
  }

  /** 需要展示结束时间的记录类型。 */
  const showEnd =
    kind === "feeding" ||
    kind === "sleep" ||
    kind === "tummy_time" ||
    kind === "bath" ||
    kind === "pumping";

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={editing ? "修改记录" : "记一笔"}
      subtitle={
        editing
          ? "类型不变，改完保存后会记下修改时间"
          : "默认现在，改一下就好"
      }
    >
      {editing ? (
        <div className="mb-5 flex items-center gap-2 rounded-2xl bg-coral-soft px-4 py-3 text-[13px] font-medium text-coral-strong">
          <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-surface/70">
            <CheckIcon size={16} />
          </span>
          正在修改{kindLabels[kind]}记录
        </div>
      ) : (
        <div className="hide-scrollbar -mx-1 mb-5 flex gap-2 overflow-x-auto px-1 pb-1 md:flex-wrap md:overflow-visible">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = kind === tab.kind;
            return (
              <motion.button
                key={tab.kind}
                type="button"
                onClick={() => selectKind(tab.kind)}
                whileTap={{ scale: 0.94 }}
                transition={springSnappy}
                className={`relative flex shrink-0 items-center gap-2 rounded-full border px-3.5 py-2 text-[13px] font-medium ${
                  active
                    ? "border-transparent text-coral-strong"
                    : "border-line bg-surface text-muted"
                }`}
              >
                {active ? (
                  <motion.span
                    layoutId="quick-kind"
                    transition={springSnappy}
                    className="absolute inset-0 rounded-full border border-coral bg-coral-soft"
                  />
                ) : null}
                <span className="relative flex items-center gap-2">
                  <Icon size={16} />
                  {tab.label}
                </span>
              </motion.button>
            );
          })}
        </div>
      )}

      <form onSubmit={submit} className="space-y-4">
        <motion.div
          key={kind}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={easeOut}
          className="space-y-4"
        >
        {/* 喂养：区分亲喂与瓶喂；亲喂只记时长，额外奶粉/母乳记在 data。 */}
        {kind === "feeding" ? (
          <>
            <div>
              <FieldLabel>类型</FieldLabel>
              <Chips
                options={feedingTypes}
                value={feedType}
                onChange={(value) => {
                  setFeedType(value);
                  setUnit(value === "solid food" ? "g" : "ml");
                }}
              />
            </div>
            <div>
              <FieldLabel>方式</FieldLabel>
              <Chips
                options={feedingMethods}
                value={feedMethod}
                onChange={setFeedMethod}
              />
              <p className="mt-1.5 px-0.5 text-[11px] leading-5 text-muted">
                {feedType === "breast milk"
                  ? "左侧 / 右侧 / 双侧 表示亲喂；瓶喂请填写奶量。"
                  : "瓶喂 / 他人喂 / 自主进食按实际情况选择。"}
              </p>
            </div>
            {directBreast ? (
              <>
                <div className="grid grid-cols-[1fr_96px] gap-2">
                  <div>
                    <FieldLabel>另外喝了（可选）</FieldLabel>
                    <TextField
                      inputMode="decimal"
                      value={supplementAmount}
                      onChange={setSupplementAmount}
                      placeholder="例如 60"
                    />
                  </div>
                  <div>
                    <FieldLabel>单位</FieldLabel>
                    <TextField value="ml" readOnly aria-label="单位" />
                  </div>
                </div>
                {supplementAmount.trim() !== "" ? (
                  <div>
                    <FieldLabel>喝的是</FieldLabel>
                    <Chips
                      options={[
                        { value: "formula", label: "奶粉" },
                        { value: "breast milk", label: "母乳" },
                      ]}
                      value={supplementType}
                      onChange={setSupplementType}
                    />
                  </div>
                ) : null}
              </>
            ) : (
              <div className="grid grid-cols-[1fr_96px] gap-2">
                <div>
                  <FieldLabel>奶量 / 食量</FieldLabel>
                  <TextField
                    inputMode="decimal"
                    value={amount}
                    onChange={setAmount}
                    placeholder="例如 90"
                  />
                </div>
                <div>
                  <FieldLabel>单位</FieldLabel>
                  <PickerField
                    value={unit}
                    options={feedingUnits}
                    onChange={setUnit}
                    title="选择单位"
                  />
                </div>
              </div>
            )}
            {directBreast ? (
              <p className="text-[11px] leading-5 text-muted">
                亲喂时长用下面的开始 / 结束时间记录。
              </p>
            ) : null}
          </>
        ) : null}

        {/* 尿布：湿与便可同时选，颜色可选。 */}
        {kind === "diaper" ? (
          <>
            <div>
              <FieldLabel>类型</FieldLabel>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setWet(!wet)}
                  className={`tap flex-1 rounded-2xl border px-4 py-3 text-[14px] font-medium ${
                    wet
                      ? "border-sky bg-sky-soft text-sky"
                      : "border-line bg-surface text-muted"
                  }`}
                >
                  湿
                </button>
                <button
                  type="button"
                  onClick={() => setSolid(!solid)}
                  className={`tap flex-1 rounded-2xl border px-4 py-3 text-[14px] font-medium ${
                    solid
                      ? "border-butter bg-butter-soft text-butter"
                      : "border-line bg-surface text-muted"
                  }`}
                >
                  便便
                </button>
              </div>
              <p className="mt-1.5 px-0.5 text-[11px] leading-5 text-muted">
                「湿」是尿了的意思；两个都能选，都选表示又尿又拉。
              </p>
            </div>
            <div>
              <FieldLabel>颜色</FieldLabel>
              <PickerField
                value={color || "none"}
                options={diaperColorOptions}
                onChange={(next) => setColor(next === "none" ? "" : next)}
                title="选择颜色"
              />
            </div>
          </>
        ) : null}

        {/* 睡眠：区分小睡与夜间睡眠。 */}
        {kind === "sleep" ? (
          <div>
            <FieldLabel>类型</FieldLabel>
            <Chips
              options={[
                { value: "nap", label: "小睡" },
                { value: "night", label: "夜间睡眠" },
              ]}
              value={nap ? "nap" : "night"}
              onChange={(value) => setNap(value === "nap")}
            />
          </div>
        ) : null}

        {/* 趴趴：可选填里程碑。 */}
        {kind === "tummy_time" ? (
          <div>
            <FieldLabel>里程碑（可选）</FieldLabel>
            <TextField
              value={milestone}
              onChange={setMilestone}
              placeholder="例如 抬头 30 秒"
            />
          </div>
        ) : null}

        {/* 洗澡：方式可选，水温需填且在 30–45°C。 */}
        {kind === "bath" ? (
          <>
            <div>
              <FieldLabel>方式</FieldLabel>
              <Chips
                options={bathTypes}
                value={bathType}
                onChange={setBathType}
              />
            </div>
            <div className="grid grid-cols-[1fr_96px] gap-2">
              <div>
                <FieldLabel>水温（可选）</FieldLabel>
                <TextField
                  inputMode="decimal"
                  value={waterTemp}
                  onChange={setWaterTemp}
                  placeholder="例如 38"
                />
              </div>
              <div>
                <FieldLabel>单位</FieldLabel>
                <TextField value="°C" readOnly aria-label="单位" />
              </div>
            </div>
          </>
        ) : null}

        {/* 泵奶：记录奶量与单位。 */}
        {kind === "pumping" ? (
          <div className="grid grid-cols-[1fr_96px] gap-2">
            <div>
              <FieldLabel>奶量</FieldLabel>
              <TextField
                inputMode="decimal"
                value={amount}
                onChange={setAmount}
                placeholder="例如 120"
              />
            </div>
            <div>
              <FieldLabel>单位</FieldLabel>
              <PickerField
                value={unit}
                options={pumpingUnits}
                onChange={setUnit}
                title="选择单位"
              />
            </div>
          </div>
        ) : null}

        {/* 用药：填写药名、剂量与单位，下方常用药可一键回填。 */}
        {kind === "medication" ? (
          <>
            {/* 常用药由既往记录归纳，点选即回填；新药保存后会自动出现在这里。 */}
            <div>
              <FieldLabel>常用药</FieldLabel>
              {medications.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {medications.map((med) => {
                    const active =
                      medName.trim() === med.name &&
                      amount !== "" &&
                      Number(amount) === med.amount &&
                      unit === med.unit;
                    return (
                      <button
                        key={`${med.name}|${med.amount}|${med.unit}`}
                        type="button"
                        onClick={() => selectMedication(med)}
                        aria-pressed={active}
                        className={`tap rounded-full border px-3 py-1.5 text-[12px] font-medium ${
                          active
                            ? "border-coral bg-coral-soft text-coral-strong"
                            : "border-line bg-surface text-muted"
                        }`}
                      >
                        {medicationOptionLabel(med)}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-[11px] text-muted">
                  还没有常用药，保存一次用药后会自动出现在这里
                </p>
              )}
            </div>
            <div>
              <FieldLabel>药名</FieldLabel>
              <TextField
                value={medName}
                onChange={setMedName}
                placeholder="选择常用药，或输入新药名"
              />
              <p className="mt-1 text-[10px] text-muted">
                输入新药名保存后，下次会直接出现在上方
              </p>
            </div>
            <div className="grid grid-cols-[1fr_110px] gap-2">
              <div>
                <FieldLabel>剂量</FieldLabel>
                <TextField
                  inputMode="decimal"
                  value={amount}
                  onChange={setAmount}
                  placeholder="例如 400"
                />
              </div>
              <div>
                <FieldLabel>单位</FieldLabel>
                <PickerField
                  value={unit}
                  options={medicationUnitOptions}
                  onChange={setUnit}
                  title="选择单位"
                />
              </div>
            </div>
          </>
        ) : null}

        {/* 测量：选测量项后数值与单位联动，并做范围校验。 */}
        {kind === "measurement" ? (
          <>
            <div>
              <FieldLabel>测量项</FieldLabel>
              <Chips
                options={measurementTypes.map((item) => ({
                  value: item.value,
                  label: item.label,
                }))}
                value={measurement}
                onChange={selectMeasurement}
              />
            </div>
            <div className="grid grid-cols-[1fr_96px] gap-2">
              <div>
                <FieldLabel>数值</FieldLabel>
                <TextField
                  inputMode="decimal"
                  value={amount}
                  onChange={setAmount}
                  placeholder="例如 6.8"
                />
              </div>
              <div>
                <FieldLabel>单位</FieldLabel>
                <TextField
                  value={measurementUnit}
                  readOnly
                  aria-label="单位"
                />
              </div>
            </div>
          </>
        ) : null}

        </motion.div>

        <div className={showEnd ? "grid grid-cols-2 gap-2" : ""}>
          <div>
            <FieldLabel>
              {kind === "diaper"
                ? "时间"
                : directBreast
                  ? "亲喂开始时间"
                  : "开始时间"}
            </FieldLabel>
            <DateTimeField
              value={startedAt}
              onChange={setStartedAt}
              title={
                kind === "diaper"
                  ? "选择记录时间"
                  : directBreast
                    ? "选择亲喂开始时间"
                    : "选择开始时间"
              }
            />
          </div>
          {showEnd ? (
            <div>
              <FieldLabel>
                {directBreast
                  ? "亲喂结束时间"
                  : `结束时间${kind === "feeding" || kind === "bath" ? "（可选）" : ""}`}
              </FieldLabel>
              <DateTimeField
                value={endedAt}
                onChange={setEndedAt}
                title={directBreast ? "选择亲喂结束时间" : "选择结束时间"}
                placeholder={directBreast ? "请选择" : "可选"}
                clearable={
                  kind === "bath" || (kind === "feeding" && !directBreast)
                }
              />
            </div>
          ) : null}
        </div>

        {/* 亲喂估算提示：仅供参考，但会计入当天与统计奶量。 */}
        {breastfeedEstimate ? (
          <p className="rounded-2xl bg-coral-soft px-4 py-3 text-[12px] leading-5 text-coral-strong">
            按亲喂 {breastfeedEstimate.minutes} 分钟估算约{" "}
            {formatAmount(breastfeedEstimate.amount)} ml 母乳，会计入当天和统计奶量。估算仅供参考。
          </p>
        ) : null}

        {/* 备注类记录用下方内容框作为必填正文，其他类型则作为可选备注。 */}
        <div>
          <FieldLabel>{kind === "note" ? "内容" : "备注（可选）"}</FieldLabel>
          <TextAreaField
            className="min-h-[76px]"
            rows={3}
            value={note}
            onChange={setNote}
            placeholder={
              kind === "note"
                ? "今天第一次笑出声…"
                : "有什么想记下的？"
            }
          />
        </div>

        <AnimatePresence>
          {error ? (
            <motion.p
              key={error}
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0, x: [0, -4, 4, -2, 0] }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.28 }}
              className="rounded-2xl bg-coral-soft px-4 py-3 text-[13px] text-coral-strong"
            >
              {error}
            </motion.p>
          ) : null}
        </AnimatePresence>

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
            : editing
              ? "保存修改"
              : `保存${kindLabels[kind]}记录`}
        </motion.button>
      </form>
    </Sheet>
  );
}
