import { describe, expect, it } from 'vitest';
import { buildPayrollSheet } from '../modules/payroll/compute';
import { LocalStore } from './localStore';
import { ClassRepo } from './repo';
import { STARTER_TEMPLATE } from './template';
import type {
  ArrearsDoc,
  BankAccount,
  BankSummary,
  ClassDoc,
  InterestPolicyDoc,
  Job,
  LedgerEntry,
  RoundDoc,
  RoundsMeta,
  Slot,
  TreasurySummary,
} from './types';

function memStore() {
  const m = new Map<string, string>();
  return new LocalStore({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }, 'test');
}

async function setup() {
  const store = memStore();
  // 2026-12-10(목) 시작, 월급·세금 매주 월요일
  const classId = await ClassRepo.createClass(store, 'teacher-1', STARTER_TEMPLATE, '1234', '2026-12-10');
  const repo = new ClassRepo(store, classId);
  const jobs = await store.list<Job>(repo.path('jobs'));
  const taxJob = jobs.find((j) => j.name === '국세청')!;
  const cleanJob = jobs.find((j) => j.name === '청소기')!;
  await repo.updateSlot(1, { nickname: '다람쥐', jobId: taxJob.id, status: 'active' });
  await repo.updateSlot(2, { nickname: '토끼', jobId: cleanJob.id, status: 'active' });
  await repo.updateSlot(3, { nickname: '곰', jobId: null, status: 'active' });
  return { store, repo, classId };
}

describe('학급 저장소(브라우저 저장소 어댑터)', () => {
  it('학급 만들기와 잠금번호', async () => {
    const { repo, store } = await setup();
    const cls = await repo.getClass();
    expect(cls?.name).toBe('25나라');
    expect(await repo.checkLock('1234')).toBe(true);
    expect(await repo.checkLock('0000')).toBe(false);
    expect((await store.list<Slot>(repo.path('slots'))).length).toBe(20);
  });

  it('회차는 한 번만 만들어지고, 쉬는 기간은 건너뜀', async () => {
    const { repo, store } = await setup();
    expect(await repo.ensureRounds('2026-12-13')).toBe(0);
    expect(await repo.ensureRounds('2026-12-14')).toBe(2); // 월급 1 + 세금 1
    expect(await repo.ensureRounds('2026-12-14')).toBe(0);
    const rounds = await store.list<RoundDoc>(repo.path('rounds'));
    const tax = rounds.find((r) => r.purpose === 'tax')!;
    expect(tax.items['1'].amount).toBe(50);
    expect(tax.items['2'].amount).toBe(50);
    expect(tax.items['3']).toBeUndefined(); // 직업 없음 → 월급 0 → 세금 없음

    const cls = (await repo.getClass())!;
    await repo.updateClass({ pauses: [...cls.pauses, { start: '2026-12-21', end: '2026-12-27' }] });
    await repo.ensureRounds('2026-12-28');
    const ids = (await store.list<RoundDoc>(repo.path('rounds'))).map((r) => r.dueDate);
    expect(ids).not.toContain('2026-12-21');
    expect(ids).toContain('2026-12-28');
  });

  it('세금 납부·되돌리기는 나라 금고와 장부에 반영', async () => {
    const { repo, store } = await setup();
    await repo.ensureRounds('2026-12-14');
    const meta = (await store.get<RoundsMeta>(repo.path('meta', 'rounds')))!;
    const rid = meta.currentTax.main;
    await repo.markTax(rid, 1, 'paid', 'slot:1');
    let t = (await store.get<TreasurySummary>(repo.path('treasury', 'summary')))!;
    expect(t.balance).toBe(50);
    await repo.markTax(rid, 1, 'due', 'slot:1'); // 되돌리기
    t = (await store.get<TreasurySummary>(repo.path('treasury', 'summary')))!;
    expect(t.balance).toBe(0);
    const ledger = await store.list<LedgerEntry>(repo.path('ledger'));
    expect(ledger.map((l) => l.type).sort()).toEqual(['reversal', 'tax']);
  });

  it('표시 안 한 학생은 다음 회차에 자동 체납 → 월급에서 뗌 → 지급 취소', async () => {
    const { repo, store } = await setup();
    await repo.ensureRounds('2026-12-14');
    let meta = (await store.get<RoundsMeta>(repo.path('meta', 'rounds')))!;
    const first = meta.currentTax.main;
    await repo.markTax(first, 1, 'paid', 'slot:1');
    await repo.markTax(first, 2, 'arrears', 'slot:1'); // 못 냄
    await repo.ensureRounds('2026-12-21');
    meta = (await store.get<RoundsMeta>(repo.path('meta', 'rounds')))!;
    const second = meta.currentTax.main;
    expect(second).not.toBe(first);
    // 둘째 주: 아무 표시 없이 셋째 주가 되면 자동 체납
    await repo.ensureRounds('2026-12-28');
    const arrears = await repo.listOpenArrears();
    expect(arrears.filter((a) => a.slotNo === 2).length).toBe(2);
    expect(arrears.filter((a) => a.slotNo === 1).length).toBe(1);

    // 12/28 월급: 연체료 월 5% → 아직 한 달 안 됨 → 연체료 0
    const cls = (await repo.getClass())!;
    const salaryRid = meta.recentSalary[meta.recentSalary.length - 1];
    meta = (await store.get<RoundsMeta>(repo.path('meta', 'rounds')))!;
    const latestSalary = meta.recentSalary[meta.recentSalary.length - 1];
    expect(latestSalary).toContain('2026-12-28');
    expect(salaryRid).toBeTruthy();
    const round = (await store.get<RoundDoc>(repo.path('rounds', latestSalary)))!;
    const sheet = buildPayrollSheet(
      cls,
      round,
      await store.list<Slot>(repo.path('slots')),
      await store.list<Job>(repo.path('jobs')),
      await repo.listOpenArrears(),
      await store.list<InterestPolicyDoc>(repo.path('interestPolicies')),
      {},
      '2026-12-28',
    );
    const row2 = sheet.rows.find((r) => r.slot.no === 2)!;
    expect(row2.line.principal).toBe(100);
    expect(row2.line.net).toBe(100);
    expect(row2.split.counts[100]).toBe(1);
    await repo.processPayroll(latestSalary, sheet.lines, '2026-12-28', 'teacher');
    let t = (await store.get<TreasurySummary>(repo.path('treasury', 'summary')))!;
    expect(t.balance).toBe(50 + 100 + 50); // 1번 첫 주 납부 + 2번 체납 2건 + 1번 둘째 주 체납
    expect((await repo.listOpenArrears()).length).toBe(0);
    await expect(repo.processPayroll(latestSalary, sheet.lines, '2026-12-28', 'teacher')).rejects.toThrow();

    await repo.cancelPayroll(latestSalary, 'teacher');
    t = (await store.get<TreasurySummary>(repo.path('treasury', 'summary')))!;
    expect(t.balance).toBe(50);
    expect((await repo.listOpenArrears()).length).toBe(3);
    // 정산된 체납이 아니면 국세청 판에서 되돌릴 수 있음
    await repo.markTax(first, 2, 'paid', 'slot:1');
    const a = await store.get<ArrearsDoc>(repo.path('arrears', `${first}_2`));
    expect(a?.cancelledAt).toBeTruthy();
  });

  it('지출 입력과 취소', async () => {
    const { repo, store } = await setup();
    await repo.addExpense('2026-12-15', '학급 파티', 30, 'teacher');
    let t = (await store.get<TreasurySummary>(repo.path('treasury', 'summary')))!;
    expect(t.balance).toBe(-30);
    const [entry] = await repo.listTreasuryEntries();
    await repo.reverseTreasuryEntry(entry, 'teacher');
    t = (await store.get<TreasurySummary>(repo.path('treasury', 'summary')))!;
    expect(t.expense).toBe(0);
    await expect(repo.reverseTreasuryEntry(entry, 'teacher')).rejects.toThrow();
  });

  it('적금: 개설(1회차), 납입, 미납, 만기 지급과 되돌리기', async () => {
    const { repo, store } = await setup();
    const cls = (await store.get<ClassDoc>(repo.classPath))!;
    await repo.saveProduct('sv', {
      kind: 'savings',
      name: '도토리 적금',
      icon: '🐿️',
      termPeriods: 3,
      periodUnit: 'week',
      ratePercent: 10,
      compounding: 'simple',
      minAmount: null,
      maxAmount: null,
      installmentMin: 10,
      installmentMax: 50,
      installmentDayMode: 'sameWeekday',
      installmentWeekday: null,
      active: true,
      order: 0,
    });
    const product = (await store.get<import('./types').BankProduct>(repo.path('bankProducts', 'sv')))!;
    await expect(repo.openAccount(1, product, 100, 'slot:1', '2026-12-10')).rejects.toThrow();
    const id = await repo.openAccount(1, product, 50, 'slot:1', '2026-12-10');
    await expect(repo.recordInstallment(id, 2, 50, 'slot:1', '2026-12-16')).rejects.toThrow(); // 아직 아님
    // 2회차(12/17)는 건너뛰어 미납, 3회차(12/24) 납입
    await repo.recordInstallment(id, 3, 50, 'slot:1', '2026-12-24');
    let acc = (await store.get<BankAccount>(repo.path('bankAccounts', id)))!;
    expect(acc.maturityDate).toBe('2026-12-31');
    const pv = ClassRepo.payoutPreview(acc, cls, '2026-12-31');
    // 50×10%×3 + 50×10%×1 = 20
    expect(pv).toEqual({ early: false, principal: 100, interest: 20, total: 120 });
    expect(ClassRepo.payoutPreview(acc, cls, '2026-12-30').interest).toBe(0);
    await repo.payout(id, 'slot:1', '2026-12-31');
    let bank = (await store.get<BankSummary>(repo.path('summaries', 'bank')))!;
    expect(bank.issuedInterest).toBe(20);
    await repo.undoPayout(id, 'slot:1');
    bank = (await store.get<BankSummary>(repo.path('summaries', 'bank')))!;
    expect(bank.issuedInterest).toBe(0);
    acc = (await store.get<BankAccount>(repo.path('bankAccounts', id)))!;
    expect(acc.status).toBe('open');
  });
  it('은행 공통 주기(격주): 적금 회차·만기와 예금 만기가 함께 바뀜', async () => {
    const { repo, store } = await setup();
    const base = {
      icon: '🐿️',
      termPeriods: 3,
      periodUnit: 'week' as const,
      ratePercent: 10,
      compounding: 'simple' as const,
      installmentDayMode: 'sameWeekday' as const,
      installmentWeekday: null,
      active: true,
      order: 0,
    };
    await repo.saveProduct('sv', { ...base, kind: 'savings', name: '적금', minAmount: null, maxAmount: null, installmentMin: 10, installmentMax: 50 });
    await repo.saveProduct('dp', { ...base, kind: 'deposit', name: '예금', minAmount: 10, maxAmount: null, installmentMin: null, installmentMax: null });
    await repo.saveBankConfig({ kind: 'biweekly', dayMode: 'joinDay', weekday: 1, dayOfMonth: 1, everyN: 1, weekdaysOnly: true });
    await expect(repo.saveBankConfig({ kind: 'everyNDays', dayMode: 'joinDay', weekday: 1, dayOfMonth: 1, everyN: 0, weekdaysOnly: true })).rejects.toThrow();
    const sv = (await store.get<import('./types').BankProduct>(repo.path('bankProducts', 'sv')))!;
    const dp = (await store.get<import('./types').BankProduct>(repo.path('bankProducts', 'dp')))!;
    const sid = await repo.openAccount(1, sv, 50, 'teacher', '2026-12-10');
    const did = await repo.openAccount(2, dp, 100, 'teacher', '2026-12-10');
    const sacc = (await store.get<BankAccount>(repo.path('bankAccounts', sid)))!;
    const dacc = (await store.get<BankAccount>(repo.path('bankAccounts', did)))!;
    expect(sacc.installments.map((i) => i.dueDate)).toEqual(['2026-12-10', '2026-12-24', '2027-01-07']);
    expect(sacc.maturityDate).toBe('2027-01-21');
    expect(sacc.product.cycle?.kind).toBe('biweekly');
    // 2회차는 다음 회차 날(1/7) 전까지 넣을 수 있음
    await repo.recordInstallment(sid, 2, 50, 'teacher', '2027-01-06');
    expect(dacc.maturityDate).toBe('2027-01-21');
    const cls = (await store.get<ClassDoc>(repo.classPath))!;
    // 예금: 100 × 10% × 3주기 = 30 (주기마다 이율)
    expect(ClassRepo.payoutPreview(dacc, cls, '2027-01-21').interest).toBe(30);
  });
});
