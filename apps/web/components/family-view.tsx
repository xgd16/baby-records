"use client";

import { useEffect, useId, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { api, downloadFile } from "@/lib/api";
import { alertDialog, confirmDialog } from "@/lib/dialog";
import { useCached } from "@/lib/use-cached";
import { ageLabel, dateTimeLabel, fullDateLabel, localDateString } from "@/lib/format";
import { springSnappy, springSoft } from "@/lib/motion";
import type { ThemeMode } from "@/lib/theme";
import type {
  Child,
  FamilyData,
  FamilyMember,
  Invite,
  Role,
  Summary,
  User,
} from "@/lib/types";
import { AlbumIcon, BottleIcon, ChevronRightIcon, SproutIcon } from "./icons";
import { DateField, TextField, TimeField } from "./antd-fields";
import { SectionTitle, Sheet } from "./ui";

/** 家庭成员角色的中文名称。 */
export const roleLabels: Record<Role, string> = {
  owner: "管理员",
  caregiver: "照护者",
  viewer: "只读",
};

/** 各角色的权限说明，用于添加成员表单。 */
const roleHints: Record<Role, string> = {
  owner: "可以管理成员、导入导出和所有记录",
  caregiver: "可以查看和记录，不能管理成员",
  viewer: "只能查看，不能记录或修改",
};

/** 宝宝性别的中文标签。 */
const sexLabels: Record<string, string> = {
  male: "男宝宝",
  female: "女宝宝",
};

/** 把日期时间字符串截取成 YYYY-MM-DD。 */
function dateOnly(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** 把到期日转成当天 23:59:59 的 ISO 时间；日期无效时返回 null。 */
function endOfDayISO(date: string): string | null {
  if (!date) return null;
  const parsed = new Date(`${date}T23:59:59`);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

/**
 * 家庭设置页：汇集宝宝档案、成员与邀请、数据备份、亲喂估算、外观和离线设置。
 * 非管理员只展示其有权访问的区块。
 */
export function FamilyView({
  summary,
  user,
  canWrite,
  isOwner,
  themeMode,
  onThemeModeChange,
  onLogout,
  onChildUpdated,
  onDataChanged,
}: {
  summary: Summary;
  user: User;
  canWrite: boolean;
  isOwner: boolean;
  themeMode: ThemeMode;
  onThemeModeChange: (mode: ThemeMode) => void;
  onLogout: () => void;
  onChildUpdated: () => void;
  onDataChanged: () => void;
}) {
  const child = summary.child;
  const [savingSex, setSavingSex] = useState(false);
  const [copied, setCopied] = useState("");
  const [editingBaby, setEditingBaby] = useState(false);

  const babyCard = (
    <BabyCard
      child={child}
      canWrite={canWrite}
      savingSex={savingSex}
      onEdit={() => setEditingBaby(true)}
      onSex={async (sex) => {
        if (savingSex || child.sex === sex) return;
        setSavingSex(true);
        try {
          await api.updateChild(child.id, { sex });
          onChildUpdated();
        } catch (e) {
          void alertDialog((e as Error).message);
        } finally {
          setSavingSex(false);
        }
      }}
    />
  );

  const babyEditor = canWrite ? (
    <ChildEditSheet
      open={editingBaby}
      child={child}
      onClose={() => setEditingBaby(false)}
      onSaved={onChildUpdated}
    />
  ) : null;

  // 非管理员没有成员管理、备份和外观等入口，只展示档案与自己可改的设置
  if (!isOwner) {
    return (
      <div className="space-y-5 lg:grid lg:grid-cols-2 lg:items-start lg:gap-5 lg:space-y-0">
        {babyCard}
        {babyEditor}
        <MeCard user={user} />
        {/* 亲喂估算是宝宝级设置，仅可写角色可以修改 */}
        {canWrite ? (
          <BreastfeedPredictionSection
            enabled={summary.settings?.breastfeed_prediction === true}
            onChanged={onChildUpdated}
          />
        ) : null}
        <div className="space-y-3 lg:col-span-2">
          <OfflineSetupCard />
          <button type="button" onClick={onLogout} className="btn-ghost w-full">
            退出登录
          </button>
          <Footer />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 lg:grid lg:grid-cols-2 lg:items-start lg:gap-5 lg:space-y-0">
      {babyCard}
      {babyEditor}

      <MembersSection
        cacheKey={`family:${user.id}`}
        onChanged={() => {
          onChildUpdated();
        }}
      />

      <InvitesSection
        cacheKey={`family:${user.id}`}
        onCopied={(code) => {
          setCopied(code);
          window.setTimeout(() => setCopied(""), 1800);
        }}
        copied={copied}
      />

      <BreastfeedPredictionSection
        enabled={summary.settings?.breastfeed_prediction === true}
        onChanged={onChildUpdated}
      />

      <DataSection onImported={onDataChanged} />

      <ThemeSection mode={themeMode} onChange={onThemeModeChange} />

      <MeCard user={user} />

      <div className="space-y-3 lg:col-span-2">
        <OfflineSetupCard />
        <button type="button" onClick={onLogout} className="btn-ghost w-full">
          退出登录
        </button>
        <Footer />
      </div>
    </div>
  );
}

/** 宝宝档案卡片：展示姓名、月龄、出生信息与性别，可快捷修改性别。 */
function BabyCard({
  child,
  canWrite,
  savingSex,
  onEdit,
  onSex,
}: {
  child: Child;
  canWrite: boolean;
  savingSex: boolean;
  onEdit: () => void;
  onSex: (sex: string) => void;
}) {
  return (
    <div>
      <SectionTitle
        action={
          canWrite ? (
            <button
              type="button"
              onClick={onEdit}
              className="tap rounded-full border border-line bg-surface px-3 py-1 text-[12px] text-muted"
            >
              编辑档案
            </button>
          ) : null
        }
      >
        宝宝
      </SectionTitle>
      <div className="card p-4">
        <div className="flex items-center gap-4">
          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-[24px] bg-coral-soft text-coral">
            <span className="display text-[28px] font-semibold">
              {child.name.slice(0, 1)}
            </span>
          </div>
          <div className="min-w-0">
            <p className="display text-[22px] font-semibold text-ink">
              {child.name}
            </p>
            <p className="mt-1 text-[13px] text-muted">
              {ageLabel(child.birth_date)}
            </p>
            <p className="mt-0.5 text-[12px] text-muted">
              出生于 {fullDateLabel(child.birth_date)}
              {child.birth_time ? ` ${child.birth_time}` : ""}
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <div className="rounded-2xl bg-paper p-3">
            <p className="text-[11px] text-muted">出生日期</p>
            <p className="mt-1 text-[13px] font-medium text-ink">
              {child.birth_date}
            </p>
          </div>
          <div className="rounded-2xl bg-paper p-3">
            <p className="text-[11px] text-muted">预产期</p>
            <p className="mt-1 text-[13px] font-medium text-ink">
              {child.due_date || "未设置"}
            </p>
          </div>
        </div>

        <div className="mt-3">
          <p className="mb-1.5 text-[11px] text-muted">
            性别（WHO 成长曲线按性别参考）
          </p>
          <SexChips
            value={child.sex}
            disabled={savingSex || !canWrite}
            onChange={onSex}
          />
        </div>

        {/* 预产期晚于出生日期视为早产，成长曲线按校正月龄参考 */}
        {child.due_date && child.due_date > child.birth_date ? (
          <p className="mt-3 rounded-2xl bg-sage-soft px-4 py-3 text-[12px] leading-5 text-sage">
            早产宝宝：成长曲线会按校正月龄参考，日常记录仍按实际日期。
          </p>
        ) : null}

        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-3 text-[11px] text-muted">
          <span>录入于 {dateTimeLabel(child.created_at) || "—"}</span>
          {child.updated_at && child.updated_at !== child.created_at ? (
            <span>最近更新 {dateTimeLabel(child.updated_at)}</span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** 性别单选按钮；未填写时额外给出提示。 */
function SexChips({
  value,
  disabled,
  onChange,
}: {
  value: string;
  disabled?: boolean;
  onChange: (sex: string) => void;
}) {
  const pillId = useId();
  return (
    <div className="flex gap-2">
      {["female", "male"].map((sex) => {
        const active = value === sex;
        return (
          <motion.button
            key={sex}
            type="button"
            disabled={disabled}
            onClick={() => onChange(sex)}
            whileTap={{ scale: 0.94 }}
            transition={springSnappy}
            className={`relative rounded-full border px-3.5 py-1.5 text-[12px] font-medium disabled:opacity-60 ${
              active
                ? "border-transparent text-coral-strong"
                : "border-line bg-surface text-muted"
            }`}
          >
            {active ? (
              <motion.span
                layoutId={pillId}
                transition={springSnappy}
                className="absolute inset-0 rounded-full border border-coral bg-coral-soft"
              />
            ) : null}
            <span className="relative">{sexLabels[sex]}</span>
          </motion.button>
        );
      })}
      {!value ? (
        <span className="self-center text-[11px] text-butter">未填写</span>
      ) : null}
    </div>
  );
}

/** 编辑宝宝档案的弹层；每次打开都用最新档案重置表单。 */
function ChildEditSheet({
  open,
  child,
  onClose,
  onSaved,
}: {
  open: boolean;
  child: Child;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(child.name);
  const [sex, setSex] = useState(child.sex);
  const [birthDate, setBirthDate] = useState(child.birth_date);
  const [birthTime, setBirthTime] = useState(child.birth_time ?? "");
  const [dueDate, setDueDate] = useState(child.due_date ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [shake, setShake] = useState(0);

  useEffect(() => {
    if (!open) return;
    // oxlint-disable-next-line react/set-state-in-effect -- 打开 Sheet 时用宝宝档案重置表单
    setName(child.name);
    setSex(child.sex);
    setBirthDate(child.birth_date);
    setBirthTime(child.birth_time ?? "");
    setDueDate(child.due_date ?? "");
    setError("");
    setShake(0);
  }, [
    open,
    child.id,
    child.name,
    child.sex,
    child.birth_date,
    child.birth_time,
    child.due_date,
  ]);

  function reject(message: string) {
    setError(message);
    setShake((value) => value + 1);
  }

  async function save() {
    if (saving) return;
    if (!name.trim()) {
      reject("请填写宝宝名字");
      return;
    }
    if (!birthDate) {
      reject("请选择出生日期");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await api.updateChild(child.id, {
        name: name.trim(),
        sex,
        birth_date: birthDate,
        birth_time: birthTime || null,
        due_date: dueDate || null,
      });
      onSaved();
      onClose();
    } catch (e) {
      reject((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="编辑宝宝档案"
      subtitle="出生信息会影响月龄、校正月龄和成长曲线"
    >
      <div className="space-y-4">
        <label className="block">
          <span className="text-[11px] text-muted">名字</span>
          <TextField
            className="mt-1"
            value={name}
            onChange={setName}
            placeholder="小满"
            maxLength={20}
          />
        </label>

        <div>
          <p className="mb-1.5 text-[11px] text-muted">性别</p>
          <SexChips value={sex} onChange={setSex} />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <p className="mb-1.5 text-[11px] text-muted">出生日期</p>
            <DateField
              value={birthDate}
              onChange={setBirthDate}
              title="选择出生日期"
              min="1990-01-01"
              max={localDateString()}
            />
          </div>
          <div>
            <p className="mb-1.5 text-[11px] text-muted">出生时间（可选）</p>
            <TimeField
              value={birthTime}
              onChange={setBirthTime}
              title="选择出生时间"
            />
          </div>
        </div>

        <div>
          <p className="mb-1.5 text-[11px] text-muted">预产期（可选）</p>
          <DateField
            value={dueDate}
            onChange={setDueDate}
            title="选择预产期"
            placeholder="未设置"
            min="1990-01-01"
            max={localDateString()}
            clearable
          />
          <span className="mt-1 block text-[11px] leading-5 text-muted">
            早产宝宝填写预产期后，成长曲线会同时给出校正月龄参考。
          </span>
        </div>

        <AnimatePresence initial={false}>
          {error ? (
            <motion.p
              key={`${error}-${shake}`}
              initial={{ opacity: 0, x: 0 }}
              animate={{ opacity: 1, x: [0, -6, 6, -4, 4, 0] }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.32 }}
              className="rounded-2xl bg-coral-soft px-4 py-2.5 text-[12px] text-coral"
            >
              {error}
            </motion.p>
          ) : null}
        </AnimatePresence>

        <motion.button
          type="button"
          onClick={() => void save()}
          disabled={saving}
          whileTap={{ scale: 0.97 }}
          transition={springSnappy}
          className="tap w-full rounded-full bg-coral px-4 py-2.5 text-[13px] font-medium text-paper disabled:opacity-60"
        >
          {saving ? "正在保存…" : "保存档案"}
        </motion.button>

        <p className="text-center text-[11px] text-muted">
          录入于 {dateTimeLabel(child.created_at) || "—"}
          {child.updated_at && child.updated_at !== child.created_at
            ? ` · 最近更新 ${dateTimeLabel(child.updated_at)}`
            : ""}
        </p>
      </div>
    </Sheet>
  );
}

/** 家庭成员管理区：列出成员、管理角色与相册权限，并可添加或移除成员。 */
function MembersSection({
  cacheKey,
  onChanged,
}: {
  cacheKey: string;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const {
    data: family,
    error: loadError,
    refresh: load,
  } = useCached<FamilyData>(cacheKey, () => api.family());

  async function remove(member: FamilyMember) {
    const ok = await confirmDialog({
      title: `移除 ${member.name}？`,
      content: "TA 将无法再登录。",
      confirmText: "移除",
      danger: true,
    });
    if (!ok) return;
    try {
      await api.deleteMember(member.id);
      await load();
      onChanged();
    } catch (e) {
      void alertDialog((e as Error).message);
    }
  }

  return (
    <div>
      <SectionTitle
        action={
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="rounded-full border border-line bg-surface px-3 py-1 text-[12px] text-muted"
          >
            {showAdd ? "收起" : "添加成员"}
          </button>
        }
      >
        家庭成员
      </SectionTitle>

      <div className="card divide-y divide-line px-4">
        {family?.members.map((member) => (
          <div key={member.id} className="py-3.5">
            <div className="flex items-center gap-3">
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
                  member.role === "owner"
                    ? "bg-coral-soft text-coral"
                    : member.role === "caregiver"
                      ? "bg-sage-soft text-sage"
                      : "bg-sky-soft text-sky"
                }`}
              >
                <span className="display text-[16px] font-semibold">
                  {member.name.slice(0, 1)}
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 text-[14px] font-medium text-ink">
                  {member.name}
                  {member.is_self ? (
                    <span className="rounded-full bg-paper px-2 py-0.5 text-[10px] text-muted">
                      我
                    </span>
                  ) : null}
                </p>
                <p className="mt-0.5 text-[11px] text-muted">
                  @{member.username} · {roleLabels[member.role]}
                  {member.role !== "owner" && member.album_access === false
                    ? " · 无相册"
                    : ""}
                  {member.access_expires_at
                    ? ` · ${dateOnly(member.access_expires_at)} 到期`
                    : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setEditing((current) => (current === member.id ? null : member.id))
                }
                className="tap shrink-0 rounded-full border border-line px-3 py-1.5 text-[12px] text-muted"
              >
                {editing === member.id ? "收起" : "管理"}
              </button>
            </div>

            <AnimatePresence initial={false}>
              {editing === member.id ? (
                <motion.div
                  key="editor"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={springSoft}
                  className="overflow-hidden"
                >
                  <MemberEditor
                    member={member}
                    onSaved={async () => {
                      setEditing(null);
                      await load();
                      onChanged();
                    }}
                    onRemove={() => void remove(member)}
                  />
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>
        ))}
        {!family ? <p className="py-4 text-[12px] text-muted">正在读取成员…</p> : null}
      </div>

      <AnimatePresence initial={false}>
        {showAdd ? (
          <motion.div
            key="add-member"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={springSoft}
            className="overflow-hidden"
          >
            <AddMemberForm
              onCreated={async () => {
                setShowAdd(false);
                await load();
                onChanged();
              }}
            />
          </motion.div>
        ) : null}
      </AnimatePresence>

      {loadError && !family ? (
        <p className="mt-2 rounded-2xl bg-coral-soft px-4 py-3 text-[12px] text-coral">
          {loadError}
        </p>
      ) : null}

      <p className="mt-2 px-1 text-[11px] leading-5 text-muted">
        照护者可以记录和修改记录；只读成员只能查看。相册权限按成员单独开关，管理员始终可以查看。
      </p>
    </div>
  );
}

/** 角色单选按钮；allowOwner 为 false 时不提供管理员选项。 */
function RoleChips({
  value,
  onChange,
  allowOwner = true,
}: {
  value: Role;
  onChange: (role: Role) => void;
  allowOwner?: boolean;
}) {
  const options: Role[] = allowOwner
    ? ["owner", "caregiver", "viewer"]
    : ["caregiver", "viewer"];
  const pillId = useId();
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((role) => {
        const active = value === role;
        return (
          <motion.button
            key={role}
            type="button"
            onClick={() => onChange(role)}
            whileTap={{ scale: 0.94 }}
            transition={springSnappy}
            className={`relative rounded-full border px-3 py-1.5 text-[12px] font-medium ${
              active
                ? "border-transparent text-coral-strong"
                : "border-line bg-surface text-muted"
            }`}
          >
            {active ? (
              <motion.span
                layoutId={pillId}
                transition={springSnappy}
                className="absolute inset-0 rounded-full border border-coral bg-coral-soft"
              />
            ) : null}
            <span className="relative">{roleLabels[role]}</span>
          </motion.button>
        );
      })}
    </div>
  );
}

/** 相册权限开关；管理员始终可看相册，因此会被禁用。 */
function AlbumAccessToggle({
  value,
  onChange,
  disabled = false,
}: {
  value: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={value}
      aria-label="允许查看相册"
      disabled={disabled}
      onClick={() => onChange(!value)}
      className="flex w-full items-center gap-3 rounded-[18px] border border-line bg-surface px-3.5 py-3 text-left disabled:opacity-60"
    >
      <span
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
          value ? "bg-coral-soft text-coral" : "bg-paper text-muted"
        }`}
      >
        <AlbumIcon size={18} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[12px] font-medium text-ink">
          允许查看相册
        </span>
        <span className="mt-0.5 block text-[11px] leading-5 text-muted">
          {disabled
            ? "管理员始终可以查看相册"
            : "关闭后不显示相册入口，照片接口也会拒绝访问"}
        </span>
      </span>
      <span
        className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${
          value ? "bg-coral" : "bg-line"
        }`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-all ${
            value ? "left-[18px]" : "left-0.5"
          }`}
        />
      </span>
    </button>
  );
}

/** 成员编辑面板：修改名字、角色、相册权限、访问到期和密码。 */
function MemberEditor({
  member,
  onSaved,
  onRemove,
}: {
  member: FamilyMember;
  onSaved: () => void;
  onRemove: () => void;
}) {
  const [name, setName] = useState(member.name);
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>(member.role);
  const [albumAccess, setAlbumAccess] = useState(member.album_access !== false);
  const [expiry, setExpiry] = useState(dateOnly(member.access_expires_at));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // 管理员永远保留相册权限，避免把全家锁在相册外面。
  const albumLocked = role === "owner";

  async function save() {
    setSaving(true);
    setError("");
    try {
      await api.updateMember(member.id, {
        name: name.trim() || member.name,
        // 不能修改自己的角色，避免把自己降级后失去管理权限
        role: member.is_self ? undefined : role,
        album_access: albumLocked ? true : albumAccess,
        password: password || undefined,
        access_expires_at: expiry ? endOfDayISO(expiry) : null,
        clear_expiry: !expiry,
      });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mt-3 space-y-3 rounded-[20px] border border-line bg-paper p-3.5">
      <label className="block">
        <span className="text-[11px] text-muted">名字</span>
        <TextField
          className="mt-1"
          value={name}
          onChange={setName}
        />
      </label>

      {!member.is_self ? (
        <div>
          <p className="mb-1.5 text-[11px] text-muted">角色</p>
          <RoleChips value={role} onChange={setRole} />
        </div>
      ) : null}

      <div>
        <p className="mb-1.5 text-[11px] text-muted">相册</p>
        <AlbumAccessToggle
          value={albumLocked ? true : albumAccess}
          onChange={setAlbumAccess}
          disabled={albumLocked}
        />
      </div>

      <div>
        <p className="mb-1.5 text-[11px] text-muted">
          访问到期（留空表示长期有效）
        </p>
        <DateField
          value={expiry}
          onChange={setExpiry}
          title="选择访问到期日"
          placeholder="长期有效"
          clearable
        />
      </div>

      <label className="block">
        <span className="text-[11px] text-muted">
          重置密码（留空则不修改，至少 6 位）
        </span>
        <TextField
          className="mt-1"
          type="password"
          value={password}
          onChange={setPassword}
          placeholder="••••••"
          autoComplete="new-password"
        />
      </label>

      {error ? <p className="text-[12px] text-coral">{error}</p> : null}

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving}
          className="tap flex-1 rounded-full bg-coral px-4 py-2 text-[13px] font-medium text-paper"
        >
          {saving ? "正在保存…" : "保存"}
        </button>
        {!member.is_self ? (
          <button
            type="button"
            onClick={onRemove}
            className="tap rounded-full border border-line px-4 py-2 text-[13px] text-muted"
          >
            移除
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** 添加家庭成员表单：新建账号并指定角色、相册权限和访问到期。 */
function AddMemberForm({ onCreated }: { onCreated: () => void }) {
  const [username, setUsername] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("caregiver");
  const [albumAccess, setAlbumAccess] = useState(false);
  const [expiry, setExpiry] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await api.createMember({
        username: username.trim().toLowerCase(),
        name: name.trim() || username.trim(),
        password,
        role,
        album_access: albumAccess,
        access_expires_at: endOfDayISO(expiry),
      });
      onCreated();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="card mt-3 space-y-3 p-4">
      <p className="text-[13px] font-medium text-ink">添加家庭成员</p>
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className="text-[11px] text-muted">用户名</span>
          <TextField
            className="mt-1"
            value={username}
            onChange={setUsername}
            placeholder="nana"
            autoCapitalize="none"
          />
        </label>
        <label className="block">
          <span className="text-[11px] text-muted">称呼</span>
          <TextField
            className="mt-1"
            value={name}
            onChange={setName}
            placeholder="外婆"
          />
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className="text-[11px] text-muted">初始密码</span>
          <TextField
            className="mt-1"
            type="password"
            value={password}
            onChange={setPassword}
            placeholder="至少 6 位"
            autoComplete="new-password"
          />
        </label>
        <div>
          <p className="mb-1.5 text-[11px] text-muted">访问到期（可选）</p>
          <DateField
            value={expiry}
            onChange={setExpiry}
            title="选择访问到期日"
            placeholder="长期有效"
            clearable
          />
        </div>
      </div>
      <div>
        <p className="mb-1.5 text-[11px] text-muted">角色</p>
        <RoleChips value={role} onChange={setRole} allowOwner={false} />
        <p className="mt-1.5 text-[11px] text-muted">{roleHints[role]}</p>
      </div>
      <AlbumAccessToggle value={albumAccess} onChange={setAlbumAccess} />
      {error ? <p className="text-[12px] text-coral">{error}</p> : null}
      <button
        type="submit"
        disabled={saving}
        className="tap w-full rounded-full bg-coral px-4 py-2.5 text-[13px] font-medium text-paper disabled:opacity-60"
      >
        {saving ? "正在创建…" : "创建成员"}
      </button>
    </form>
  );
}

/** 邀请家人区：生成带角色与有效期的邀请码，并支持复制和撤销。 */
function InvitesSection({
  cacheKey,
  copied,
  onCopied,
}: {
  cacheKey: string;
  copied: string;
  onCopied: (code: string) => void;
}) {
  const [role, setRole] = useState<Role>("caregiver");
  const [albumAccess, setAlbumAccess] = useState(false);
  const [validity, setValidity] = useState(7);
  const [creating, setCreating] = useState(false);
  const [actionError, setActionError] = useState("");
  const {
    data: family,
    error: loadError,
    refresh: load,
  } = useCached<FamilyData>(cacheKey, () => api.family());
  const error = actionError || (!family ? loadError : "");

  async function create() {
    setCreating(true);
    setActionError("");
    try {
      await api.createInvite({
        role,
        album_access: albumAccess,
        // 有效期选「长期」时为 0，此时不传该参数
        expires_in_days: validity > 0 ? validity : undefined,
      });
      await load();
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setCreating(false);
    }
  }

  async function revoke(invite: Invite) {
    const ok = await confirmDialog({
      title: `撤销邀请码 ${invite.code}？`,
      content: "撤销后这个邀请码会立即失效。",
      confirmText: "撤销",
      danger: true,
    });
    if (!ok) return;
    try {
      await api.deleteInvite(invite.id);
      await load();
    } catch (e) {
      void alertDialog((e as Error).message);
    }
  }

  const invites = family?.invites ?? [];

  return (
    <div>
      <SectionTitle>邀请家人</SectionTitle>
      <div className="card p-4">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <p className="mb-1.5 text-[11px] text-muted">角色</p>
            <RoleChips value={role} onChange={setRole} allowOwner={false} />
          </div>
          <div>
            <p className="mb-1.5 text-[11px] text-muted">有效期</p>
            <div className="flex flex-wrap gap-1.5">
              {[
                { days: 1, label: "1 天" },
                { days: 7, label: "7 天" },
                { days: 0, label: "长期" },
              ].map((item) => {
                const active = validity === item.days;
                return (
                  <motion.button
                    key={item.days}
                    type="button"
                    onClick={() => setValidity(item.days)}
                    whileTap={{ scale: 0.94 }}
                    transition={springSnappy}
                    className={`relative rounded-full border px-2.5 py-1.5 text-[11px] ${
                      active
                        ? "border-transparent text-coral-strong"
                        : "border-line bg-surface text-muted"
                    }`}
                  >
                    {active ? (
                      <motion.span
                        layoutId="invite-validity"
                        transition={springSnappy}
                        className="absolute inset-0 rounded-full border border-coral bg-coral-soft"
                      />
                    ) : null}
                    <span className="relative">{item.label}</span>
                  </motion.button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="mt-3">
          <AlbumAccessToggle value={albumAccess} onChange={setAlbumAccess} />
        </div>

        <button
          type="button"
          onClick={() => void create()}
          disabled={creating}
          className="tap mt-3 w-full rounded-full bg-coral px-4 py-2.5 text-[13px] font-medium text-paper disabled:opacity-60"
        >
          {creating ? "正在生成…" : "生成邀请码"}
        </button>

        <p className="mt-2 text-[11px] leading-5 text-muted">
          把邀请码告诉家人，让 TA 在登录页点「有邀请码」，用邀请码自己设置用户名和密码。
        </p>
      </div>

      <AnimatePresence initial={false}>
        {invites.length > 0 ? (
        <motion.div
          key="invites"
          layout
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={springSoft}
          className="card mt-3 divide-y divide-line px-4"
        >
          <AnimatePresence initial={false}>
          {invites.map((invite) => {
            const expired = invite.status === "expired";
            return (
              <motion.div
                layout
                key={invite.id}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, scale: 0.98 }}
                transition={{ duration: 0.18 }}
                className="flex items-center gap-3 py-3"
              >
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(invite.code);
                    onCopied(invite.code);
                  }}
                  className="tap rounded-xl bg-paper px-3 py-2 font-mono text-[15px] font-semibold tracking-[0.12em] text-ink"
                  title="复制邀请码"
                >
                  {invite.code}
                </button>
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] text-ink">
                    {roleLabels[invite.role]} ·{" "}
                    {invite.album_access === false ? "不含相册" : "含相册"}
                    {copied === invite.code ? (
                      <span className="ml-1.5 text-sage">已复制</span>
                    ) : null}
                  </p>
                  <p className={`mt-0.5 text-[11px] ${expired ? "text-coral" : "text-muted"}`}>
                    {expired
                      ? "已过期"
                      : invite.expires_at
                        ? `${dateOnly(invite.expires_at)} 前有效`
                        : "长期有效"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void revoke(invite)}
                  className="tap shrink-0 rounded-full border border-line px-3 py-1.5 text-[12px] text-muted"
                >
                  撤销
                </button>
              </motion.div>
            );
          })}
          </AnimatePresence>
        </motion.div>
        ) : null}
      </AnimatePresence>

      {error ? (
        <p className="mt-2 rounded-2xl bg-coral-soft px-4 py-3 text-[12px] text-coral">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** 数据与备份区：导入 JSON、导出 JSON 以及下载数据库备份。 */
function DataSection({ onImported }: { onImported: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{
    name: string;
    data: unknown;
  } | null>(null);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function pickFile(file: File) {
    setError("");
    setMessage("");
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      // 校验是否为本应用导出的 JSON 备份
      if (!data || data.app !== "baby-records" || !Array.isArray(data.entries)) {
        throw new Error("这不是小芽导出的 JSON 备份");
      }
      setPending({ name: file.name, data });
    } catch (e) {
      setPending(null);
      setError((e as Error).message || "读取文件失败");
    }
  }

  async function runImport(mode: "merge" | "replace") {
    if (!pending) return;
    // 替换会清空现有数据，必须二次确认；合并则保留现有数据
    if (mode === "replace") {
      const ok = await confirmDialog({
        title: "替换导入会清空现有数据",
        content: "当前所有宝宝和记录都会被清空，再用备份恢复。确定继续？",
        confirmText: "继续替换",
        danger: true,
      });
      if (!ok) return;
    }
    setBusy("import");
    setError("");
    try {
      const res = await api.importData(mode, pending.data);
      setMessage(
        `导入完成：宝宝 ${res.result.children} 个、记录 ${res.result.entries} 条${
          res.result.skipped > 0 ? `，跳过 ${res.result.skipped} 条` : ""
        }`,
      );
      setPending(null);
      if (fileRef.current) fileRef.current.value = "";
      onImported();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function download(kind: "export" | "backup") {
    setBusy(kind);
    setError("");
    try {
      if (kind === "export") {
        await downloadFile("/export", "baby-records.json");
      } else {
        await downloadFile("/backup", "baby-backup.db");
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  return (
    <div>
      <SectionTitle>数据与备份</SectionTitle>
      <div className="card divide-y divide-line px-4">
        <button
          type="button"
          disabled={busy === "export"}
          onClick={() => void download("export")}
          className="flex w-full items-center gap-3 py-3.5 text-left disabled:opacity-60"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sage-soft text-sage">
            <ChevronRightIcon size={18} />
          </span>
          <div className="flex-1">
            <p className="text-[14px] font-medium text-ink">
              {busy === "export" ? "正在导出…" : "导出 JSON"}
            </p>
            <p className="mt-0.5 text-[12px] text-muted">
              宝宝档案 + 全部记录，可长期保存或换设备导入
            </p>
          </div>
          <ChevronRightIcon size={16} className="text-muted" />
        </button>

        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="flex w-full items-center gap-3 py-3.5 text-left"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-soft text-sky">
            <ChevronRightIcon size={18} />
          </span>
          <div className="flex-1">
            <p className="text-[14px] font-medium text-ink">导入 JSON</p>
            <p className="mt-0.5 text-[12px] text-muted">
              合并或替换导入，替换前会二次确认
            </p>
          </div>
          <ChevronRightIcon size={16} className="text-muted" />
        </button>

        <button
          type="button"
          disabled={busy === "backup"}
          onClick={() => void download("backup")}
          className="flex w-full items-center gap-3 py-3.5 text-left disabled:opacity-60"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-butter-soft text-butter">
            <ChevronRightIcon size={18} />
          </span>
          <div className="flex-1">
            <p className="text-[14px] font-medium text-ink">
              {busy === "backup" ? "正在备份…" : "下载数据库备份"}
            </p>
            <p className="mt-0.5 text-[12px] text-muted">
              完整 SQLite 快照，保留最近 5 份
            </p>
          </div>
          <ChevronRightIcon size={16} className="text-muted" />
        </button>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void pickFile(file);
        }}
      />

      {pending ? (
        <div className="card mt-3 p-4">
          <p className="text-[13px] font-medium text-ink">
            已选择 {pending.name}
          </p>
          <p className="mt-1 text-[11px] leading-5 text-muted">
            合并：保留现有数据，同 ID 的记录更新；替换：先清空再恢复。
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              disabled={busy === "import"}
              onClick={() => void runImport("merge")}
              className="tap flex-1 rounded-full bg-coral px-4 py-2.5 text-[13px] font-medium text-paper disabled:opacity-60"
            >
              合并导入
            </button>
            <button
              type="button"
              disabled={busy === "import"}
              onClick={() => void runImport("replace")}
              className="tap rounded-full border border-line px-4 py-2.5 text-[13px] text-muted disabled:opacity-60"
            >
              替换导入
            </button>
          </div>
        </div>
      ) : null}

      {message ? (
        <p className="mt-2 rounded-2xl bg-sage-soft px-4 py-3 text-[12px] text-sage">
          {message}
        </p>
      ) : null}
      {error ? (
        <p className="mt-2 rounded-2xl bg-coral-soft px-4 py-3 text-[12px] text-coral">
          {error}
        </p>
      ) : null}

      <p className="mt-2 px-1 text-[11px] leading-5 text-muted">
        数据保存在自己的 SQLite 文件里。备份文件也包含宝宝姓名等隐私，请妥善存放。
      </p>
    </div>
  );
}

/**
 * 亲喂估算设置项：开启后，只记了时长、没填毫升的亲喂会按月龄和分钟数估算奶量。
 * 估算值并入当天统计，仅供看趋势，不能替代实际摄入判断。
 */
function BreastfeedPredictionSection({
  enabled,
  onChanged,
}: {
  enabled: boolean;
  onChanged: () => void;
}) {
  const [value, setValue] = useState(enabled);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- 设置保存后跟随 summary 刷新
    setValue(enabled);
  }, [enabled]);

  async function toggle(next: boolean) {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const result = await api.updateSettings({ breastfeed_prediction: next });
      setValue(result.settings.breastfeed_prediction);
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <SectionTitle>亲喂估算</SectionTitle>
      <div className="card p-4">
        <button
          type="button"
          role="switch"
          aria-checked={value}
          aria-label="按亲喂时长估算奶量"
          disabled={saving}
          onClick={() => void toggle(!value)}
          className="flex w-full items-center gap-3 text-left disabled:opacity-60"
        >
          <span
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
              value ? "bg-coral-soft text-coral" : "bg-paper text-muted"
            }`}
          >
            <BottleIcon size={20} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-medium text-ink">
              按亲喂时长估算奶量
            </span>
            <span className="mt-1 block text-[11px] leading-5 text-muted">
              开启后，亲喂只记录了开始和结束时间、没有填毫升数时，会按宝宝月龄和分钟数估算
              ml，并计入当天与统计。估算只用于看趋势，不能替代实际摄入判断。
            </span>
          </span>
          <span
            className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${
              value ? "bg-coral" : "bg-line"
            }`}
          >
            <span
              className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-all ${
                value ? "left-[18px]" : "left-0.5"
              }`}
            />
          </span>
        </button>

        <p className="mt-3 rounded-2xl bg-paper px-3.5 py-2.5 text-[11px] leading-5 text-muted">
          {value
            ? "已开启：亲喂记录会在统计中显示估算奶量，记录表单也会即时提示。"
            : "已关闭：亲喂只统计次数和时长，不推算毫升数。"}
        </p>
        {error ? <p className="mt-2 text-[12px] text-coral">{error}</p> : null}
      </div>
    </div>
  );
}

/**
 * 外观设置：跟随系统、跟随时间（20:00–07:00 自动夜间）、日间或夜间。
 * 顶部手动切换会暂停自动模式，可在此重新选择自动方式恢复。
 */
function ThemeSection({
  mode,
  onChange,
}: {
  mode: ThemeMode;
  onChange: (mode: ThemeMode) => void;
}) {
  const options: { value: ThemeMode; label: string }[] = [
    { value: "system", label: "跟随系统" },
    { value: "auto", label: "跟随时间" },
    { value: "day", label: "日间" },
    { value: "night", label: "夜间" },
  ];

  return (
    <div>
      <SectionTitle>外观</SectionTitle>
      <div className="card p-4">
        <div className="flex rounded-full bg-paper p-1">
          {options.map((option) => {
            const active = option.value === mode;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => onChange(option.value)}
                aria-pressed={active}
                className={`tap flex-1 whitespace-nowrap rounded-full px-2 py-2 text-[11px] font-medium transition-colors ${
                  active ? "bg-surface text-ink shadow-sm" : "text-muted"
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
        <p className="mt-2.5 text-[11px] leading-5 text-muted">
          「跟随系统」跟随手机或电脑的深色模式；「跟随时间」在 20:00–07:00 自动切到夜间。顶部按钮手动切换后会暂停自动，可在这里恢复。
        </p>
      </div>
    </div>
  );
}

/** 我的账号卡片：展示当前用户的角色、相册权限和访问到期信息。 */
function MeCard({ user }: { user: User }) {
  return (
    <div>
      <SectionTitle>我</SectionTitle>
      <div className="card p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-sage-soft text-sage">
            <span className="display text-[18px] font-semibold">
              {user.name.slice(0, 1)}
            </span>
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-medium text-ink">{user.name}</p>
            <p className="mt-0.5 text-[12px] text-muted">
              @{user.username} · {roleLabels[user.role] ?? user.role}
              {user.role !== "owner"
                ? ` · ${user.album_access === false ? "无相册" : "可看相册"}`
                : ""}
              {user.access_expires_at
                ? ` · ${dateOnly(user.access_expires_at)} 到期`
                : ""}
            </p>
          </div>
          <span className="rounded-full bg-paper px-2.5 py-1 text-[11px] text-muted">
            {roleLabels[user.role] ?? user.role}
          </span>
        </div>
      </div>
    </div>
  );
}

/** 离线设置卡片：检测 HTTPS 与 Service Worker，未就绪时引导安装证书并改用 HTTPS。 */
function OfflineSetupCard() {
  // 仅在浏览器端检测安全上下文和 Service Worker 支持
  const [info] = useState(() => {
    if (typeof window === "undefined") {
      return { secure: false, serviceWorker: false, httpsUrl: "" };
    }
    return {
      secure: window.isSecureContext,
      serviceWorker: "serviceWorker" in navigator,
      httpsUrl: `https://${window.location.hostname}:8443`,
    };
  });

  // 安全上下文与 Service Worker 都满足时才能启用离线缓存
  const ready = info.secure && info.serviceWorker;

  return (
    <div>
      <SectionTitle>离线打开</SectionTitle>
      <div className="card p-4">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-sage-soft text-sage">
            <SproutIcon size={20} />
          </span>
          <div className="min-w-0 flex-1">
            {ready ? (
              <>
                <p className="text-[14px] font-medium text-ink">
                  已启用离线缓存
                </p>
                <p className="mt-1 text-[12px] leading-5 text-muted">
                  断网时打开桌面图标，会显示最近缓存的记录；新记录会先存在本机，联网后自动同步。
                </p>
              </>
            ) : (
              <>
                <p className="text-[14px] font-medium text-ink">
                  还需要换成 HTTPS
                </p>
                <p className="mt-1 text-[12px] leading-5 text-muted">
                  当前是 HTTP，手机不会注册离线缓存，断网打开会黑屏。安装下面的本地证书后，用
                  HTTPS 重新打开并添加到桌面。
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => window.location.assign("/ca.crt")}
                    className="tap rounded-full bg-coral px-4 py-2 text-[12px] font-medium text-white"
                  >
                    下载本地证书
                  </button>
                  <button
                    type="button"
                    onClick={() => window.location.assign(info.httpsUrl)}
                    className="tap rounded-full border border-line px-4 py-2 text-[12px] text-ink"
                  >
                    打开 HTTPS 版
                  </button>
                </div>
                <div className="mt-3 rounded-2xl bg-paper px-3 py-2.5 text-[11px] leading-5 text-muted">
                  <p className="font-medium text-ink">iPhone</p>
                  <p>
                    设置 → 通用 → VPN与设备管理 → 安装；再到 通用 → 关于本机 →
                    证书信任设置，打开完全信任。
                  </p>
                  <p className="mt-2 font-medium text-ink">Android</p>
                  <p>
                    设置 → 安全 → 加密与凭据 → 安装证书 → CA
                    证书，选择下载的文件。
                  </p>
                </div>
                <p className="mt-2 text-[11px] leading-5 text-muted">
                  旧桌面图标是 HTTP 的，换到 HTTPS 后要重新「添加到主屏幕」，再删掉旧的。
                </p>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** 页脚：应用名称与版本。 */
function Footer() {
  return (
    <div className="pb-2 text-center text-[11px] leading-5 text-muted">
      <p className="flex items-center justify-center gap-1.5">
        <SproutIcon size={14} />
        小芽 v0.2
      </p>
    </div>
  );
}
