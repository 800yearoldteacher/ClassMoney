// 신용등급 계산(순수 함수): 기간 안의 납부 기록 횟수 × 점수 + 선생님 가감점
export type CreditEvent = 'taxPaid' | 'taxLate' | 'rentPaid' | 'rentLate' | 'insPaid' | 'insMissed';

export const CREDIT_EVENT_LABELS: Record<CreditEvent, string> = {
  taxPaid: '세금 제때 냄',
  taxLate: '세금 밀림',
  rentPaid: '임대료 제때 냄',
  rentLate: '임대료 밀림',
  insPaid: '적금 넣음',
  insMissed: '적금 못 넣음',
};

export interface CreditWeights {
  base: number;
  taxPaid: number;
  taxLate: number;
  rentPaid: number;
  rentLate: number;
  insPaid: number;
  insMissed: number;
}

export const CREDIT_MAX = 1000;

export function creditScore(counts: Partial<Record<CreditEvent, number>>, w: CreditWeights, adjust = 0): number {
  let s = w.base + adjust;
  for (const k of Object.keys(CREDIT_EVENT_LABELS) as CreditEvent[]) s += (counts[k] ?? 0) * w[k];
  return Math.max(0, Math.min(CREDIT_MAX, Math.round(s)));
}

/** 점수에 맞는 등급 이름. grades는 순서와 상관없이 min이 높은 것부터 비교합니다. */
export function creditGrade(score: number, grades: { label: string; min: number }[]): string {
  const sorted = [...grades].sort((a, b) => b.min - a.min);
  return (sorted.find((g) => score >= g.min) ?? sorted[sorted.length - 1])?.label ?? '';
}
