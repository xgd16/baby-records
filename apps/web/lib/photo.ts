/**
 * 相册上传前的客户端处理：
 * - 原图（HEIC / JPEG / PNG / WebP）原样上传，客户端不再重编码整张照片；
 * - 只读 EXIF 拍摄时间，并生成 480px 的 JPEG 缩略图给时间轴；
 * - 原图由服务端后台用 ffmpeg + SVT-AV1 转成 AVIF，成功后删掉原图。
 *
 * 这样只经历一次有损编码（原图 → AVIF），不会出现
 * 原图 → JPEG → AVIF 的二次损失。
 */

/** 缩略图最长边的像素数。 */
const THUMB_EDGE = 480;
/** 缩略图的 JPEG 质量。 */
const THUMB_QUALITY = 0.8;

/** 上传前的照片处理结果：原图、缩略图、尺寸和拍摄时间。 */
export interface PreparedPhoto {
  /** 原始文件，原样上传。 */
  full: File;
  thumb: Blob;
  width: number;
  height: number;
  /** RFC3339，带本地时区偏移。 */
  takenAt: string;
}

/** 读取拍摄时间并生成缩略图；原图原样保留，交给服务端转 AVIF。 */
export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  const takenAt = (await readTakenAt(file).catch(() => null)) ?? fallbackTakenAt(file);

  const url = URL.createObjectURL(file);
  const img = new Image();
  try {
    img.src = url;
    await img.decode();
  } catch {
    URL.revokeObjectURL(url);
    throw new Error("这张照片读不出来，换一张 HEIC/JPG 试试");
  }

  try {
    const thumb = await renderAndEncode(img, THUMB_EDGE, THUMB_QUALITY);
    return {
      full: file,
      thumb: new Blob([thumb.buffer], { type: "image/jpeg" }),
      // 原图尺寸用于展示/排查；服务端会按原图分辨率转 AVIF。
      width: img.naturalWidth || thumb.width,
      height: img.naturalHeight || thumb.height,
      takenAt,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** 按最长边等比缩小后编码为 JPEG；铺白底避免透明区域变黑，结束时释放画布。 */
async function renderAndEncode(
  img: HTMLImageElement,
  maxEdge: number,
  quality: number,
): Promise<{ buffer: ArrayBuffer; width: number; height: number }> {
  const sourceWidth = img.naturalWidth || img.width;
  const sourceHeight = img.naturalHeight || img.height;
  if (!sourceWidth || !sourceHeight) throw new Error("照片尺寸异常");

  const scale = Math.min(1, maxEdge / Math.max(sourceWidth, sourceHeight));
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("浏览器不支持图片处理");

  // 照片没有透明通道；铺白底，避免 PNG 透明区域变黑。
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  try {
    const blob = await canvasToJpeg(canvas, quality);
    const buffer = await blob.arrayBuffer();
    return { buffer, width, height };
  } finally {
    // 尽早释放画布的显存/内存，连续上传多张时更稳。
    canvas.width = 0;
    canvas.height = 0;
  }
}

/** 把 canvas 编码为指定质量的 JPEG Blob。 */
function canvasToJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("照片压缩失败"));
      },
      "image/jpeg",
      quality,
    );
  });
}

/** 用文件修改时间兜底；明显不合理的未来时间改回当前时间。 */
function fallbackTakenAt(file: File): string {
  const last = file.lastModified;
  const now = Date.now();
  if (last && last <= now + 60_000 && last > Date.UTC(1990, 0, 1)) {
    return new Date(last).toISOString();
  }
  return new Date().toISOString();
}

/**
 * 从 JPEG 的 EXIF 里读 DateTimeOriginal。
 * 失败返回 null（HEIC / PNG / 没有 EXIF 都走这里）。
 */
async function readTakenAt(file: File): Promise<string | null> {
  const name = file.name.toLowerCase();
  if (!file.type.includes("jpeg") && !name.endsWith(".jpg") && !name.endsWith(".jpeg")) {
    return null;
  }
  const buffer = await file.slice(0, 256 * 1024).arrayBuffer();
  const view = new DataView(buffer);
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null;

  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    if (view.getUint8(offset) !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = view.getUint8(offset + 1);
    // 无长度的标记
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    if (marker === 0xda) break; // 图像数据开始，后面不会再有 EXIF
    const size = view.getUint16(offset + 2);
    if (size < 2 || offset + 2 + size > view.byteLength) return null;

    if (marker === 0xe1) {
      const start = offset + 4;
      if (
        start + 6 <= view.byteLength &&
        view.getUint32(start) === 0x45786966 && // "Exif"
        view.getUint16(start + 4) === 0
      ) {
        return parseExifDate(view, start + 6);
      }
    }
    offset += 2 + size;
  }
  return null;
}

/** 沿 IFD0 → ExifIFD 链解析时间，优先 DateTimeOriginal，退化到 DateTime。 */
function parseExifDate(view: DataView, base: number): string | null {
  try {
    const order = view.getUint16(base);
    const little = order === 0x4949; // "II"
    if (!little && order !== 0x4d4d) return null; // "MM"
    const read16 = (offset: number) => view.getUint16(base + offset, little);
    const read32 = (offset: number) => view.getUint32(base + offset, little);
    if (read16(2) !== 42) return null;

    const ifd0 = read32(4);
    const exifOffset = findIfdTag(view, base, little, ifd0, 0x8769);
    let raw: string | null = null;
    if (exifOffset) {
      raw = readIfdString(view, base, little, exifOffset, 0x9003);
    }
    if (!raw) raw = readIfdString(view, base, little, ifd0, 0x0132);
    return raw ? exifStringToISO(raw) : null;
  } catch {
    return null;
  }
}

/** 在指定 IFD 中查找标签并返回其指向的偏移；条目数异常时放弃。 */
function findIfdTag(
  view: DataView,
  base: number,
  little: boolean,
  ifdOffset: number,
  wanted: number,
): number | null {
  const count = view.getUint16(base + ifdOffset, little);
  const start = base + ifdOffset + 2;
  if (count > 200 || start + count * 12 > view.byteLength) return null;
  for (let i = 0; i < count; i += 1) {
    const entry = start + i * 12;
    if (view.getUint16(entry, little) === wanted) {
      return view.getUint32(entry + 8, little);
    }
  }
  return null;
}

/** 从指定 IFD 的 ASCII 标签读取字符串，只接受合理长度。 */
function readIfdString(
  view: DataView,
  base: number,
  little: boolean,
  ifdOffset: number,
  wanted: number,
): string | null {
  const count = view.getUint16(base + ifdOffset, little);
  const start = base + ifdOffset + 2;
  if (count > 200 || start + count * 12 > view.byteLength) return null;
  for (let i = 0; i < count; i += 1) {
    const entry = start + i * 12;
    if (view.getUint16(entry, little) !== wanted) continue;
    const type = view.getUint16(entry + 2, little);
    const size = view.getUint32(entry + 4, little);
    if (type !== 2 || size < 10 || size > 64) return null;
    const valueOffset =
      size <= 4 ? entry + 8 : base + view.getUint32(entry + 8, little);
    if (valueOffset + size > view.byteLength) return null;
    let value = "";
    for (let j = 0; j < size; j += 1) {
      const code = view.getUint8(valueOffset + j);
      if (code === 0) break;
      value += String.fromCharCode(code);
    }
    return value;
  }
  return null;
}

/** 把 EXIF 的 YYYY:MM:DD HH:mm:ss 转成 ISO；明显未来或过早的时间视为无效。 */
function exifStringToISO(value: string): string | null {
  const match = value.match(
    /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/,
  );
  if (!match) return null;
  const [, year, month, day, hour, minute, second] = match;
  const date = new Date(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second),
  );
  if (Number.isNaN(date.getTime())) return null;
  const now = Date.now();
  if (date.getTime() > now + 24 * 60 * 60 * 1000) return null;
  if (date.getFullYear() < 1990) return null;
  return date.toISOString();
}
