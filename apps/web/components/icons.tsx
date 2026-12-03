import type { ComponentProps, ComponentType, SVGProps } from "react";
import {
  RiAddLine,
  RiArrowDownSLine,
  RiArrowLeftLine,
  RiArrowLeftSLine,
  RiArrowRightSLine,
  RiBarChartLine,
  RiCalendarLine,
  RiCheckLine,
  RiCloseLine,
  RiDeleteBinLine,
  RiDownload2Line,
  RiFileTextLine,
  RiImageLine,
  RiGroupLine,
  RiHome5Line,
  RiInboxUnarchiveLine,
  RiListUnordered,
  RiCameraLine,
  RiMicLine,
  RiMoonLine,
  RiMoreLine,
  RiPauseLine,
  RiPencilLine,
  RiPlayLine,
  RiRefreshLine,
  RiSearchLine,
  RiShareForwardLine,
  RiSparklingLine,
  RiStopLine,
  RiSunLine,
  RiTimeLine,
  RiWeightLine,
} from "@remixicon/react";

/** 统一图标属性：忽略 RemixIcon 的固有属性，额外支持 size。 */
type IconProps = Omit<
  SVGProps<SVGSVGElement>,
  "color" | "fill" | "width" | "height" | "viewBox" | "children"
> & { size?: number };

/** 单个 RemixIcon 组件的类型。 */
type RemixIcon = ComponentType<ComponentProps<typeof RiAddLine>>;

/** 把 RemixIcon 包成项目里统一的 icon 组件签名（size + className）。 */
function fromRemix(Component: RemixIcon) {
  return function Icon({ size = 24, ...props }: IconProps) {
    return <Component size={size} {...props} />;
  };
}

/** 以下图标统一由 RemixIcon 包装，接受 size 与 className。 */
export const HomeIcon = fromRemix(RiHome5Line);
export const TimelineIcon = fromRemix(RiListUnordered);
export const ChartIcon = fromRemix(RiBarChartLine);
export const FamilyIcon = fromRemix(RiGroupLine);
export const PlusIcon = fromRemix(RiAddLine);
export const MoonIcon = fromRemix(RiMoonLine);
export const SunIcon = fromRemix(RiSunLine);
export const SparklesIcon = fromRemix(RiSparklingLine);
export const MicIcon = fromRemix(RiMicLine);
export const CloseIcon = fromRemix(RiCloseLine);
export const ChevronRightIcon = fromRemix(RiArrowRightSLine);
export const ChevronDownIcon = fromRemix(RiArrowDownSLine);
export const CalendarIcon = fromRemix(RiCalendarLine);
export const ClockIcon = fromRemix(RiTimeLine);
export const NoteIcon = fromRemix(RiFileTextLine);
export const ScaleIcon = fromRemix(RiWeightLine);
export const CheckIcon = fromRemix(RiCheckLine);
export const AlbumIcon = fromRemix(RiImageLine);
export const CameraIcon = fromRemix(RiCameraLine);
export const TrashIcon = fromRemix(RiDeleteBinLine);
export const DownloadIcon = fromRemix(RiDownload2Line);
export const RefreshIcon = fromRemix(RiRefreshLine);
export const ShareIcon = fromRemix(RiShareForwardLine);
export const EditIcon = fromRemix(RiPencilLine);
export const RestoreIcon = fromRemix(RiInboxUnarchiveLine);
export const MoreIcon = fromRemix(RiMoreLine);
export const SearchIcon = fromRemix(RiSearchLine);
export const ArrowLeftIcon = fromRemix(RiArrowLeftLine);
export const ChevronLeftIcon = fromRemix(RiArrowLeftSLine);
export const PauseIcon = fromRemix(RiPauseLine);
export const PlayIcon = fromRemix(RiPlayLine);
export const StopIcon = fromRemix(RiStopLine);

/*
 * 下面几个图标 RemixIcon 里没有合适样式：
 * - SproutIcon：品牌嫩芽，需和桌面 / PWA 图标保持一致
 * - BottleIcon：奶瓶
 * - DiaperIcon：尿布
 * - BathIcon：洗澡
 * 保持手绘，描边风格与 RemixIcon line 系列对齐。
 */
/** 手写描边图标的属性，额外支持 size。 */
type StrokeIconProps = SVGProps<SVGSVGElement> & { size?: number };

/** 生成手写图标共用的描边属性。 */
function strokeBase({ size = 24, ...props }: StrokeIconProps) {
  return {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    ...props,
  };
}

/** 品牌嫩芽图标，与桌面 / PWA 图标保持一致。 */
export function SproutIcon(props: StrokeIconProps) {
  return (
    <svg {...strokeBase(props)}>
      <path d="M12 21v-8" />
      <path d="M12 15c-3.8 0-6.5-2.6-6.5-6.4C9.3 8.6 12 11.2 12 15Z" />
      <path d="M12 12c3.4 0 5.9-2.4 5.9-5.7C14.5 6.3 12 8.7 12 12Z" />
      <path d="M9 21h6" />
    </svg>
  );
}

/** 奶瓶图标，用于喂养与泵奶计时。 */
export function BottleIcon(props: StrokeIconProps) {
  return (
    <svg {...strokeBase(props)}>
      <path d="M10 3h4v3h-4z" />
      <path d="M9 6h6l1 3v10a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V9l1-3Z" />
      <path d="M9 12h6" />
    </svg>
  );
}

/** 尿布图标。 */
export function DiaperIcon(props: StrokeIconProps) {
  return (
    <svg {...strokeBase(props)}>
      <path d="M5 6h14l-1.2 8.2A4 4 0 0 1 13.8 18h-3.6a4 4 0 0 1-4-3.8L5 6Z" />
      <path d="M8 6c0 2.2 1.8 4 4 4s4-1.8 4-4" />
      <path d="M9 14h6" />
    </svg>
  );
}

/** 洗澡图标。 */
export function BathIcon(props: StrokeIconProps) {
  return (
    <svg {...strokeBase(props)}>
      <path d="M4 12h16v2a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4v-2Z" />
      <path d="M6 12V6a2 2 0 0 1 2-2h1" />
      <path d="M6 20l-1 1" />
      <path d="M18 20l1 1" />
      <circle cx="10" cy="8" r=".7" fill="currentColor" stroke="none" />
      <circle cx="14" cy="7" r=".7" fill="currentColor" stroke="none" />
    </svg>
  );
}
