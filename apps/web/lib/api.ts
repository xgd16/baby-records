import type {
  AIDraft,
  CreateEntryInput,
  CreateMemberInput,
  Entry,
  EntryKind,
  EntryList,
  FamilyData,
  FamilyMember,
  FamilySettings,
  GrowthData,
  ImportResult,
  Invite,
  LoginResponse,
  ReportData,
  ReportQuery,
  Role,
  Photo,
  PhotoList,
  SetupInput,
  SetupResponse,
  Summary,
  Child,
  TrashEntryList,
  UpdateChildInput,
  UpdateEntryInput,
  UpdateMemberInput,
  User,
  Timer,
  TimerItem,
} from "./types";
import { clearClientCache } from "./cache";

const TOKEN_KEY = "baby-records-token";

/** 从 localStorage 读取 Bearer token；服务端渲染时返回 null。 */
export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

/** 保存 token，传 null 时删除；服务端渲染时为空操作。 */
export function setToken(token: string | null) {
  if (typeof window === "undefined") return;
  if (token) {
    window.localStorage.setItem(TOKEN_KEY, token);
  } else {
    window.localStorage.removeItem(TOKEN_KEY);
  }
}

/** 请求失败的统一错误：携带 HTTP 状态码；gateway 表示来自网关而非 API。 */
export class ApiError extends Error {
  status: number;
  /** 失败是否来自网关/代理，而不是 API 本身。 */
  gateway: boolean;
  constructor(status: number, message: string, gateway = false) {
    super(message);
    this.status = status;
    this.gateway = gateway;
  }
}

/**
 * 统一的 JSON 请求封装：自动带 token 和 Content-Type，并禁用浏览器缓存。
 * 网络异常映射为 status 0；401 会清除 token 和缓存并派发事件；204 返回 undefined。
 */
async function request<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  const isFormData =
    typeof FormData !== "undefined" && options.body instanceof FormData;
  if (options.body && !isFormData && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const token = getToken();
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      ...options,
      headers,
      cache: "no-store",
    });
  } catch {
    throw new ApiError(0, "网络连接失败，请确认后端已启动");
  }

  if (response.status === 401) {
    setToken(null);
    clearClientCache();
    window.dispatchEvent(new Event("baby:unauthorized"));
    throw new ApiError(401, "登录已过期，请重新登录");
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const hasApiError =
      !!body && typeof body === "object" && "error" in body;
    const message = hasApiError
      ? String(body.error)
      : "请求失败，请稍后重试";
    throw new ApiError(response.status, message, response.status >= 500 && !hasApiError);
  }
  return body as T;
}

/** 二进制响应的请求封装，鉴权与错误处理同 JSON 请求。 */
async function requestBlob(path: string): Promise<Blob> {
  const headers = new Headers();
  const token = getToken();
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, { headers, cache: "no-store" });
  } catch {
    throw new ApiError(0, "网络连接失败，请确认后端已启动");
  }

  if (response.status === 401) {
    setToken(null);
    clearClientCache();
    window.dispatchEvent(new Event("baby:unauthorized"));
    throw new ApiError(401, "登录已过期，请重新登录");
  }

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const message =
      body && typeof body === "object" && "error" in body
        ? String(body.error)
        : "导出失败，请稍后重试";
    throw new ApiError(response.status, message);
  }
  return response.blob();
}

/** 组装报表查询参数：from/to 优先于 days。 */
function reportSearch(childId: string, query: ReportQuery): URLSearchParams {
  const search = new URLSearchParams();
  search.set("child_id", childId);
  if (query.from && query.to) {
    search.set("from", query.from);
    search.set("to", query.to);
  } else if (query.days) {
    search.set("days", String(query.days));
  }
  return search;
}

/** 后端 /api/v1 下所有接口的封装；写操作直接请求服务端，不走客户端缓存。 */
export const api = {
  /** 查询是否还需要初始化。 */
  setupStatus() {
    return request<{ needs_setup: boolean }>("/auth/setup");
  },

  /** 首次初始化：创建账号和宝宝档案。 */
  setup(input: SetupInput) {
    return request<SetupResponse>("/auth/setup", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  /** 登录并返回 token 和用户信息。 */
  login(username: string, password: string) {
    return request<LoginResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    });
  },

  /** 获取当前登录用户。 */
  me() {
    return request<{ user: User }>("/me");
  },

  /** 获取宝宝列表。 */
  children() {
    return request<{ items: Child[] }>("/children");
  },

  /** 获取首页汇总数据。 */
  summary(childId?: string) {
    const query = childId ? `?child_id=${encodeURIComponent(childId)}` : "";
    return request<Summary>(`/summary${query}`);
  },

  /** 按条件分页查询记录。 */
  entries(params: {
    childId?: string;
    kind?: string;
    date?: string;
    q?: string;
    limit?: number;
    offset?: number;
  }) {
    const search = new URLSearchParams();
    if (params.childId) search.set("child_id", params.childId);
    if (params.kind) search.set("kind", params.kind);
    if (params.date) search.set("date", params.date);
    if (params.q) search.set("q", params.q);
    if (params.limit) search.set("limit", String(params.limit));
    if (params.offset) search.set("offset", String(params.offset));
    return request<EntryList>(`/entries?${search.toString()}`);
  },

  /** 新增一条记录。 */
  createEntry(input: CreateEntryInput) {
    return request<{ entry: Entry }>("/entries", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  /** 修改一条记录。 */
  updateEntry(id: string, input: UpdateEntryInput) {
    return request<{ entry: Entry }>(`/entries/${id}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  },

  /** 把记录移入回收站。 */
  deleteEntry(id: string) {
    return request<void>(`/entries/${id}`, { method: "DELETE" });
  },

  /** 分页查询回收站里的记录。 */
  trashEntries(params: {
    childId?: string;
    limit?: number;
    offset?: number;
  }) {
    const search = new URLSearchParams();
    if (params.childId) search.set("child_id", params.childId);
    if (params.limit) search.set("limit", String(params.limit));
    if (params.offset) search.set("offset", String(params.offset));
    return request<TrashEntryList>(`/entries/trash?${search.toString()}`);
  },

  /** 从回收站恢复记录。 */
  restoreEntry(id: string) {
    return request<{ entry: Entry }>(`/entries/${id}/restore`, {
      method: "POST",
    });
  },

  /** 彻底删除回收站中的记录。 */
  purgeEntry(id: string) {
    return request<void>(`/entries/${id}/purge`, { method: "DELETE" });
  },

  /** 用 AI 把自然语言解析成记录草稿。 */
  aiParse(text: string, childId: string) {
    return request<{ draft: AIDraft }>("/ai/parse", {
      method: "POST",
      body: JSON.stringify({ text, child_id: childId }),
    });
  },

  /** 获取计时器列表及已运行秒数。 */
  timers(childId?: string) {
    const query = childId ? `?child_id=${encodeURIComponent(childId)}` : "";
    return request<{ items: TimerItem[] }>(`/timers${query}`);
  },

  /** 启动一个计时器。 */
  createTimer(input: {
    child_id: string;
    kind: EntryKind;
    started_at?: string;
    note?: string;
  }) {
    return request<{ timer: Timer; elapsed_seconds: number }>("/timers", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  /** 暂停计时器。 */
  pauseTimer(id: string) {
    return request<{ timer: Timer; elapsed_seconds: number }>(
      `/timers/${id}/pause`,
      { method: "POST" },
    );
  },

  /** 恢复计时器。 */
  resumeTimer(id: string) {
    return request<{ timer: Timer; elapsed_seconds: number }>(
      `/timers/${id}/resume`,
      { method: "POST" },
    );
  },

  /** 停止计时器并转成一条记录。 */
  stopTimer(
    id: string,
    input?: {
      ended_at?: string;
      amount?: number | null;
      unit?: string;
      data?: Record<string, unknown>;
      note?: string;
    },
  ) {
    return request<{ timer: Timer; entry: Entry }>(`/timers/${id}/stop`, {
      method: "POST",
      body: JSON.stringify(input || {}),
    });
  },

  /** 丢弃计时器，不生成记录。 */
  discardTimer(id: string) {
    return request<void>(`/timers/${id}`, { method: "DELETE" });
  },

  /** 分页查询相册照片。 */
  photos(params: {
    childId: string;
    limit?: number;
    offset?: number;
    before?: string;
    q?: string;
  }) {
    const search = new URLSearchParams();
    search.set("child_id", params.childId);
    if (params.limit) search.set("limit", String(params.limit));
    if (params.offset) search.set("offset", String(params.offset));
    if (params.before) search.set("before", params.before);
    if (params.q) search.set("q", params.q);
    return request<PhotoList>(`/photos?${search.toString()}`);
  },

  /** 上传照片（原图和缩略图）。 */
  uploadPhoto(form: FormData) {
    return request<{ photo: Photo }>("/photos", {
      method: "POST",
      body: form,
    });
  },

  /** 删除一张照片。 */
  deletePhoto(id: string) {
    return request<void>(`/photos/${id}`, { method: "DELETE" });
  },

  /** 批量删除照片。 */
  deletePhotos(ids: string[]) {
    return request<{ deleted: number; ids: string[] }>("/photos/batch-delete", {
      method: "POST",
      body: JSON.stringify({ ids }),
    });
  },

  /** 修改宝宝档案。 */
  updateChild(id: string, input: UpdateChildInput) {
    return request<{ child: Child }>(`/children/${id}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  },

  /** 获取生长曲线数据，corrected 控制是否按预产期矫正。 */
  growth(childId?: string, corrected?: "auto" | "true" | "false") {
    const search = new URLSearchParams();
    if (childId) search.set("child_id", childId);
    if (corrected) search.set("corrected", corrected);
    return request<GrowthData>(`/growth?${search.toString()}`);
  },

  /** 获取统计报表。 */
  reports(childId: string, query: ReportQuery) {
    return request<ReportData>(
      `/reports?${reportSearch(childId, query).toString()}`,
    );
  },

  /** 导出统计报表为 CSV 文件。 */
  reportsCsv(childId: string, query: ReportQuery) {
    return requestBlob(
      `/reports/export?${reportSearch(childId, query).toString()}`,
    );
  },

  /** 获取家庭成员和邀请列表。 */
  family() {
    return request<FamilyData>("/family");
  },

  /** 获取家庭设置。 */
  settings() {
    return request<{ settings: FamilySettings }>("/settings");
  },

  /** 修改家庭设置。 */
  updateSettings(input: { breastfeed_prediction?: boolean }) {
    return request<{ settings: FamilySettings }>("/settings", {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  },

  /** 新增家庭成员。 */
  createMember(input: CreateMemberInput) {
    return request<{ member: FamilyMember }>("/family/members", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  /** 修改家庭成员信息或权限。 */
  updateMember(id: string, input: UpdateMemberInput) {
    return request<{ member: FamilyMember }>(`/family/members/${id}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  },

  /** 移除家庭成员。 */
  deleteMember(id: string) {
    return request<void>(`/family/members/${id}`, { method: "DELETE" });
  },

  /** 创建家庭邀请链接。 */
  createInvite(input: {
    role: Role;
    album_access?: boolean;
    note?: string;
    expires_in_days?: number;
  }) {
    return request<{ invite: Invite }>("/family/invites", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  /** 删除家庭邀请。 */
  deleteInvite(id: string) {
    return request<void>(`/family/invites/${id}`, { method: "DELETE" });
  },

  /** 接受邀请并登录。 */
  acceptInvite(input: {
    code: string;
    username: string;
    name?: string;
    password: string;
  }) {
    return request<LoginResponse>("/auth/accept-invite", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  /** 导入数据，mode 为 merge 或 replace。 */
  importData(mode: "merge" | "replace", data: unknown) {
    return request<{ result: ImportResult }>("/import", {
      method: "POST",
      body: JSON.stringify({ mode, data }),
    });
  },
};

/** 下载需要鉴权的接口响应为文件，文件名优先取 Content-Disposition。 */
export async function downloadFile(path: string, fallbackName: string) {  const headers = new Headers();
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(`/api/v1${path}`, { headers, cache: "no-store" });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const message =
      body && typeof body === "object" && "error" in body
        ? String(body.error)
        : "下载失败，请稍后重试";
    throw new ApiError(response.status, message);
  }
  const disposition = response.headers.get("Content-Disposition") || "";
  const match = disposition.match(/filename="([^"]+)"/);
  const filename = match?.[1] || fallbackName;
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

/** 相册图片地址：<img> 不能带 Authorization，所以 token 放查询参数。 */
export function photoUrl(id: string, variant: "thumb" | "full" = "full") {
  const params = new URLSearchParams({ variant });
  const token = getToken();
  if (token) params.set("token", token);
  return `/api/v1/photos/${encodeURIComponent(id)}/file?${params.toString()}`;
}
