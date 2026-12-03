"use client";

import { DatePicker as DesktopDatePicker, Input as DesktopInput, Select, TimePicker as DesktopTimePicker } from "antd";
import { DatePicker as MobileDatePicker, Input as MobileInput, Picker as MobilePicker, TextArea as MobileTextArea } from "antd-mobile";
import type { PickerColumnItem } from "antd-mobile/es/components/picker-view";
import dayjs from "dayjs";
import { toDateTimeInput } from "@/lib/format";
import { useMediaQuery } from "@/lib/use-media";
import { CalendarIcon, ChevronDownIcon, ClockIcon, CloseIcon } from "./icons";

/** 把数字补零到两位。 */
const pad = (value: number) => String(value).padStart(2, "0");

/** 移动端时间选择器的小时列（00–23）。 */
const HOURS: PickerColumnItem[] = Array.from({ length: 24 }, (_, hour) => ({
  label: pad(hour),
  value: pad(hour),
}));

/** 移动端时间选择器的分钟列（00–59）。 */
const MINUTES: PickerColumnItem[] = Array.from({ length: 60 }, (_, minute) => ({
  label: pad(minute),
  value: pad(minute),
}));

/** 单行文本框的属性，屏蔽了移动端与桌面端 input 属性的差异。 */
type TextFieldProps = {
  className?: string;
  value?: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  type?: "text" | "password";
  inputMode?:
    | "none"
    | "text"
    | "tel"
    | "url"
    | "email"
    | "numeric"
    | "decimal"
    | "search";
  readOnly?: boolean;
  disabled?: boolean;
  maxLength?: number;
  autoComplete?: string;
  autoCapitalize?: "none" | "off" | "on" | "sentences" | "words" | "characters";
  "aria-label"?: string;
};

/** 单行文本框：移动端用 antd-mobile Input，桌面端用 antd Input。 */
export function TextField({
  className = "",
  value,
  onChange,
  ...props
}: TextFieldProps) {
  const mobile = useMediaQuery("(max-width: 767px)");
  if (mobile) {
    return (
      <MobileInput
        className={`field ${className}`}
        value={value}
        onChange={(next) => onChange?.(next)}
        {...props}
      />
    );
  }
  return (
    <DesktopInput
      className={className}
      value={value}
      onChange={(event) => onChange?.(event.target.value)}
      {...props}
    />
  );
}

/** 多行文本框的属性。 */
type TextAreaFieldProps = {
  className?: string;
  rows?: number;
  value?: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  maxLength?: number;
  disabled?: boolean;
};

/** 多行文本框：移动端用 antd-mobile TextArea，桌面端用 antd Input.TextArea。 */
export function TextAreaField({
  className = "",
  rows = 3,
  value,
  onChange,
  ...props
}: TextAreaFieldProps) {
  const mobile = useMediaQuery("(max-width: 767px)");
  if (mobile) {
    return (
      <MobileTextArea
        className={`field ${className}`}
        rows={rows}
        value={value}
        onChange={(next) => onChange?.(next)}
        {...props}
      />
    );
  }
  return (
    <DesktopInput.TextArea
      className={className}
      rows={rows}
      value={value}
      onChange={(event) => onChange?.(event.target.value)}
      {...props}
    />
  );
}

/** 把 YYYY-MM-DD 字符串解析成本地 Date，无效时返回 null。 */
function dateFromInput(value: string): Date | null {
  if (!value) return null;
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return null;
  return new Date(year, month - 1, day);
}

/** 把 Date 格式化成 YYYY-MM-DD。 */
function dateToInput(value: Date): string {
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}

/** 把 Date 格式化成中文日期，用于移动端按钮文案。 */
function dateLabel(value: Date): string {
  return `${value.getFullYear()} 年 ${value.getMonth() + 1} 月 ${value.getDate()} 日`;
}

/** 把日期字符串转成 dayjs 对象，供桌面端 DatePicker 使用。 */
function dateToDayjs(value: string) {
  if (!value) return null;
  const date = dayjs(value);
  return date.isValid() ? date : null;
}

/** 把日期时间字符串解析成 Date，无效时返回 null。 */
function dateTimeFromInput(value: string): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** 把 Date 格式化成 YYYY-MM-DD HH:mm。 */
function dateTimeLabel(value: Date): string {
  return `${dateToInput(value)} ${pad(value.getHours())}:${pad(value.getMinutes())}`;
}

/** 把 HH:mm 解析成当天的 dayjs 时间，供桌面端 TimePicker 使用。 */
function timeFromInput(value: string) {
  if (!value) return null;
  const [hour, minute] = value.split(":").map(Number);
  if (Number.isNaN(hour) || Number.isNaN(minute)) return null;
  return dayjs().hour(hour).minute(minute).second(0).millisecond(0);
}

/** 日期选择框，统一处理移动端与桌面端的 value 格式和可选清除按钮。 */
export function DateField({
  value,
  onChange,
  title = "选择日期",
  placeholder = "请选择日期",
  min,
  max,
  clearable = false,
  disabled = false,
  className = "",
}: {
  value: string;
  onChange: (value: string) => void;
  title?: string;
  placeholder?: string;
  min?: string;
  max?: string;
  clearable?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const mobile = useMediaQuery("(max-width: 767px)");
  // 允许清除且已有值时，在选择框旁边显示清除按钮。
  const clearButton =
    clearable && value ? (
      <button
        type="button"
        onClick={() => onChange("")}
        aria-label="清除日期"
        className="tap flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-muted"
      >
        <CloseIcon size={16} />
      </button>
    ) : null;

  if (mobile) {
    return (
      <div className={`flex items-center gap-2 ${className}`}>
        <MobileDatePicker
          value={dateFromInput(value)}
          min={min ? (dateFromInput(min) ?? undefined) : undefined}
          max={max ? (dateFromInput(max) ?? undefined) : undefined}
          precision="day"
          title={title}
          confirmText="确定"
          cancelText="取消"
          onConfirm={(next) => onChange(dateToInput(next))}
        >
          {(current, actions) => (
            <button
              type="button"
              disabled={disabled}
              onClick={actions.open}
              className={`field field-button ${current ? "" : "text-muted"}`}
            >
              <span>{current ? dateLabel(current) : placeholder}</span>
              <CalendarIcon size={18} className="shrink-0 text-muted" />
            </button>
          )}
        </MobileDatePicker>
        {clearButton}
      </div>
    );
  }

  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <DesktopDatePicker
        value={dateToDayjs(value)}
        minDate={min ? (dateToDayjs(min) ?? undefined) : undefined}
        maxDate={max ? (dateToDayjs(max) ?? undefined) : undefined}
        format="YYYY 年 M 月 D 日"
        placeholder={placeholder}
        aria-label={title}
        allowClear={false}
        disabled={disabled}
        style={{ flex: 1, minWidth: 0 }}
        suffixIcon={<CalendarIcon size={18} className="text-muted" />}
        onChange={(next) => onChange(next ? next.format("YYYY-MM-DD") : "")}
      />
      {clearButton}
    </div>
  );
}

/** 时间选择框（HH:mm），移动端用时/分两列 Picker，桌面端用 TimePicker。 */
export function TimeField({
  value,
  onChange,
  title = "选择时间",
  placeholder = "可选",
  disabled = false,
}: {
  value: string;
  onChange: (value: string) => void;
  title?: string;
  placeholder?: string;
  disabled?: boolean;
}) {
  const mobile = useMediaQuery("(max-width: 767px)");
  const [hour = "00", minute = "00"] = value ? value.split(":") : [];

  if (mobile) {
    return (
      <MobilePicker
        columns={[HOURS, MINUTES]}
        value={[hour, minute]}
        title={title}
        confirmText="确定"
        cancelText="取消"
        onConfirm={(next) => onChange(`${next[0]}:${next[1]}`)}
      >
        {(_, actions) => (
          <button
            type="button"
            disabled={disabled}
            onClick={actions.open}
            className={`field field-button ${value ? "" : "text-muted"}`}
          >
            <span>{value || placeholder}</span>
            <ClockIcon size={18} className="shrink-0 text-muted" />
          </button>
        )}
      </MobilePicker>
    );
  }

  return (
    <DesktopTimePicker
      value={timeFromInput(value)}
      format="HH:mm"
      placeholder={placeholder}
      aria-label={title}
      allowClear={false}
      needConfirm={false}
      showNow={false}
      disabled={disabled}
      style={{ width: "100%" }}
      suffixIcon={<ClockIcon size={18} className="text-muted" />}
      onChange={(next) => onChange(next ? next.format("HH:mm") : "")}
    />
  );
}

/** 日期时间选择框，value 统一为 YYYY-MM-DD HH:mm 字符串。 */
export function DateTimeField({
  value,
  onChange,
  title = "选择日期和时间",
  placeholder = "请选择时间",
  disabled = false,
  clearable = false,
}: {
  value: string;
  onChange: (value: string) => void;
  title?: string;
  placeholder?: string;
  disabled?: boolean;
  clearable?: boolean;
}) {
  const mobile = useMediaQuery("(max-width: 767px)");
  // 允许清除且已有值时，在选择框旁边显示清除按钮。
  const clearButton =
    clearable && value ? (
      <button
        type="button"
        onClick={() => onChange("")}
        aria-label="清除时间"
        className="tap flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-muted"
      >
        <CloseIcon size={16} />
      </button>
    ) : null;

  if (mobile) {
    return (
      <div className="flex items-center gap-2">
        <MobileDatePicker
          value={dateTimeFromInput(value)}
          precision="minute"
          title={title}
          confirmText="确定"
          cancelText="取消"
          onConfirm={(next) => onChange(toDateTimeInput(next))}
        >
          {(selected, actions) => (
            <button
              type="button"
              disabled={disabled}
              onClick={actions.open}
              className={`field field-button ${selected ? "" : "text-muted"}`}
            >
              <span>{selected ? dateTimeLabel(selected) : placeholder}</span>
              <CalendarIcon size={18} className="shrink-0 text-muted" />
            </button>
          )}
        </MobileDatePicker>
        {clearButton}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <DesktopDatePicker
        value={value ? dayjs(value) : null}
        showTime={{ format: "HH:mm" }}
        format="YYYY-MM-DD HH:mm"
        placeholder={placeholder}
        aria-label={title}
        allowClear={false}
        disabled={disabled}
        style={{ flex: 1, minWidth: 0 }}
        suffixIcon={<CalendarIcon size={18} className="text-muted" />}
        onChange={(next) =>
          onChange(next ? toDateTimeInput(next.toDate()) : "")
        }
      />
      {clearButton}
    </div>
  );
}

/** 单选下拉框，移动端用 antd-mobile Picker，桌面端用 antd Select。 */
export function PickerField({
  value,
  options,
  onChange,
  title = "请选择",
  placeholder = "请选择",
  disabled = false,
}: {
  value: string;
  options: { label: string; value: string }[];
  onChange: (value: string) => void;
  title?: string;
  placeholder?: string;
  disabled?: boolean;
}) {
  const mobile = useMediaQuery("(max-width: 767px)");
  const selected = options.find((option) => option.value === value);

  if (mobile) {
    return (
      <MobilePicker
        columns={[options]}
        value={[value]}
        title={title}
        confirmText="确定"
        cancelText="取消"
        onConfirm={(next) => onChange(String(next[0] ?? ""))}
      >
        {(_, actions) => (
          <button
            type="button"
            disabled={disabled}
            onClick={actions.open}
            className={`field field-button ${selected ? "" : "text-muted"}`}
          >
            <span>{selected?.label ?? placeholder}</span>
            <ChevronDownIcon size={18} className="shrink-0 text-muted" />
          </button>
        )}
      </MobilePicker>
    );
  }

  return (
    <Select
      value={value || undefined}
      options={options}
      onChange={(next) => onChange(next ?? "")}
      placeholder={placeholder}
      aria-label={title}
      disabled={disabled}
      style={{ width: "100%" }}
      suffixIcon={<ChevronDownIcon size={18} className="text-muted" />}
    />
  );
}
