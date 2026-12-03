import type { Entry, EntryKind } from "./types";

/** 记录类型到中文标签的映射。 */
export const kindLabels: Record<EntryKind, string> = {
  feeding: "喂养",
  diaper: "尿布",
  sleep: "睡眠",
  tummy_time: "趴趴",
  pumping: "泵奶",
  medication: "用药",
  note: "备注",
  measurement: "测量",
  bath: "洗澡",
};

/** 喂养类型（data.type）到中文的映射。 */
const feedingTypes: Record<string, string> = {
  "breast milk": "母乳",
  formula: "配方奶",
  "fortified breast milk": "强化母乳",
  "solid food": "辅食",
};

/** 喂养方式（data.method）到中文的映射。 */
const feedingMethods: Record<string, string> = {
  bottle: "瓶喂",
  "left breast": "左侧",
  "right breast": "右侧",
  "both breasts": "双侧",
  "parent fed": "他人喂",
  "self fed": "自主进食",
};

/** 尿布颜色（data.color）到中文的映射。 */
const diaperColors: Record<string, string> = {
  black: "黑色",
  brown: "棕色",
  gray: "灰色",
  green: "绿色",
  orange: "橙色",
  red: "红色",
  white: "白色",
  yellow: "黄色",
};

/** 测量项目（data.measurement）到中文的映射。 */
const measurementLabels: Record<string, string> = {
  weight: "体重",
  height: "身高",
  head_circumference: "头围",
  bmi: "BMI",
  temperature: "体温",
};

/** 用药剂量单位：value 存进记录，label 用于所有展示。 */
export const medicationUnits: { value: string; label: string }[] = [
  { value: "mg", label: "毫克" },
  { value: "ml", label: "毫升" },
  { value: "g", label: "克" },
  { value: "iu", label: "国际单位" },
  { value: "tablets", label: "片" },
  { value: "pills", label: "颗" },
  { value: "capsules", label: "粒" },
  { value: "drops", label: "滴" },
  { value: "sticks", label: "支" },
  { value: "sachets", label: "袋" },
  { value: "spoons", label: "勺" },
];

/** 把剂量单位 value 转成中文标签，未知单位原样返回。 */
export function medicationUnitLabel(unit: string): string {
  return medicationUnits.find((item) => item.value === unit)?.label ?? unit;
}

/** 洗澡方式（data.type）到中文的映射。 */
const bathTypes: Record<string, string> = {
  tub: "盆浴",
  shower: "淋浴",
  sponge: "擦浴",
  hair: "洗头",
};

/** 把 YYYY-MM-DD 解析成本地时区的 Date，避免按 UTC 解析导致跨天。 */
function parseDate(value: string): Date {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, (month ?? 1) - 1, day ?? 1);
}

/** 月份相加；目标月天数不足时收敛到该月最后一天。 */
function addMonths(date: Date, months: number): Date {
  const result = new Date(date);
  const day = result.getDate();
  result.setDate(1);
  result.setMonth(result.getMonth() + months);
  const lastDay = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
  result.setDate(Math.min(day, lastDay));
  return result;
}

/** 取当天零点，便于只按日期计算天数差。 */
function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** 按出生日期生成当前月龄/年龄文案，不满一个月时显示天数。 */
export function ageLabel(birthDate: string): string {
  const birth = parseDate(birthDate);
  const now = new Date();
  if (Number.isNaN(birth.getTime())) return "";
  if (birth > now) return "还没出生";

  let months =
    (now.getFullYear() - birth.getFullYear()) * 12 +
    (now.getMonth() - birth.getMonth());
  if (now.getDate() < birth.getDate()) months -= 1;

  if (months < 1) {
    const days = Math.max(
      0,
      Math.floor(
        (startOfDay(now).getTime() - startOfDay(birth).getTime()) / 86_400_000,
      ),
    );
    return `${days} 天`;
  }

  const anchor = addMonths(birth, months);
  const days = Math.max(
    0,
    Math.floor(
      (startOfDay(now).getTime() - startOfDay(anchor).getTime()) / 86_400_000,
    ),
  );

  if (months < 12) {
    return days > 0 ? `${months} 个月 ${days} 天` : `${months} 个月`;
  }
  const years = Math.floor(months / 12);
  const rest = months % 12;
  if (rest === 0) return `${years} 岁`;
  return `${years} 岁 ${rest} 个月`;
}

/** 把 ISO 时间转成“刚刚 / N 分钟前 / N 小时前 / N 天前”。 */
export function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diff) || diff < 60_000) return "刚刚";
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours < 24) {
    return rest > 0 ? `${hours} 小时 ${rest} 分前` : `${hours} 小时前`;
  }
  const days = Math.floor(hours / 24);
  return `${days} 天前`;
}

/** 按 zh-CN 的 24 小时制格式化为 HH:mm；非法时间返回空串。 */
export function timeLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

/** 格式化记录的起止时间；没有结束时间时只返回开始时间。 */
export function timeRangeLabel(entry: Entry): string {
  const start = timeLabel(entry.started_at);
  if (!entry.ended_at) return start;
  return `${start} – ${timeLabel(entry.ended_at)}`;
}

/** 计算记录时长（分钟）；无结束时间或时间倒置时返回 0。 */
export function durationMinutes(entry: Entry): number {
  if (!entry.ended_at) return 0;
  const start = new Date(entry.started_at).getTime();
  const end = new Date(entry.ended_at).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return 0;
  return Math.round((end - start) / 60_000);
}

/** 把分钟数格式化成“X 小时 Y 分”等中文文案，非正数显示破折号。 */
export function durationLabel(minutes: number): string {
  if (!minutes || minutes <= 0) return "—";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours > 0 && rest > 0) return `${hours} 小时 ${rest} 分`;
  if (hours > 0) return `${hours} 小时`;
  return `${rest} 分钟`;
}

/** 把本地日期格式化为 YYYY-MM-DD。 */
export function localDateString(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** 日期展示：今天/昨天用相对说法，其余显示“M 月 D 日”。 */
export function dateLabel(localDate: string): string {
  const today = localDateString();
  const yesterday = localDateString(new Date(Date.now() - 86_400_000));
  if (localDate === today) return "今天";
  if (localDate === yesterday) return "昨天";
  const date = parseDate(localDate);
  if (Number.isNaN(date.getTime())) return localDate;
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日`;
}

/** 日期展示为“YYYY 年 M 月 D 日”；非法日期原样返回。 */
export function fullDateLabel(value: string): string {
  const date = parseDate(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日`;
}

/** 把 RFC3339 / SQLite 时间戳按本地时间格式化为 YYYY-MM-DD HH:mm。 */
export function dateTimeLabel(value: string | null | undefined): string {
  if (!value) return "";
  const normalized = value.includes("T") ? value : value.replace(" ", "T");
  let date = new Date(normalized);
  if (Number.isNaN(date.getTime())) date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 数值展示：整数原样输出，小数保留一位；空值返回空串。 */
export function formatAmount(amount: number | null | undefined): string {
  if (amount === null || amount === undefined) return "";
  return Number.isInteger(amount) ? String(amount) : amount.toFixed(1);
}

/** 读取 entry.data 中的字符串字段，类型不符时返回空串。 */
function dataString(entry: Entry, key: string): string {
  const value = entry.data?.[key];
  return typeof value === "string" ? value : "";
}

/** 读取 entry.data 中的布尔字段，只有 true 算真。 */
function dataBool(entry: Entry, key: string): boolean {
  return entry.data?.[key] === true;
}

/** 读取 entry.data 中的数字字段，类型不符时返回 null。 */
function dataNumber(entry: Entry, key: string): number | null {
  const value = entry.data?.[key];
  return typeof value === "number" ? value : null;
}

/** 按记录类型组装列表用的标题和副标题；data 里的枚举值在这里翻译成中文。 */
export function entryMeta(entry: Entry): { title: string; detail: string } {
  switch (entry.kind) {
    case "feeding": {
      const type = feedingTypes[dataString(entry, "type")] ?? "喂养";
      const method = feedingMethods[dataString(entry, "method")] ?? "";
      const amount = formatAmount(entry.amount);
      const amountText = amount ? `${amount}${entry.unit || "ml"}` : "";
      const formula = dataNumber(entry, "formula_amount");
      const formulaText =
        formula !== null && formula > 0
          ? `奶粉 ${formatAmount(formula)}${dataString(entry, "formula_unit") || "ml"}`
          : "";
      const breastMilkSupplement = dataNumber(entry, "breast_milk_amount");
      const breastMilkText =
        breastMilkSupplement !== null && breastMilkSupplement > 0
          ? `另加母乳 ${formatAmount(breastMilkSupplement)}${
              dataString(entry, "breast_milk_unit") || "ml"
            }`
          : "";
      const title = [type, method, amountText, formulaText, breastMilkText]
        .filter(Boolean)
        .join(" · ");
      const minutes = durationMinutes(entry);
      const detail = [
        minutes > 0 ? durationLabel(minutes) : "",
        entry.note,
      ]
        .filter(Boolean)
        .join(" · ");
      return { title, detail };
    }
    case "diaper": {
      const wet = dataBool(entry, "wet");
      const solid = dataBool(entry, "solid");
      let title = "尿布";
      if (wet && solid) title = "湿尿布 + 便便";
      else if (wet) title = "湿尿布";
      else if (solid) title = "便便";
      const color = diaperColors[dataString(entry, "color")] ?? "";
      return { title, detail: color ? `${color}${entry.note ? ` · ${entry.note}` : ""}` : entry.note };
    }
    case "sleep": {
      const minutes = durationMinutes(entry);
      const nap = dataBool(entry, "nap");
      return {
        title: nap ? "小睡" : "睡眠",
        detail: minutes > 0 ? durationLabel(minutes) : entry.note,
      };
    }
    case "tummy_time": {
      const minutes = durationMinutes(entry);
      const milestone = dataString(entry, "milestone");
      return {
        title: milestone || "趴趴时间",
        detail: minutes > 0 ? durationLabel(minutes) : entry.note,
      };
    }
    case "pumping": {
      const amount = formatAmount(entry.amount);
      return {
        title: amount ? `泵奶 ${amount}${entry.unit || "ml"}` : "泵奶",
        detail: durationLabel(durationMinutes(entry)),
      };
    }
    case "medication": {
      const name = dataString(entry, "name") || "用药";
      const dosage = entry.amount
        ? `${formatAmount(entry.amount)}${medicationUnitLabel(entry.unit)}`
        : "";
      return { title: [name, dosage].filter(Boolean).join(" · "), detail: entry.note };
    }
    case "measurement": {
      const measurement = dataString(entry, "measurement");
      const label = measurementLabels[measurement] ?? "测量";
      const value = entry.amount ? `${formatAmount(entry.amount)}${entry.unit}` : "";
      return { title: [label, value].filter(Boolean).join(" · "), detail: entry.note };
    }
    case "bath": {
      const type = bathTypes[dataString(entry, "type")] ?? "洗澡";
      const temp = dataNumber(entry, "water_temp");
      const minutes = durationMinutes(entry);
      const detail = [
        minutes > 0 ? durationLabel(minutes) : "",
        entry.note,
      ].filter(Boolean).join(" · ");
      return {
        title: temp !== null ? `${type} · ${formatAmount(temp)}°C` : type,
        detail,
      };
    }
    case "note":
    default:
      return { title: entry.note || "备注", detail: "" };
  }
}

/** 把 Date 转成 datetime-local 输入框需要的本地时间字符串。 */
export function toDateTimeInput(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

/** 把 datetime-local 的值转成 ISO 字符串；空值或非法值返回 null。 */
export function fromDateTimeInput(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}
