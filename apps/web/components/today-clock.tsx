"use client";

import { useEffect, useState } from "react";
import { MoonIcon, SunIcon } from "./icons";

const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

/** 两位补零。 */
function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** 首页右上角的实时时钟：大号时间、彩色秒数与日期，图标随白天/夜晚切换。 */
export function TodayClock({ className = "" }: { className?: string }) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    // 对齐到每一秒的边界再刷新，避免定时器漂移导致显示比系统慢一秒。
    let timer = 0;
    const tick = () => {
      setNow(new Date());
      timer = window.setTimeout(tick, 1000 - (Date.now() % 1000) + 8);
    };
    timer = window.setTimeout(tick, 1000 - (Date.now() % 1000));
    return () => window.clearTimeout(timer);
  }, []);

  const hour = now.getHours();
  const daytime = hour >= 6 && hour < 18;
  const Icon = daytime ? SunIcon : MoonIcon;
  const date = `${now.getMonth() + 1}月${now.getDate()}日 ${weekdays[now.getDay()]}`;

  return (
    <div
      className={`card relative w-[300px] overflow-hidden px-4 py-3.5 xl:w-[360px] ${className}`}
    >
      {/* 右上角一团暖光，跟着白天/夜晚换色 */}
      <div
        aria-hidden
        className={`pointer-events-none absolute -right-10 -top-12 h-32 w-32 rounded-full blur-2xl ${
          daytime ? "bg-butter/25" : "bg-sky/20"
        }`}
      />
      <div className="relative flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-[12px] text-muted">
          <span className="h-1.5 w-1.5 animate-breathe rounded-full bg-coral" />
          现在
        </span>
        <span
          className={`flex h-7 w-7 items-center justify-center rounded-xl ${
            daytime
              ? "bg-butter-soft text-butter-strong"
              : "bg-sky-soft text-sky-strong"
          }`}
        >
          <Icon size={15} />
        </span>
      </div>
      <div className="relative mt-1.5 flex items-baseline gap-1.5">
        <span className="display text-[28px] font-semibold leading-none tabular-nums tracking-tight text-ink">
          {pad(hour)}:{pad(now.getMinutes())}
        </span>
        <span className="text-[13px] font-medium tabular-nums text-coral-strong">
          {pad(now.getSeconds())}
        </span>
        <span className="ml-auto text-[11px] tabular-nums text-muted">
          {date}
        </span>
      </div>
    </div>
  );
}
