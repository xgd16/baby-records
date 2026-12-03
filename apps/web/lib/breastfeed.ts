const DAY_MS = 86_400_000;

/**
 * 按日龄估算每分钟的泌乳量（ml/min），与 apps/api/internal/handler/feeding_estimate.go 保持一致。
 * 月龄越小吃得更久也更慢，3–6 个月时效率最高。估算仅供看趋势，不用于医疗或喂养决策。
 */
export function breastfeedRateForAge(ageDays: number): number {
  if (ageDays < 7) return 1.5;
  if (ageDays < 30) return 3;
  if (ageDays < 90) return 4;
  if (ageDays < 180) return 5;
  if (ageDays < 365) return 4.5;
  return 3.5;
}

/** 计算 YYYY-MM-DD 出生日期与给定本地日期之间的整天数；格式非法返回 null。 */
export function ageInDays(birthDate: string, at: Date): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthDate);
  if (!match) return null;
  const birthUtc = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const atUtc = Date.UTC(at.getFullYear(), at.getMonth(), at.getDate());
  if (Number.isNaN(birthUtc) || Number.isNaN(atUtc)) return null;
  return Math.max(0, Math.floor((atUtc - birthUtc) / DAY_MS));
}

/** 按时长估算一次哺乳量，上限 240 ml，避免异常时长算出离谱数值。 */
export function estimateBreastfeedAmount(
  minutes: number,
  ageDays: number,
): number {
  if (minutes <= 0 || ageDays < 0) return 0;
  return Math.min(Math.round(minutes * breastfeedRateForAge(ageDays)), 240);
}
