"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { photoUrl } from "@/lib/api";
import { dateLabel } from "@/lib/format";
import {
  COLLAGE_PALETTES,
  COLLAGE_TEMPLATES,
  canvasToJpeg,
  collageFileName,
  dateRangeLabel,
  defaultCaption,
  drawCollage,
  loadCollageImage,
  paletteById,
  recommendedTemplate,
  templateById,
  type CollagePaletteId,
  type CollageTemplate,
  type CollageTemplateId,
} from "@/lib/collage";
import type { Child, Photo } from "@/lib/types";
import {
  CheckIcon,
  CloseIcon,
  DownloadIcon,
  RefreshIcon,
  ShareIcon,
} from "./icons";

/** 配色偏好在 localStorage 中的键名。 */
const PALETTE_KEY = "album:collage-palette";

/** 从 localStorage 读取上次使用的配色，无效或不可用时回退到默认配色。 */
function readPalette(): CollagePaletteId {
  if (typeof window === "undefined") return "cream";
  try {
    const saved = window.localStorage.getItem(PALETTE_KEY);
    if (COLLAGE_PALETTES.some((item) => item.id === saved)) {
      return saved as CollagePaletteId;
    }
  } catch {
    // 隐私模式下 localStorage 可能不可用。
  }
  return "cream";
}

/** 照片编排工作台：选版式与配色、替换单张照片，并导出或分享拼图。 */
export function CollageStudio({
  open,
  photos,
  initialPhotos,
  child,
  onClose,
  onToast,
}: {
  open: boolean;
  photos: Photo[];
  initialPhotos?: Photo[] | null;
  child: Pick<Child, "name" | "birth_date">;
  onClose: () => void;
  onToast: (message: string) => void;
}) {
  const [templateId, setTemplateId] = useState<CollageTemplateId>(() =>
    recommendedTemplate(photos.length),
  );
  const [paletteId, setPaletteId] = useState<CollagePaletteId>(readPalette);
  const [selection, setSelection] = useState<Photo[]>([]);
  const [caption, setCaption] = useState("");
  const [captionTouched, setCaptionTouched] = useState(false);
  const [images, setImages] = useState<(HTMLImageElement | null)[]>([]);
  const [imageLoading, setImageLoading] = useState(false);
  const [slotPicker, setSlotPicker] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportFile, setExportFile] = useState<{
    url: string;
    blob: Blob;
  } | null>(null);
  const [drawError, setDrawError] = useState("");
  const reduceMotion = useReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const templateStripRef = useRef<HTMLDivElement>(null);
  const exportUrlRef = useRef<string | null>(null);
  const exportToken = useRef(0);
  const openedOnce = useRef(false);

  const template = templateById(templateId);
  const palette = paletteById(paletteId);
  const subtitle = useMemo(() => dateRangeLabel(selection), [selection]);

  // 照片多时按拍摄日期分组，避免一长串缩略图挤在一起；组内按拍摄时间倒序排列。
  const photoGroups = useMemo(() => {
    const groups = new Map<string, Photo[]>();
    for (const photo of photos) {
      const list = groups.get(photo.local_date);
      if (list) list.push(photo);
      else groups.set(photo.local_date, [photo]);
    }
    for (const list of groups.values()) {
      list.sort((a, b) => b.taken_at.localeCompare(a.taken_at));
    }
    return [...groups.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([date, items]) => ({ date, photos: items }));
  }, [photos]);

  // 打开或切换版式时，把当前选中的版式滚动到横向列表中间。
  useEffect(() => {
    if (!open) return;
    const strip = templateStripRef.current;
    if (!strip || strip.scrollWidth <= strip.clientWidth) return;
    const active = strip.querySelector<HTMLElement>(
      'button[aria-pressed="true"]',
    );
    if (!active) return;
    const frame = window.requestAnimationFrame(() => {
      strip.scrollTo({
        left:
          active.offsetLeft - strip.clientWidth / 2 + active.clientWidth / 2,
        behavior: "smooth",
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open, templateId]);

  // 打开时从最近的照片开始：九宫格优先，照片不够时自动降级到更小的版式；
  // 取前 N 张后反转，与后面按拍摄时间升序的展示顺序保持一致。
  useEffect(() => {
    if (!open) {
      openedOnce.current = false;
      return;
    }
    if (openedOnce.current) return;
    openedOnce.current = true;
    const source =
      initialPhotos && initialPhotos.length > 0 ? initialPhotos : photos;
    const nextTemplate = recommendedTemplate(source.length, photos.length);
    const nextSelection = source
      .slice(0, templateById(nextTemplate).slots)
      .reverse();
    setTemplateId(nextTemplate);
    setSelection(nextSelection);
    setCaption(defaultCaption(child, nextSelection));
    setCaptionTouched(false);
    setSlotPicker(null);
    setDrawError("");
  }, [open, photos, initialPhotos, child]);

  // 切换版式时保留已有照片，不够的位置从相册里补。
  useEffect(() => {
    if (!open) return;
    const slots = template.slots;
    // oxlint-disable-next-line react/set-state-in-effect -- 版式切换后补足照片数量，属于状态同步
    setSelection((prev) => {
      if (prev.length === slots) return prev;
      const next =
        prev.length > slots ? prev.slice(prev.length - slots) : prev.slice();
      const used = new Set(next.map((photo) => photo.id));
      for (const photo of photos) {
        if (next.length >= slots) break;
        if (used.has(photo.id)) continue;
        next.push(photo);
        used.add(photo.id);
      }
      next.sort((a, b) => a.taken_at.localeCompare(b.taken_at));
      return next;
    });
  }, [open, template, photos]);

  // 没手动改过文字时，跟着选中的照片自动生成标题。
  useEffect(() => {
    if (!open || captionTouched || selection.length === 0) return;
    const next = defaultCaption(child, selection);
    // oxlint-disable-next-line react/set-state-in-effect -- 标题跟随照片自动生成
    setCaption((prev) => (prev === next ? prev : next));
  }, [open, captionTouched, selection, child]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PALETTE_KEY, paletteId);
    } catch {
      // 忽略隐私模式下的写入失败。
    }
  }, [paletteId]);

  // 打开时锁定页面滚动并接管 Escape：有照片选择弹层时先关弹层，否则关编排。
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (slotPicker !== null) setSlotPicker(null);
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose, slotPicker]);

  // 按当前版式所需的尺寸逐张加载照片；单张失败留空位，不让整体排版失败。
  useEffect(() => {
    if (!open || selection.length === 0) {
      // oxlint-disable-next-line react/set-state-in-effect -- 关闭编排时清理图片缓存状态
      setImages([]);
      // oxlint-disable-next-line react/set-state-in-effect -- 关闭编排时清理加载状态
      setImageLoading(false);
      return;
    }
    let cancelled = false;
    // oxlint-disable-next-line react/set-state-in-effect -- 开始加载图片时更新加载状态
    setImageLoading(true);
    Promise.all(
      selection.map((photo, index) =>
        loadCollageImage(
          photoUrl(photo.id, template.variants[index] ?? "thumb"),
        ).catch(() => null),
      ),
    ).then((loaded) => {
      if (cancelled) return;
      setImages(loaded);
      setImageLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [open, selection, template]);

  // 图片就绪后把版式、配色、照片和标题文字绘制到 canvas，并记录绘制失败原因。
  useEffect(() => {
    if (!open || imageLoading || selection.length === 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      drawCollage(canvas, {
        template,
        palette,
        images,
        photos: selection,
        title: caption.trim(),
        subtitle,
      });
      // oxlint-disable-next-line react/set-state-in-effect -- 画布绘制结果需要反馈到界面
      setDrawError("");
    } catch (error) {
      setDrawError(error instanceof Error ? error.message : "排版失败");
    }
  }, [
    open,
    imageLoading,
    images,
    selection,
    template,
    palette,
    caption,
    subtitle,
  ]);

  // 预览画完后顺手生成可保存/分享的文件，点按钮时不用再等。
  useEffect(() => {
    if (!open || imageLoading || selection.length === 0) return;
    // 递增 token 让上一次未完成的导出失效，避免旧文件覆盖新内容。
    const token = ++exportToken.current;
    // oxlint-disable-next-line react/set-state-in-effect -- 开始生成导出文件
    setExporting(true);
    const timer = window.setTimeout(() => {
      const canvas = canvasRef.current;
      if (!canvas) {
        setExporting(false);
        return;
      }
      canvasToJpeg(canvas)
        .then((blob) => {
          if (token !== exportToken.current) return;
          if (exportUrlRef.current) {
            URL.revokeObjectURL(exportUrlRef.current);
          }
          const url = URL.createObjectURL(blob);
          exportUrlRef.current = url;
          setExportFile({ url, blob });
          setExporting(false);
        })
        .catch(() => {
          if (token === exportToken.current) setExporting(false);
        });
    }, 260);
    return () => {
      window.clearTimeout(timer);
    };
  }, [
    open,
    imageLoading,
    selection,
    templateId,
    paletteId,
    caption,
    subtitle,
  ]);

  // 关闭编排时复位导出状态，并释放之前的 object URL，避免内存泄漏。
  useEffect(() => {
    if (!open) {
      exportToken.current += 1;
      if (exportUrlRef.current) {
        URL.revokeObjectURL(exportUrlRef.current);
        exportUrlRef.current = null;
      }
      // oxlint-disable-next-line react/set-state-in-effect -- 关闭编排时复位导出文件
      setExportFile(null);
      // oxlint-disable-next-line react/set-state-in-effect -- 关闭编排时复位导出状态
      setExporting(false);
    }
  }, [open]);

  // 组件卸载时同样作废在途导出并释放 object URL。
  useEffect(() => {
    return () => {
      exportToken.current += 1;
      if (exportUrlRef.current) {
        URL.revokeObjectURL(exportUrlRef.current);
      }
    };
  }, []);

  if (typeof document === "undefined") return null;

  const fileName = collageFileName(template, selection);
  const canShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function";

  /** 切换版式；照片数量不足时保持当前版式不变。 */
  function chooseTemplate(next: CollageTemplate) {
    if (photos.length < next.slots) return;
    setTemplateId(next.id);
  }

  /** 随机重选一组照片；洗牌后再按拍摄时间排序，保持时间线顺序。 */
  function reshuffle() {
    if (photos.length < template.slots) return;
    const pool = [...photos];
    for (let index = pool.length - 1; index > 0; index -= 1) {
      const swap = Math.floor(Math.random() * (index + 1));
      [pool[index], pool[swap]] = [pool[swap], pool[index]];
    }
    const next = pool
      .slice(0, template.slots)
      .sort((a, b) => a.taken_at.localeCompare(b.taken_at));
    setSelection(next);
    setSlotPicker(null);
  }

  /** 把照片放进当前格子；若它已在别的格子，则两格互换，避免同一照片重复出现。 */
  function pickPhoto(photo: Photo) {
    const slot = slotPicker;
    if (slot === null) return;
    setSelection((prev) => {
      const next = [...prev];
      const existing = next.findIndex((item) => item.id === photo.id);
      // 已用在其他格子时，把那格的照片换过来，保证每格仍是不同照片。
      if (existing >= 0 && existing !== slot) {
        next[existing] = next[slot];
      }
      next[slot] = photo;
      return next;
    });
    setSlotPicker(null);
  }

  /** 通过临时链接触发浏览器下载已生成的 JPEG 文件。 */
  function download() {
    if (!exportFile) return;
    const link = document.createElement("a");
    link.href = exportFile.url;
    link.download = fileName;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();
    onToast("图片已生成，正在保存");
  }

  /** 优先调用系统分享；不支持或分享失败时回退到下载，用户主动取消则结束。 */
  async function share() {
    if (!exportFile) return;
    const file = new File([exportFile.blob], fileName, {
      type: "image/jpeg",
    });
    try {
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: "小芽相册",
          text: caption.trim() || "宝宝的照片",
        });
        return;
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return;
      }
    }
    download();
  }

  return createPortal(
    <>
      <AnimatePresence>
        {open ? (
          <motion.div
            key="collage-studio"
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={
              reduceMotion
                ? { opacity: 0 }
                : {
                    opacity: 0,
                    y: 12,
                    transition: { duration: 0.2, ease: [0.4, 0, 1, 1] },
                  }
            }
            transition={{
              duration: reduceMotion ? 0 : 0.32,
              ease: [0.4, 0, 0.2, 1],
            }}
            className="fixed inset-0 z-[75] overflow-y-auto overscroll-contain bg-paper"
          >
            <div className="sticky top-0 z-10 border-b border-line bg-paper/95 backdrop-blur-md">
          <div className="mx-auto flex w-full max-w-[560px] items-center justify-between px-5 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] lg:max-w-[1200px] lg:justify-start lg:gap-3 lg:px-10 lg:pb-4 lg:pt-5">
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭照片编排"
              className="tap flex h-9 w-9 items-center justify-center rounded-full border border-line bg-surface text-muted"
            >
              <CloseIcon size={19} />
            </button>
            <div className="text-center lg:text-left">
              <p className="display text-[16px] font-semibold text-ink lg:text-[18px]">
                快速编排
              </p>
              <p className="mt-0.5 text-[10px] text-muted lg:text-[11px]">
                选版式 · 点照片替换 · 保存分享
              </p>
            </div>
            <span className="h-9 w-9 lg:hidden" />
          </div>
        </div>

        <div className="mx-auto w-full max-w-[560px] px-5 pb-6 lg:grid lg:max-w-[1200px] lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-x-10 lg:px-10 lg:pb-10">
          <section className="mt-4 lg:col-start-2 lg:row-start-1 lg:mt-3">
            <div className="mb-2 flex items-end justify-between">
              <h2 className="display text-[16px] font-semibold text-ink">
                选个版式
              </h2>
              <span className="text-[11px] text-muted">
                {photos.length} 张可选
              </span>
            </div>
            <div className="relative">
              <div
                ref={templateStripRef}
                className="hide-scrollbar -mx-5 flex snap-x gap-2.5 overflow-x-auto px-5 pb-1 md:mx-0 md:flex-wrap md:overflow-visible md:px-0 lg:grid lg:grid-cols-4 lg:gap-2"
              >
                {COLLAGE_TEMPLATES.map((item) => {
                  const missing = item.slots - photos.length;
                  const unavailable = missing > 0;
                  const selected = item.id === templateId;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => chooseTemplate(item)}
                      disabled={unavailable}
                      aria-pressed={selected}
                      className={`tap w-[86px] shrink-0 snap-start rounded-2xl border p-1.5 text-left transition-colors lg:w-full ${
                        selected
                          ? "border-coral bg-coral-soft"
                          : "border-line bg-surface"
                      } ${unavailable ? "opacity-40" : ""}`}
                    >
                      <span className="relative block aspect-[4/5] overflow-hidden rounded-xl bg-paper">
                        {item.preview.map((rect, index) => (
                          <span
                            key={index}
                            className="absolute rounded-[3px]"
                            style={{
                              left: `${rect.x * 100}%`,
                              top: `${rect.y * 100}%`,
                              width: `${rect.w * 100}%`,
                              height: `${rect.h * 100}%`,
                              transform: rect.rotate
                                ? `rotate(${rect.rotate}deg)`
                                : undefined,
                              background: selected
                                ? "var(--coral)"
                                : "var(--line)",
                            }}
                          />
                        ))}
                      </span>
                      <span
                        className={`mt-1.5 block text-center text-[11px] font-medium ${
                          selected ? "text-coral-strong" : "text-ink"
                        }`}
                      >
                        {item.name}
                      </span>
                      <span className="mt-0.5 block text-center text-[9px] leading-3 text-muted">
                        {unavailable ? `还差 ${missing} 张` : `${item.slots} 张`}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div
                aria-hidden
                className="pointer-events-none absolute inset-y-0 right-0 w-8 md:hidden"
                style={{
                  background:
                    "linear-gradient(to left, var(--paper), transparent)",
                }}
              />
            </div>
            <p className="mt-1 text-[10px] text-muted md:hidden">
              左右滑动查看更多版式
            </p>
          </section>

          <section className="mt-4 lg:sticky lg:top-[92px] lg:col-start-1 lg:row-span-3 lg:row-start-1 lg:mt-3 lg:self-start">
            <div className="relative rounded-[28px] border border-line bg-surface p-2 shadow-[0_12px_30px_rgba(43,39,35,0.10)]">
              <div className="relative mx-auto w-fit max-w-full">
                <canvas
                  ref={canvasRef}
                  aria-label="相册编排预览"
                  className="block h-auto max-h-[54dvh] w-auto max-w-full rounded-[20px] bg-paper lg:max-h-[calc(100dvh-180px)]"
                />
                {/* 透明按钮与画布格子同位置，点击即可进入该格的照片选择 */}
                {!imageLoading
                  ? template.preview.map((rect, index) => (
                      <button
                        key={index}
                        type="button"
                        onClick={() => setSlotPicker(index)}
                        aria-label={`替换第 ${index + 1} 张照片`}
                        className="group absolute rounded-[8px] outline-none ring-coral focus-visible:ring-2"
                        style={{
                          left: `${rect.x * 100}%`,
                          top: `${rect.y * 100}%`,
                          width: `${rect.w * 100}%`,
                          height: `${rect.h * 100}%`,
                        }}
                      >
                        <span className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-[8px] bg-black/0 opacity-0 transition group-hover:bg-black/25 group-hover:opacity-100 group-focus-visible:bg-black/25 group-focus-visible:opacity-100">
                          <span className="rounded-full bg-white/95 px-2 py-1 text-[10px] font-medium text-[#2B2723] shadow-sm">
                            替换
                          </span>
                        </span>
                      </button>
                    ))
                  : null}
              </div>
              {imageLoading ? (
                <div className="absolute inset-0 grid place-items-center rounded-[28px] bg-paper/70 backdrop-blur-sm">
                  <div className="flex items-center gap-2.5 rounded-full bg-surface px-4 py-2 text-[12px] text-muted shadow-sm">
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-coral" />
                    正在排版…
                  </div>
                </div>
              ) : null}
            </div>
            <p className="mt-2 text-center text-[11px] leading-5 text-muted">
              点画面里的任意照片可以单独替换
              <span className="mx-1.5 text-muted/40">|</span>
              顺序按拍摄时间自动排列
            </p>
            {drawError ? (
              <p className="mt-1 text-center text-[11px] text-coral">
                {drawError}
              </p>
            ) : null}
          </section>

          <section className="mt-4 space-y-3 lg:col-start-2 lg:row-start-2 lg:mt-3">
            <div className="card-flat p-3.5">
              <div className="flex items-center justify-between">
                <p className="text-[12px] font-medium text-ink">配色</p>
                <p className="text-[10px] text-muted">跟着照片的色调选</p>
              </div>
              <div className="mt-2.5 flex gap-1.5">
                {COLLAGE_PALETTES.map((item) => {
                  const active = item.id === paletteId;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setPaletteId(item.id)}
                      aria-pressed={active}
                      className={`tap flex flex-1 items-center justify-center gap-1.5 rounded-full border px-2 py-2 text-[11px] transition-colors ${
                        active
                          ? "border-coral bg-coral-soft text-coral-strong"
                          : "border-line bg-surface text-muted"
                      }`}
                    >
                      <span
                        className="h-4 w-4 shrink-0 rounded-full border"
                        style={{
                          background: item.bg,
                          borderColor: item.line,
                          boxShadow:
                            item.id === "night"
                              ? "inset 0 0 0 1px rgba(255,255,255,0.16)"
                              : undefined,
                        }}
                      />
                      {item.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="card-flat block p-3.5">
              <span className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-ink">
                  文字
                </span>
                <span className="text-[10px] text-muted">
                  {caption.length}/24
                </span>
              </span>
              <input
                value={caption}
                maxLength={24}
                onChange={(event) => {
                  setCaptionTouched(true);
                  setCaption(event.target.value);
                }}
                placeholder="留空则不显示文字"
                className="field mt-2 !min-h-10 py-0 text-[13px]"
              />
              <span className="mt-1.5 block text-[10px] text-muted">
                默认会自动写宝宝名字和拍摄时的天数
              </span>
            </label>
          </section>

          <div className="sticky bottom-0 z-10 -mx-5 mt-5 border-t border-line bg-paper/95 px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-md lg:static lg:col-start-2 lg:row-start-3 lg:mx-0 lg:mt-3 lg:rounded-2xl lg:border lg:border-line lg:bg-surface lg:p-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={reshuffle}
                className="tap flex h-12 shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-[12px] text-muted"
              >
                <RefreshIcon size={15} />
                换一组
              </button>
              <button
                type="button"
                onClick={download}
                disabled={!exportFile || exporting}
                className="btn-primary min-w-0 flex-1 text-[14px]"
              >
                <DownloadIcon size={17} />
                {exporting ? "生成中…" : "保存图片"}
              </button>
              {canShare ? (
                <button
                  type="button"
                  onClick={() => void share()}
                  disabled={!exportFile || exporting}
                  aria-label="分享图片"
                  className="tap flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-ink disabled:opacity-50"
                >
                  <ShareIcon size={19} />
                </button>
              ) : null}
            </div>
          </div>
          </div>
        </motion.div>
        ) : null}
      </AnimatePresence>

      <AnimatePresence>
        {open && slotPicker !== null ? (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-[90] flex items-end justify-center bg-[#2b2723]/45 backdrop-blur-[2px] md:items-center md:p-6"
            onClick={() => setSlotPicker(null)}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="选择照片"
              initial={{ y: 36, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 36, opacity: 0 }}
              transition={{ type: "spring", stiffness: 420, damping: 38 }}
              onClick={(event) => event.stopPropagation()}
              className="flex max-h-[86dvh] w-full max-w-[640px] flex-col overflow-hidden rounded-t-[28px] border border-line bg-paper p-4 md:rounded-[28px]"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="display text-[16px] font-semibold text-ink">
                    替换第 {slotPicker + 1} 张
                  </p>
                  <p className="mt-0.5 text-[11px] text-muted">
                    点一张照片，位置会立即更新 · 共 {photos.length} 张
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSlotPicker(null)}
                  aria-label="关闭选择照片"
                  className="tap flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-muted"
                >
                  <CloseIcon size={17} />
                </button>
              </div>
              <div className="mt-3 min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1">
                {photos.length === 0 ? (
                  <p className="py-12 text-center text-[13px] text-muted">
                    还没有可选照片
                  </p>
                ) : (
                  <div className="flex flex-col gap-4 pb-3">
                    {photoGroups.map((group) => (
                      <section key={group.date}>
                        <div className="sticky top-0 z-10 -mx-1 flex items-center justify-between bg-paper/95 px-1 py-2 backdrop-blur">
                          <p className="text-[12px] font-medium text-ink">
                            {dateLabel(group.date)}
                          </p>
                          <p className="text-[10px] text-muted">
                            {group.photos.length} 张
                          </p>
                        </div>
                        <div className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-3">
                          {group.photos.map((photo) => {
                            // 当前格子的照片打勾；已用在其他格子的标「已用」。
                            const current = selection[slotPicker]?.id === photo.id;
                            const used = selection.some(
                              (item) => item.id === photo.id,
                            );
                            const thumb = photoUrl(photo.id, "thumb");
                            return (
                              <button
                                key={photo.id}
                                type="button"
                                onClick={() => pickPhoto(photo)}
                                aria-pressed={current}
                                className={`photo-tile relative aspect-[3/4] overflow-hidden rounded-2xl border bg-line/40 ${
                                  current
                                    ? "border-coral ring-2 ring-coral/40"
                                    : "border-line/70"
                                }`}
                                aria-label={`选择 ${dateLabel(photo.local_date)} 的照片`}
                              >
                                <span
                                  aria-hidden
                                  className="absolute inset-0 scale-105 bg-cover bg-center opacity-35 blur-md"
                                  style={{ backgroundImage: `url(${thumb})` }}
                                />
                                <img
                                  src={thumb}
                                  alt=""
                                  loading="lazy"
                                  decoding="async"
                                  draggable={false}
                                  className={`pointer-events-none relative h-full w-full object-contain p-0.5 transition-opacity ${
                                    used && !current ? "opacity-45" : ""
                                  }`}
                                />
                                {current ? (
                                  <span className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-coral text-white shadow-[0_2px_8px_rgba(0,0,0,0.22)]">
                                    <CheckIcon size={14} />
                                  </span>
                                ) : used ? (
                                  <span className="absolute bottom-2 left-2 rounded-full bg-black/50 px-2 py-0.5 text-[10px] text-white backdrop-blur">
                                    已用
                                  </span>
                                ) : null}
                              </button>
                            );
                          })}
                        </div>
                      </section>
                    ))}
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </>,
    document.body,
  );
}
