// 학급 주식 계산(순수 함수): 매매 금액·수수료, 평균 단가, 시세 제안, 등락
import { percentOf, roundToUnit, type RoundingMode } from './money';

export interface TradeAmounts {
  /** 주가 × 수량 */
  gross: number;
  /** 수수료(나라 금고로) */
  fee: number;
  /** 살 때: 학생이 내는 돈(gross + fee) / 팔 때: 학생이 받는 돈(gross − fee) */
  total: number;
}

export function tradeAmounts(side: 'buy' | 'sell', price: number, qty: number, feePercent: number, minUnit: number, rounding: RoundingMode): TradeAmounts {
  if (!Number.isInteger(qty) || qty <= 0) throw new Error('수량은 1 이상의 정수여야 합니다.');
  if (!Number.isInteger(price) || price <= 0) throw new Error('주가는 1 이상의 정수여야 합니다.');
  const gross = price * qty;
  const fee = feePercent > 0 ? roundToUnit(percentOf(gross, feePercent), minUnit, rounding) : 0;
  return { gross, fee, total: side === 'buy' ? gross + fee : Math.max(0, gross - fee) };
}

/** 팔 때 줄어드는 매입 금액(평균 단가 방식). 전부 팔면 남은 매입 금액 전부 */
export function costRemoved(cost: number, qty: number, sellQty: number): number {
  if (sellQty >= qty) return cost;
  return Math.round((cost * sellQty) / qty);
}

/** 지난 값 대비 변화 */
export function priceChange(prev: number | null, price: number): { diff: number; percent: number; dir: 'up' | 'down' | 'same' } {
  if (prev === null || prev <= 0) return { diff: 0, percent: 0, dir: 'same' };
  const diff = price - prev;
  return { diff, percent: Math.round((diff / prev) * 1000) / 10, dir: diff > 0 ? 'up' : diff < 0 ? 'down' : 'same' };
}

/**
 * 선생님이 쓸 '시세 제안': 지금 값에서 ±maxPercent% 안에서 무작위로 바꾼 값(최소 금액 단위, 최소 1단위).
 * rng는 0 이상 1 미만의 수를 돌려주는 함수(시험에서 고정값을 넣습니다).
 */
export function suggestPrice(price: number, maxPercent: number, minUnit: number, rounding: RoundingMode, rng: () => number = Math.random): number {
  const r = (rng() * 2 - 1) * (maxPercent / 100);
  return Math.max(minUnit, roundToUnit(price * (1 + r), minUnit, rounding));
}

/** 평가 금액과 손익 */
export function holdingValue(qty: number, cost: number, price: number): { value: number; profit: number } {
  const value = qty * price;
  return { value, profit: value - cost };
}
