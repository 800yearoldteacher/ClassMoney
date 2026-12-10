// 세금과 월급날 정산(실물 모드)
import { compareDate, type ISODate } from './dates';
import { lateFeeTotal, type InterestPolicy, type LateFeeRoundingScope } from './interest';
import { percentOf, roundToUnit, sum, type RoundingMode } from './money';

export type TaxMethod = 'rate' | 'flat';

/** 월급 비례 세금(비율) 또는 정액 세금 */
export function computeTax(
  salary: number,
  method: TaxMethod,
  value: number,
  minUnit: number,
  rounding: RoundingMode,
): number {
  if (method === 'flat') return Math.max(0, value);
  if (salary <= 0) return 0;
  return roundToUnit(percentOf(salary, value), minUnit, rounding);
}

export interface ArrearsForPayroll {
  id: string;
  principal: number;
  since: ISODate;
}

export interface ArrearsDeduction {
  /** 이번 월급에서 떼는 체납(오래된 것부터, 한 건씩 통째로) */
  settledIds: string[];
  principal: number;
  lateFee: number;
  /** principal + lateFee */
  total: number;
  /** 월급이 모자라 다음으로 넘어가는 체납 */
  carriedIds: string[];
}

/**
 * 월급에서 뗄 체납 고르기: 오래된 체납부터 한 건씩, 월급 안에 들어가는 만큼만 뗍니다.
 * 앞의 체납이 들어가지 않으면 뒤의 체납도 떼지 않습니다(순서 유지).
 */
export function chooseArrearsDeduction(
  salary: number,
  arrears: readonly ArrearsForPayroll[],
  policy: InterestPolicy | null,
  asOf: ISODate,
  minUnit: number,
  rounding: RoundingMode,
  scope: LateFeeRoundingScope,
): ArrearsDeduction {
  const sorted = [...arrears].sort((a, b) => compareDate(a.since, b.since) || a.id.localeCompare(b.id));
  const chosen: ArrearsForPayroll[] = [];
  let i = 0;
  for (; i < sorted.length; i++) {
    const candidate = [...chosen, sorted[i]];
    const fee = lateFeeTotal(candidate, policy, asOf, minUnit, rounding, scope);
    if (sum(candidate.map((a) => a.principal)) + fee > salary) break;
    chosen.push(sorted[i]);
  }
  const principal = sum(chosen.map((a) => a.principal));
  const lateFee = lateFeeTotal(chosen, policy, asOf, minUnit, rounding, scope);
  return {
    settledIds: chosen.map((a) => a.id),
    principal,
    lateFee,
    total: principal + lateFee,
    carriedIds: sorted.slice(i).map((a) => a.id),
  };
}
