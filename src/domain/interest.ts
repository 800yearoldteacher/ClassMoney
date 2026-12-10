// 이자 엔진: 연체료와 예·적금 이자에 함께 씁니다. 계산식은 docs/DATA_MODEL.md 5장을 따릅니다.
import { periodsElapsed, type ISODate, type PeriodUnit } from './dates';
import { roundToUnit, sum, type RoundingMode } from './money';

export type InterestMethod = 'rate' | 'flatPerPeriod' | 'flatOnce';
export type Compounding = 'simple' | 'compound';

export interface InterestPolicy {
  method: InterestMethod;
  /** 기간당 이율(%) — method가 'rate'일 때 */
  ratePercent?: number;
  /** 정액 — method가 'flatPerPeriod' 또는 'flatOnce'일 때 */
  amount?: number;
  compounding: Compounding;
  periodUnit: PeriodUnit;
}

/** 반올림 전 이자. principal: 원금, periods: 기간 수 */
export function rawInterest(policy: InterestPolicy, principal: number, periods: number): number {
  if (periods <= 0 || principal <= 0) return 0;
  switch (policy.method) {
    case 'rate': {
      const r = (policy.ratePercent ?? 0) / 100;
      return policy.compounding === 'compound'
        ? principal * (Math.pow(1 + r, periods) - 1)
        : principal * r * periods;
    }
    case 'flatPerPeriod':
      return (policy.amount ?? 0) * periods;
    case 'flatOnce':
      return policy.amount ?? 0;
  }
}

function rateInterest(principal: number, ratePercent: number, compounding: Compounding, periods: number): number {
  return rawInterest({ method: 'rate', ratePercent, compounding, periodUnit: 'week' }, principal, periods);
}

/** 예금 이자(반올림 포함) */
export function depositInterest(
  principal: number,
  ratePercent: number,
  compounding: Compounding,
  termPeriods: number,
  minUnit: number,
  rounding: RoundingMode,
): number {
  return roundToUnit(rateInterest(principal, ratePercent, compounding, termPeriods), minUnit, rounding);
}

export interface InstallmentPaid {
  /** 회차 번호 1..n */
  n: number;
  amount: number;
  paid: boolean;
}

/** 적금 이자(반올림 전). 회차 k에 낸 돈은 (n − k + 1)기간 동안 이자가 붙고, 미납 회차는 빠집니다. */
export function savingsInterestRaw(
  installments: readonly InstallmentPaid[],
  totalInstallments: number,
  ratePercent: number,
  compounding: Compounding,
): number {
  return sum(
    installments
      .filter((i) => i.paid && i.amount > 0)
      .map((i) => rateInterest(i.amount, ratePercent, compounding, totalInstallments - i.n + 1)),
  );
}

export function savingsInterest(
  installments: readonly InstallmentPaid[],
  totalInstallments: number,
  ratePercent: number,
  compounding: Compounding,
  minUnit: number,
  rounding: RoundingMode,
): number {
  return roundToUnit(savingsInterestRaw(installments, totalInstallments, ratePercent, compounding), minUnit, rounding);
}

// ── 연체료 ─────────────────────────────────────────────

/** 체납 여러 건의 연체료 반올림 방법: 학생별 합계로 한 번 / 한 건마다 따로 */
export type LateFeeRoundingScope = 'total' | 'perItem';

export const LATE_FEE_SCOPE_LABELS: Record<LateFeeRoundingScope, string> = {
  total: '학생별 합계로 한 번만 반올림',
  perItem: '체납 한 건마다 따로 반올림',
};

export interface ArrearsLike {
  principal: number;
  since: ISODate;
}

/** 체납 한 건의 반올림 전 연체료 */
export function rawLateFee(item: ArrearsLike, policy: InterestPolicy, asOf: ISODate): number {
  return rawInterest(policy, item.principal, periodsElapsed(item.since, asOf, policy.periodUnit));
}

/** 체납 여러 건의 연체료 합계(반올림 포함) */
export function lateFeeTotal(
  items: readonly ArrearsLike[],
  policy: InterestPolicy | null,
  asOf: ISODate,
  minUnit: number,
  rounding: RoundingMode,
  scope: LateFeeRoundingScope,
): number {
  if (!policy || items.length === 0) return 0;
  if (scope === 'perItem') {
    return sum(items.map((i) => roundToUnit(rawLateFee(i, policy, asOf), minUnit, rounding)));
  }
  return roundToUnit(sum(items.map((i) => rawLateFee(i, policy, asOf))), minUnit, rounding);
}
