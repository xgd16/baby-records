"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { api } from "@/lib/api";
import { formatAmount, kindLabels, timeLabel } from "@/lib/format";
import { springSnappy, springSoft } from "@/lib/motion";
import type { AIDraft } from "@/lib/types";
import { SparklesIcon } from "./icons";
import { Sheet } from "./ui";
import type { QuickDraft } from "./quick-record";

/** 示例输入，点一下即可填入输入框。 */
const examples = [
  "刚喂了 90ml 配方奶",
  "换了尿布，湿的",
  "睡了 1 小时",
  "趴了 15 分钟",
  "刚洗了澡，水温 38 度",
];

/** 喂养类型：英文枚举值到中文显示名的映射。 */
const feedTypes: Record<string, string> = {
  "breast milk": "母乳",
  formula: "配方奶",
  "fortified breast milk": "强化母乳",
  "solid food": "辅食",
};

/** 喂养方式：英文枚举值到中文显示名的映射。 */
const feedMethods: Record<string, string> = {
  bottle: "瓶喂",
  "left breast": "左侧",
  "right breast": "右侧",
  "both breasts": "双侧",
  "parent fed": "他人喂",
  "self fed": "自主进食",
};

/** 尿布颜色：英文枚举值到中文显示名的映射。 */
const diaperColors: Record<string, string> = {
  black: "黑色",
  brown: "棕色",
  gray: "灰色",
  green: "绿色",
  orange: "橙色",
  red: "红色",
  white: "白色",
  yellow: "黄色",
};

/** 洗澡方式：英文枚举值到中文显示名的映射。 */
const bathTypes: Record<string, string> = {
  tub: "盆浴",
  shower: "淋浴",
  sponge: "擦浴",
  hair: "洗头",
};

/** 按意图把 AI 草稿里的字段整理成可展示的中文标签。 */
function draftLines(draft: AIDraft): string[] {
  const data = draft.data ?? {};
  const lines: string[] = [];
  if (draft.intent === "feeding") {
    if (typeof data.type === "string") {
      lines.push(`类型：${feedTypes[data.type] ?? data.type}`);
    }
    if (typeof data.method === "string") {
      lines.push(`方式：${feedMethods[data.method] ?? data.method}`);
    }
    if (draft.amount != null) lines.push(`量：${formatAmount(draft.amount)}${draft.unit}`);
    if (typeof data.formula_amount === "number") {
      const formulaUnit =
        typeof data.formula_unit === "string" ? data.formula_unit : "ml";
      lines.push(`奶粉：${formatAmount(data.formula_amount)}${formulaUnit}`);
    }
    if (typeof data.breast_milk_amount === "number") {
      const breastMilkUnit =
        typeof data.breast_milk_unit === "string"
          ? data.breast_milk_unit
          : "ml";
      lines.push(
        `另加母乳：${formatAmount(data.breast_milk_amount)}${breastMilkUnit}`,
      );
    }
  }
  if (draft.intent === "diaper") {
    if (data.wet === true) lines.push("湿");
    if (data.solid === true) lines.push("便便");
    if (typeof data.color === "string" && data.color) {
      lines.push(`颜色：${diaperColors[data.color] ?? data.color}`);
    }
  }
  if (draft.intent === "sleep") {
    lines.push(data.nap === true ? "小睡" : "睡眠");
  }
  if (draft.intent === "tummy_time" && typeof data.milestone === "string") {
    lines.push(`里程碑：${data.milestone}`);
  }
  if (draft.intent === "medication" && typeof data.name === "string") {
    lines.push(`药名：${data.name}`);
  }
  if (draft.intent === "bath") {
    if (typeof data.type === "string" && data.type) {
      lines.push(`方式：${bathTypes[data.type] ?? data.type}`);
    }
    if (typeof data.water_temp === "number") {
      lines.push(`水温：${formatAmount(data.water_temp)}°C`);
    }
  }
  return lines;
}

/** AI 记一笔抽屉：输入一句话，先展示整理好的草稿，再由用户确认保存。 */
export function AISheet({
  open,
  childId,
  onClose,
  onUseDraft,
}: {
  open: boolean;
  childId: string;
  onClose: () => void;
  onUseDraft: (draft: QuickDraft) => void;
}) {
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<AIDraft | null>(null);

  useEffect(() => {
    if (!open) return;
    // oxlint-disable-next-line react/set-state-in-effect -- 每次打开 Sheet 重置草稿
    setText("");
    setError("");
    setDraft(null);
    setLoading(false);
  }, [open]);

  /** 调用 aiParse 解析输入；结果暂存为草稿，报错信息留在抽屉里不关闭。 */
  async function parse() {
    if (!text.trim()) {
      setError("先说一句，比如“刚喂了 90ml 配方奶”");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const result = await api.aiParse(text.trim(), childId);
      setDraft(result.draft);
    } catch (err) {
      setError(err instanceof Error ? err.message : "没听懂，再试一次");
    } finally {
      setLoading(false);
    }
  }

  /** 把草稿转换成 QuickDraft 交给上层表单确认，这里不会自动保存。 */
  function useDraft() {
    if (!draft) return;
    const quick: QuickDraft = {
      kind: draft.intent,
      started_at: draft.started_at,
      ended_at: draft.ended_at,
      amount: draft.amount,
      unit: draft.unit,
      data: draft.data,
      note: draft.note,
    };
    onUseDraft(quick);
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="AI 记一笔"
      subtitle="说一句就好，先看草稿再保存"
    >
      <div className="space-y-4">
        <div className="rounded-2xl border border-line bg-surface p-3">
          <textarea
            className="min-h-[96px] w-full resize-none border-0 bg-transparent p-1 text-[15px] leading-7 text-ink outline-none placeholder:text-muted"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="例如：刚喂了 90ml 配方奶，右边"
            autoFocus
          />
          <div className="flex items-center justify-between gap-2 border-t border-line pt-2.5">
            <span className="text-[11px] text-muted">
              也可以点键盘上的麦克风听写
            </span>
            <button
              type="button"
              onClick={parse}
              disabled={loading}
              className="btn-primary !min-h-10 px-4 text-[13px]"
            >
              <motion.span
                animate={
                  loading
                    ? { rotate: [0, 18, -18, 0], scale: [1, 1.12, 1] }
                    : { rotate: 0, scale: 1 }
                }
                transition={
                  loading
                    ? { duration: 1.1, repeat: Infinity, ease: "easeInOut" }
                    : { duration: 0.2 }
                }
                className="flex"
              >
                <SparklesIcon size={16} />
              </motion.span>
              {loading ? "正在理解…" : "理解一下"}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {examples.map((example) => (
            <motion.button
              key={example}
              type="button"
              onClick={() => setText(example)}
              whileTap={{ scale: 0.94 }}
              transition={springSnappy}
              className="rounded-full border border-line bg-surface px-3 py-1.5 text-[12px] text-muted"
            >
              {example}
            </motion.button>
          ))}
        </div>

        <AnimatePresence>
          {error ? (
            <motion.p
              key={error}
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0, x: [0, -4, 4, -2, 0] }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.28 }}
              className="rounded-2xl bg-coral-soft px-4 py-3 text-[13px] text-coral-strong"
            >
              {error}
            </motion.p>
          ) : null}
        </AnimatePresence>

        <AnimatePresence>
        {draft ? (
          <motion.div
            key="draft"
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8 }}
            transition={springSoft}
            className="card p-4"
          >
            <div className="flex items-center justify-between">
              <span className="rounded-full bg-coral-soft px-2.5 py-1 text-[11px] font-medium text-coral">
                {kindLabels[draft.intent]}
              </span>
              {/* 按识别置信度显示不同的提示文案 */}
              <span className="text-[11px] text-muted">
                {draft.confidence >= 0.8
                  ? "很有把握"
                  : draft.confidence >= 0.6
                    ? "大概听懂了"
                    : "需要你确认"}
              </span>
            </div>
            <p className="mt-3 text-[14px] font-medium text-ink">
              {draft.raw_text}
            </p>
            <p className="mt-1 text-[12px] text-muted">
              时间：{timeLabel(draft.started_at)}
              {draft.ended_at ? ` – ${timeLabel(draft.ended_at)}` : ""}
            </p>
            {draftLines(draft).length > 0 ? (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {draftLines(draft).map((line) => (
                  <span
                    key={line}
                    className="rounded-full bg-paper px-2.5 py-1 text-[11px] text-muted"
                  >
                    {line}
                  </span>
                ))}
              </div>
            ) : null}
            {(draft.missing_fields?.length ?? 0) > 0 ? (
              <p className="mt-3 text-[12px] text-coral">
                还差：{draft.missing_fields.join("、")}
              </p>
            ) : null}
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={useDraft} className="btn-primary flex-1">
                去确认
              </button>
              <button
                type="button"
                onClick={() => setDraft(null)}
                className="btn-ghost"
              >
                重说
              </button>
            </div>
          </motion.div>
        ) : null}
        </AnimatePresence>

        <p className="text-center text-[11px] leading-5 text-muted">
          AI 只负责把你的话整理成草稿，不会自动保存。
          <br />
          确认前可以改任何字段。
        </p>
      </div>
    </Sheet>
  );
}
