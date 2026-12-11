import { describe, expect, it } from 'vitest';
import { buildPayrollSheet } from '../modules/payroll/compute';
import { LocalStore } from './localStore';
import { RENT_SCHEDULE_ID, RentRepo, SeatRepo } from './moduleRepos';
import { ClassRepo } from './repo';
import { classCodePath, moduleRolesFor, StudentRepo, studentLoginName, studentPassword } from './studentRepo';
import { STARTER_TEMPLATE } from './template';
import type { AccountIndex, BankAccount, BankProduct, ClassCodeDoc, ClassDoc, InterestPolicyDoc, Job, MemberDoc, ModuleDoc, RoundDoc, RoundsMeta, Slot, TreasurySummary, Wallet } from './types';

function memStore() {
  const m = new Map<string, string>();
  return new LocalStore({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }, 'test');
}

async function setup(digital = true) {
  const store = memStore();
  const classId = await ClassRepo.createClass(store, 'teacher-1', STARTER_TEMPLATE, '1234', '2026-12-10');
  const repo = new ClassRepo(store, classId);
  await repo.updateClass({ mode: digital ? 'digital' : 'physical' });
  repo.setMode(digital ? 'digital' : 'physical');
  const jobs = await store.list<Job>(repo.path('jobs'));
  const taxJob = jobs.find((j) => j.name === '국세청')!;
  const cleanJob = jobs.find((j) => j.name === '청소기')!;
  await repo.updateSlot(1, { nickname: '다람쥐', jobId: taxJob.id });
  await repo.updateSlot(2, { nickname: '토끼', jobId: cleanJob.id });
  const s = new StudentRepo(repo);
  return { store, repo, s, classId };
}

const bal = async (store: LocalStore, repo: ClassRepo, no: number) => (await store.get<Wallet>(repo.walletPath(no)))?.balance ?? 0;

describe('디지털 모드: 통장', () => {
  it('장부 기록에 학생이 들어가면 통장 잔액이 함께 바뀌고, 실물 모드에서는 바뀌지 않습니다', async () => {
    const { store, repo, s } = await setup();
    await s.adjust(3, 100, '시작 자금', 'teacher');
    await s.adjust(3, -30, '벌금', 'teacher');
    expect(await bal(store, repo, 3)).toBe(70);
    const recent = await s.recentLedger(3);
    expect(recent.map((e) => e.amount)).toEqual([30, 100]); // 최근 것부터

    const phys = await setup(false);
    await phys.repo.ensureRounds('2026-12-14');
    const meta = (await phys.store.get<RoundsMeta>(phys.repo.path('meta', 'rounds')))!;
    await phys.repo.markTax(meta.currentTax.main, 1, 'paid', 'slot:1');
    expect(await phys.store.get(phys.repo.walletPath(1))).toBeNull();
    await expect(phys.s.adjust(1, 10, '', 'teacher')).rejects.toThrow();
  });

  it('월급 입금 + 원천징수 + 밀린 세금, 지급 취소하면 모두 되돌아갑니다', async () => {
    const { store, repo } = await setup();
    await repo.ensureRounds('2026-12-14');
    let meta = (await store.get<RoundsMeta>(repo.path('meta', 'rounds')))!;
    const firstTax = meta.currentTax.main;
    await repo.markTax(firstTax, 2, 'arrears', 'teacher'); // 2번 첫 주 못 냄(통장 변화 없음)
    await repo.ensureRounds('2026-12-21');
    meta = (await store.get<RoundsMeta>(repo.path('meta', 'rounds')))!;
    const rid = meta.recentSalary[meta.recentSalary.length - 1];
    const round = (await store.get<RoundDoc>(repo.path('rounds', rid)))!;
    const cls = (await repo.getClass())!;
    const sheet = buildPayrollSheet(
      cls,
      round,
      await store.list<Slot>(repo.path('slots')),
      await store.list<Job>(repo.path('jobs')),
      await repo.listOpenArrears(),
      await store.list<InterestPolicyDoc>(repo.path('interestPolicies')),
      {},
      round.dueDate,
    );
    await repo.processPayroll(rid, sheet.lines, round.dueDate, 'teacher');
    // 첫 주 세금은 둘 다 못 냄(1번은 자동 체납) → 각각 월급 200 − 밀린 50 − 이번 주 50(원천징수) = 100
    expect(await bal(store, repo, 1)).toBe(100);
    expect(await bal(store, repo, 2)).toBe(100);
    const taxRound = (await store.get<RoundDoc>(repo.path('rounds', meta.currentTax.main)))!;
    expect(taxRound.items['1'].status).toBe('paid');
    expect((await store.get<TreasurySummary>(repo.path('treasury', 'summary')))!.income).toBe(200);

    await repo.cancelPayroll(rid, 'teacher');
    expect(await bal(store, repo, 1)).toBe(0);
    expect(await bal(store, repo, 2)).toBe(0);
    const again = (await store.get<RoundDoc>(repo.path('rounds', meta.currentTax.main)))!;
    expect(again.items['1'].status).toBe('due');
    expect((await store.get<TreasurySummary>(repo.path('treasury', 'summary')))!.income).toBe(0);
  });

  it('적금: 잔액 확인, 자동이체(잔액 모자라면 넘어감, 한 번만)', async () => {
    const { store, repo, s } = await setup();
    await repo.saveProduct('sv', {
      kind: 'savings', name: '적금', icon: '🐿️', termPeriods: 3, periodUnit: 'week', ratePercent: 10, compounding: 'simple',
      minAmount: null, maxAmount: null, installmentMin: 20, installmentMax: 20, installmentDayMode: 'sameWeekday', installmentWeekday: null, active: true, order: 0,
    });
    const product = (await store.get<BankProduct>(repo.path('bankProducts', 'sv')))!;
    await expect(repo.openAccount(3, product, 20, 'teacher', '2026-12-10')).rejects.toThrow(/잔액/);
    await s.adjust(3, 30, '', 'teacher');
    const id = await repo.openAccount(3, product, 20, 'teacher', '2026-12-10');
    expect(await bal(store, repo, 3)).toBe(10);
    await s.setAutopay(id, true, 20);
    // 2회차(12/17): 잔액 10 → 못 넣음
    expect(await s.runAutopay('2026-12-17', 3)).toEqual({ paid: 0, short: 1 });
    await s.adjust(3, 50, '', 'teacher');
    expect(await s.runAutopay('2026-12-18')).toEqual({ paid: 1, short: 0 });
    expect(await s.runAutopay('2026-12-18')).toEqual({ paid: 0, short: 0 }); // 한 번만
    expect(await bal(store, repo, 3)).toBe(40);
    const acc = (await store.get<BankAccount>(repo.path('bankAccounts', id)))!;
    expect(acc.installments[1]).toMatchObject({ paid: true, amount: 20, by: 'auto' });
    // 만기 지급은 통장으로
    await repo.payout(id, 'teacher', '2026-12-31');
    expect(await bal(store, repo, 3)).toBe(40 + 40 + 10); // 남은 잔액 40 + 원금 40 + 이자(20×10%×3 + 20×10%×2 = 10)
  });

  it('학생끼리 임대료 보내기: 내가 빌린 학생 자리만, 회차마다 한 번', async () => {
    const { store, repo, s } = await setup();
    const seats = new SeatRepo(repo);
    await seats.saveLayout({
      width: 20, height: 14, teacherDesk: 'top', landmarks: {},
      seats: { a: { x: 1, y: 5, no: 1, owner: 4, tenant: 5, manualRent: null, prefCount: 0 }, b: { x: 3, y: 5, no: 2, owner: null, tenant: 6, manualRent: null, prefCount: 0 } },
    });
    await new RentRepo(repo).ensureSchedule('2026-12-10');
    await expect(s.sendRent('a', 5, 'slot:5')).rejects.toThrow(/회차/);
    await repo.ensureRounds('2026-12-14');
    await expect(s.sendRent('a', 5, 'slot:5')).rejects.toThrow(/잔액/);
    await s.adjust(5, 100, '', 'teacher');
    await expect(s.sendRent('a', 6, 'slot:6')).rejects.toThrow(/빌린/);
    await expect(s.sendRent('b', 6, 'slot:6')).rejects.toThrow(/나라/);
    const t = await s.sendRent('a', 5, 'slot:5');
    expect(t.amount).toBe(50);
    expect(await bal(store, repo, 5)).toBe(50);
    expect(await bal(store, repo, 4)).toBe(50);
    await expect(s.sendRent('a', 5, 'slot:5')).rejects.toThrow(/이미/);
    const meta = (await store.get<RoundsMeta>(repo.path('meta', 'rounds')))!;
    expect((await s.listTransfers(meta.currentRent![RENT_SCHEDULE_ID])).length).toBe(1);
  });
});

describe('학생 가입·승인·PIN 초기화', () => {
  it('학급 코드 문서, 승인, 연결 끊기(세대 올림)', async () => {
    const { store, repo, s } = await setup();
    const cls = (await store.get<ClassDoc>(repo.classPath))!;
    let code = (await store.get<ClassCodeDoc>(classCodePath(cls.classCode)))!;
    expect(code.classId).toBe(repo.classId);
    await s.syncClassCode(cls, await store.list<Slot>(repo.path('slots')));
    code = (await store.get<ClassCodeDoc>(classCodePath(cls.classCode)))!;
    expect(code.states['1']).toBe('none');

    await StudentRepo.requestJoin(repo, 'u1', { slotNo: 1, nickname: '도토리왕', gen: 0, at: 'x' });
    const modules = await store.list<ModuleDoc>(repo.path('modules'));
    await s.approve('u1', { slotNo: 1, nickname: '도토리왕', gen: 0, at: 'x' }, cls, modules);
    expect((await store.get<Slot>(repo.path('slots', 1)))).toMatchObject({ uid: 'u1', status: 'active', nickname: '도토리왕' });
    expect((await store.get<AccountIndex>('accounts/u1'))).toMatchObject({ role: 'student', slotNo: 1, classId: repo.classId });
    expect(await store.get(repo.path('joins', 'u1'))).toBeNull();
    code = (await store.get<ClassCodeDoc>(classCodePath(cls.classCode)))!;
    expect(code.states['1']).toBe('active');

    await s.disconnect(1, cls);
    expect(await store.get('accounts/u1')).toBeNull();
    expect(await store.get(repo.path('members', 'u1'))).toBeNull();
    code = (await store.get<ClassCodeDoc>(classCodePath(cls.classCode)))!;
    expect(code).toMatchObject({ gens: { '1': 1 }, states: { '1': 'none' } });
    expect((await store.get<Slot>(repo.path('slots', 1)))!.nickname).toBe('도토리왕');
  });

  it('담당 직업 모듈 권한 계산과 맞추기', async () => {
    const { store, repo, s } = await setup();
    const slot1 = (await store.get<Slot>(repo.path('slots', 1)))!;
    const modules = await store.list<ModuleDoc>(repo.path('modules'));
    expect(moduleRolesFor(slot1.jobId, modules)).toEqual([]); // 기본은 학급용만
    await repo.saveModule('tax', { placement: 'both' });
    const mods2 = await store.list<ModuleDoc>(repo.path('modules'));
    expect(moduleRolesFor(slot1.jobId, mods2)).toEqual(['tax']);
    await store.set(repo.path('members', 'u1'), { role: 'student', slotNo: 1, moduleRoles: [], label: '', createdAt: '' } as MemberDoc);
    const members = await store.list<MemberDoc>(repo.path('members'));
    expect(await s.syncModuleRoles(members, await store.list<Slot>(repo.path('slots')), mods2)).toBe(1);
    expect((await store.get<MemberDoc>(repo.path('members', 'u1')))!.moduleRoles).toEqual(['tax']);
  });

  it('로그인 이름과 비밀번호', () => {
    expect(studentLoginName('AB2CD3', 7, 0)).toBe('s-ab2cd3-7-0');
    expect(studentPassword('ab2cd3', '0420')).toBe('0420#AB2CD3');
    expect(studentPassword('ab2cd3', '0420').length).toBeGreaterThanOrEqual(6);
  });
});
