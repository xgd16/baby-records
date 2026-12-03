import type { Transition, Variants } from "motion/react";

/** 轻快有力的弹簧，用于点击反馈和分段控件。 */
export const springSnappy: Transition = {
  type: "spring",
  stiffness: 520,
  damping: 32,
  mass: 0.6,
};

/** 更柔和的弹簧，用于卡片、数字和入场动画。 */
export const springSoft: Transition = {
  type: "spring",
  stiffness: 300,
  damping: 28,
  mass: 0.8,
};

/** 厚重但温和的弹簧，用于底部弹层。 */
export const springSheet: Transition = {
  type: "spring",
  stiffness: 360,
  damping: 38,
  mass: 0.9,
};

/** 短促的 ease-out，用于弹簧会显得晃动的淡入淡出。 */
export const easeOut: Transition = {
  duration: 0.24,
  ease: [0.22, 1, 0.36, 1],
};

/** 列表容器变体：让子元素依次延迟出场。 */
export const staggerContainer: Variants = {
  hidden: {},
  show: {
    transition: { staggerChildren: 0.045, delayChildren: 0.02 },
  },
};

/** 列表项变体：从下方淡入，使用 springSoft。 */
export const fadeUpItem: Variants = {
  hidden: { opacity: 0, y: 10 },
  show: { opacity: 1, y: 0, transition: springSoft },
};
