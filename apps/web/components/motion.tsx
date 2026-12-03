"use client";

import { useEffect, useRef } from "react";
import {
  motion,
  MotionConfig,
  useReducedMotion,
  useSpring,
  useTransform,
} from "motion/react";

/** 全局动画配置：遵循系统「减少动态效果」设置。 */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}

/** 按指定小数位格式化数字，并加上千分位分隔符。 */
function formatNumber(value: number, decimals: number): string {
  const fixed = decimals > 0 ? value.toFixed(decimals) : String(Math.round(value));
  const [whole, fraction] = fixed.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return fraction ? `${grouped}.${fraction}` : grouped;
}

/**
 * 数字变化时用弹簧动画从旧值过渡到新值。
 * 用户偏好减少动态效果时，直接显示静态文本。
 */
export function AnimatedNumber({
  value,
  decimals = 0,
  prefix = "",
  suffix = "",
  className,
}: {
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  className?: string;
}) {
  const reduce = useReducedMotion();
  const spring = useSpring(0, { stiffness: 320, damping: 30, mass: 0.7 });
  // 用 ref 保存最新小数位，让动画回调里始终取到当前值。
  const decimalsRef = useRef(decimals);

  useEffect(() => {
    decimalsRef.current = decimals;
  }, [decimals]);

  // 数值变化时驱动弹簧开始过渡。
  useEffect(() => {
    spring.set(value);
  }, [spring, value]);

  const text = useTransform(spring, (latest) =>
    formatNumber(latest, decimalsRef.current),
  );

  // 减少动态效果时跳过动画，直接渲染最终数字。
  if (reduce) {
    return (
      <span className={className}>
        {prefix}
        {formatNumber(value, decimals)}
        {suffix}
      </span>
    );
  }

  return (
    <span className={className}>
      {prefix}
      <motion.span>{text}</motion.span>
      {suffix}
    </span>
  );
}
