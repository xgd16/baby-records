"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { springSnappy, springSoft } from "@/lib/motion";
import { CloseIcon, SproutIcon } from "./icons";

/** 浏览器 beforeinstallprompt 事件，暂存后可供手动触发安装。 */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/** 在 window 上挂载浏览器给出的安装事件，供安装卡片使用。 */
declare global {
  interface Window {
    __babyInstallPrompt?: InstallPromptEvent;
  }
}

/** 本地记录「稍后再说」时间的 key。 */
const DISMISS_KEY = "baby-install-dismissed-at";
/** 忽略安装提示后的冷却天数。 */
const DISMISS_DAYS = 14;

/** 判断用户是否刚忽略过安装提示，且还在冷却期内。 */
function installDismissed(): boolean {
  try {
    const raw = window.localStorage.getItem(DISMISS_KEY);
    if (!raw) return false;
    const at = Number(raw);
    return Number.isFinite(at) && Date.now() - at < DISMISS_DAYS * 86_400_000;
  } catch {
    return false;
  }
}

/** 注册 Service Worker、在有新版本时提示刷新，并捕获浏览器安装事件。 */
export function PwaInit() {
  const [updateReady, setUpdateReady] = useState(false);

  useEffect(() => {
    if (!import.meta.env.PROD) return;
    if (!("serviceWorker" in navigator)) return;

    const hadController = !!navigator.serviceWorker.controller;
    const onControllerChange = () => {
      // 首次安装也会接管页面，只有真正更新时才需要提示刷新。
      if (hadController) setUpdateReady(true);
    };

    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    navigator.serviceWorker
      .register("/sw.js")
      .then((registration) => registration.update().catch(() => undefined))
      .catch(() => undefined);

    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    };
  }, []);

  useEffect(() => {
    // 暂存安装事件，并广播给安装卡片。
    const handler = (event: Event) => {
      event.preventDefault();
      window.__babyInstallPrompt = event as InstallPromptEvent;
      window.dispatchEvent(new Event("baby:installable"));
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  if (!updateReady) return null;

  return (
    <motion.div
      initial={{ opacity: 0, y: -18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={springSoft}
      className="pointer-events-none fixed inset-x-0 top-3 z-[80] flex justify-center px-5"
    >
      <motion.button
        type="button"
        onClick={() => window.location.reload()}
        whileTap={{ scale: 0.96 }}
        transition={springSnappy}
        className="pointer-events-auto flex items-center gap-2 rounded-full border border-line bg-ink px-5 py-2.5 text-[13px] text-paper shadow-[0_12px_30px_rgba(43,39,35,0.24)]"
      >
        <SproutIcon size={16} />
        新版本已准备好，点这里刷新
      </motion.button>
    </motion.div>
  );
}

/** 顶部提示条：根据离线、缓存、待同步状态显示不同文案。 */
export function OfflineBanner({
  online,
  pending,
  syncing,
  onSync,
  cachedAt,
  stale,
}: {
  online: boolean;
  pending: number;
  syncing: boolean;
  onSync: () => void;
  /** 当前页面数据写入缓存的时间，用于提示"显示的是多久前的数据"。 */
  cachedAt?: number;
  /** 有缓存但最近一次请求失败。 */
  stale?: boolean;
}) {
  const age = cachedAt
    ? new Date(cachedAt).toLocaleString("zh-CN", {
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

  const when = age ? `数据更新于 ${age}` : "显示的是缓存数据";

  // 离线、连不上服务器、有待同步记录分别对应不同提示。
  const message = !online
    ? `离线中 · ${when}，新记录会先存在本机`
    : stale
      ? `暂时连不上服务器 · ${when}`
      : `有 ${pending} 条离线记录还没同步`;

  return (
    <AnimatePresence initial={false}>
      {online && pending === 0 && !stale ? null : (
        <motion.div
          key="offline-banner"
          initial={{ opacity: 0, height: 0, marginBottom: 0 }}
          animate={{ opacity: 1, height: "auto", marginBottom: 16 }}
          exit={{ opacity: 0, height: 0, marginBottom: 0 }}
          transition={springSoft}
          className="overflow-hidden"
        >
          <div
            className={`card flex items-center gap-3 px-4 py-3 text-[12px] ${
              online ? "bg-butter-soft text-ink" : "bg-sky-soft text-ink"
            }`}
          >
            <span className="flex h-2 w-2 shrink-0 rounded-full bg-current opacity-60" />
            <span className="min-w-0 flex-1 leading-5">{message}</span>
            {online && pending > 0 ? (
              <motion.button
                type="button"
                onClick={onSync}
                disabled={syncing}
                whileTap={{ scale: 0.94 }}
                transition={springSnappy}
                className="shrink-0 rounded-full border border-line bg-surface px-3 py-1.5 text-[12px] text-ink disabled:opacity-60"
              >
                {syncing ? "同步中…" : "同步"}
              </motion.button>
            ) : null}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** 安装引导卡片：Android 可直接调起安装，iOS 需引导手动添加到主屏幕。 */
export function InstallCard() {
  const [mode, setMode] = useState<"none" | "android" | "ios">("none");

  // 已安装或刚忽略过就不再提示；iOS 只能给出手动添加说明。
  useEffect(() => {
    if (installDismissed()) return;
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as unknown as { standalone?: boolean }).standalone === true;
    if (standalone) return;

    const ua = navigator.userAgent;
    const isIOS = /iPad|iPhone|iPod/.test(ua) && !/CriOS|FxiOS/.test(ua);
    if (isIOS) {
      // oxlint-disable-next-line react/set-state-in-effect -- 首次挂载时读取浏览器安装环境
      setMode("ios");
      return;
    }
    if (window.__babyInstallPrompt) {
      setMode("android");
      return;
    }
    const onInstallable = () => setMode("android");
    window.addEventListener("baby:installable", onInstallable);
    return () => window.removeEventListener("baby:installable", onInstallable);
  }, []);

  /** 调起浏览器安装提示，用户选择后不再显示卡片。 */
  async function install() {
    const prompt = window.__babyInstallPrompt;
    if (!prompt) return;
    await prompt.prompt();
    await prompt.userChoice;
    window.__babyInstallPrompt = undefined;
    setMode("none");
  }

  function dismiss() {
    try {
      window.localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // 忽略存储失败（隐私模式下 localStorage 可能不可写）。
    }
    setMode("none");
  }

  return (
    <AnimatePresence initial={false}>
      {mode === "none" ? null : (
        <motion.div
          key="install"
          initial={{ opacity: 0, y: 14, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 10, scale: 0.98 }}
          transition={springSoft}
          className="card relative flex items-start gap-3 p-4"
        >
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-coral-soft text-coral">
            <SproutIcon size={22} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-medium text-ink">把小芽放到桌面</p>
            <p className="mt-1 text-[12px] leading-5 text-muted">
              {mode === "ios"
                ? "在 Safari 里点「分享」→「添加到主屏幕」，就能像 App 一样打开。"
                : "像 App 一样打开，记录更快，离线也能看。"}
            </p>
            {mode === "android" ? (
              <motion.button
                type="button"
                onClick={() => void install()}
                whileTap={{ scale: 0.95 }}
                transition={springSnappy}
                className="mt-2 rounded-full bg-coral px-4 py-1.5 text-[12px] font-medium text-paper"
              >
                安装到桌面
              </motion.button>
            ) : null}
          </div>
          <motion.button
            type="button"
            onClick={dismiss}
            aria-label="稍后再说"
            whileTap={{ scale: 0.9 }}
            transition={springSnappy}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-muted"
          >
            <CloseIcon size={14} />
          </motion.button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
