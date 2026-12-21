// 간식소 규칙: 판매 시간, 구매 제한, 매출 나누기
import { weekdayOf, weekdayName, type ISODate } from './dates';
import { roundToUnit, percentOf, type RoundingMode } from './money';

/** 판매 시간 한 구간: 요일 + 시작·끝 시각('HH:MM', 끝 시각은 포함하지 않음) */
export interface SaleWindow {
  weekday: number;
  start: string;
  end: string;
}

export type LimitPeriod = 'day' | 'week' | 'window';
export type LimitScope = 'total' | 'perItem';

export interface PurchaseLimit {
  period: LimitPeriod;
  scope: LimitScope;
  max: number;
}

export const LIMIT_PERIOD_LABELS: Record<LimitPeriod, string> = { day: '하루', week: '한 주', window: '판매 시간 한 번' };
export const LIMIT_SCOPE_LABELS: Record<LimitScope, string> = { total: '전체', perItem: '같은 품목' };

export type RevenueTo = 'treasury' | 'operator' | 'split' | 'record';

export const REVENUE_LABELS: Record<RevenueTo, string> = {
  treasury: '나라 금고 수입',
  operator: '간식소 학생 수입',
  split: '비율로 나누기(나라 금고 + 간식소 학생)',
  record: '따로 기록만 함',
};

export function describeWindow(w: SaleWindow): string {
  return `${weekdayName(w.weekday)}요일 ${w.start}~${w.end}`;
}

export function describeLimit(l: PurchaseLimit): string {
  return `${LIMIT_PERIOD_LABELS[l.period]} ${LIMIT_SCOPE_LABELS[l.scope]} ${l.max}개까지`;
}

/**
 * 지금이 판매 시간인지. 판매 시간을 하나도 정하지 않았으면 언제나 팝니다.
 * index: 지금 속한 구간 번호(구간이 없으면 null)
 */
export function saleWindowAt(windows: readonly SaleWindow[], date: ISODate, time: string): { open: boolean; index: number | null } {
  if (windows.length === 0) return { open: true, index: null };
  const w = weekdayOf(date);
  const index = windows.findIndex((x) => x.weekday === w && x.start <= time && time < x.end);
  return index >= 0 ? { open: true, index } : { open: false, index: null };
}

/** 한 학생이 기간별로 이미 산 개수 */
export interface BuyCounts {
  day: Record<string, number>;
  week: Record<string, number>;
  /** 지금 판매 시간 구간(구간이 없으면 빈 값) */
  window: Record<string, number>;
}

function total(m: Record<string, number>): number {
  return Object.values(m).reduce((s, n) => s + n, 0);
}

/** 하나 더 사면 넘는 제한이 있으면 그 제한을, 없으면 null */
export function violatedLimit(limits: readonly PurchaseLimit[], counts: BuyCounts, itemId: string, windowIndex: number | null): PurchaseLimit | null {
  for (const l of limits) {
    if (!(l.max >= 0)) continue;
    if (l.period === 'window' && windowIndex === null) continue;
    const m = counts[l.period];
    const already = l.scope === 'total' ? total(m) : (m[itemId] ?? 0);
    if (already + 1 > l.max) return l;
  }
  return null;
}

/** 판매 금액 중 나라 금고로 가는 몫과 간식소 학생 몫 */
export function revenueSplit(
  price: number,
  to: RevenueTo,
  treasuryPercent: number,
  minUnit: number,
  rounding: RoundingMode,
): { treasury: number; operator: number } {
  if (to === 'treasury') return { treasury: price, operator: 0 };
  if (to === 'operator') return { treasury: 0, operator: price };
  if (to === 'record') return { treasury: 0, operator: 0 };
  const pct = Math.min(100, Math.max(0, treasuryPercent));
  const treasury = Math.min(price, roundToUnit(percentOf(price, pct), minUnit, rounding));
  return { treasury, operator: price - treasury };
}

/**
 * 간식소 부가가치세: 매출(판매 금액 합계)의 percent%.
 * 하루 매출 합계에서 한 번만 최소 금액 단위·반올림 방식으로 맞춥니다(판매 한 건마다 맞추지 않음).
 */
export function vatOf(revenue: number, percent: number, minUnit: number, rounding: RoundingMode): number {
  const pct = Math.min(100, Math.max(0, percent));
  if (!(revenue > 0) || pct === 0) return 0;
  return Math.min(revenue, roundToUnit(percentOf(revenue, pct), minUnit, rounding));
}
