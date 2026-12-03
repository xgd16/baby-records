import type { Child, Photo } from "./types";

/** 拼图版式 id，对应 COLLAGE_TEMPLATES 中的条目。 */
export type CollageTemplateId =
  | "grid9"
  | "grid6"
  | "grid5"
  | "grid4"
  | "magazine"
  | "film"
  | "polaroid"
  | "story"
  | "duo"
  | "poster";

/** 拼图配色 id，对应 COLLAGE_PALETTES 中的条目。 */
export type CollagePaletteId = "cream" | "white" | "night" | "sage";

/** 单格取图方式：thumb 用缩略图，full 用原图。 */
export type CollageVariant = "thumb" | "full";

/** 版式中单个格子的归一化位置与尺寸（0–1），rotate 为可选旋转角度。 */
export interface CollageRect {
  x: number;
  y: number;
  w: number;
  h: number;
  rotate?: number;
}

/** 一个拼图版式：画布尺寸、格子数量、取图方式与预览布局。 */
export interface CollageTemplate {
  id: CollageTemplateId;
  name: string;
  note: string;
  width: number;
  height: number;
  slots: number;
  /** 每个位置用缩略图还是原图：原图只给大画幅，避免手机上同时解码 9 张原图。 */
  variants: CollageVariant[];
  /** 0–1 的版式缩略图，同时用来做预览里的可点击替换区域。 */
  preview: CollageRect[];
}

/** 一套拼图配色，包含背景、文字和强调色等画布用色。 */
export interface CollagePalette {
  id: CollagePaletteId;
  name: string;
  bg: string;
  ink: string;
  muted: string;
  accent: string;
  paper: string;
  line: string;
  strip: string;
  placeholder: string;
}

/** 生成长度为 count、每项都是 value 的数组，用于批量声明同类格子。 */
const mix = <T>(count: number, value: T): T[] =>
  Array.from({ length: count }, () => value);

/** 按行列等分画布，生成带内边距和间距的归一化预览格子。 */
function gridPreview(cols: number, rows: number): CollageRect[] {
  const pad = 0.06;
  const gap = 0.022;
  const w = (1 - pad * 2 - gap * (cols - 1)) / cols;
  const h = (1 - pad * 2 - gap * (rows - 1)) / rows;
  return Array.from({ length: cols * rows }, (_, index) => {
    const col = index % cols;
    const row = Math.floor(index / cols);
    return { x: pad + col * (w + gap), y: pad + row * (h + gap), w, h };
  });
}

/** 内置拼图版式列表，顺序也决定按 id 找不到时的兜底项。 */
export const COLLAGE_TEMPLATES: CollageTemplate[] = [
  {
    id: "grid9",
    name: "九宫格",
    note: "最稳妥的朋友圈排版",
    width: 1080,
    height: 1200,
    slots: 9,
    variants: mix(9, "thumb"),
    preview: gridPreview(3, 3),
  },
  {
    id: "grid6",
    name: "六宫格",
    note: "两张一行，适合连续记录",
    width: 1080,
    height: 1350,
    slots: 6,
    variants: mix(6, "thumb"),
    preview: gridPreview(2, 3),
  },
  {
    id: "grid4",
    name: "四宫格",
    note: "干净利落，四张刚好",
    width: 1080,
    height: 1350,
    slots: 4,
    variants: mix(4, "thumb"),
    preview: gridPreview(2, 2),
  },
  {
    id: "grid5",
    name: "五宫格",
    note: "一大四小，主次分明",
    width: 1080,
    height: 1350,
    slots: 5,
    variants: ["full", "thumb", "thumb", "thumb", "thumb"],
    preview: [
      { x: 0.06, y: 0.1, w: 0.88, h: 0.46 },
      { x: 0.06, y: 0.62, w: 0.2035, h: 0.32 },
      { x: 0.2855, y: 0.62, w: 0.2035, h: 0.32 },
      { x: 0.511, y: 0.62, w: 0.2035, h: 0.32 },
      { x: 0.7365, y: 0.62, w: 0.2035, h: 0.32 },
    ],
  },
  {
    id: "magazine",
    name: "杂志",
    note: "一张主图 + 三张细节",
    width: 1080,
    height: 1350,
    slots: 4,
    variants: ["full", "thumb", "thumb", "thumb"],
    preview: [
      { x: 0.06, y: 0.16, w: 0.88, h: 0.47 },
      { x: 0.06, y: 0.67, w: 0.28, h: 0.25 },
      { x: 0.36, y: 0.67, w: 0.28, h: 0.25 },
      { x: 0.66, y: 0.67, w: 0.28, h: 0.25 },
    ],
  },
  {
    id: "film",
    name: "胶片",
    note: "像一卷刚洗完的底片",
    width: 1080,
    height: 1440,
    slots: 4,
    variants: mix(4, "thumb"),
    preview: [
      { x: 0.18, y: 0.12, w: 0.64, h: 0.16 },
      { x: 0.18, y: 0.31, w: 0.64, h: 0.16 },
      { x: 0.18, y: 0.5, w: 0.64, h: 0.16 },
      { x: 0.18, y: 0.69, w: 0.64, h: 0.16 },
    ],
  },
  {
    id: "polaroid",
    name: "拍立得",
    note: "三张拍立得叠在一起",
    width: 1080,
    height: 1350,
    slots: 3,
    variants: mix(3, "full"),
    preview: [
      { x: 0.05, y: 0.18, w: 0.34, h: 0.37, rotate: -7 },
      { x: 0.58, y: 0.42, w: 0.34, h: 0.37, rotate: 6 },
      { x: 0.24, y: 0.3, w: 0.52, h: 0.5, rotate: -2 },
    ],
  },
  {
    id: "story",
    name: "故事",
    note: "竖版长图，适合发动态",
    width: 1080,
    height: 1920,
    slots: 3,
    variants: ["full", "thumb", "thumb"],
    preview: [
      { x: 0.06, y: 0.12, w: 0.88, h: 0.55 },
      { x: 0.06, y: 0.69, w: 0.42, h: 0.18 },
      { x: 0.52, y: 0.69, w: 0.42, h: 0.18 },
    ],
  },
  {
    id: "duo",
    name: "双拼",
    note: "两张对比，左右都好",
    width: 1080,
    height: 1350,
    slots: 2,
    variants: mix(2, "full"),
    preview: [
      { x: 0.06, y: 0.12, w: 0.42, h: 0.74 },
      { x: 0.52, y: 0.12, w: 0.42, h: 0.74 },
    ],
  },
  {
    id: "poster",
    name: "单张海报",
    note: "一张照片也能很有电影感",
    width: 1080,
    height: 1350,
    slots: 1,
    variants: ["full"],
    preview: [{ x: 0.04, y: 0.03, w: 0.92, h: 0.94 }],
  },
];

/** 内置拼图配色列表，第一项为默认兜底配色。 */
export const COLLAGE_PALETTES: CollagePalette[] = [
  {
    id: "cream",
    name: "奶油",
    bg: "#F8EFE3",
    ink: "#2B2723",
    muted: "#8C7B6B",
    accent: "#F27059",
    paper: "#FFFDF8",
    line: "rgba(43,39,35,0.10)",
    strip: "#1D1A17",
    placeholder: "#E9DED0",
  },
  {
    id: "white",
    name: "留白",
    bg: "#FFFFFF",
    ink: "#2B2723",
    muted: "#8A8178",
    accent: "#F27059",
    paper: "#FFFFFF",
    line: "rgba(43,39,35,0.08)",
    strip: "#171513",
    placeholder: "#EDE8E1",
  },
  {
    id: "night",
    name: "夜色",
    bg: "#171418",
    ink: "#F6EFE6",
    muted: "#A99F96",
    accent: "#FF8A72",
    paper: "#242027",
    line: "rgba(255,255,255,0.12)",
    strip: "#0B0A0C",
    placeholder: "#2C262D",
  },
  {
    id: "sage",
    name: "青芽",
    bg: "#E8F1EB",
    ink: "#24382D",
    muted: "#6F8579",
    accent: "#6FA58C",
    paper: "#FDFEFC",
    line: "rgba(36,56,45,0.10)",
    strip: "#1B2821",
    placeholder: "#D8E5DC",
  },
];

/** 按 id 查找版式，找不到时返回第一个版式。 */
export function templateById(id: CollageTemplateId): CollageTemplate {
  return COLLAGE_TEMPLATES.find((item) => item.id === id) ?? COLLAGE_TEMPLATES[0];
}

/** 按 id 查找配色，找不到时返回第一个配色。 */
export function paletteById(id: CollagePaletteId): CollagePalette {
  return COLLAGE_PALETTES.find((item) => item.id === id) ?? COLLAGE_PALETTES[0];
}

/** 按照片数量和可选池大小推荐版式：照片多时优先九宫格，少时逐级降级。 */
export function recommendedTemplate(
  photoCount: number,
  poolCount = photoCount,
): CollageTemplateId {
  if (photoCount >= 9) return "grid9";
  // 多选编排时，7/8 张可以补进九宫格；相册里总共只有 7 张时仍用六宫格。
  if (photoCount >= 7 && poolCount >= 9) return "grid9";
  if (photoCount >= 6) return "grid6";
  if (photoCount === 5) return "grid5";
  if (photoCount >= 4) return "grid4";
  if (photoCount >= 3) return "polaroid";
  if (photoCount >= 2) return "duo";
  return "poster";
}

/** 把 YYYY-MM-DD 解析成本地时区的 Date，避免按 UTC 解析导致跨天。 */
function parseLocalDate(value: string): Date {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, (month ?? 1) - 1, day ?? 1);
}

/** 计算目标日期的月龄/年龄文案；出生前和出生当天单独处理。 */
export function ageAtLabel(birthDate: string, localDate: string): string {
  const birth = parseLocalDate(birthDate);
  const target = parseLocalDate(localDate);
  if (Number.isNaN(birth.getTime()) || Number.isNaN(target.getTime())) {
    return "";
  }
  const days = Math.round(
    (target.getTime() - birth.getTime()) / 86_400_000,
  );
  if (days < 0) return "出生前";
  if (days === 0) return "出生当天";
  if (days < 60) return `${days} 天`;
  const months = Math.floor(days / 30.4375);
  if (months < 24) return `${months} 个月`;
  const years = Math.floor(months / 12);
  const rest = months % 12;
  return rest > 0 ? `${years} 岁 ${rest} 个月` : `${years} 岁`;
}

/** 取时间最新的一张照片：先比 local_date，同一天再比 taken_at。 */
export function latestPhoto(photos: Photo[]): Photo | null {
  if (photos.length === 0) return null;
  return [...photos].sort((a, b) =>
    a.local_date === b.local_date
      ? a.taken_at.localeCompare(b.taken_at)
      : a.local_date.localeCompare(b.local_date),
  )[photos.length - 1];
}

/** 生成默认标题：孩子名字，有照片时附上最新照片那天的月龄。 */
export function defaultCaption(
  child: Pick<Child, "name" | "birth_date">,
  photos: Photo[],
): string {
  const latest = latestPhoto(photos);
  if (!latest) return child.name;
  const age = ageAtLabel(child.birth_date, latest.local_date);
  return age ? `${child.name} · ${age}` : child.name;
}

/** 把 2024-05-01 转成 2024.05.01，供日期区间展示使用。 */
function dotDate(value: string): string {
  return value.replaceAll("-", ".");
}

/** 汇总照片的日期区间；同年只写一次年份，跨年则写全两个年份。 */
export function dateRangeLabel(photos: Photo[]): string {
  const dates = [...new Set(photos.map((photo) => photo.local_date))].sort();
  if (dates.length === 0) return "";
  if (dates.length === 1) return dotDate(dates[0]);
  const first = dates[0];
  const last = dates[dates.length - 1];
  if (first.slice(0, 4) === last.slice(0, 4)) {
    return `${dotDate(first)} – ${last.slice(5).replace("-", ".")}`;
  }
  return `${dotDate(first)} – ${dotDate(last)}`;
}

/** 生成导出文件名：小芽-版式名-最新照片日期.jpg。 */
export function collageFileName(
  template: CollageTemplate,
  photos: Photo[],
): string {
  const latest = latestPhoto(photos);
  const date = latest ? latest.local_date.replaceAll("-", "") : "today";
  return `小芽-${template.name}-${date}.jpg`;
}

/* ------------------------------------------------------------------ */
/* 图片加载                                                            */
/* ------------------------------------------------------------------ */

/**
 * 以 URL 为键缓存加载中的 Promise，同一张图只解码一次，多个版式共用结果。
 * 失败时移除缓存，下次可以重新加载。
 */
const imageCache = new Map<string, Promise<HTMLImageElement>>();
/** 缓存上限，超过后淘汰最早进入的条目。 */
const IMAGE_CACHE_LIMIT = 24;

/** 加载并缓存图片；重复请求复用同一 Promise，失败后自动清理缓存。 */
export function loadCollageImage(url: string): Promise<HTMLImageElement> {
  const cached = imageCache.get(url);
  if (cached) return cached;

  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("照片加载失败"));
    image.src = url;
  });

  imageCache.set(url, promise);
  if (imageCache.size > IMAGE_CACHE_LIMIT) {
    const oldest = imageCache.keys().next().value;
    if (oldest) imageCache.delete(oldest);
  }
  promise.catch(() => imageCache.delete(url));
  return promise;
}

/* ------------------------------------------------------------------ */
/* Canvas 绘制                                                         */
/* ------------------------------------------------------------------ */

/** 正文字体族，按平台从常见中文黑体逐级回退。 */
const BODY_FONT =
  '"PingFang SC", "HarmonyOS Sans SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
/** 标题字体族，优先 Smiley Sans，未安装时回退到系统黑体。 */
const DISPLAY_FONT =
  '"Smiley Sans", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';

/** 构造圆角矩形路径，半径会被限制在宽高的一半以内。 */
function roundedPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
) {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** 以圆角矩形裁剪画布，后续绘制只落在该区域内。 */
function clipRounded(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
) {
  roundedPath(ctx, x, y, w, h, radius);
  ctx.clip();
}

/** 按 cover 方式居中裁切绘制图片；图片缺失时填充占位色。 */
function drawCover(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement | null,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  placeholder: string,
) {
  const iw = image?.naturalWidth ?? 0;
  const ih = image?.naturalHeight ?? 0;
  ctx.save();
  if (radius > 0) clipRounded(ctx, x, y, w, h, radius);
  if (!image || iw === 0 || ih === 0) {
    ctx.fillStyle = placeholder;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
    return;
  }
  const scale = Math.max(w / iw, h / ih);
  const sw = w / scale;
  const sh = h / scale;
  ctx.drawImage(
    image,
    (iw - sw) / 2,
    (ih - sh) / 2,
    sw,
    sh,
    x,
    y,
    w,
    h,
  );
  ctx.restore();
}

/** 二分查找截断文字并加省略号，使绘制宽度不超过 maxWidth。 */
function ellipsize(
  ctx: CanvasRenderingContext2D,
  value: string,
  maxWidth: number,
): string {
  if (ctx.measureText(value).width <= maxWidth) return value;
  let low = 0;
  let high = value.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    const candidate = `${value.slice(0, mid)}…`;
    if (ctx.measureText(candidate).width <= maxWidth) low = mid;
    else high = mid - 1;
  }
  return `${value.slice(0, low)}…`;
}

/** 画布文字样式：字号、颜色，以及可选的字重、字体、对齐和最大宽度。 */
interface TextOptions {
  size: number;
  color: string;
  weight?: number;
  display?: boolean;
  align?: CanvasTextAlign;
  maxWidth?: number;
}

/** 绘制一行文字；设置了最大宽度时自动省略超出的部分。 */
function drawText(
  ctx: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  options: TextOptions,
) {
  if (!value) return;
  ctx.save();
  ctx.textAlign = options.align ?? "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = options.color;
  ctx.font = `${options.weight ?? 500} ${options.size}px ${
    options.display ? DISPLAY_FONT : BODY_FONT
  }`;
  const text = options.maxWidth
    ? ellipsize(ctx, value, options.maxWidth)
    : value;
  ctx.fillText(text, x, y);
  ctx.restore();
}

/** 绘制版式标题与右上角副标题；magazine 版式不使用这套标题样式。 */
function drawTitle(
  ctx: CanvasRenderingContext2D,
  template: CollageTemplate,
  palette: CollagePalette,
  title: string,
  subtitle: string,
) {
  if (title) {
    ctx.save();
    ctx.fillStyle = palette.accent;
    roundedPath(ctx, 40, 46, 44, 5, 2.5);
    ctx.fill();
    ctx.restore();
    drawText(ctx, title, 40, 66, {
      size: template.id === "magazine" ? 48 : 34,
      color: palette.ink,
      weight: 600,
      display: true,
      maxWidth: template.width - 80 - 300,
    });
  }
  drawText(ctx, subtitle, template.width - 40, 72, {
    size: 18,
    color: palette.muted,
    align: "right",
    maxWidth: 280,
  });
}

/** 绘制底部副标题和照片数量。 */
function drawFooter(
  ctx: CanvasRenderingContext2D,
  template: CollageTemplate,
  palette: CollagePalette,
  subtitle: string,
  count: number,
) {
  drawText(ctx, subtitle, 40, template.height - 48, {
    size: 17,
    color: palette.muted,
    maxWidth: template.width - 280,
  });
  drawText(ctx, `${count} PHOTOS`, template.width - 40, template.height - 46, {
    size: 15,
    color: palette.muted,
    align: "right",
  });
}

/** 按给定矩形绘制一张照片，缺图时画占位色块。 */
function drawPhoto(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement | null,
  rect: { x: number; y: number; w: number; h: number },
  radius: number,
  palette: CollagePalette,
) {
  drawCover(
    ctx,
    image,
    rect.x,
    rect.y,
    rect.w,
    rect.h,
    radius,
    palette.placeholder,
  );
}

/** 绘制带旋转和投影的拍立得相框，并在下沿写日期标签。 */
function drawPolaroid(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement | null,
  frame: { x: number; y: number; w: number; h: number; rotate: number },
  label: string,
  palette: CollagePalette,
) {
  const { x, y, w, h, rotate } = frame;
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate((rotate * Math.PI) / 180);
  ctx.shadowColor = "rgba(0,0,0,0.22)";
  ctx.shadowBlur = 32;
  ctx.shadowOffsetY = 14;
  ctx.fillStyle = palette.paper;
  roundedPath(ctx, -w / 2, -h / 2, w, h, 10);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate((rotate * Math.PI) / 180);
  const pad = 18;
  const captionH = 62;
  drawCover(
    ctx,
    image,
    -w / 2 + pad,
    -h / 2 + pad,
    w - pad * 2,
    h - pad * 2 - captionH,
    4,
    palette.placeholder,
  );
  drawText(ctx, label, 0, h / 2 - captionH + 12, {
    size: 18,
    color: palette.muted,
    align: "center",
  });
  ctx.restore();
}

/** 绘制半透明胶带，用于拍立得版式的装饰。 */
function drawTape(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  rotate: number,
  color: string,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((rotate * Math.PI) / 180);
  ctx.globalAlpha = 0.72;
  ctx.fillStyle = color;
  ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.restore();
}

/** 单张海报版式：整图铺底，底部加渐变压暗后绘制白色标题文字。 */
function drawPoster(
  ctx: CanvasRenderingContext2D,
  template: CollageTemplate,
  palette: CollagePalette,
  images: (HTMLImageElement | null)[],
  title: string,
  subtitle: string,
  count: number,
) {
  const W = template.width;
  const H = template.height;
  const pad = 24;
  drawCover(
    ctx,
    images[0] ?? null,
    pad,
    pad,
    W - pad * 2,
    H - pad * 2,
    24,
    palette.placeholder,
  );

  ctx.save();
  roundedPath(ctx, pad, pad, W - pad * 2, H - pad * 2, 24);
  ctx.clip();
  const gradient = ctx.createLinearGradient(0, H * 0.5, 0, H - pad);
  gradient.addColorStop(0, "rgba(0,0,0,0)");
  gradient.addColorStop(1, "rgba(0,0,0,0.78)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, H * 0.5, W, H / 2);
  ctx.restore();

  if (title) {
    ctx.save();
    ctx.fillStyle = palette.accent;
    roundedPath(ctx, 66, H - 274, 48, 6, 3);
    ctx.fill();
    ctx.restore();
    drawText(ctx, title, 66, H - 242, {
      size: 54,
      color: "#FFFFFF",
      weight: 600,
      display: true,
      maxWidth: W - 160,
    });
  }
  drawText(ctx, subtitle, 66, H - 158, {
    size: 20,
    color: "rgba(255,255,255,0.82)",
    maxWidth: W - 300,
  });
  drawText(ctx, `${count} PHOTOS`, W - 66, H - 154, {
    size: 15,
    color: "rgba(255,255,255,0.66)",
    align: "right",
  });
}

/**
 * 按所选版式和配色把照片绘制到 canvas；不同 id 走各自的分栏布局。
 * 画布尺寸由版式决定，调用方再把结果转成 JPEG。
 */
export function drawCollage(
  canvas: HTMLCanvasElement,
  options: {
    template: CollageTemplate;
    palette: CollagePalette;
    images: (HTMLImageElement | null)[];
    photos: Photo[];
    title: string;
    subtitle: string;
  },
) {
  const { template, palette, images, photos, title, subtitle } = options;
  const W = template.width;
  const H = template.height;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("浏览器不支持画布");

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, W, H);

  if (template.id === "poster") {
    drawPoster(ctx, template, palette, images, title, subtitle, photos.length);
    return;
  }

  if (template.id !== "magazine") {
    drawTitle(ctx, template, palette, title, subtitle);
  }

  if (template.id === "grid9") {
    const gap = 8;
    const cell = (W - 80 - gap * 2) / 3;
    for (let index = 0; index < 9; index += 1) {
      drawPhoto(
        ctx,
        images[index] ?? null,
        {
          x: 40 + (index % 3) * (cell + gap),
          y: 112 + Math.floor(index / 3) * (cell + gap),
          w: cell,
          h: cell,
        },
        10,
        palette,
      );
    }
  } else if (template.id === "grid6") {
    const gap = 10;
    const cellW = (W - 80 - gap) / 2;
    const cellH = (H - 120 - 86 - gap * 2) / 3;
    for (let index = 0; index < 6; index += 1) {
      drawPhoto(
        ctx,
        images[index] ?? null,
        {
          x: 40 + (index % 2) * (cellW + gap),
          y: 120 + Math.floor(index / 2) * (cellH + gap),
          w: cellW,
          h: cellH,
        },
        12,
        palette,
      );
    }
  } else if (template.id === "grid4") {
    const gap = 10;
    const cell = (W - 80 - gap) / 2;
    for (let index = 0; index < 4; index += 1) {
      drawPhoto(
        ctx,
        images[index] ?? null,
        {
          x: 40 + (index % 2) * (cell + gap),
          y: 150 + Math.floor(index / 2) * (cell + gap),
          w: cell,
          h: cell,
        },
        16,
        palette,
      );
    }
  } else if (template.id === "grid5") {
    drawPhoto(
      ctx,
      images[0] ?? null,
      { x: 40, y: 130, w: 1000, h: 620 },
      18,
      palette,
    );
    const gap = 10;
    const smallW = (1000 - gap * 3) / 4;
    for (let index = 1; index < 5; index += 1) {
      drawPhoto(
        ctx,
        images[index] ?? null,
        {
          x: 40 + (index - 1) * (smallW + gap),
          y: 764,
          w: smallW,
          h: 430,
        },
        14,
        palette,
      );
    }
  } else if (template.id === "magazine") {
    drawText(ctx, "BABY JOURNAL", 40, 46, {
      size: 15,
      color: palette.accent,
      weight: 600,
      maxWidth: 360,
    });
    drawText(ctx, title, 40, 72, {
      size: 50,
      color: palette.ink,
      weight: 600,
      display: true,
      maxWidth: W - 80 - 280,
    });
    drawText(ctx, subtitle, W - 40, 92, {
      size: 18,
      color: palette.muted,
      align: "right",
      maxWidth: 260,
    });
    drawPhoto(
      ctx,
      images[0] ?? null,
      { x: 40, y: 176, w: W - 80, h: 634 },
      18,
      palette,
    );
    const gap = 12;
    const smallW = (W - 80 - gap * 2) / 3;
    for (let index = 1; index < 4; index += 1) {
      drawPhoto(
        ctx,
        images[index] ?? null,
        {
          x: 40 + (index - 1) * (smallW + gap),
          y: 826,
          w: smallW,
          h: 356,
        },
        14,
        palette,
      );
    }
  } else if (template.id === "film") {
    const strip = { x: 110, y: 124, w: 860, h: 1100 };
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.16)";
    ctx.shadowBlur = 26;
    ctx.shadowOffsetY = 12;
    ctx.fillStyle = palette.strip;
    roundedPath(ctx, strip.x, strip.y, strip.w, strip.h, 18);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.fillStyle = palette.paper;
    ctx.globalAlpha = 0.82;
    for (let index = 0; index < 14; index += 1) {
      const holeY = strip.y + 32 + index * 74;
      roundedPath(ctx, strip.x + 22, holeY, 26, 16, 4);
      ctx.fill();
      roundedPath(ctx, strip.x + strip.w - 48, holeY, 26, 16, 4);
      ctx.fill();
    }
    ctx.restore();

    drawText(ctx, "35 MM", strip.x + strip.w - 22, strip.y + 24, {
      size: 13,
      color: "rgba(255,255,255,0.58)",
      align: "right",
    });

    for (let index = 0; index < 4; index += 1) {
      drawPhoto(
        ctx,
        images[index] ?? null,
        { x: 200, y: 166 + index * 254, w: 680, h: 236 },
        6,
        palette,
      );
    }
  } else if (template.id === "polaroid") {
    ctx.save();
    ctx.globalAlpha = 0.1;
    ctx.fillStyle = palette.accent;
    ctx.beginPath();
    ctx.arc(912, 248, 168, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(132, 1156, 212, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const label = (index: number) =>
      photos[index]?.local_date
        ? photos[index].local_date.slice(5).replace("-", ".")
        : "";

    drawPolaroid(
      ctx,
      images[0] ?? null,
      { x: 52, y: 218, w: 374, h: 474, rotate: -7 },
      "",
      palette,
    );
    drawPolaroid(
      ctx,
      images[1] ?? null,
      { x: 648, y: 664, w: 374, h: 474, rotate: 6 },
      "",
      palette,
    );
    drawPolaroid(
      ctx,
      images[2] ?? null,
      { x: 258, y: 340, w: 558, h: 724, rotate: -2 },
      label(2),
      palette,
    );
    drawTape(ctx, 548, 362, 118, 34, -5, "#F6C453");
  } else if (template.id === "story") {
    drawPhoto(
      ctx,
      images[0] ?? null,
      { x: 40, y: 150, w: W - 80, h: 1020 },
      24,
      palette,
    );
    const gap = 14;
    const smallW = (W - 80 - gap) / 2;
    drawPhoto(
      ctx,
      images[1] ?? null,
      { x: 40, y: 1184, w: smallW, h: 500 },
      18,
      palette,
    );
    drawPhoto(
      ctx,
      images[2] ?? null,
      { x: 40 + smallW + gap, y: 1184, w: smallW, h: 500 },
      18,
      palette,
    );
  } else if (template.id === "duo") {
    const gap = 16;
    const cellW = (W - 80 - gap) / 2;
    drawPhoto(
      ctx,
      images[0] ?? null,
      { x: 40, y: 150, w: cellW, h: 1000 },
      20,
      palette,
    );
    drawPhoto(
      ctx,
      images[1] ?? null,
      { x: 40 + cellW + gap, y: 150, w: cellW, h: 1000 },
      20,
      palette,
    );
  }

  drawFooter(ctx, template, palette, subtitle, photos.length);
}

/** 把画布编码为 JPEG Blob，质量 0.92；编码失败时抛错。 */
export function canvasToJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("图片生成失败"));
      },
      "image/jpeg",
      0.92,
    );
  });
}
