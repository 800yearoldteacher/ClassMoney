import { describe, expect, it } from 'vitest';
import { buildPayrollSheet } from '../modules/payroll/compute';
import { LocalStore } from './localStore';
import { ClassRepo } from './repo';
import { STARTER_TEMPLATE } from './template';
import type { InterestPolicyDoc, Job, LedgerEntry, RoundDoc, RoundsMeta, Slot, UnemploymentSummary } from './types';

function memStore() {
  const m = new Map<string, string>();
  return new LocalStore({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }, 'test');
}

async function pay(repo: ClassRepo, date: string) {
  const store = repo.store;
  await repo.ensureRounds(date);
  const meta = (await store.get<RoundsMeta>(repo.path('meta', 'rounds')))!;
  const rid = meta.recentSalary[meta.recentSalary.length - 1];
  const round = (await store.get<RoundDoc>(repo.path('rounds', rid)))!;
  const sheet = buildPayrollSheet(
    (await repo.getClass())!,
    round,
    await store.list<Slot>(repo.path('slots')),
    await store.list<Job>(repo.path('jobs')),
    await repo.listOpenArrears(),
    await store.list<InterestPolicyDoc>(repo.path('interestPolicies')),
    {},
    date,
  );
  await repo.processPayroll(rid, sheet.lines, date, 'teacher');
  return { rid, round };
}

describe('실업급여', () => {
  it('직업 없는 학생만, 최대 횟수까지, 직업을 얻으면 0부터, 지급 취소 때 되돌림', async () => {
    const store = memStore();
    const classId = await ClassRepo.createClass(store, 't', STARTER_TEMPLATE, '1234', '2026-12-10');
    const repo = new ClassRepo(store, classId);
    const jobs = await store.list<Job>(repo.path('jobs'));
    await repo.updateSlot(1, { nickname: '다람쥐', jobId: jobs[0].id, status: 'active' });
    await repo.updateSlot(2, { nickname: '곰', jobId: null, status: 'active' });
    await repo.saveUnemployment({ on: true, amount: 50, maxCount: 2 });
    await expect(repo.saveUnemployment({ on: true, amount: 52, maxCount: 2 })).rejects.toThrow(/단위/);

    const a = await pay(repo, '2026-12-14');
    expect(a.round.items['2']).toMatchObject({ amount: 50, kind: 'unemployment' });
    expect(a.round.items['3']).toBeUndefined(); // 별명 없는 칸은 없음
    const ledger = await store.list<LedgerEntry>(repo.path('ledger'));
    expect(ledger.find((e) => e.to === 'slot:2')!.type).toBe('unemployment');
    await pay(repo, '2026-12-21');
    const counts = async () => (await store.get<UnemploymentSummary>(repo.path('summaries', 'unemployment')))!.counts;
    expect((await counts())['2']).toBe(2);
    const c = await pay(repo, '2026-12-28');
    expect(c.round.items['2']).toBeUndefined(); // 최대 2회

    // 직업을 얻어 월급을 받으면 횟수가 0, 지급 취소하면 다시 2
    await repo.updateSlot(2, { jobId: jobs[1].id });
    const d = await pay(repo, '2027-01-04');
    expect(d.round.items['2'].kind).toBeUndefined();
    expect((await counts())['2']).toBe(0);
    await repo.cancelPayroll(d.rid, 'teacher');
    expect((await counts())['2']).toBe(2);
    await repo.resetUnemploymentCount(2);
    expect((await counts())['2']).toBe(0);
  });
});
