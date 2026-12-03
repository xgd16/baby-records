"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  AnimatePresence,
  motion,
  useDragControls,
  useReducedMotion,
} from "motion/react";
import { springSoft, springSnappy, springSheet } from "@/lib/motion";
import { useMediaQuery } from "@/lib/use-media";
import { CloseIcon } from "./icons";

/** 区块标题，右侧可放一个操作入口。 */
export function SectionTitle({
  children,
  action,
}: {
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="mb-3 flex items-end justify-between gap-3">
      <h2 className="display flex items-center gap-2 text-[18px] font-semibold text-ink">
        <span className="inline-block h-1.5 w-1.5 rounded-full bg-coral" />
        {children}
      </h2>
      {action}
    </div>
  );
}

/** 底部抽屉（桌面端为居中弹窗）：支持下拉关闭、Escape 关闭和遮罩关闭。 */
export function Sheet({
  open,
  onClose,
  title,
  subtitle,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  const reduce = useReducedMotion();
  const dragControls = useDragControls();
  // 平板和桌面改成居中弹窗，不再从底部抽屉滑上来。
  const wide = useMediaQuery("(min-width: 768px)");
  // 内容高度变化（例如切换记录类型）时平滑过渡，避免弹窗突然跳高跳矮。
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [contentHeight, setContentHeight] = useState<number | null>(null);
  // 高度过渡期间才裁剪内容；动画结束后放开，避免按钮阴影被切掉。
  const [clipping, setClipping] = useState(false);
  const lastHeight = useRef<number | null>(null);
  // 只在客户端挂载后渲染 portal，避免服务端渲染时访问 document。
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  useLayoutEffect(() => {
    if (!open) return;
    const element = contentRef.current;
    if (!element) return;
    const update = () => {
      const next = element.offsetHeight;
      if (lastHeight.current !== null && lastHeight.current !== next) {
        setClipping(true);
      }
      lastHeight.current = next;
      setContentHeight(next);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [open]);



  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  // 挂到 body：避免 fixed 浮层受祖先布局（如 space-y 的 margin）或 transform 影响
  if (!mounted) return null;

  return createPortal(
    <AnimatePresence
      onExitComplete={() => {
        setContentHeight(null);
        setClipping(false);
        lastHeight.current = null;
      }}
    >
      {open ? (
        <div key="sheet" className="fixed inset-0 z-50 m-0 flex items-end justify-center md:items-center md:p-6">
          <motion.button
            aria-label="关闭"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
            className="absolute inset-0 bg-[#2b2723]/35 backdrop-blur-[2px]"
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            initial={
              reduce ? { opacity: 0 } : wide ? { opacity: 0, scale: 0.96, y: 14 } : { y: "100%" }
            }
            animate={
              reduce ? { opacity: 1 } : wide ? { opacity: 1, scale: 1, y: 0 } : { y: 0 }
            }
            exit={
              reduce ? { opacity: 0 } : wide ? { opacity: 0, scale: 0.97, y: 10 } : { y: "100%" }
            }
            transition={reduce ? { duration: 0.16 } : wide ? springSoft : springSheet}
            drag={reduce || wide ? false : "y"}
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.04, bottom: 0.62 }}
            onDragEnd={(_, info) => {
              // 下拉距离或速度超过阈值就关闭抽屉。
              if (info.offset.y > 110 || info.velocity.y > 720) onClose();
            }}
            className="relative w-full max-w-[480px] rounded-t-[32px] border border-line bg-paper px-5 pb-2 pt-2 shadow-[0_-20px_60px_rgba(43,39,35,0.18)] md:max-w-[560px] md:rounded-[32px] md:px-6 md:pb-2 md:pt-6 md:shadow-[0_24px_70px_rgba(43,39,35,0.22)] lg:max-w-[620px]"
          >
            <div
              onPointerDown={(event) => {
                if (!reduce && !wide) dragControls.start(event);
              }}
              aria-hidden
              className="mx-auto mb-3 flex w-20 touch-none cursor-grab justify-center py-2 active:cursor-grabbing md:hidden"
            >
              <span className="h-1.5 w-10 rounded-full bg-line" />
            </div>
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <h2 className="display text-[24px] font-semibold text-ink">{title}</h2>
                {subtitle ? (
                  <p className="mt-1 text-[13px] text-muted">{subtitle}</p>
                ) : null}
              </div>
              <motion.button
                onClick={onClose}
                aria-label="关闭"
                whileTap={{ scale: 0.9, rotate: 90 }}
                className="tap flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-muted"
              >
                <CloseIcon size={18} />
              </motion.button>
            </div>
            <div
              style={{ height: contentHeight ?? undefined }}
              onTransitionEnd={(event) => {
                if (
                  event.target === event.currentTarget &&
                  event.propertyName === "height"
                ) {
                  setClipping(false);
                }
              }}
              className={`transition-[height] duration-300 ease-out motion-reduce:transition-none ${
                clipping ? "overflow-hidden" : "overflow-visible"
              }`}
            >
              <div
                ref={contentRef}
                className="max-h-[72dvh] overflow-y-auto px-5 pb-7 md:max-h-[70dvh]"
              >
                {children}
              </div>
            </div>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}

/** 轻量提示条：可带一个操作按钮，约 4.2 秒后自动消失。 */
export function Toast({
  message,
  actionLabel,
  onAction,
  onClose,
}: {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const timer = window.setTimeout(onClose, 4200);
    return () => window.clearTimeout(timer);
  }, [onClose]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 18, scale: 0.94 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 12, scale: 0.96, transition: { duration: 0.16 } }}
      transition={springSnappy}
      className="pointer-events-none fixed inset-x-0 bottom-24 z-[60] flex justify-center px-5 md:bottom-8"
    >
      <div
        role="status"
        className="pointer-events-auto flex w-full max-w-[420px] items-center justify-between gap-3 rounded-full border border-line bg-ink px-5 py-3 text-[14px] text-paper shadow-[0_12px_30px_rgba(43,39,35,0.24)]"
      >
        <span className="truncate">{message}</span>
        {actionLabel && onAction ? (
          <button
            onClick={onAction}
            className="shrink-0 rounded-full bg-paper/15 px-3 py-1.5 text-[13px] font-medium text-paper"
          >
            {actionLabel}
          </button>
        ) : null}
      </div>
    </motion.div>
  );
}

/** 空状态占位：图标 + 标题 + 说明，可选一个引导按钮。 */
export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="card mx-auto flex w-full max-w-[560px] flex-col items-center px-6 py-10 text-center">
      <motion.div
        initial={{ opacity: 0, scale: 0.8, rotate: -6 }}
        animate={{ opacity: 1, scale: 1, rotate: 0 }}
        transition={springSoft}
        className="mb-4 flex h-16 w-16 items-center justify-center rounded-[24px] bg-coral-soft text-coral"
      >
        {icon}
      </motion.div>
      <h3 className="display text-[18px] font-semibold text-ink">{title}</h3>
      {description ? (
        <p className="mt-2 max-w-[260px] text-[13px] leading-6 text-muted">
          {description}
        </p>
      ) : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

/** 加载中转圈，可自定义提示文案。 */
export function Spinner({ label = "加载中" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-10 text-[13px] text-muted">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-coral" />
      {label}
    </div>
  );
}
