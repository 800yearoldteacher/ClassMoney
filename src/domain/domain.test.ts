import { describe, expect, it } from 'vitest';
import {
  addMonths,
  fullMonthsBetween,
  nextWeekday,
  periodsElapsed,
  todaySeoul,
  weekdayOf,
  weekRange,
} from './dates';
import { parseDenominations, splitDenominations, sumDenominationCounts } from './denominations';
import {
  depositInterest,
  lateFeeTotal,
  rawInterest,
  savingsInterest,
  type InterestPolicy,
} from './interest';
import { roundToUnit } from './money';
import { chooseArrearsDeduction, computeTax } from './payroll';
import { depositMaturityDate, effectiveBankCycle, installmentDates, installmentState, normalizeBankCycle, savingsMaturityDate } from './savings';
import { occurrences, roundId } from './schedule';

describe('반올림', () => {
  it('최소 단위 5로 반올림·올림·내림', () => {
    expect(roundToUnit(2.5, 5, 'half_up')).toBe(5);
    expect(roundToUnit(2.4, 5, 'half_up')).toBe(0);
    expect(roundToUnit(1, 5, 'up')).toBe(5);
    expect(roundToUnit(9.9, 5, 'down')).toBe(5);
    expect(roundToUnit(50, 5, 'half_up')).toBe(50);
  });
  it('소수 오차가 생기지 않음', () => {
    expect(roundToUnit(0.1 * 3 * 50, 5, 'down')).toBe(15);
    expect(roundToUnit(7.5, 5, 'half_up')).toBe(10);
  });
  it('음수는 절댓값 기준', () => {
    expect(roundToUnit(-2.5, 5, 'half_up')).toBe(-5);
    expect(Object.is(roundToUnit(-1, 5, 'down'), 0)).toBe(true);
  });
  it('잘못된 최소 단위는 오류', () => {
    expect(() => roundToUnit(10, 0, 'up')).toThrow();
  });
});

describe('세금', () => {
  it('주급 200, 25% → 50', () => {
    expect(computeTax(200, 'rate', 25, 5, 'half_up')).toBe(50);
  });
  it('주급 130, 25% → 32.5 → 반올림 35, 내림 30', () => {
    expect(computeTax(130, 'rate', 25, 5, 'half_up')).toBe(35);
    expect(computeTax(130, 'rate', 25, 5, 'down')).toBe(30);
  });
  it('직업 없음(월급 0) → 0, 정액 세금은 그대로', () => {
    expect(computeTax(0, 'rate', 25, 5, 'up')).toBe(0);
    expect(computeTax(0, 'flat', 20, 5, 'up')).toBe(20);
  });
});

describe('날짜', () => {
  it('한국 시간 기준 오늘', () => {
    // 2026-12-10 15:30 UTC = 2026-12-11 00:30 KST
    expect(todaySeoul(new Date('2026-12-10T15:30:00Z'))).toBe('2026-12-11');
  });
  it('달 더하기는 말일에 맞춤', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-12-14', 1)).toBe('2027-01-14');
  });
  it('꽉 찬 달 수', () => {
    expect(fullMonthsBetween('2026-12-14', '2027-01-13')).toBe(0);
    expect(fullMonthsBetween('2026-12-14', '2027-01-14')).toBe(1);
    expect(fullMonthsBetween('2026-01-31', '2026-02-28')).toBe(1);
  });
  it('지난 기간 수(일·주·월)', () => {
    expect(periodsElapsed('2026-12-14', '2026-12-27', 'day')).toBe(13);
    expect(periodsElapsed('2026-12-14', '2026-12-27', 'week')).toBe(1);
    expect(periodsElapsed('2026-12-14', '2026-12-28', 'week')).toBe(2);
    expect(periodsElapsed('2026-12-14', '2026-12-10', 'week')).toBe(0);
  });
  it('요일·주', () => {
    expect(weekdayOf('2026-12-10')).toBe(4); // 목요일
    expect(nextWeekday('2026-12-10', 1, true)).toBe('2026-12-14');
    expect(nextWeekday('2026-12-14', 1, true)).toBe('2026-12-14');
    expect(nextWeekday('2026-12-14', 1, false)).toBe('2026-12-21');
    expect(weekRange('2026-12-10')).toEqual({ start: '2026-12-07', end: '2026-12-13' });
  });
});

describe('주기 계산', () => {
  it('매주 월요일', () => {
    expect(occurrences({ kind: 'weekly', weekday: 1, startDate: '2026-12-10' }, '2026-12-01', '2026-12-31')).toEqual([
      '2026-12-14',
      '2026-12-21',
      '2026-12-28',
    ]);
  });
  it('쉬는 기간은 빠짐', () => {
    expect(
      occurrences({ kind: 'weekly', weekday: 1, startDate: '2026-12-10' }, '2026-12-01', '2027-01-12', [
        { start: '2026-12-26', end: '2027-01-10' },
      ]),
    ).toEqual(['2026-12-14', '2026-12-21', '2027-01-11']);
  });
  it('격주는 첫 회차 기준', () => {
    expect(occurrences({ kind: 'biweekly', weekday: 1, startDate: '2026-12-14' }, '2026-12-20', '2027-01-20')).toEqual([
      '2026-12-28',
      '2027-01-11',
    ]);
  });
  it('매일(주말 빼고)', () => {
    expect(occurrences({ kind: 'daily', startDate: '2026-12-10' }, '2026-12-10', '2026-12-15')).toEqual([
      '2026-12-10',
      '2026-12-11',
      '2026-12-14',
      '2026-12-15',
    ]);
  });
  it('매월 31일은 말일로', () => {
    expect(occurrences({ kind: 'monthly', dayOfMonth: 31, startDate: '2026-01-01' }, '2026-01-01', '2026-03-31')).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
    ]);
  });
  it('N일마다, 직접 실행', () => {
    expect(occurrences({ kind: 'everyNDays', n: 3, startDate: '2026-12-01' }, '2026-12-05', '2026-12-12')).toEqual([
      '2026-12-07',
      '2026-12-10',
    ]);
    expect(occurrences({ kind: 'manual', startDate: '2026-12-01' }, '2026-12-01', '2026-12-31')).toEqual([]);
  });
  it('회차 ID는 고정', () => {
    expect(roundId('tax', 'abc', '2026-12-14')).toBe('tax-abc-2026-12-14');
  });
});

describe('이자', () => {
  it('단리·복리·정액', () => {
    const rate: InterestPolicy = { method: 'rate', ratePercent: 10, compounding: 'simple', periodUnit: 'week' };
    expect(rawInterest(rate, 100, 3)).toBeCloseTo(30);
    expect(rawInterest({ ...rate, compounding: 'compound' }, 100, 2)).toBeCloseTo(21);
    expect(rawInterest({ method: 'flatPerPeriod', amount: 5, compounding: 'simple', periodUnit: 'week' }, 100, 3)).toBe(15);
    expect(rawInterest({ method: 'flatOnce', amount: 5, compounding: 'simple', periodUnit: 'week' }, 100, 3)).toBe(5);
    expect(rawInterest({ method: 'flatOnce', amount: 5, compounding: 'simple', periodUnit: 'week' }, 100, 0)).toBe(0);
  });
  it('예금: 100도토리, 주 5%, 4주 단리 → 20', () => {
    expect(depositInterest(100, 5, 'simple', 4, 5, 'half_up')).toBe(20);
  });
  it('적금: 회차마다 남은 기간만큼 이자, 미납 회차는 빠짐', () => {
    // 3회차, 회당 100, 주 5%: 100×5%×3 + 100×5%×2 + 100×5%×1 = 30
    const all = [1, 2, 3].map((n) => ({ n, amount: 100, paid: true }));
    expect(savingsInterest(all, 3, 5, 'simple', 5, 'half_up')).toBe(30);
    // 2회차 미납 → 15 + 5 = 20
    const missed = all.map((i) => (i.n === 2 ? { ...i, paid: false } : i));
    expect(savingsInterest(missed, 3, 5, 'simple', 5, 'half_up')).toBe(20);
  });
});

describe('연체료', () => {
  const monthly: InterestPolicy = { method: 'rate', ratePercent: 5, compounding: 'simple', periodUnit: 'month' };
  const weekly: InterestPolicy = { ...monthly, periodUnit: 'week' };
  it('월 5%: 한 달이 지나야 붙음', () => {
    expect(lateFeeTotal([{ principal: 50, since: '2026-12-14' }], monthly, '2027-01-13', 5, 'half_up', 'total')).toBe(0);
    expect(lateFeeTotal([{ principal: 50, since: '2026-12-14' }], monthly, '2027-01-14', 5, 'half_up', 'total')).toBe(5);
  });
  it('합계로 한 번 vs 한 건마다 따로', () => {
    const items = [1, 2, 3, 4].map(() => ({ principal: 50, since: '2026-12-14' }));
    // 한 건 2.5 → 따로 반올림 5×4 = 20, 합계 10 → 10
    expect(lateFeeTotal(items, weekly, '2026-12-21', 5, 'half_up', 'perItem')).toBe(20);
    expect(lateFeeTotal(items, weekly, '2026-12-21', 5, 'half_up', 'total')).toBe(10);
  });
  it('정책이 없으면 0', () => {
    expect(lateFeeTotal([{ principal: 50, since: '2026-12-01' }], null, '2027-01-14', 5, 'up', 'total')).toBe(0);
  });
});

describe('월급날 체납 차감', () => {
  const weekly: InterestPolicy = { method: 'rate', ratePercent: 10, compounding: 'simple', periodUnit: 'week' };
  it('오래된 체납부터 통째로, 월급 안에서만', () => {
    const arrears = [
      { id: 'b', principal: 50, since: '2026-12-21' },
      { id: 'a', principal: 50, since: '2026-12-14' },
      { id: 'c', principal: 100, since: '2026-12-28' },
    ];
    // 1/4 기준: a 3주 → 15, b 2주 → 10, c 1주 → 10
    const r = chooseArrearsDeduction(130, arrears, weekly, '2027-01-04', 5, 'half_up', 'perItem');
    expect(r.settledIds).toEqual(['a', 'b']);
    expect(r.principal).toBe(100);
    expect(r.lateFee).toBe(25);
    expect(r.total).toBe(125);
    expect(r.carriedIds).toEqual(['c']);
  });
  it('체납이 없으면 0', () => {
    const r = chooseArrearsDeduction(200, [], weekly, '2027-01-04', 5, 'half_up', 'total');
    expect(r.total).toBe(0);
  });
});

describe('적금 날짜', () => {
  const weekly = normalizeBankCycle({ kind: 'weekly' });
  it('매주 · 같은 요일', () => {
    const d = installmentDates('2026-12-10', 3, weekly);
    expect(d).toEqual(['2026-12-10', '2026-12-17', '2026-12-24']);
    expect(savingsMaturityDate('2026-12-10', 3, weekly)).toBe('2026-12-31');
  });
  it('매주 · 정한 요일(1회차는 가입일)', () => {
    const c = normalizeBankCycle({ kind: 'weekly', dayMode: 'fixed', weekday: 1 });
    expect(installmentDates('2026-12-10', 3, c)).toEqual(['2026-12-10', '2026-12-14', '2026-12-21']);
    expect(savingsMaturityDate('2026-12-10', 3, c)).toBe('2026-12-28');
  });
  it('격주', () => {
    const c = normalizeBankCycle({ kind: 'biweekly' });
    expect(installmentDates('2026-12-10', 3, c)).toEqual(['2026-12-10', '2026-12-24', '2027-01-07']);
    expect(savingsMaturityDate('2026-12-10', 3, c)).toBe('2027-01-21');
    // 정한 요일: 다음 그 요일의 한 주 뒤부터 2주마다
    const f = normalizeBankCycle({ kind: 'biweekly', dayMode: 'fixed', weekday: 1 });
    expect(installmentDates('2026-12-10', 3, f)).toEqual(['2026-12-10', '2026-12-21', '2027-01-04']);
  });
  it('매일(토·일 건너뛰기)', () => {
    const c = normalizeBankCycle({ kind: 'daily', weekdaysOnly: true });
    // 12/11(금) 가입 → 12/14(월), 12/15(화)
    expect(installmentDates('2026-12-11', 3, c)).toEqual(['2026-12-11', '2026-12-14', '2026-12-15']);
    expect(savingsMaturityDate('2026-12-11', 3, c)).toBe('2026-12-16');
    const all = normalizeBankCycle({ kind: 'daily', weekdaysOnly: false });
    expect(installmentDates('2026-12-11', 3, all)).toEqual(['2026-12-11', '2026-12-12', '2026-12-13']);
  });
  it('매월 · 가입한 날짜(짧은 달은 마지막 날)', () => {
    const c = normalizeBankCycle({ kind: 'monthly' });
    expect(installmentDates('2027-01-31', 3, c)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);
  });
  it('매월 · 정한 날짜', () => {
    const c = normalizeBankCycle({ kind: 'monthly', dayMode: 'fixed', dayOfMonth: 15 });
    expect(installmentDates('2026-12-10', 3, c)).toEqual(['2026-12-10', '2026-12-15', '2027-01-15']);
    expect(installmentDates('2026-12-15', 2, c)).toEqual(['2026-12-15', '2027-01-15']);
    const end = normalizeBankCycle({ kind: 'monthly', dayMode: 'fixed', dayOfMonth: 31 });
    expect(installmentDates('2027-01-31', 3, end)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);
  });
  it('N일마다', () => {
    const c = normalizeBankCycle({ kind: 'everyNDays', everyN: 3 });
    expect(installmentDates('2026-12-10', 3, c)).toEqual(['2026-12-10', '2026-12-13', '2026-12-16']);
    expect(savingsMaturityDate('2026-12-10', 3, c)).toBe('2026-12-19');
  });
  it('예금 만기도 같은 주기를 따름', () => {
    expect(depositMaturityDate('2026-12-10', 4, weekly)).toBe('2027-01-07');
    expect(depositMaturityDate('2026-12-10', 2, normalizeBankCycle({ kind: 'biweekly' }))).toBe('2027-01-07');
    expect(depositMaturityDate('2026-12-10', 2, normalizeBankCycle({ kind: 'monthly' }))).toBe('2027-02-10');
    // 같은 날 가입한 같은 회차 수의 적금과 만기가 같음
    const c = normalizeBankCycle({ kind: 'everyNDays', everyN: 5 });
    expect(depositMaturityDate('2026-12-10', 3, c)).toBe(savingsMaturityDate('2026-12-10', 3, c));
  });
  it('은행 주기를 저장하기 전: 예전 상품 설정 그대로', () => {
    expect(effectiveBankCycle(null, { kind: 'savings', periodUnit: 'week', installmentDayMode: 'fixedWeekday', installmentWeekday: 3 })).toMatchObject({
      kind: 'weekly',
      dayMode: 'fixed',
      weekday: 3,
    });
    const legacyMonth = effectiveBankCycle(null, { kind: 'deposit', periodUnit: 'month' });
    expect(depositMaturityDate('2027-01-31', 1, legacyMonth)).toBe('2027-02-28');
    const legacyDay = effectiveBankCycle(null, { kind: 'deposit', periodUnit: 'day' });
    expect(depositMaturityDate('2026-12-11', 3, legacyDay)).toBe('2026-12-14');
    // 저장한 주기가 있으면 그것을 씀
    expect(effectiveBankCycle({ kind: 'biweekly' } as never, { kind: 'deposit', periodUnit: 'month' }).kind).toBe('biweekly');
  });
  it('회차 상태', () => {
    const d = ['2026-12-10', '2026-12-17'];
    expect(installmentState(d, 1, '2026-12-24', false, '2026-12-16')).toBe('open');
    expect(installmentState(d, 1, '2026-12-24', false, '2026-12-17')).toBe('missed');
    expect(installmentState(d, 2, '2026-12-24', false, '2026-12-16')).toBe('upcoming');
    expect(installmentState(d, 2, '2026-12-24', true, '2026-12-30')).toBe('paid');
  });
});

describe('권종 나누기', () => {
  it('큰 권종부터', () => {
    const s = splitDenominations(165, [5, 10, 50, 100]);
    expect(s.counts).toEqual({ 100: 1, 50: 1, 10: 1, 5: 1 });
    expect(s.ok).toBe(true);
  });
  it('나누어떨어지지 않으면 오류', () => {
    expect(splitDenominations(163, [5, 10, 50, 100]).ok).toBe(false);
  });
  it('합계와 글자 읽기', () => {
    const t = sumDenominationCounts([splitDenominations(150, [50, 100]), splitDenominations(200, [50, 100])]);
    expect(t).toEqual({ 100: 3, 50: 1 });
    expect(parseDenominations('100, 5 10,50 abc 5')).toEqual([5, 10, 50, 100]);
  });
});
