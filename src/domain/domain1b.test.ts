import { describe, expect, it } from 'vitest';
import { datesBetween, nowSeoulTime } from './dates';
import { generateLayout, numberSeats, occupantOf, seatRent, seatSalePrice, snap } from './seats';
import { revenueSplit, saleWindowAt, vatOf, violatedLimit } from './snack';

describe('간식소 규칙', () => {
  const windows = [
    { weekday: 1, start: '12:30', end: '13:00' },
    { weekday: 3, start: '10:00', end: '10:20' },
  ];
  it('판매 시간: 구간이 없으면 언제나, 있으면 그 구간에만', () => {
    expect(saleWindowAt([], '2026-12-14', '09:00')).toEqual({ open: true, index: null });
    expect(saleWindowAt(windows, '2026-12-14', '12:45')).toEqual({ open: true, index: 0 }); // 월요일
    expect(saleWindowAt(windows, '2026-12-14', '13:00').open).toBe(false); // 끝 시각은 포함하지 않음
    expect(saleWindowAt(windows, '2026-12-16', '10:05')).toEqual({ open: true, index: 1 }); // 수요일
    expect(saleWindowAt(windows, '2026-12-15', '12:45').open).toBe(false); // 화요일
  });

  it('구매 제한: 하루 전체 2개, 같은 품목 1개', () => {
    const limits = [
      { period: 'day' as const, scope: 'total' as const, max: 2 },
      { period: 'day' as const, scope: 'perItem' as const, max: 1 },
    ];
    const none = { day: {}, week: {}, window: {} };
    expect(violatedLimit(limits, none, 'a', null)).toBeNull();
    expect(violatedLimit(limits, { day: { a: 1 }, week: {}, window: {} }, 'a', null)?.scope).toBe('perItem');
    expect(violatedLimit(limits, { day: { a: 1 }, week: {}, window: {} }, 'b', null)).toBeNull();
    expect(violatedLimit(limits, { day: { a: 1, b: 1 }, week: {}, window: {} }, 'c', null)?.scope).toBe('total');
    // 판매 시간 제한은 판매 시간 구간이 없으면 따지지 않음
    expect(violatedLimit([{ period: 'window', scope: 'total', max: 0 }], none, 'a', null)).toBeNull();
    expect(violatedLimit([{ period: 'window', scope: 'total', max: 1 }], { day: {}, week: {}, window: { a: 1 } }, 'b', 0)).not.toBeNull();
  });

  it('부가가치세: 매출의 10%를 합계에서 한 번만 맞춤', () => {
    expect(vatOf(100, 10, 1, 'half_up')).toBe(10);
    expect(vatOf(30, 10, 1, 'half_up')).toBe(3);
    expect(vatOf(30, 10, 5, 'half_up')).toBe(5); // 3 → 5
    expect(vatOf(20, 10, 5, 'half_up')).toBe(0); // 2 → 0
    expect(vatOf(20, 10, 5, 'up')).toBe(5);
    expect(vatOf(90, 10, 5, 'down')).toBe(5); // 9 → 5
    expect(vatOf(0, 10, 5, 'half_up')).toBe(0);
    expect(vatOf(100, 0, 5, 'half_up')).toBe(0);
    expect(vatOf(10, 100, 5, 'up')).toBe(10); // 매출보다 많아지지 않음
  });

  it('매출 나누기', () => {
    expect(revenueSplit(30, 'treasury', 0, 5, 'half_up')).toEqual({ treasury: 30, operator: 0 });
    expect(revenueSplit(30, 'record', 0, 5, 'half_up')).toEqual({ treasury: 0, operator: 0 });
    expect(revenueSplit(30, 'split', 50, 5, 'half_up')).toEqual({ treasury: 15, operator: 15 });
    expect(revenueSplit(30, 'split', 30, 5, 'half_up')).toEqual({ treasury: 10, operator: 20 }); // 9 → 10
    expect(revenueSplit(30, 'split', 30, 5, 'down')).toEqual({ treasury: 5, operator: 25 });
  });
});

describe('자리', () => {
  it('2-2-2 분단 20자리: 한 줄 6자리, 교탁에 가까운 줄부터 번호', () => {
    const l = generateLayout({ kind: 'columns', groups: [2, 2, 2] }, 20, 'top', 'rows');
    expect(l.seats).toHaveLength(20);
    const first = l.seats.filter((s) => s.no <= 6);
    expect(new Set(first.map((s) => s.y)).size).toBe(1);
    expect(l.seats.find((s) => s.no === 1)!.x).toBeLessThan(l.seats.find((s) => s.no === 6)!.x);
    expect(l.desk.y).toBeLessThan(Math.min(...l.seats.map((s) => s.y)));
  });

  it('지그재그 번호와 교탁 아래쪽', () => {
    const l = generateLayout({ kind: 'grid', rows: 2, cols: 3 }, 6, 'bottom', 'zigzag');
    const byNo = [...l.seats].sort((a, b) => a.no - b.no);
    // 교탁(아래)에 가까운 줄이 1~3번, 두 번째 줄은 오른쪽부터
    expect(byNo[0].y).toBeGreaterThan(byNo[3].y);
    expect(byNo[3].x).toBeGreaterThan(byNo[5].x);
    expect(l.desk.y).toBeGreaterThan(Math.max(...l.seats.map((s) => s.y)));
  });

  it('ㄷ자·모둠형은 요청한 자리 수만큼', () => {
    expect(generateLayout({ kind: 'u' }, 20, 'top', 'rows').seats).toHaveLength(20);
    expect(generateLayout({ kind: 'pods', size: 6 }, 20, 'top', 'rows').seats).toHaveLength(20);
    expect(generateLayout({ kind: 'empty' }, 20, 'top', 'rows').seats).toHaveLength(0);
    const nums = generateLayout({ kind: 'u' }, 21, 'top', 'rows').seats.map((s) => s.no).sort((a, b) => a - b);
    expect(nums).toEqual(Array.from({ length: 21 }, (_, i) => i + 1));
  });

  it('번호 다시 매기기와 격자 맞춤', () => {
    const pts = numberSeats([{ x: 5, y: 1.1 }, { x: 1, y: 1 }, { x: 3, y: 4 }], 'top', 'rows');
    expect(pts.map((p) => p.no)).toEqual([1, 2, 3]);
    expect(pts[0].x).toBe(1);
    expect(snap(1.26)).toBe(1.5);
    expect(snap(1.24)).toBe(1);
  });

  it('임대료와 매매가: 선호도 조사형 50 + 5 × 인원, 매매가 5배', () => {
    const s = { priceMode: 'survey' as const, baseRent: 50, perPref: 5, saleMultiplier: 5 };
    expect(seatRent({ manualRent: null, prefCount: 3 }, s, 5, 'half_up')).toBe(65);
    expect(seatRent({ manualRent: 80, prefCount: 3 }, { ...s, priceMode: 'manual' }, 5, 'half_up')).toBe(80);
    expect(seatRent({ manualRent: 82, prefCount: 0 }, { ...s, priceMode: 'manual' }, 5, 'down')).toBe(80);
    expect(seatSalePrice(65, 5, 5, 'half_up')).toBe(325);
    expect(occupantOf({ owner: 3, tenant: 7 })).toBe(7);
    expect(occupantOf({ owner: 3, tenant: null })).toBe(3);
    expect(occupantOf({ owner: null, tenant: null })).toBeNull();
  });
});

describe('날짜 보조', () => {
  it('기간 날짜 목록과 시각 형식', () => {
    expect(datesBetween('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    expect(nowSeoulTime(new Date('2026-12-14T03:45:00Z'))).toBe('12:45');
  });
});

import { creditGrade, creditScore } from './credit';

describe('신용등급', () => {
  const w = { base: 500, taxPaid: 10, taxLate: -30, rentPaid: 10, rentLate: -30, insPaid: 5, insMissed: -15 };
  const grades = [
    { label: '5등급', min: 0 },
    { label: '1등급', min: 800 },
    { label: '3등급', min: 500 },
  ];
  it('횟수 × 점수 + 가감점, 0~1000 사이', () => {
    expect(creditScore({ taxPaid: 4, insMissed: 1 }, w)).toBe(525);
    expect(creditScore({ taxLate: 30 }, w)).toBe(0);
    expect(creditScore({ taxPaid: 100 }, w, 50)).toBe(1000);
  });
  it('등급: 높은 기준부터', () => {
    expect(creditGrade(820, grades)).toBe('1등급');
    expect(creditGrade(500, grades)).toBe('3등급');
    expect(creditGrade(120, grades)).toBe('5등급');
  });
});
