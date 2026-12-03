/** 记录类型：喂养、尿布、睡眠、趴趴、泵奶、用药、备注、测量、洗澡。 */
export type EntryKind =
  | "feeding"
  | "diaper"
  | "sleep"
  | "tummy_time"
  | "pumping"
  | "medication"
  | "note"
  | "measurement"
  | "bath";

/** 家庭成员角色：所有者、照护者、访客。 */
export type Role = "owner" | "caregiver" | "viewer";

/** 当前登录用户及其权限。 */
export interface User {
  id: string;
  username: string;
  name: string;
  role: Role;
  album_access: boolean;
  access_expires_at: string | null;
}

/** 宝宝档案。 */
export interface Child {
  id: string;
  name: string;
  sex: string;
  birth_date: string;
  birth_time: string | null;
  due_date: string | null;
  avatar_path: string;
  created_at: string;
  updated_at: string;
}

/** 一条日常记录；不同 kind 的额外字段放在 data 里。 */
export interface Entry {
  id: string;
  child_id: string;
  kind: EntryKind;
  started_at: string;
  ended_at: string | null;
  local_date: string;
  amount: number | null;
  unit: string;
  data: Record<string, unknown>;
  note: string;
  source: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

/** 首页“今天”的汇总统计。 */
export interface TodayStats {
  date: string;
  feeding_count: number;
  feeding_amount: number;
  feeding_estimated_amount: number;
  diaper_count: number;
  sleep_minutes: number;
  nap_count: number;
  tummy_minutes: number;
  bath_count: number;
}

/** 家庭级开关。 */
export interface FamilySettings {
  breastfeed_prediction: boolean;
}

/** 根据历史记录推算的下一次喂养时间与置信度。 */
export interface FeedingPrediction {
  next_at: string;
  earliest_at: string;
  latest_at: string;
  expected_interval_minutes: number;
  sample_size: number;
  confidence: "low" | "medium" | "high";
}

/** 常用药选项及其历史用量。 */
export interface MedicationOption {
  name: string;
  amount: number;
  unit: string;
  count: number;
  last_at: string;
}

/** 首页汇总响应：宝宝、最近记录、今日统计及设置等。 */
export interface Summary {
  child: Child;
  last: Record<string, Entry | null>;
  today: TodayStats;
  recent: Entry[];
  settings?: FamilySettings;
  medications?: MedicationOption[];
  feeding_prediction?: FeedingPrediction | null;
}

/** 分页记录列表。 */
export interface EntryList {
  items: Entry[];
  total: number;
  limit: number;
  offset: number;
}

/** 回收站中的记录，带删除时间。 */
export interface TrashedEntry extends Entry {
  deleted_at: string;
}

/** 分页回收站列表。 */
export interface TrashEntryList {
  items: TrashedEntry[];
  total: number;
  limit: number;
  offset: number;
}

/** 新增记录的请求体。 */
export interface CreateEntryInput {
  child_id: string;
  kind: EntryKind;
  started_at: string;
  ended_at?: string | null;
  amount?: number | null;
  unit?: string;
  data?: Record<string, unknown>;
  note?: string;
}

/** 修改记录的请求体，只传需要变更的字段。 */
export interface UpdateEntryInput {
  started_at?: string;
  ended_at?: string | null;
  amount?: number | null;
  unit?: string;
  data?: Record<string, unknown>;
  note?: string;
}

/** AI 解析出的记录草稿，含置信度与缺失字段。 */
export interface AIDraft {
  intent: EntryKind;
  child_id: string;
  started_at: string;
  ended_at: string | null;
  amount: number | null;
  unit: string;
  data: Record<string, unknown>;
  note: string;
  confidence: number;
  missing_fields: string[];
  raw_text: string;
}

/** 计时器：状态、已用秒数和转换出的记录 id。 */
export interface Timer {
  id: string;
  child_id: string;
  kind: EntryKind;
  status: "running" | "paused" | "stopped";
  started_at: string;
  paused_at: string | null;
  elapsed_seconds: number;
  note: string;
  converted_entry_id: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

/** 计时器及其当前已运行秒数。 */
export interface TimerItem {
  timer: Timer;
  elapsed_seconds: number;
}

/** 修改宝宝档案的请求体，只传需要变更的字段。 */
export interface UpdateChildInput {
  name?: string;
  sex?: string;
  birth_date?: string;
  birth_time?: string | null;
  due_date?: string | null;
}

/** 生长曲线的指标类型：体重、身高、头围。 */
export type GrowthMetricKind = "weight" | "height" | "head_circumference";

/** 生长曲线上的一次测量点，可带 z 值和百分位。 */
export interface GrowthPoint {
  date: string;
  age_days: number;
  value: number;
  z: number | null;
  percentile: number | null;
  entry_id: string;
}

/** 参考曲线上的一个点：日龄与数值。 */
export interface GrowthCurvePoint {
  age_days: number;
  value: number;
}

/** 单项生长指标：最新点、全部测量点和各条参考曲线。 */
export interface GrowthMetric {
  metric: GrowthMetricKind;
  unit: string;
  latest: GrowthPoint | null;
  points: GrowthPoint[];
  curves: Record<string, GrowthCurvePoint[]>;
}

/** 生长曲线响应，含是否按预产期矫正。 */
export interface GrowthData {
  child: Child;
  sex_missing: boolean;
  corrected: boolean;
  correction_days: number;
  metrics: GrowthMetric[];
}

/** 登录或接受邀请成功后的响应。 */
export interface LoginResponse {
  token: string;
  user: User;
}

/** 首次初始化的请求体。 */
export interface SetupInput {
  username: string;
  password: string;
  name?: string;
  child_name: string;
  child_sex: string;
  birth_date: string;
  birth_time?: string | null;
  due_date?: string | null;
}

/** 初始化成功后的响应。 */
export interface SetupResponse {
  token: string;
  user: User;
  child: Child;
}

/** 家庭成员信息及相册权限。 */
export interface FamilyMember {
  id: string;
  username: string;
  name: string;
  role: Role;
  album_access: boolean;
  access_expires_at: string | null;
  created_at: string;
  is_self: boolean;
}

/** 家庭邀请码及其状态。 */
export interface Invite {
  id: string;
  code: string;
  role: Role;
  album_access: boolean;
  note: string;
  expires_at: string | null;
  used_at: string | null;
  created_at: string;
  status: "active" | "expired" | "used";
}

/** 家庭页面数据：成员和邀请列表。 */
export interface FamilyData {
  members: FamilyMember[];
  invites: Invite[];
}

/** 新增家庭成员的请求体。 */
export interface CreateMemberInput {
  username: string;
  name: string;
  password: string;
  role: Role;
  album_access?: boolean;
  access_expires_at?: string | null;
}

/** 修改家庭成员的请求体；clear_expiry 表示清空访问期限。 */
export interface UpdateMemberInput {
  name?: string;
  password?: string;
  role?: Role;
  album_access?: boolean;
  access_expires_at?: string | null;
  clear_expiry?: boolean;
}

/** 报表中的分组计数项。 */
export interface ReportCounter {
  key: string;
  count: number;
  amount?: number;
  /** 喂养类型对应的计量单位（ml / g / oz），其他统计项可能为空。 */
  unit?: string;
}

/** 报表中一天的各项统计。 */
export interface ReportDay {
  date: string;
  feeding_count: number;
  feeding_amount: number;
  feeding_estimated_amount: number;
  diaper_count: number;
  diaper_wet: number;
  diaper_solid: number;
  sleep_minutes: number;
  night_minutes: number;
  nap_minutes: number;
  nap_count: number;
  tummy_minutes: number;
  pumping_amount: number;
  medication_count: number;
  bath_count: number;
}

/** 报表中小时的各项统计。 */
export interface ReportHour {
  hour: number;
  feeding_count: number;
  feeding_amount: number;
  diaper_count: number;
  sleep_minutes: number;
  tummy_minutes: number;
  pumping_amount: number;
}

/** 统计报表响应，按主题分组。 */
export interface ReportData {
  range: { from: string; to: string; days: number };
  daily: ReportDay[];
  feeding: {
    count: number;
    amount: number;
    estimated_amount: number;
    estimated_count: number;
    amount_count: number;
    avg_amount: number;
    avg_count_per_day: number;
    avg_amount_per_day: number;
    avg_interval_minutes: number;
    median_interval_minutes: number;
    night_count: number;
    night_amount: number;
    night_avg_count: number;
    timed_count: number;
    avg_minutes: number;
    by_type: ReportCounter[];
    by_method: ReportCounter[];
    by_hour: number[];
    by_interval: ReportCounter[];
  };
  sleep: {
    total_minutes: number;
    avg_minutes_per_day: number;
    longest_minutes: number;
    longest_night_minutes: number;
    nap_count: number;
    nap_minutes: number;
    avg_nap_minutes: number;
    night_minutes: number;
    nights: number;
    night_wakings: number;
    avg_bedtime: string;
    avg_wake: string;
    by_hour: number[];
  };
  diaper: {
    count: number;
    wet: number;
    solid: number;
    both: number;
    by_color: ReportCounter[];
  };
  tummy: {
    sessions: number;
    minutes: number;
    avg_minutes: number;
    longest_minutes: number;
    by_hour: number[];
  };
  pumping: {
    sessions: number;
    amount: number;
    avg_amount: number;
    by_hour: number[];
  };
  medication: {
    count: number;
    items: { name: string; count: number; last_at: string | null }[];
  };
  recorders: ReportRecorders;
  compare: ReportComparison;
}

/** 按记录人汇总的一项统计。 */
export interface ReportRecorder {
  id: string;
  name: string;
  count: number;
}

/** 记录人汇总：总数与明细。 */
export interface ReportRecorders {
  total: number;
  items: ReportRecorder[];
}

/** 环比对比的一项：当前值、上期值和变化量。 */
export interface ReportComparisonItem {
  key: string;
  current: number;
  previous: number;
  change: number | null;
}

/** 报表的环比对比数据。 */
export interface ReportComparison {
  from: string;
  to: string;
  days: number;
  items: ReportComparisonItem[];
  previous_daily: ReportDay[];
  current_hours?: ReportHour[];
  previous_hours?: ReportHour[];
}

/** 报表查询条件：天数或明确的起止日期。 */
export interface ReportQuery {
  days?: number;
  from?: string;
  to?: string;
}

/** 相册照片的元数据。 */
export interface Photo {
  id: string;
  child_id: string;
  taken_at: string;
  local_date: string;
  width: number;
  height: number;
  size_bytes: number;
  note: string;
  created_by: string;
  created_at: string;
}

/** 分页照片列表。 */
export interface PhotoList {
  items: Photo[];
  total: number;
  limit: number;
  offset: number;
}

/** 导入结果：新增的宝宝数、记录数和跳过数。 */
export interface ImportResult {
  children: number;
  entries: number;
  skipped: number;
}
