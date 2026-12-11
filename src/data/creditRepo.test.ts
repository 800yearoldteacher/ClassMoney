import { describe, expect, it } from 'vitest';
import { CreditRepo, DEFAULT_CREDIT } from './creditRepo';
import { LocalStore } from './localStore';
import { ClassRepo } from './repo';
import { STARTER_TEMPLATE } from './template';
import type { CreditSummary, Job, RoundsMeta } from './types';

function memStore() {
  const m = new Map<string, string>();
  return new LocalStore({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }, 'test');
}

describe('신용등급 계산', () => {
  it('세금 제때·밀림을 세고 가감점을 더해 등급을 매김', async () => {
    const store = memStore();
    const classId = await ClassRepo.createClass(store, 't', STARTER_TEMPLATE, '1234', '2026-12-10');
    const repo = new ClassRepo(store, classId);
    const jobs = await store.list<Job>(repo.path('jobs'));
    await repo.updateSlot(1, { nickname: '다람쥐', jobId: jobs[0].id, status: 'active' });
    await repo.updateSlot(2, { nickname: '토끼', jobId: jobs[1].id, status: 'active' });
    await repo.ensureRounds('2026-12-14');
    let meta = (await store.get<RoundsMeta>(repo.path('meta', 'rounds')))!;
    await repo.markTax(meta.currentTax.main, 1, 'paid', 'teacher');
    await repo.ensureRounds('2026-12-21'); // 2번은 표시 없이 지나가 자동 체납
    meta = (await store.get<RoundsMeta>(repo.path('meta', 'rounds')))!;
    await repo.markTax(meta.currentTax.main, 1, 'paid', 'teacher');
    const cr = new CreditRepo(repo);
    await cr.setAdjust(2, 40);
    const sum: CreditSummary = await cr.compute('2026-12-22');
    expect(sum.scores['1']).toMatchObject({ score: 520, grade: '3등급', counts: { taxPaid: 2 } });
    expect(sum.scores['2']).toMatchObject({ score: 510, counts: { taxLate: 1 } }); // 500 − 30 + 40
    expect(sum.scores['3']).toBeUndefined(); // 별명 없는 칸
    await expect(cr.saveConfig({ ...DEFAULT_CREDIT, grades: [{ label: 'A', min: 100 }] })).rejects.toThrow();
    await cr.saveConfig({ ...DEFAULT_CREDIT, base: 790 });
    expect((await cr.compute('2026-12-22')).scores['1'].grade).toBe('1등급');
    // 기간 밖 기록은 세지 않음
    expect((await cr.compute('2027-03-01')).scores['1'].counts).toEqual({});
  });
});
