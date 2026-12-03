"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { AnimatePresence, motion } from "motion/react";
import { api, getToken, setToken } from "@/lib/api";
import { clearClientCache, readCache, writeCache } from "@/lib/cache";
import { ageLabel, kindLabels } from "@/lib/format";
import { easeOut, springSnappy } from "@/lib/motion";
import { pathForTab, TAB_TITLES, type Tab } from "@/lib/routes";
import {
  applyTheme,
  getThemeMode,
  saveThemeMode,
  themeForMode,
  watchSystemTheme,
  type ThemeMode,
} from "@/lib/theme";
import { useTabRoute } from "@/lib/use-tab-route";
import {
  isOnline as browserOnline,
  queueSize,
  subscribeQueue,
  syncQueue,
} from "@/lib/offline";
import type { Entry, EntryKind, Summary, User } from "@/lib/types";
import { useCached } from "@/lib/use-cached";
import { AISheet } from "./ai-sheet";
import { AlbumView } from "./album-view";
import { FamilyView } from "./family-view";
import {
  AlbumIcon,
  ChartIcon,
  FamilyIcon,
  HomeIcon,
  MoonIcon,
  PlusIcon,
  SproutIcon,
  SunIcon,
  TimelineIcon,
  TrashIcon,
} from "./icons";
import { Login } from "./login";
import { InstallCard, OfflineBanner } from "./pwa";
import { QuickRecord, type QuickDraft } from "./quick-record";
import { ReportsView } from "./reports-view";
import { Setup } from "./setup";
import { TimelineView } from "./timeline-view";
import { TodayClock } from "./today-clock";
import { TodayView } from "./today-view";
import { TrashSheet } from "./trash-sheet";
import { Toast, Spinner } from "./ui";

/** 按当前小时返回问候语，深夜到傍晚分档。 */
function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 5) return "夜深了";
  if (hour < 11) return "早上好";
  if (hour < 14) return "中午好";
  if (hour < 18) return "下午好";
  return "晚上好";
}

/** 应用主壳：负责启动初始化、登录、主题切换、离线同步以及各标签视图的切换。 */
export default function AppShell() {
  const [booting, setBooting] = useState(true);
  const [setupChecked, setSetupChecked] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const { tab, navigate } = useTabRoute();
  const [refreshKey, setRefreshKey] = useState(0);
  const [themeMode, setThemeModeState] = useState<ThemeMode>(() => getThemeMode());
  const [night, setNight] = useState(
    () => themeForMode(getThemeMode()) === "night",
  );

  const [quickOpen, setQuickOpen] = useState(false);
  const [quickKind, setQuickKind] = useState<EntryKind>("feeding");
  const [quickDraft, setQuickDraft] = useState<QuickDraft | null>(null);
  const [editingEntry, setEditingEntry] = useState<Entry | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const syncingRef = useRef(false);

  const [toast, setToast] = useState<{
    message: string;
    actionLabel?: string;
    onAction?: () => void;
  } | null>(null);

  const summaryCache = useCached<Summary>(
    user ? `summary:${user.id}` : null,
    () => api.summary(),
    { enabled: !!user, revision: refreshKey, ttl: 60_000 },
  );
  const summary = summaryCache.data;
  const error = summaryCache.error;
  const { refresh: refreshSummary } = summaryCache;

  /** 启动流程：从 DOM 同步主题、探测初始化状态，并先用缓存用户渲染再拉取最新用户信息。 */
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- 启动时从 DOM 同步主题
    setNight(document.documentElement.dataset.theme === "night");
    let active = true;
    void api
      .setupStatus()
      .then((status) => {
        if (active) setNeedsSetup(status.needs_setup);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setSetupChecked(true);
      });
    if (!getToken()) {
      setBooting(false);
      return;
    }

    // 先用缓存的用户信息把界面顶上去，离线冷启动也能直接看。
    const cachedUser = readCache<User>("me");
    if (cachedUser) {
      setUser(cachedUser.data);
      setBooting(false);
    }

    void api
      .me()
      .then(({ user: next }) => {
        if (!active) return;
        setUser(next);
        writeCache("me", next);
      })
      .catch(() => {
        // 离线或网关错误时保留缓存用户；401 由全局事件统一处理。
      })
      .finally(() => {
        if (active) setBooting(false);
      });

    return () => {
      active = false;
    };
  }, []);

  /** 全局 401 事件：清空用户并重新探测是否需要初始化。 */
  useEffect(() => {
    const onUnauthorized = () => {
      setUser(null);
      void api
        .setupStatus()
        .then((status) => setNeedsSetup(status.needs_setup))
        .catch(() => {});
    };
    window.addEventListener("baby:unauthorized", onUnauthorized);
    return () => window.removeEventListener("baby:unauthorized", onUnauthorized);
  }, []);

  useEffect(() => {
    // 管理员关掉了相册权限时，别把用户留在已经不可见的页面。
    if (tab === "album" && user && user.role !== "owner" && user.album_access === false) {
      navigate("today", { replace: true });
    }
  }, [tab, user, navigate]);

  useEffect(() => {
    // 切页回到顶部，宽屏上尤其明显。
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [tab]);

  /** 递增刷新序号使各视图缓存失效，并刷新汇总数据。 */
  const refresh = useCallback(async () => {
    setRefreshKey((key) => key + 1);
    await refreshSummary();
  }, [refreshSummary]);

  /** 把离线队列同步到服务端；用 ref 防止并发，成功后刷新汇总并提示结果。 */
  const syncNow = useCallback(async () => {
    if (!browserOnline() || syncingRef.current) return;
    syncingRef.current = true;
    setSyncing(true);
    try {
      const result = await syncQueue();
      if (result.synced > 0 || result.skipped > 0) {
        const parts: string[] = [];
        if (result.synced > 0) parts.push(`已同步 ${result.synced} 条离线记录`);
        if (result.skipped > 0) parts.push(`跳过 ${result.skipped} 条无效记录`);
        setToast({ message: parts.join("，") });
        if (result.synced > 0) await refresh();
      }
    } finally {
      syncingRef.current = false;
      setSyncing(false);
      setPending(queueSize());
    }
  }, [refresh]);

  /** 挂载时同步在线状态与待同步条数，并监听网络恢复和队列变化以自动同步。 */
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- 挂载时同步在线状态和离线队列
    setOnline(browserOnline());
    setPending(queueSize());
    const unsubscribe = subscribeQueue(() => setPending(queueSize()));
    const onOnline = () => {
      setOnline(true);
      void syncNow();
    };
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    if (browserOnline()) void syncNow();
    return () => {
      unsubscribe();
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [syncNow, user?.id]);

  /** 切换主题模式并持久化，同时更新夜间状态供按钮与视图使用。 */
  function changeThemeMode(mode: ThemeMode) {
    setThemeModeState(mode);
    saveThemeMode(mode);
    setNight(themeForMode(mode) === "night");
  }

  /** 日夜开关：在日间与夜间模式之间切换。 */
  function toggleNight() {
    changeThemeMode(night ? "day" : "night");
  }

  /** 主题联动：system 跟随系统偏好，auto 按时间定时切换；页面重新可见或获得焦点时也重新同步。 */
  // 跟随系统深色模式；跟随时间则 20:00–07:00 自动夜间。
  useEffect(() => {
    if (themeMode !== "auto" && themeMode !== "system") return;
    const sync = () => {
      const theme = themeForMode(themeMode);
      applyTheme(theme);
      setNight(theme === "night");
    };
    sync();
    const timer =
      themeMode === "auto" ? window.setInterval(sync, 60_000) : undefined;
    const stopSystem =
      themeMode === "system" ? watchSystemTheme(sync) : undefined;
    const onVisible = () => {
      if (document.visibilityState === "visible") sync();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", sync);
    return () => {
      if (timer !== undefined) window.clearInterval(timer);
      stopSystem?.();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", sync);
    };
  }, [themeMode]);

  /** 打开快速记录：新建可带入草稿（如 AI 生成的内容）。 */
  function openQuick(kind: EntryKind, draft: QuickDraft | null = null) {
    setEditingEntry(null);
    setQuickKind(kind);
    setQuickDraft(draft);
    setQuickOpen(true);
  }

  /** 以编辑模式打开已有记录，类型固定为该记录的类型。 */
  function openEdit(entry: Entry) {
    setEditingEntry(entry);
    setQuickKind(entry.kind);
    setQuickDraft(null);
    setQuickOpen(true);
  }

  /** 关闭快速记录并清空草稿与编辑目标。 */
  function closeQuick() {
    setQuickOpen(false);
    setQuickDraft(null);
    setEditingEntry(null);
  }

  /** 新建成功：提示并附带撤销入口，随后刷新汇总。 */
  async function handleCreated(entry: Entry) {
    setQuickOpen(false);
    setQuickDraft(null);
    setEditingEntry(null);
    setToast({
      message: `${kindLabels[entry.kind]}已记下`,
      actionLabel: "撤销",
      onAction: () => void undo(entry.id),
    });
    await refresh();
  }

  /** 更新成功：提示并刷新汇总。 */
  async function handleUpdated(entry: Entry) {
    setQuickOpen(false);
    setQuickDraft(null);
    setEditingEntry(null);
    setToast({ message: `${kindLabels[entry.kind]}记录已更新` });
    await refresh();
  }

  /** 离线入队成功：提示联网后自动同步，并更新待同步条数。 */
  function handleQueued() {
    setQuickOpen(false);
    setQuickDraft(null);
    setEditingEntry(null);
    setToast({ message: "已离线保存，联网后自动同步" });
    setPending(queueSize());
  }

  /** 撤销刚创建的记录：删除后刷新汇总。 */
  async function undo(entryId: string) {
    try {
      await api.deleteEntry(entryId);
      setToast({ message: "已撤销" });
      await refresh();
    } catch {
      setToast({ message: "撤销失败，请重试" });
    }
  }

  /** 退出登录：清除令牌与本地缓存，回到今日页并重置刷新序号。 */
  function logout() {
    setToken(null);
    clearClientCache();
    setUser(null);
    navigate("today", { replace: true });
    setRefreshKey(0);
  }

  if ((booting || !setupChecked) && !user) {
    return (
      <main className="relative z-10 flex min-h-dvh flex-col items-center justify-center gap-5">
        <div className="flex h-20 w-20 animate-breathe items-center justify-center rounded-[28px] bg-coral-soft text-coral">
          <SproutIcon size={44} />
        </div>
        <Spinner label="正在打开手账" />
      </main>
    );
  }

  if (needsSetup) {
    return (
      <Setup
        onDone={(nextUser) => {
          setNeedsSetup(false);
          writeCache("me", nextUser);
          setUser(nextUser);
        }}
      />
    );
  }

  if (!user) {
    return (
      <Login
        onLogin={(nextUser) => {
          // 换账号前先清掉上一个人的缓存，避免串数据。
          clearClientCache();
          writeCache("me", nextUser);
          setUser(nextUser);
        }}
      />
    );
  }

  if (!summary) {
    return (
      <main className="relative z-10 mx-auto flex min-h-dvh max-w-[480px] flex-col items-center justify-center gap-4 px-5">
        {summaryCache.loading ? (
          <Spinner label="正在读取宝宝档案" />
        ) : (
          <>
            <p className="text-[14px] text-muted">
              {error || "正在读取宝宝档案"}
            </p>
            <button
              onClick={() => void summaryCache.refresh()}
              className="btn-primary"
            >
              重试
            </button>
            <button onClick={logout} className="text-[12px] text-muted">
              退出登录
            </button>
          </>
        )}
      </main>
    );
  }

  const canWrite = user.role !== "viewer";
  const isOwner = user.role === "owner";
  // 老缓存里可能没有这个字段，只有明确为 false 时才隐藏。
  const canViewAlbum = user.role === "owner" || user.album_access !== false;

  return (
    <div className="relative z-10 min-h-dvh md:pl-[88px] xl:pl-[248px]">
      <SideNav
        tab={tab}
        canViewAlbum={canViewAlbum}
        canWrite={canWrite}
        night={night}
        onToggleNight={toggleNight}
        onTab={navigate}
        onQuick={() => openQuick("feeding")}
      />

      <div className="mx-auto w-full max-w-[480px] px-5 pb-28 pt-4 md:max-w-[880px] md:px-8 md:pb-14 md:pt-8 lg:max-w-[1200px] lg:px-10">
        <header className="mb-5 flex items-center justify-between md:hidden">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-coral-soft text-coral">
              <SproutIcon size={24} />
            </div>
            <div>
              <p className="display text-[20px] font-semibold leading-none text-ink">
                小芽
              </p>
              <p className="mt-1 text-[11px] text-muted">宝宝手账</p>
            </div>
          </div>
          <button
            type="button"
            onClick={toggleNight}
            aria-label={night ? "切换到日间模式" : "切换到夜间模式"}
            className="tap flex h-10 w-10 items-center justify-center rounded-full border border-line bg-surface text-muted"
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={night ? "sun" : "moon"}
                initial={{ opacity: 0, rotate: -60, scale: 0.6 }}
                animate={{ opacity: 1, rotate: 0, scale: 1 }}
                exit={{ opacity: 0, rotate: 60, scale: 0.6 }}
                transition={{ duration: 0.18, ease: "easeOut" }}
                className="flex"
              >
                {night ? <SunIcon size={18} /> : <MoonIcon size={18} />}
              </motion.span>
            </AnimatePresence>
          </button>
        </header>

        <OfflineBanner
          online={online}
          pending={pending}
          syncing={syncing}
          onSync={() => void syncNow()}
          cachedAt={summaryCache.updatedAt}
          stale={summaryCache.stale}
        />

        <main>
          <motion.div
            key={tab}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={easeOut}
          >
            {tab === "today" ? (
              <div className="mb-4 flex items-start justify-between gap-6 md:mb-6">
                <div className="min-w-0">
                  <p className="text-[12px] text-muted">{greeting()}</p>
                  <h1 className="display mt-0.5 text-[28px] font-semibold leading-tight text-ink md:text-[32px] lg:text-[34px]">
                    {summary.child.name}的今天
                  </h1>
                  <p className="mt-1 text-[12px] text-muted md:text-[13px]">
                    {ageLabel(summary.child.birth_date)} ·{" "}
                    {summary.today.feeding_count > 0
                      ? `今天第 ${summary.today.feeding_count} 次喂养`
                      : "今天还没有喂养"}
                  </p>
                </div>
                <TodayClock className="hidden shrink-0 md:block" />
              </div>
            ) : (
              <div className="mb-4 flex items-start justify-between gap-3 md:mb-6">
                <div>
                  <h1 className="display text-[28px] font-semibold leading-tight text-ink md:text-[32px] lg:text-[34px]">
                    {TAB_TITLES[tab]}
                  </h1>
                  <p className="mt-1 text-[12px] text-muted md:text-[13px]">
                    {summary.child.name} · {ageLabel(summary.child.birth_date)}
                  </p>
                </div>
                {tab === "timeline" && canWrite ? (
                  <button
                    type="button"
                    onClick={() => setTrashOpen(true)}
                    className="tap mt-1 flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-[11px] text-muted md:mt-2 md:text-[12px]"
                  >
                    <TrashIcon size={14} />
                    回收站
                  </button>
                ) : null}
              </div>
            )}

            {tab === "today" ? (
              <TodayView
                summary={summary}
                onQuick={(kind) => openQuick(kind)}
                onOpenAI={() => {
                  if (!online) {
                    setToast({ message: "离线时用不了 AI，先手动记一笔吧" });
                    return;
                  }
                  setAiOpen(true);
                }}
                onOpenTimeline={() => navigate("timeline")}
                onEdit={openEdit}
                onRefresh={() => void refresh()}
                onToast={(message, action) =>
                  setToast({
                    message,
                    actionLabel: action?.label,
                    onAction: action ? () => void action.run() : undefined,
                  })
                }
                readOnly={!canWrite}
                online={online}
                installSlot={<InstallCard />}
              />
            ) : null}

            {tab === "timeline" ? (
              <TimelineView
                childId={summary.child.id}
                refreshKey={refreshKey}
                canWrite={canWrite}
                onEdit={openEdit}
                onChanged={() => void refresh()}
                onToast={(message, action) =>
                  setToast({
                    message,
                    actionLabel: action?.label,
                    onAction: action
                      ? () => void action.run()
                      : undefined,
                  })
                }
              />
            ) : null}

            {tab === "album" && canViewAlbum ? (
              <AlbumView
                child={summary.child}
                refreshKey={refreshKey}
                canWrite={canWrite}
                online={online}
                onToast={(message) => setToast({ message })}
              />
            ) : null}

            {tab === "stats" ? (
              <ReportsView
                childId={summary.child.id}
                summary={summary}
                refreshKey={refreshKey}
                canWrite={canWrite}
                onQuickMeasurement={() => openQuick("measurement")}
                onChildUpdated={() => void refresh()}
                onToast={(message) => setToast({ message })}
              />
            ) : null}

            {/* 家庭页的主题选择复用 changeThemeMode，与顶栏日夜开关保持同步。 */}
            {tab === "family" ? (
              <FamilyView
                summary={summary}
                user={user}
                canWrite={canWrite}
                isOwner={isOwner}
                themeMode={themeMode}
                onThemeModeChange={changeThemeMode}
                onLogout={logout}
                onChildUpdated={() => void refresh()}
                onDataChanged={() => void refresh()}
              />
          ) : null}
          </motion.div>
        </main>
      </div>

      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-40 mx-auto w-full max-w-[480px] border-t border-line bg-paper/95 px-3 pt-2 backdrop-blur-md md:hidden">
        <motion.button
          type="button"
          onClick={() => {
            if (canWrite) {
              openQuick("feeding");
            } else {
              setToast({ message: "只读成员只能查看，不能记录" });
            }
          }}
          aria-label={canWrite ? "记一笔" : "只读模式"}
          whileTap={{ scale: 0.9 }}
          transition={springSnappy}
          className={`absolute -top-16 right-4 flex h-14 w-14 items-center justify-center rounded-full shadow-[0_10px_24px_rgba(242,112,89,0.35)] ${
            canWrite ? "bg-coral text-white" : "bg-line text-muted"
          }`}
        >
          <PlusIcon size={26} />
        </motion.button>
        <div
          className={`grid items-end ${
            canViewAlbum ? "grid-cols-5" : "grid-cols-4"
          }`}
        >
          <NavButton
            active={tab === "today"}
            label="今日"
            icon={HomeIcon}
            href={pathForTab("today")}
            onClick={() => navigate("today")}
          />
          <NavButton
            active={tab === "timeline"}
            label="时间线"
            icon={TimelineIcon}
            href={pathForTab("timeline")}
            onClick={() => navigate("timeline")}
          />
          {canViewAlbum ? (
            <NavButton
              active={tab === "album"}
              label="相册"
              icon={AlbumIcon}
              href={pathForTab("album")}
              onClick={() => navigate("album")}
            />
          ) : null}
          <NavButton
            active={tab === "stats"}
            label="统计"
            icon={ChartIcon}
            href={pathForTab("stats")}
            onClick={() => navigate("stats")}
          />
          <NavButton
            active={tab === "family"}
            label="家庭"
            icon={FamilyIcon}
            href={pathForTab("family")}
            onClick={() => navigate("family")}
          />
        </div>
      </nav>

      <QuickRecord
        open={quickOpen}
        initialKind={quickKind}
        initialDraft={quickDraft}
        childId={summary.child.id}
        childBirthDate={summary.child.birth_date}
        predictBreastfeed={summary.settings?.breastfeed_prediction === true}
        medications={summary.medications}
        entry={editingEntry}
        onClose={closeQuick}
        onCreated={(entry) => void handleCreated(entry)}
        onUpdated={(entry) => void handleUpdated(entry)}
        onQueued={handleQueued}
      />

      <TrashSheet
        open={trashOpen}
        childId={summary.child.id}
        onClose={() => setTrashOpen(false)}
        onChanged={() => void refresh()}
        onToast={(message, action) =>
          setToast({
            message,
            actionLabel: action?.label,
            onAction: action ? () => void action.run() : undefined,
          })
        }
      />

      <AISheet
        open={aiOpen}
        childId={summary.child.id}
        onClose={() => setAiOpen(false)}
        onUseDraft={(draft) => {
          setAiOpen(false);
          openQuick(draft.kind, draft);
        }}
      />

      <AnimatePresence>
        {toast ? (
          <Toast
            key={`${toast.message}-${toast.actionLabel ?? ""}`}
            message={toast.message}
            actionLabel={toast.actionLabel}
            onAction={toast.onAction}
            onClose={() => setToast(null)}
          />
        ) : null}
      </AnimatePresence>
    </div>
  );
}

/** 只把普通左键点击当作站内导航；带修饰键的点击留给浏览器默认行为。 */
function isPlainNavClick(
  event: ReactMouseEvent<HTMLAnchorElement>,
): boolean {
  return (
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

/** 移动端底部导航按钮。 */
function NavButton({
  active,
  label,
  icon: Icon,
  href,
  onClick,
}: {
  active: boolean;
  label: string;
  icon: typeof HomeIcon;
  href: string;
  onClick: () => void;
}) {
  return (
    <a
      href={href}
      onClick={(event) => {
        if (!isPlainNavClick(event)) return;
        event.preventDefault();
        onClick();
      }}
      aria-current={active ? "page" : undefined}
      className="nav-link tap flex flex-col items-center gap-1 rounded-2xl px-1 py-1.5"
    >
      <span className="relative flex h-7 w-12 items-center justify-center">
        {active ? (
          <motion.span
            layoutId="nav-pill"
            transition={springSnappy}
            className="absolute inset-0 rounded-full bg-coral-soft"
          />
        ) : null}
        <span className="relative flex">
          <Icon size={21} />
        </span>
      </span>
      <span className={`text-[10px] ${active ? "font-semibold" : ""}`}>
        {label}
      </span>
    </a>
  );
}

/** 桌面侧边导航项，相册项会按权限过滤。 */
const sideNavItems: { key: Tab; label: string; icon: typeof HomeIcon }[] = [
  { key: "today", label: "今日", icon: HomeIcon },
  { key: "timeline", label: "时间线", icon: TimelineIcon },
  { key: "album", label: "相册", icon: AlbumIcon },
  { key: "stats", label: "统计", icon: ChartIcon },
  { key: "family", label: "家庭", icon: FamilyIcon },
];

/** 桌面端侧边导航：含标签切换、记一笔快捷入口和日夜开关。 */
function SideNav({
  tab,
  canViewAlbum,
  canWrite,
  night,
  onToggleNight,
  onTab,
  onQuick,
}: {
  tab: Tab;
  canViewAlbum: boolean;
  canWrite: boolean;
  night: boolean;
  onToggleNight: () => void;
  onTab: (tab: Tab) => void;
  onQuick: () => void;
}) {
  const items = sideNavItems.filter(
    (item) => item.key !== "album" || canViewAlbum,
  );

  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-[88px] flex-col overflow-hidden border-r border-line/70 bg-gradient-to-b from-surface via-surface to-paper md:flex xl:w-[248px]">
      {/* 柔光与嫩芽水印：大屏侧栏很长，用低对比装饰把空白撑起来 */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div className="absolute -left-20 -top-24 h-56 w-56 rounded-full bg-coral/10 blur-3xl" />
        <div className="absolute -bottom-24 -right-16 h-56 w-56 rounded-full bg-butter/20 blur-3xl" />
        <SproutIcon
          size={200}
          className="absolute bottom-44 left-1/2 hidden -translate-x-1/2 text-sage/5 xl:block"
        />
      </div>

      <div className="relative flex h-24 shrink-0 items-center justify-center gap-3 px-3 xl:justify-start xl:px-6">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[linear-gradient(145deg,#f9a18c,#ef6248)] text-white shadow-[0_10px_22px_rgba(239,98,72,0.25)]">
          <SproutIcon size={26} />
        </div>
        <div className="hidden min-w-0 xl:block">
          <p className="display text-[20px] font-semibold leading-none text-ink">
            小芽
          </p>
          <p className="mt-1.5 text-[10px] tracking-[0.18em] text-muted/80">
            宝宝手账
          </p>
        </div>
      </div>

      <div className="relative mx-4 hidden h-px bg-gradient-to-r from-transparent via-line to-transparent xl:mx-6 xl:block" />

      <nav className="relative mt-3 flex flex-1 flex-col gap-1.5 px-3 xl:px-4">
        <p className="mb-1 hidden px-3 text-[10px] tracking-[0.22em] text-muted/55 xl:block">
          手账
        </p>
        {items.map((item) => {
          const active = tab === item.key;
          const Icon = item.icon;
          return (
            <a
              key={item.key}
              href={pathForTab(item.key)}
              onClick={(event) => {
                if (!isPlainNavClick(event)) return;
                event.preventDefault();
                onTab(item.key);
              }}
              aria-current={active ? "page" : undefined}
              className={`nav-link tap group relative flex flex-col items-center gap-1 rounded-2xl px-1 py-2.5 text-[10px] transition-colors hover:bg-surface/60 xl:flex-row xl:gap-3 xl:px-2 xl:py-2 xl:text-[14px] ${
                active ? "font-semibold" : ""
              }`}
            >
              {active ? (
                <motion.span
                  layoutId="side-nav-pill"
                  transition={springSnappy}
                  className="absolute inset-0 rounded-2xl bg-coral-soft/85"
                />
              ) : null}
              <span
                className={`relative flex h-8 w-8 items-center justify-center rounded-xl transition-all ${
                  active
                    ? "bg-surface text-coral shadow-[0_2px_8px_rgb(var(--shadow-color)/0.08)]"
                    : "text-muted group-hover:text-ink"
                }`}
              >
                <Icon size={20} />
              </span>
              <span
                className={`relative ${
                  active
                    ? "text-coral-strong"
                    : "text-ink/75 group-hover:text-ink"
                }`}
              >
                {item.label}
              </span>
              {active ? (
                <span className="relative ml-auto hidden h-1.5 w-1.5 rounded-full bg-coral xl:block" />
              ) : null}
            </a>
          );
        })}
      </nav>

      <div className="relative mt-3 flex shrink-0 flex-col items-center gap-2 px-3 pb-5 xl:items-stretch xl:px-4">
        {canWrite ? (
          <motion.button
            type="button"
            onClick={onQuick}
            whileTap={{ scale: 0.96 }}
            transition={springSnappy}
            aria-label="记一笔"
            className="flex h-12 w-12 items-center justify-center gap-2 rounded-full bg-[linear-gradient(140deg,#f8917a,#ee5f45)] text-white shadow-[0_12px_26px_rgba(238,95,69,0.3)] xl:w-full"
          >
            <PlusIcon size={21} />
            <span className="hidden text-[14px] font-semibold tracking-wide xl:inline">
              记一笔
            </span>
          </motion.button>
        ) : null}
        <button
          type="button"
          onClick={onToggleNight}
          aria-label={night ? "切换到日间模式" : "切换到夜间模式"}
          className="tap flex h-11 w-11 items-center justify-center rounded-2xl border border-line/80 bg-surface/55 text-muted transition-colors hover:border-line hover:bg-surface hover:text-ink xl:w-full xl:justify-start xl:gap-3 xl:px-4"
        >
          {night ? <SunIcon size={18} /> : <MoonIcon size={18} />}
          <span className="hidden text-[13px] xl:inline">
            {night ? "日间模式" : "夜间模式"}
          </span>
        </button>
        <p className="hidden pt-1 text-center text-[10px] tracking-[0.12em] text-muted/50 xl:block">
          陪你慢慢长大
        </p>
      </div>
    </aside>
  );
}
