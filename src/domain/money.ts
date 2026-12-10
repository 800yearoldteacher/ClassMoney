// 금액 반올림. 금액은 항상 화폐 단위의 정수이고, 비율로 계산한 값은 마지막에 한 번만 최소 단위로 맞춥니다.

export type RoundingMode = 'half_up' | 'up' | 'down';

export const ROUNDING_LABELS: Record<RoundingMode, string> = {
  half_up: '반올림',
  up: '올림',
  down: '내림',
};

/** x를 최소 금액 단위(minUnit)에 맞춥니다. 음수는 절댓값 기준으로 같은 규칙을 적용합니다. */
export function roundToUnit(x: number, minUnit: number, mode: RoundingMode): number {
  if (!Number.isFinite(x)) throw new Error('금액이 숫자가 아닙니다.');
  if (!(minUnit > 0) || !Number.isInteger(minUnit)) throw new Error('최소 금액 단위는 1 이상의 정수여야 합니다.');
  const sign = x < 0 ? -1 : 1;
  // 0.1 + 0.2 같은 소수 오차를 없애기 위해 아주 작은 자리에서 한 번 정리합니다.
  const q = Math.round((Math.abs(x) / minUnit) * 1e9) / 1e9;
  let units: number;
  switch (mode) {
    case 'half_up':
      units = Math.floor(q + 0.5);
      break;
    case 'up':
      units = Math.ceil(q);
      break;
    case 'down':
      units = Math.floor(q);
      break;
  }
  const result = units * minUnit;
  return result === 0 ? 0 : sign * result;
}

/** base의 percent%(반올림 전 값) */
export function percentOf(base: number, percent: number): number {
  return (base * percent) / 100;
}

export function isMultipleOf(amount: number, unit: number): boolean {
  return Number.isInteger(amount) && unit > 0 && amount % unit === 0;
}

export function sum(values: readonly number[]): number {
  return values.reduce((a, b) => a + b, 0);
}
