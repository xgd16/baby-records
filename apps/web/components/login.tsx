"use client";

import { useState } from "react";
import { motion } from "motion/react";
import { api, setToken } from "@/lib/api";
import { easeOut, springSoft } from "@/lib/motion";
import type { User } from "@/lib/types";
import { SproutIcon } from "./icons";

/** 登录页：支持用户名密码登录，以及用邀请码加入已有家庭。 */
export function Login({ onLogin }: { onLogin: (user: User) => void }) {
  const [mode, setMode] = useState<"login" | "invite">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  /** 用户名密码登录，成功后保存 token 并通知上层。 */
  async function submitLogin(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    if (!username.trim() || !password) {
      setError("请输入用户名和密码");
      return;
    }
    setLoading(true);
    try {
      const result = await api.login(username.trim(), password);
      setToken(result.token);
      onLogin(result.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "登录失败");
    } finally {
      setLoading(false);
    }
  }

  /** 邀请码加入：邀请码转大写、用户名转小写，成功后保存 token。 */
  async function submitInvite(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    if (!code.trim() || !username.trim() || !password) {
      setError("请填写邀请码、用户名和密码");
      return;
    }
    setLoading(true);
    try {
      const result = await api.acceptInvite({
        code: code.trim().toUpperCase(),
        username: username.trim().toLowerCase(),
        name: name.trim(),
        password,
      });
      setToken(result.token);
      onLogin(result.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加入失败");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="relative z-10 flex min-h-dvh items-center justify-center px-5 py-10">
      <div className="w-full max-w-[420px] lg:grid lg:max-w-[940px] lg:grid-cols-[minmax(0,1fr)_420px] lg:items-center lg:gap-16">
        <div className="mb-8 text-center lg:mb-0 lg:text-left">
          <motion.div
            initial={{ opacity: 0, scale: 0.7, rotate: -10 }}
            animate={{ opacity: 1, scale: 1, rotate: 0 }}
            transition={{ ...springSoft, delay: 0.04 }}
            className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-[28px] bg-coral-soft text-coral shadow-[0_10px_30px_rgba(242,112,89,0.18)] lg:mx-0 lg:h-[88px] lg:w-[88px]"
          >
            <SproutIcon size={44} />
          </motion.div>
          <motion.h1
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ...springSoft, delay: 0.08 }}
            className="display text-[42px] font-semibold leading-none text-ink lg:text-[56px]"
          >
            小芽
          </motion.h1>
          <motion.p
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ...springSoft, delay: 0.12 }}
            className="mt-4 hidden text-[15px] leading-7 text-muted lg:block"
          >
            喂养、睡眠、尿布和成长，一家人一起记。
            <br />
            手机、平板、电脑上都能打开。
          </motion.p>
          <div className="mt-6 hidden flex-wrap gap-2 lg:flex">
            {["凌晨三点也能用", "离线也不丢", "家人共享"].map((item) => (
              <span
                key={item}
                className="rounded-full border border-line bg-surface px-3.5 py-1.5 text-[12px] text-muted"
              >
                {item}
              </span>
            ))}
          </div>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ ...springSoft, delay: 0.1 }}
          className="card p-5 lg:p-6"
        >
          {mode === "login" ? (
            <motion.form
              key="login"
              initial={{ opacity: 0, x: -14 }}
              animate={{ opacity: 1, x: 0 }}
              transition={easeOut}
              onSubmit={submitLogin}
            >
              <label className="mb-1.5 block text-[12px] font-medium text-muted">
                用户名
              </label>
              <input
                className="field mb-4"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                placeholder="你的用户名"
              />

              <label className="mb-1.5 block text-[12px] font-medium text-muted">
                密码
              </label>
              <input
                className="field mb-5"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                placeholder="••••••"
              />

              {error ? (
                <motion.p
                  key={error}
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0, x: [0, -4, 4, -2, 0] }}
                  transition={{ duration: 0.28 }}
                  className="mb-4 rounded-2xl bg-coral-soft px-4 py-3 text-[13px] text-coral-strong"
                >
                  {error}
                </motion.p>
              ) : null}

              <button
                type="submit"
                disabled={loading}
                className="btn-primary w-full"
              >
                {loading ? "正在进入…" : "进入小芽"}
              </button>

              <button
                type="button"
                onClick={() => {
                  // 切换到邀请模式时清空错误和已有输入。
                  setMode("invite");
                  setError("");
                  setUsername("");
                  setPassword("");
                }}
                className="mt-3 w-full text-center text-[12px] text-muted"
              >
                有邀请码？加入家庭 →
              </button>
            </motion.form>
          ) : (
            <motion.form
              key="invite"
              initial={{ opacity: 0, x: 14 }}
              animate={{ opacity: 1, x: 0 }}
              transition={easeOut}
              onSubmit={submitInvite}
            >
              <label className="mb-1.5 block text-[12px] font-medium text-muted">
                邀请码
              </label>
              <input
                className="field mb-4 text-center font-mono text-[18px] tracking-[0.2em]"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="ABCD2345"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                maxLength={8}
              />

              <div className="mb-4 grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1.5 block text-[12px] font-medium text-muted">
                    用户名
                  </label>
                  <input
                    className="field"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="nana"
                    autoComplete="username"
                    autoCapitalize="none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-[12px] font-medium text-muted">
                    称呼
                  </label>
                  <input
                    className="field"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="外婆"
                  />
                </div>
              </div>

              <label className="mb-1.5 block text-[12px] font-medium text-muted">
                设置密码
              </label>
              <input
                className="field mb-5"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                placeholder="至少 6 位"
              />

              {error ? (
                <motion.p
                  key={error}
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0, x: [0, -4, 4, -2, 0] }}
                  transition={{ duration: 0.28 }}
                  className="mb-4 rounded-2xl bg-coral-soft px-4 py-3 text-[13px] text-coral-strong"
                >
                  {error}
                </motion.p>
              ) : null}

              <button
                type="submit"
                disabled={loading}
                className="btn-primary w-full"
              >
                {loading ? "正在加入…" : "用邀请码加入"}
              </button>

              <button
                type="button"
                onClick={() => {
                  // 切回登录模式时清空错误和已有输入。
                  setMode("login");
                  setError("");
                  setUsername("");
                  setPassword("");
                }}
                className="mt-3 w-full text-center text-[12px] text-muted"
              >
                ← 返回登录
              </button>
            </motion.form>
          )}
        </motion.div>
      </div>
    </main>
  );
}
