/** 主题模式：跟随系统、按时间自动、固定白天或固定夜间。 */
export type ThemeMode = "system" | "auto" | "day" | "night";

const THEME_KEY = "baby-theme-mode";

/** 自动切换的夜间起点小时（含），20:00。 */
export const NIGHT_START_HOUR = 20;
/** 自动切换的夜间终点小时（不含），07:00。 */
export const NIGHT_END_HOUR = 7;

/** 从 localStorage 读取已保存的主题模式；未保存或值非法时返回 system。 */
export function getThemeMode(): ThemeMode {
  if (typeof window === "undefined") return "system";
  const saved = window.localStorage.getItem(THEME_KEY);
  if (
    saved === "system" ||
    saved === "auto" ||
    saved === "day" ||
    saved === "night"
  ) {
    return saved;
  }
  return "system";
}

/** 系统是否处于深色模式；浏览器不支持时按浅色处理。 */
export function systemPrefersDark(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

/** 监听系统深浅色变化，返回取消监听的函数。 */
export function watchSystemTheme(onChange: () => void): () => void {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  if (typeof media.addEventListener === "function") {
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }
  media.addListener(onChange);
  return () => media.removeListener(onChange);
}

/** 把主题模式解析成 day/night：固定模式直接返回，system 看系统偏好，auto 看当前小时。 */
export function themeForMode(mode: ThemeMode, date = new Date()): "day" | "night" {
  if (mode === "day" || mode === "night") return mode;
  if (mode === "system") return systemPrefersDark() ? "night" : "day";
  const hour = date.getHours();
  return hour >= NIGHT_START_HOUR || hour < NIGHT_END_HOUR ? "night" : "day";
}

/** 把 day/night 应用到 html 的 data-theme，并同步浏览器/PWA 的 theme-color。 */
export function applyTheme(theme: "day" | "night"): void {
  if (typeof document === "undefined") return;
  if (theme === "night") {
    document.documentElement.dataset.theme = "night";
  } else {
    delete document.documentElement.dataset.theme;
  }
  // 手动切换时也要同步浏览器/PWA 的外壳配色，不能只跟着系统偏好走。
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute("content", theme === "night" ? "#171418" : "#FFF9F0");
  }
}

/** 保存并立即应用。手动选择 day/night 会暂停自动切换。 */
export function saveThemeMode(mode: ThemeMode): void {
  if (typeof window !== "undefined") {
    window.localStorage.setItem(THEME_KEY, mode);
  }
  applyTheme(themeForMode(mode));
}
