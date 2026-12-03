/** 顶层导航项。 */
export type Tab = "today" | "timeline" | "album" | "stats" | "family";

/** 导航项对应的真实路径。 */
export const TAB_PATHS: Record<Tab, string> = {
  today: "/",
  timeline: "/timeline",
  album: "/album",
  stats: "/stats",
  family: "/family",
};

/** 导航项对应的页面标题（不含站点名）。 */
export const TAB_TITLES: Record<Tab, string> = {
  today: "宝宝手账",
  timeline: "时间线",
  album: "相册",
  stats: "统计",
  family: "家庭",
};

/** 去掉结尾斜杠，让 /stats/ 与 /stats 视为同一个页面。 */
export function normalizePath(pathname: string): string {
  if (!pathname) return "/";
  const trimmed = pathname.replace(/\/+$/, "");
  return trimmed === "" ? "/" : trimmed;
}

const PATH_TO_TAB = new Map<string, Tab>(
  (Object.entries(TAB_PATHS) as [Tab, string][]).map(([tab, path]) => [
    path,
    tab,
  ]),
);

/** 兼容旧链接的路径别名，统一指向 today。 */
const PATH_ALIASES = new Map<string, Tab>([
  ["/today", "today"],
  ["/home", "today"],
]);

/** 把路径解析成导航项；先查正式路径，再查别名，都不匹配返回 null。 */
export function tabFromPath(pathname: string): Tab | null {
  const path = normalizePath(pathname);
  return PATH_TO_TAB.get(path) ?? PATH_ALIASES.get(path) ?? null;
}

/** 返回导航项对应的规范路径。 */
export function pathForTab(tab: Tab): string {
  return TAB_PATHS[tab];
}
