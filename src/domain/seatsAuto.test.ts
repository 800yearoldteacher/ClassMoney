import { describe, expect, it } from 'vitest';
import { distanceToLandmark, prefReach, seatRent, seatScore } from './seats';

const tv = { x: 8, y: 0, w: 4, h: 1, pref: 2 };
const backDoor = { x: 19, y: 12, w: 1, h: 2, pref: -2 };

describe('자리 자동 가격(기준물 거리)', () => {
  it('책상 가운데에서 기준물 네모까지 가장 가까운 거리', () => {
    // 책상(2×1.5) 가운데 = (10, 2.75), TV 아래 변 y=1 → 1.75
    expect(distanceToLandmark({ x: 9, y: 2 }, tv)).toBeCloseTo(1.75);
    expect(distanceToLandmark({ x: 9, y: -0.75 }, tv)).toBe(0);
  });

  it('가까울수록 선호 강도를 그대로, 멀수록 0에 가깝게', () => {
    const reach = prefReach(20, 14);
    expect(reach).toBeGreaterThan(6);
    const near = seatScore({ x: 9, y: -0.75 }, [tv], 20, 14);
    const far = seatScore({ x: 0, y: 12 }, [tv], 20, 14);
    expect(near).toBe(2);
    expect(far).toBeLessThan(near);
    expect(far).toBeGreaterThanOrEqual(0);
  });

  it('비선호 기준물 근처는 점수가 내려갑니다', () => {
    expect(seatScore({ x: 17, y: 12 }, [backDoor], 20, 14)).toBeLessThan(0);
    expect(seatScore({ x: 17, y: 12 }, [{ ...backDoor, pref: 0 }], 20, 14)).toBe(0);
  });

  it('임대료 = 기본 + 점수 × 1점당 금액, 최소 단위로 맞추고 0 아래로 내려가지 않습니다', () => {
    const s = { priceMode: 'auto' as const, baseRent: 50, perPref: 5, perPoint: 10, saleMultiplier: 5, landmarks: [tv], width: 20, height: 14 };
    expect(seatRent({ manualRent: null, prefCount: 0, x: 9, y: -0.75 }, s, 5, 'half_up')).toBe(70);
    const r = seatRent({ manualRent: null, prefCount: 0, x: 0, y: 12 }, s, 5, 'half_up');
    expect(r % 5).toBe(0);
    expect(r).toBeGreaterThanOrEqual(50);
    expect(seatRent({ manualRent: null, prefCount: 0, x: 9, y: -0.75 }, { ...s, landmarks: [{ ...tv, pref: -3 }], perPoint: 100 }, 5, 'half_up')).toBe(0);
  });

  it('기준물이 없으면 기본 임대료', () => {
    const s = { priceMode: 'auto' as const, baseRent: 50, perPref: 5, perPoint: 10, saleMultiplier: 5, landmarks: {}, width: 20, height: 14 };
    expect(seatRent({ manualRent: null, prefCount: 3, x: 3, y: 3 }, s, 5, 'half_up')).toBe(50);
  });
});
