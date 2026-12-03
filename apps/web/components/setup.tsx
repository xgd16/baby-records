"use client";

import { useState } from "react";
import { motion } from "motion/react";
import { api, setToken } from "@/lib/api";
import { localDateString } from "@/lib/format";
import { easeOut, springSnappy, springSoft } from "@/lib/motion";
import type { User } from "@/lib/types";
import { DateField, TextField } from "./antd-fields";
import { SproutIcon } from "./icons";

/** 性别选项。 */
const sexes = [
  { value: "female", label: "女宝宝" },
  { value: "male", label: "男宝宝" },
];

/** 首次使用的初始化页：创建管理员账号和宝宝档案。 */
export function Setup({ onDone }: { onDone: (user: User) => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [childName, setChildName] = useState("");
  const [childSex, setChildSex] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  /** 校验必填项后调用 setup 创建家庭，成功后保存 token 并进入应用。 */
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    const account = username.trim().toLowerCase();
    if (!account || !password) {
      setError("请设置用户名和密码");
      return;
    }
    if (password.length < 6) {
      setError("密码至少 6 位");
      return;
    }
    if (!childName.trim()) {
      setError("请填写宝宝名字");
      return;
    }
    if (!childSex) {
      setError("请选择宝宝性别");
      return;
    }
    if (!birthDate) {
      setError("请选择出生日期");
      return;
    }
    setLoading(true);
    try {
      const result = await api.setup({
        username: account,
        password,
        name: name.trim(),
        child_name: childName.trim(),
        child_sex: childSex,
        birth_date: birthDate,
      });
      setToken(result.token);
      onDone(result.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "初始化失败，请重试");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="relative z-10 flex min-h-dvh flex-col items-center justify-center px-5 py-10">
      <div className="w-full max-w-[420px]">
        <div className="mb-8 text-center">
          <motion.div
            initial={{ opacity: 0, scale: 0.7, rotate: -10 }}
            animate={{ opacity: 1, scale: 1, rotate: 0 }}
            transition={{ ...springSoft, delay: 0.04 }}
            className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-[28px] bg-coral-soft text-coral shadow-[0_10px_30px_rgba(242,112,89,0.18)]"
          >
            <SproutIcon size={44} />
          </motion.div>
          <motion.h1
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ...springSoft, delay: 0.08 }}
            className="display text-[42px] font-semibold leading-none text-ink"
          >
            小芽
          </motion.h1>
          <motion.p
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ...springSoft, delay: 0.12 }}
            className="mt-3 text-[15px] text-muted"
          >
            第一次使用，先建一个家。
          </motion.p>
        </div>

        <motion.form
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ ...springSoft, delay: 0.1 }}
          onSubmit={submit}
          className="card p-5"
        >
          <div className="mb-4 flex flex-wrap gap-2">
            {["没有默认账号", "没有示例数据", "只存这台设备"].map((item) => (
              <span
                key={item}
                className="rounded-full bg-paper px-3 py-1.5 text-[12px] text-muted"
              >
                {item}
              </span>
            ))}
          </div>

          <p className="mb-3 text-[11px] font-semibold tracking-wide text-muted">
            管理员账号
          </p>

          <label className="mb-1.5 block text-[12px] font-medium text-muted">
            用户名
          </label>
          <TextField
            className="mb-1"
            value={username}
            onChange={setUsername}
            placeholder="例如 mama"
            autoComplete="username"
            autoCapitalize="none"
            maxLength={20}
          />
          <p className="mb-3 text-[11px] text-muted">
            3–20 位小写字母、数字或下划线
          </p>

          <label className="mb-1.5 block text-[12px] font-medium text-muted">
            密码
          </label>
          <TextField
            className="mb-4"
            type="password"
            value={password}
            onChange={setPassword}
            placeholder="至少 6 位"
            autoComplete="new-password"
          />

          <label className="mb-1.5 block text-[12px] font-medium text-muted">
            你的称呼（可选）
          </label>
          <TextField
            className="mb-5"
            value={name}
            onChange={setName}
            placeholder="例如 妈妈"
          />

          <div className="mb-5 h-px bg-line" />

          <p className="mb-3 text-[11px] font-semibold tracking-wide text-muted">
            宝宝档案
          </p>

          <label className="mb-1.5 block text-[12px] font-medium text-muted">
            宝宝名字
          </label>
          <TextField
            className="mb-4"
            value={childName}
            onChange={setChildName}
            placeholder="例如 小满"
            maxLength={20}
          />

          <p className="mb-1.5 text-[12px] font-medium text-muted">性别</p>
          <div className="mb-4 flex gap-2">
            {sexes.map((item) => {
              const active = childSex === item.value;
              return (
                <motion.button
                  key={item.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setChildSex(item.value)}
                  whileTap={{ scale: 0.94 }}
                  transition={springSnappy}
                  className={`flex-1 rounded-full border px-4 py-2.5 text-[13px] font-medium ${
                    active
                      ? "border-transparent bg-coral-soft text-coral-strong"
                      : "border-line bg-surface text-muted"
                  }`}
                >
                  {item.label}
                </motion.button>
              );
            })}
          </div>

          <p className="mb-1.5 text-[12px] font-medium text-muted">出生日期</p>
          <DateField
            value={birthDate}
            onChange={setBirthDate}
            title="选择出生日期"
            min="1990-01-01"
            max={localDateString()}
          />

          {error ? (
            <motion.p
              key={error}
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0, x: [0, -4, 4, -2, 0] }}
              transition={{ duration: 0.28 }}
              className="mt-4 rounded-2xl bg-coral-soft px-4 py-3 text-[13px] text-coral-strong"
            >
              {error}
            </motion.p>
          ) : null}

          <button
            type="submit"
            disabled={loading}
            className="btn-primary mt-5 w-full"
          >
            {loading ? "正在创建…" : "创建并进入小芽"}
          </button>

          <p className="mt-3 text-center text-[11px] leading-5 text-muted">
            账号只保存在这台设备上，之后可在「家庭」页邀请家人。
          </p>
        </motion.form>

        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ ...easeOut, delay: 0.2 }}
          className="mt-6 text-center text-[11px] leading-5 text-muted"
        >
          没有自动生成的账号，也没有示例记录。
        </motion.p>
      </div>
    </main>
  );
}
