"use client";


import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { motion } from "motion/react";
import { api, photoUrl } from "@/lib/api";
import { confirmDialog } from "@/lib/dialog";
import { fullDateLabel, timeLabel } from "@/lib/format";
import { springSnappy, springSoft } from "@/lib/motion";
import { preparePhoto } from "@/lib/photo";
import type { Child, Photo, PhotoList } from "@/lib/types";
import { useCached } from "@/lib/use-cached";
import {
  AlbumIcon,
  CameraIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  PauseIcon,
  PlayIcon,
  SearchIcon,
  SparklesIcon,
  TrashIcon,
} from "./icons";
import { CollageStudio } from "./collage-studio";
import { EmptyState, Spinner } from "./ui";

/** 每页读取的照片数量。 */
const PAGE_SIZE = 90;
/** 幻灯片可选的翻页间隔（毫秒）。 */
const SLIDE_INTERVALS = [3000, 5000, 8000];
/** 本地保存翻页间隔所用的 key。 */
const SLIDE_INTERVAL_KEY = "album:slideshow-interval";
/** 播放时控件多久后自动淡出（毫秒）。 */
const CONTROL_HIDE_MS = 3200;

/** 相册页：按日期展示照片，支持搜索、上传、多选、幻灯片和编排。 */
export function AlbumView({
  child,
  refreshKey,
  canWrite,
  online,
  onToast,
}: {
  child: Child;
  refreshKey: number;
  canWrite: boolean;
  online: boolean;
  onToast: (message: string) => void;
}) {
  const childId = child.id;
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  // 搜索词 250ms 防抖，避免每敲一个字就发一次请求。
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [query]);
  const searching = debounced.length > 0;
  const [more, setMore] = useState<Photo[]>([]);
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- 搜索条件变化时丢弃上一页结果
    setMore([]);
  }, [debounced]);
  const [loadingMore, setLoadingMore] = useState(false);
  // 删除后先在本地隐藏，等服务端数据刷新回来再真正移除。
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [slideshow, setSlideshow] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerSeed, setComposerSeed] = useState<Photo[] | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [deletingSelection, setDeletingSelection] = useState(false);
  const [uploading, setUploading] = useState<{
    index: number;
    total: number;
    stage: "compress" | "upload";
    name: string;
  } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const longPressTimer = useRef<number | null>(null);
  const longPressStart = useRef<{ x: number; y: number } | null>(null);
  const suppressClick = useRef(false);
  const suppressTimer = useRef<number | null>(null);

  const { data, loading, error, stale, refresh } = useCached<PhotoList>(
    searching ? `photos:search:${childId}:${debounced}` : `photos:${childId}`,
    () =>
      api.photos({
        childId,
        limit: PAGE_SIZE,
        q: searching ? debounced : undefined,
      }),
    { revision: refreshKey, ttl: searching ? 180_000 : 120_000 },
  );

  // 合并首页与「加载更早」的分页，按 id 去重并过滤已删除的照片。
  const photos = useMemo(() => {
    const seen = new Set<string>();
    const list: Photo[] = [];
    for (const photo of [...(data?.items ?? []), ...more]) {
      if (seen.has(photo.id) || hidden.has(photo.id)) continue;
      seen.add(photo.id);
      list.push(photo);
    }
    return list;
  }, [data, more, hidden]);

  // 按拍摄日期分组，用于渲染时间轴分区。
  const groups = useMemo(() => {
    const map = new Map<string, Photo[]>();
    for (const photo of photos) {
      const list = map.get(photo.local_date);
      if (list) list.push(photo);
      else map.set(photo.local_date, [photo]);
    }
    return [...map.entries()];
  }, [photos]);

  const loadedCount = (data?.items.length ?? 0) + more.length;
  // 服务端总数大于已加载数量时，显示「加载更早的照片」。
  const hasMore = !!data && data.total > loadedCount;

  const pickFiles = useCallback(() => {
    inputRef.current?.click();
  }, []);

  const startSlideshow = useCallback(() => {
    if (photos.length === 0) return;
    setViewerId(photos[0].id);
    setSlideshow(true);
  }, [photos]);

  useEffect(() => {
    return () => {
      if (longPressTimer.current !== null) {
        window.clearTimeout(longPressTimer.current);
      }
      if (suppressTimer.current !== null) {
        window.clearTimeout(suppressTimer.current);
      }
    };
  }, []);

  /** 取消尚未触发的长按计时。 */
  function clearLongPress() {
    if (longPressTimer.current !== null) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
    longPressStart.current = null;
  }

  /** 按住照片超过 420ms 进入多选模式；移动超过 10px 则视为滑动，不算长按。 */
  function startLongPress(event: React.PointerEvent, id: string) {
    if (!canWrite || selecting || deletingSelection) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    clearLongPress();
    longPressStart.current = { x: event.clientX, y: event.clientY };
    longPressTimer.current = window.setTimeout(() => {
      longPressTimer.current = null;
      // 松手后浏览器还会补一次 click，短时间内忽略，避免刚选中又被取消。
      suppressClick.current = true;
      if (suppressTimer.current !== null) {
        window.clearTimeout(suppressTimer.current);
      }
      suppressTimer.current = window.setTimeout(() => {
        suppressClick.current = false;
      }, 700);
      setSelected(new Set([id]));
      setSelecting(true);
      navigator.vibrate?.(12);
    }, 420);
  }

  function moveLongPress(event: React.PointerEvent) {
    const start = longPressStart.current;
    if (!start) return;
    if (
      Math.abs(event.clientX - start.x) > 10 ||
      Math.abs(event.clientY - start.y) > 10
    ) {
      clearLongPress();
    }
  }

  /** 多选模式下切换某张照片的选中状态。 */
  function toggleSelection(id: string) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
    if (next.size === 0) setSelecting(false);
  }

  function handleTileClick(id: string) {
    // 长按结束后浏览器还会补一次 click，别让它打开查看器或取消选择。
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    if (selecting) {
      toggleSelection(id);
      return;
    }
    setViewerId(id);
  }

  function exitSelection() {
    setSelected(new Set());
    setSelecting(false);
  }

  function openComposer(seed?: Photo[]) {
    setComposerSeed(seed && seed.length > 0 ? seed : null);
    setComposerOpen(true);
  }

  function composeSelected() {
    const chosen = photos.filter((photo) => selected.has(photo.id));
    if (chosen.length === 0) return;
    exitSelection();
    openComposer(chosen);
  }

  function toggleSelectAll() {
    if (photos.length === 0) return;
    if (selected.size === photos.length) {
      exitSelection();
    } else {
      setSelected(new Set(photos.map((photo) => photo.id)));
    }
  }

  /** 分批删除选中的照片（服务端单次最多 200 张），成功后从界面移除并刷新。 */
  async function deleteSelected() {
    const ids = [...selected];
    if (!canWrite || ids.length === 0 || deletingSelection) return;
    const ok = await confirmDialog({
      title: `删除选中的 ${ids.length} 张照片？`,
      content: "删除后无法恢复。",
      confirmText: "删除",
      danger: true,
    });
    if (!ok) return;

    setDeletingSelection(true);
    // 服务端一次最多 200 张，这里分批发，避免选满几页后请求被拒。
    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += 200) {
      chunks.push(ids.slice(i, i + 200));
    }
    let removed: string[] = [];
    let failed = 0;
    try {
      for (const chunk of chunks) {
        try {
          const result = await api.deletePhotos(chunk);
          removed = removed.concat(result.ids ?? chunk);
        } catch {
          failed += chunk.length;
        }
      }
      if (removed.length === 0) {
        onToast("删除失败，请重试");
        return;
      }
      setHidden((prev) => {
        const next = new Set(prev);
        for (const id of removed) next.add(id);
        return next;
      });
      setSelected(new Set());
      setSelecting(false);
      await refresh();
      onToast(
        failed > 0
          ? `已删除 ${removed.length} 张，${failed} 张失败`
          : `已删除 ${removed.length} 张照片`,
      );
    } finally {
      setDeletingSelection(false);
    }
  }

  /** 逐张压缩并上传图片：先本地压缩生成缩略图，再提交表单，最后统计成功/失败数。 */
  async function uploadFiles(files: File[]) {
    if (!online) {
      onToast("离线时不能上传照片，联网后再试");
      return;
    }
    const images = files.filter(
      (file) =>
        file.type.startsWith("image/") ||
        /\.(heic|heif|jpe?g|png|webp|avif)$/i.test(file.name),
    );
    if (images.length === 0) {
      onToast("请选择图片文件");
      return;
    }

    let ok = 0;
    let failed = 0;
    for (let i = 0; i < images.length; i += 1) {
      const file = images[i];
      setUploading({
        index: i + 1,
        total: images.length,
        stage: "compress",
        name: file.name,
      });
      try {
        const prepared = await preparePhoto(file);
        setUploading({
          index: i + 1,
          total: images.length,
          stage: "upload",
          name: file.name,
        });
        const form = new FormData();
        form.set("child_id", childId);
        form.set("taken_at", prepared.takenAt);
        form.set("width", String(prepared.width));
        form.set("height", String(prepared.height));
        form.set("photo", prepared.full);
        form.set("thumb", prepared.thumb, "thumb.jpg");
        await api.uploadPhoto(form);
        ok += 1;
      } catch {
        failed += 1;
      }
    }

    setUploading(null);
    if (ok > 0) {
      setMore([]);
      await refresh();
      onToast(
        failed > 0 ? `已上传 ${ok} 张，${failed} 张失败` : `已上传 ${ok} 张照片`,
      );
    } else {
      onToast("上传失败，请重试");
    }
  }

  function onPick(event: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length > 0) void uploadFiles(files);
  }

  /** 加载下一页照片，追加到「more」中；失败时给出提示。 */
  async function loadMore() {
    if (loadingMore) return;
    setLoadingMore(true);
    try {
      const result = await api.photos({
        childId,
        limit: PAGE_SIZE,
        offset: loadedCount,
        q: searching ? debounced : undefined,
      });
      setMore((prev) => [...prev, ...result.items]);
    } catch {
      onToast("读取更早的照片失败");
    } finally {
      setLoadingMore(false);
    }
  }

  /** 删除单张照片并切到相邻的下一张（没有则上一张）。 */
  async function deletePhoto(photo: Photo) {
    const ok = await confirmDialog({
      title: "删除这张照片？",
      content: "删除后无法恢复。",
      confirmText: "删除",
      danger: true,
    });
    if (!ok) return;
    try {
      await api.deletePhoto(photo.id);
      const index = photos.findIndex((item) => item.id === photo.id);
      const next = photos[index + 1] ?? photos[index - 1] ?? null;
      setHidden((prev) => new Set(prev).add(photo.id));
      setViewerId(next?.id ?? null);
      void refresh();
      onToast("照片已删除");
    } catch (e) {
      onToast(e instanceof Error ? e.message : "删除失败");
    }
  }

  if (loading && !data) {
    return <Spinner label="正在整理相册" />;
  }

  if (!data && error) {
    return (
      <div className="card p-5 text-center">
        <p className="text-[13px] text-coral">{error}</p>
        <button
          type="button"
          onClick={() => void refresh()}
          className="btn-primary mt-4"
        >
          重试
        </button>
      </div>
    );
  }

  return (
    <div>
      {selecting ? (
        <motion.div
          initial={{ y: -16, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={springSnappy}
          className="fixed inset-x-0 top-0 z-50 mx-auto w-full max-w-[480px] border-b border-line bg-paper/95 px-4 pb-2.5 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur-md md:left-[88px] md:max-w-[880px] md:px-8 lg:max-w-[1200px] lg:px-10 xl:left-[248px] xl:max-w-[1200px]"
        >
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={exitSelection}
              className="tap px-1 py-2 text-[13px] text-muted"
            >
              取消
            </button>
            <p className="text-[13px] font-medium text-ink">
              已选 {selected.size} 张
            </p>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={composeSelected}
                disabled={selected.size === 0}
                aria-label="编排选中的照片"
                className="tap flex items-center gap-1 rounded-full border border-coral/30 bg-coral-soft px-2.5 py-1.5 text-[12px] font-medium text-coral-strong disabled:opacity-50"
              >
                <SparklesIcon size={14} />
                编排
              </button>
              <button
                type="button"
                onClick={toggleSelectAll}
                className="tap rounded-full border border-line bg-surface px-3 py-1.5 text-[12px] text-muted"
              >
                {photos.length > 0 && selected.size === photos.length
                  ? "取消全选"
                  : "全选"}
              </button>
              <button
                type="button"
                onClick={() => void deleteSelected()}
                disabled={selected.size === 0 || deletingSelection}
                className="tap flex items-center gap-1 rounded-full bg-coral px-3 py-1.5 text-[12px] font-medium text-white disabled:opacity-50"
              >
                <TrashIcon size={14} />
                {deletingSelection ? "删除中…" : "删除"}
              </button>
            </div>
          </div>
        </motion.div>
      ) : null}

      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="text-[12px] text-muted">
          {data ? `共 ${data.total} 张` : "相册"}
          {canWrite && photos.length > 0 ? " · 长按照片可多选" : ""}
          {stale ? " · 显示的是缓存" : ""}
        </p>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {!selecting && photos.length > 0 ? (
            <button
              type="button"
              onClick={() => openComposer()}
              className="tap flex items-center gap-1.5 rounded-full border border-coral/30 bg-coral-soft px-3 py-2 text-[12px] font-medium text-coral-strong"
            >
              <SparklesIcon size={15} />
              编排
            </button>
          ) : null}
          {!selecting && photos.length > 0 ? (
            <button
              type="button"
              onClick={startSlideshow}
              aria-label="幻灯片模式"
              className="tap flex h-9 w-9 items-center justify-center rounded-full border border-line bg-surface text-[12px] font-medium text-ink sm:h-auto sm:w-auto sm:gap-1.5 sm:px-3.5 sm:py-2"
            >
              <PlayIcon size={15} />
              <span className="hidden sm:inline">幻灯片</span>
            </button>
          ) : null}
          {canWrite && !selecting ? (
            <button
              type="button"
              onClick={pickFiles}
              aria-label="上传照片"
              className="btn-primary flex h-9 items-center gap-1.5 px-3 text-[13px] sm:h-auto sm:px-4 sm:py-2"
            >
              <CameraIcon size={16} />
              <span className="hidden sm:inline">上传照片</span>
            </button>
          ) : null}
        </div>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={onPick}
      />

      {!selecting ? (
        <div className="relative mb-4">
          <SearchIcon
            size={16}
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"
          />
          <input
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜日期（如 2026-11-23）或备注"
            aria-label="搜索照片"
            enterKeyHint="search"
            className="w-full rounded-full border border-line bg-surface py-2.5 pl-10 pr-10 text-[13px] text-ink outline-none transition-colors placeholder:text-muted/70 focus:border-coral"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="清空搜索"
              className="tap absolute right-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-muted"
            >
              <CloseIcon size={16} />
            </button>
          ) : null}
        </div>
      ) : null}

      {photos.length === 0 ? (
        <EmptyState
          icon={<AlbumIcon size={30} />}
          title={searching ? "没有找到照片" : "还没有照片"}
          description={
            searching
              ? "换个日期试试，比如 2026-11-23，或清空搜索看全部照片。"
              : "上传后会按拍摄日期排成时间轴，自动压缩，省空间也清晰。"
          }
          action={
            !searching && canWrite ? (
              <button
                type="button"
                onClick={pickFiles}
                className="btn-primary px-5 py-2.5 text-[13px]"
              >
                上传第一张
              </button>
            ) : null
          }
        />
      ) : (
        <div className="space-y-6">
          {groups.map(([date, items]) => (
            <section key={date}>
              <div className="mb-2 flex items-baseline justify-between gap-3">
                <h3 className="display text-[15px] font-semibold text-ink">
                  {fullDateLabel(date)}
                </h3>
                <span className="text-[11px] text-muted">
                  {weekdayLabel(date)} · {items.length} 张
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 md:gap-2 lg:grid-cols-6">
                {items.map((photo) => {
                  const isSelected = selected.has(photo.id);
                  return (
                    <motion.button
                      key={photo.id}
                      type="button"
                      onPointerDown={(event) => startLongPress(event, photo.id)}
                      onPointerMove={moveLongPress}
                      onPointerUp={clearLongPress}
                      onPointerCancel={clearLongPress}
                      onPointerLeave={clearLongPress}
                      onContextMenu={(event) => event.preventDefault()}
                      onClick={() => handleTileClick(photo.id)}
                      whileTap={{ scale: 0.96 }}
                      transition={springSnappy}
                      aria-pressed={selecting ? isSelected : undefined}
                      className={`photo-tile relative aspect-square overflow-hidden rounded-2xl bg-line ${
                        selecting && isSelected
                          ? "ring-2 ring-coral ring-offset-2 ring-offset-paper"
                          : ""
                      }`}
                      aria-label={
                        selecting
                          ? `${isSelected ? "取消选择" : "选择"} ${fullDateLabel(photo.local_date)} 的照片`
                          : `查看 ${fullDateLabel(photo.local_date)} 的照片`
                      }
                    >
                      {/* 缩略图单独存储，时间轴不用加载原图 */}
                      <img
                        src={photoUrl(photo.id, "thumb")}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        draggable={false}
                        className={`pointer-events-none h-full w-full object-cover ${
                          selecting && !isSelected ? "opacity-75" : ""
                        }`}
                      />
                      {selecting ? (
                        <span
                          className={`absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full border-2 ${
                            isSelected
                              ? "border-coral bg-coral text-white"
                              : "border-white/80 bg-black/25 text-white"
                          }`}
                        >
                          <CheckIcon
                            size={14}
                            className={isSelected ? "opacity-100" : "opacity-0"}
                          />
                        </span>
                      ) : null}
                    </motion.button>
                  );
                })}
              </div>
            </section>
          ))}

          {hasMore ? (
            <button
              type="button"
              onClick={() => void loadMore()}
              disabled={loadingMore}
              className="btn-ghost w-full disabled:opacity-60"
            >
              {loadingMore ? "正在加载…" : "加载更早的照片"}
            </button>
          ) : null}
        </div>
      )}

      {uploading ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-24 z-[55] flex justify-center px-5 md:bottom-8">
          <div className="pointer-events-auto w-full max-w-[420px] rounded-3xl border border-line bg-surface px-4 py-3 shadow-[0_12px_30px_rgba(43,39,35,0.16)]">
            <div className="flex items-center gap-3">
              <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-line border-t-coral" />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] text-ink">
                  {uploading.stage === "compress" ? "正在处理" : "正在上传"}{" "}
                  {uploading.index}/{uploading.total}
                </p>
                <p className="truncate text-[11px] text-muted">
                  {uploading.name}
                </p>
              </div>
            </div>
            <div className="mt-2.5 h-1 overflow-hidden rounded-full bg-line">
              <motion.div
                className="h-full rounded-full bg-coral"
                animate={{
                  width: `${((uploading.index - 1) / uploading.total) * 100}%`,
                }}
                transition={springSoft}
              />
            </div>
          </div>
        </div>
      ) : null}

      {viewerId ? (
        <PhotoViewer
          photos={photos}
          activeId={viewerId}
          canWrite={canWrite}
          slideshow={slideshow}
          onSlideshowChange={setSlideshow}
          onClose={() => {
            setViewerId(null);
            setSlideshow(false);
          }}
          onSelect={setViewerId}
          onDelete={deletePhoto}
        />
      ) : null}

      <CollageStudio
        open={composerOpen}
        photos={photos}
        initialPhotos={composerSeed}
        child={child}
        onClose={() => {
          setComposerOpen(false);
          setComposerSeed(null);
        }}
        onToast={onToast}
      />
    </div>
  );
}

/** 把 YYYY-MM-DD 转成中文星期，日期无效时返回空串。 */
function weekdayLabel(localDate: string): string {
  const [year, month, day] = localDate.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  if (Number.isNaN(date.getTime())) return "";
  return ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][date.getDay()];
}

/** 全屏查看器：支持左右翻页、键盘操作、幻灯片自动播放和触摸滑动。 */
function PhotoViewer({
  photos,
  activeId,
  canWrite,
  slideshow,
  onSlideshowChange,
  onClose,
  onSelect,
  onDelete,
}: {
  photos: Photo[];
  activeId: string;
  canWrite: boolean;
  slideshow: boolean;
  onSlideshowChange: (value: boolean) => void;
  onClose: () => void;
  onSelect: (id: string) => void;
  onDelete: (photo: Photo) => Promise<void>;
}) {
  const index = photos.findIndex((photo) => photo.id === activeId);
  const photo = index >= 0 ? photos[index] : null;
  const [deleting, setDeleting] = useState(false);
  const [playing, setPlaying] = useState(true);
  // 从 localStorage 恢复上次选择的翻页间隔，非法值回退到默认值。
  const [intervalMs, setIntervalMs] = useState(() => {
    if (typeof window === "undefined") return SLIDE_INTERVALS[1];
    const saved = Number(window.localStorage.getItem(SLIDE_INTERVAL_KEY));
    return SLIDE_INTERVALS.includes(saved) ? saved : SLIDE_INTERVALS[1];
  });
  const [controlsVisible, setControlsVisible] = useState(true);
  // 页面切到后台时暂停自动播放，回来后从当前照片继续。
  const [pageHidden, setPageHidden] = useState(
    () =>
      typeof document !== "undefined" &&
      document.visibilityState === "hidden",
  );
  const touchRef = useRef<{ x: number; y: number } | null>(null);
  const hideTimer = useRef<number | null>(null);
  const suppressTap = useRef(false);
  const suppressTimer = useRef<number | null>(null);

  const previous = index > 0 ? photos[index - 1] : null;
  const next =
    index >= 0 && index < photos.length - 1 ? photos[index + 1] : null;
  // 普通模式到头就停；幻灯片模式下首尾相接，可以一直循环播放。
  const loopPrevious =
    photos.length > 0 && index >= 0
      ? photos[(index - 1 + photos.length) % photos.length]
      : null;
  const loopNext =
    photos.length > 0 && index >= 0
      ? photos[(index + 1) % photos.length]
      : null;
  const previousTarget = slideshow ? loopPrevious : previous;
  const nextTarget = slideshow ? loopNext : next;

  const clearHideTimer = useCallback(() => {
    if (hideTimer.current !== null) {
      window.clearTimeout(hideTimer.current);
      hideTimer.current = null;
    }
  }, []);

  /** 重新计时：控件显示后过一段时间自动淡出，仅在播放幻灯片时生效。 */
  const scheduleHide = useCallback(() => {
    clearHideTimer();
    if (!slideshow || !playing) return;
    hideTimer.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, CONTROL_HIDE_MS);
  }, [slideshow, playing, clearHideTimer]);

  const pokeControls = useCallback(() => {
    setControlsVisible(true);
    scheduleHide();
  }, [scheduleHide]);

  const togglePlaying = useCallback(() => {
    const next = !playing;
    setPlaying(next);
    if (next) {
      pokeControls();
    } else {
      setControlsVisible(true);
      clearHideTimer();
    }
  }, [playing, pokeControls, clearHideTimer]);

  // 播放中定时淡出控件；暂停或退出幻灯片时保持可见。
  useEffect(() => {
    clearHideTimer();
    if (!slideshow || !playing) return;
    hideTimer.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, CONTROL_HIDE_MS);
    return clearHideTimer;
  }, [slideshow, playing, clearHideTimer, photo?.id]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SLIDE_INTERVAL_KEY, String(intervalMs));
    } catch {
      // 隐私模式下 localStorage 可能不可写，忽略即可。
    }
  }, [intervalMs]);

  useEffect(() => {
    const onVisibility = () =>
      setPageHidden(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      if (suppressTimer.current !== null) {
        window.clearTimeout(suppressTimer.current);
      }
    };
  }, []);

  // 自动翻页；切到后台时暂停，回来后从当前照片继续。
  useEffect(() => {
    if (!slideshow || !playing || pageHidden || index < 0 || photos.length < 2) {
      return;
    }
    const timer = window.setTimeout(() => {
      onSelect(photos[(index + 1) % photos.length].id);
    }, intervalMs);
    return () => window.clearTimeout(timer);
  }, [slideshow, playing, pageHidden, intervalMs, index, photos, onSelect]);

  useEffect(() => {
    if (!photo) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      if (event.key === " " && slideshow) {
        event.preventDefault();
        togglePlaying();
        return;
      }
      if (event.key === "ArrowLeft") {
        const target = slideshow ? loopPrevious : previous;
        if (target && target.id !== photo.id) onSelect(target.id);
      }
      if (event.key === "ArrowRight") {
        const target = slideshow ? loopNext : next;
        if (target && target.id !== photo.id) onSelect(target.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [
    photo,
    previous,
    next,
    loopPrevious,
    loopNext,
    slideshow,
    togglePlaying,
    onClose,
    onSelect,
  ]);

  // 预加载相邻照片，翻页时不用干等。
  useEffect(() => {
    for (const item of [previousTarget, nextTarget]) {
      if (!item) continue;
      const image = new Image();
      image.src = photoUrl(item.id, "full");
    }
  }, [previousTarget, nextTarget]);

  if (!photo) return null;

  async function handleDelete() {
    if (!photo || deleting) return;
    setDeleting(true);
    try {
      await onDelete(photo);
    } finally {
      setDeleting(false);
    }
  }

  function goPrevious() {
    if (!previousTarget || previousTarget.id === photo?.id) return;
    pokeControls();
    onSelect(previousTarget.id);
  }

  function goNext() {
    if (!nextTarget || nextTarget.id === photo?.id) return;
    pokeControls();
    onSelect(nextTarget.id);
  }

  function toggleControls() {
    if (controlsVisible) {
      setControlsVisible(false);
      clearHideTimer();
    } else {
      pokeControls();
    }
  }

  function startSlideshow() {
    setPlaying(true);
    pokeControls();
    onSlideshowChange(true);
  }

  function stopSlideshow() {
    onSlideshowChange(false);
    setControlsVisible(true);
    clearHideTimer();
  }

  function handleStageClick() {
    if (!slideshow) return;
    if (suppressTap.current) {
      suppressTap.current = false;
      return;
    }
    toggleControls();
  }

  /** 左右滑动翻页；横向位移不足时忽略，并抑制随后的点击。 */
  function handleTouchEnd(event: React.TouchEvent) {
    const start = touchRef.current;
    touchRef.current = null;
    if (!start) return;
    const touch = event.changedTouches[0];
    if (!touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy)) return;
    suppressTap.current = true;
    if (suppressTimer.current !== null) {
      window.clearTimeout(suppressTimer.current);
    }
    suppressTimer.current = window.setTimeout(() => {
      suppressTap.current = false;
    }, 450);
    if (dx < 0) goNext();
    else goPrevious();
  }

  return createPortal(
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      role="dialog"
      aria-modal="true"
      aria-label={slideshow ? "照片幻灯片" : "照片全屏查看"}
      className={`fixed inset-0 z-[70] flex flex-col bg-[#171513] text-white ${
        slideshow && !controlsVisible ? "cursor-none" : ""
      }`}
      onTouchStart={(event) => {
        const touch = event.touches[0];
        if (touch) touchRef.current = { x: touch.clientX, y: touch.clientY };
      }}
      onTouchEnd={handleTouchEnd}
    >
      <div
        className={`flex items-center justify-between gap-4 px-4 pb-2 pt-[max(1rem,env(safe-area-inset-top))] transition-opacity duration-300 ${
          controlsVisible ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      >
        <div className="min-w-0">
          <p className="truncate text-[13px] font-medium">
            {fullDateLabel(photo.local_date)}
          </p>
          <p className="mt-0.5 text-[11px] text-white/60">
            {timeLabel(photo.taken_at)}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {slideshow ? (
            <button
              type="button"
              onClick={stopSlideshow}
              aria-label="退出幻灯片"
              className="tap flex h-10 items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3.5 text-[13px] font-medium text-white backdrop-blur-md"
            >
              <ChevronLeftIcon size={18} />
              <span className="hidden sm:inline">退出</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={startSlideshow}
              aria-label="幻灯片模式"
              className="tap flex h-10 items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3.5 text-[13px] font-medium text-white backdrop-blur-md"
            >
              <PlayIcon size={16} />
              <span className="hidden sm:inline">幻灯片</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭全屏查看"
            className="tap flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3.5 text-[13px] font-medium text-white backdrop-blur-md"
          >
            <CloseIcon size={18} />
            关闭
          </button>
        </div>
      </div>

      <div
        className={`relative flex min-h-0 flex-1 items-center justify-center overflow-hidden px-3 ${
          slideshow ? "cursor-none" : ""
        }`}
        onClick={handleStageClick}
        onPointerMove={() => {
          if (slideshow && controlsVisible) scheduleHide();
        }}
      >
        <PhotoImage
          key={photo.id}
          photo={photo}
          kenBurns={slideshow}
          playing={playing}
        />
        {previousTarget && photos.length > 1 ? (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              goPrevious();
            }}
            aria-label="上一张"
            className={`tap absolute left-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-white/10 text-white backdrop-blur-sm transition-opacity duration-300 ${
              controlsVisible ? "opacity-100" : "pointer-events-none opacity-0"
            }`}
          >
            <ChevronLeftIcon size={20} />
          </button>
        ) : null}
        {nextTarget && photos.length > 1 ? (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              goNext();
            }}
            aria-label="下一张"
            className={`tap absolute right-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-white/10 text-white backdrop-blur-sm transition-opacity duration-300 ${
              controlsVisible ? "opacity-100" : "pointer-events-none opacity-0"
            }`}
          >
            <ChevronRightIcon size={20} />
          </button>
        ) : null}
      </div>

      {slideshow ? (
        <div
          className={`flex items-center justify-between gap-3 px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 transition-opacity duration-300 ${
            controlsVisible ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
        >
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={goPrevious}
              aria-label="上一张"
              className="tap flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white"
            >
              <ChevronLeftIcon size={18} />
            </button>
            <button
              type="button"
              onClick={togglePlaying}
              aria-label={playing ? "暂停幻灯片" : "继续幻灯片"}
              className="tap flex h-11 w-11 items-center justify-center rounded-full bg-white text-[#171513]"
            >
              {playing ? <PauseIcon size={18} /> : <PlayIcon size={18} />}
            </button>
            <button
              type="button"
              onClick={goNext}
              aria-label="下一张"
              className="tap flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white"
            >
              <ChevronRightIcon size={18} />
            </button>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-white/60">
              {index + 1} / {photos.length}
            </span>
            <div className="flex items-center gap-0.5 rounded-full bg-white/10 p-0.5 backdrop-blur-sm">
              {SLIDE_INTERVALS.map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => {
                    setIntervalMs(value);
                    pokeControls();
                  }}
                  aria-pressed={intervalMs === value}
                  className={`rounded-full px-2 py-1 text-[11px] transition-colors ${
                    intervalMs === value
                      ? "bg-white text-[#171513]"
                      : "text-white/70"
                  }`}
                >
                  {value / 1000}s
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-4 px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3">
          {canWrite ? (
            <button
              type="button"
              onClick={() => void handleDelete()}
              disabled={deleting}
              className="flex items-center gap-1.5 rounded-full bg-white/10 px-4 py-2 text-[12px] text-white disabled:opacity-50"
            >
              <TrashIcon size={16} />
              {deleting ? "删除中…" : "删除"}
            </button>
          ) : (
            <span />
          )}
          <span className="text-[12px] text-white/60">
            {index + 1} / {photos.length}
          </span>
        </div>
      )}
    </motion.div>,
    document.body,
  );
}

/** 加载原图：显示加载中/失败状态，幻灯片播放时可启用 Ken Burns 动画。 */
function PhotoImage({
  photo,
  kenBurns = false,
  playing = true,
}: {
  photo: Photo;
  kenBurns?: boolean;
  playing?: boolean;
}) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  return (
    <>
      {!loaded ? (
        <span className="absolute h-7 w-7 animate-spin rounded-full border-2 border-white/25 border-t-white" />
      ) : null}
      {failed ? (
        <p className="text-[13px] text-white/70">这张照片暂时加载不出来</p>
      ) : (
        <img
          src={photoUrl(photo.id, "full")}
          alt=""
          draggable={false}
          onLoad={() => setLoaded(true)}
          onError={() => {
            setFailed(true);
            setLoaded(true);
          }}
          className={`max-h-full max-w-full object-contain transition-opacity duration-200 ${
            loaded ? "opacity-100" : "opacity-0"
          } ${kenBurns && loaded ? "slideshow-kenburns" : ""}`}
          style={
            kenBurns && loaded
              ? { animationPlayState: playing ? "running" : "paused" }
              : undefined
          }
        />
      )}
    </>
  );
}
