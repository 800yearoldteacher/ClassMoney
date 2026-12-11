import { describe, expect, it } from 'vitest';
import { countUsage, deviceUsage, overLimit, returnPending, takePending } from './usage';

describe('사용량', () => {
  it('알림 기준', () => {
    const lim = { on: true, reads: 100, writes: 10 };
    expect(overLimit(null, lim)).toBe(null);
    expect(overLimit({ reads: 50, writes: 5 }, lim)).toBe(null);
    expect(overLimit({ reads: 100, writes: 5 }, lim)).toBe('reads');
    expect(overLimit({ reads: 200, writes: 10 }, lim)).toBe('writes');
    expect(overLimit({ reads: 200, writes: 10 }, { ...lim, on: false })).toBe(null);
    expect(overLimit({ reads: 200, writes: 10 }, { on: true, reads: 0, writes: 0 })).toBe(null);
  });
  it('세기·꺼내기·되돌리기', () => {
    const before = deviceUsage();
    countUsage(5, 1);
    expect(takePending(20)).toBe(null);
    countUsage(20, 3);
    const p = takePending(20)!;
    expect(p.reads).toBeGreaterThanOrEqual(25);
    expect(takePending(1)).toBe(null);
    returnPending(p);
    expect(takePending(1)).toEqual(p);
    expect(deviceUsage().reads - before.reads).toBe(25);
  });
});
