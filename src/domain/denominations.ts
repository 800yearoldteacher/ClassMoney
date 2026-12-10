// 권종 나누기: 큰 권종부터 나눕니다(예: 150 → 100×1, 50×1).

export interface DenominationSplit {
  /** 권종 → 장 수 */
  counts: Record<number, number>;
  /** 나누어떨어지지 않고 남은 금액(0이 아니면 오류) */
  remainder: number;
  ok: boolean;
}

export function splitDenominations(amount: number, denominations: readonly number[]): DenominationSplit {
  const sorted = [...new Set(denominations)].filter((d) => d > 0).sort((a, b) => b - a);
  const counts: Record<number, number> = {};
  let rest = Math.max(0, Math.trunc(amount));
  for (const d of sorted) {
    const c = Math.floor(rest / d);
    counts[d] = c;
    rest -= c * d;
  }
  return { counts, remainder: rest, ok: rest === 0 && amount >= 0 && Number.isInteger(amount) };
}

/** 여러 학생의 권종 개수 합계 */
export function sumDenominationCounts(splits: readonly DenominationSplit[]): Record<number, number> {
  const total: Record<number, number> = {};
  for (const s of splits) {
    for (const [d, c] of Object.entries(s.counts)) {
      total[Number(d)] = (total[Number(d)] ?? 0) + c;
    }
  }
  return total;
}

/** 권종 목록 문자열 "5, 10, 50, 100" → [5,10,50,100] */
export function parseDenominations(text: string): number[] {
  return [
    ...new Set(
      text
        .split(/[,\s]+/)
        .map((t) => Number(t))
        .filter((n) => Number.isInteger(n) && n > 0),
    ),
  ].sort((a, b) => a - b);
}
