import { describe, expect, it } from 'vitest';
import { claimsLeft, InsuranceRepo, policyState } from './insuranceRepo';
import { LocalStore } from './localStore';
import { ClassRepo } from './repo';
import { STARTER_TEMPLATE } from './template';
import type { InsurancePolicy, InsuranceProduct, InsuranceSummary, LedgerEntry, Wallet } from './types';

function memStore() {
  const m = new Map<string, string>();
  return new LocalStore({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }, 'test');
}

const PRODUCT: InsuranceProduct = { name: '준비물 보험', icon: '✏️', premium: 30, payout: 50, termWeeks: 2, maxClaims: 1, covers: '준비물을 잃어버렸을 때', active: true, order: 0 };

async function setup(digital = false) {
  const store = memStore();
  const classId = await ClassRepo.createClass(store, 't', STARTER_TEMPLATE, '1234', '2026-12-10');
  const repo = new ClassRepo(store, classId);
  if (digital) {
    await repo.updateClass({ mode: 'digital' });
    repo.setMode('digital');
  }
  const ins = new InsuranceRepo(repo);
  const pid = await ins.saveProduct(null, PRODUCT);
  const product = (await store.get<InsuranceProduct>(repo.path('insuranceProducts', pid)))!;
  return { store, repo, ins, product };
}

describe('보험', () => {
  it('가입 → 청구(대기) → 승인 지급 → 되돌리기, 횟수·기간 제한, 가입 취소', async () => {
    const { store, repo, ins, product } = await setup();
    await expect(ins.saveProduct(null, { ...PRODUCT, premium: 33 })).rejects.toThrow(/단위/);
    const id = await ins.enroll(4, product, 'slot:8', '2026-12-14');
    let p = (await store.get<InsurancePolicy>(ins.policyPath(id)))!;
    expect(p.endDate).toBe('2026-12-27'); // 2주
    await expect(ins.enroll(4, product, 'slot:8', '2026-12-15')).rejects.toThrow(/이미/);
    const sum = async () => (await store.get<InsuranceSummary>(ins.summaryPath))!;
    expect(await sum()).toMatchObject({ premiums: 30, payouts: 0 });

    const cid = await ins.claim(id, '연필을 잃어버렸어요', 'slot:8', '2026-12-16');
    p = (await store.get<InsurancePolicy>(ins.policyPath(id)))!;
    expect(p.hasPending).toBe(true);
    expect(claimsLeft(p)).toBe(0);
    await expect(ins.claim(id, '또', 'slot:8', '2026-12-16')).rejects.toThrow(/1번까지/);
    await expect(ins.cancelPolicy(id, 'teacher')).rejects.toThrow(/청구/);
    await ins.decide(id, cid, true, 'teacher');
    expect(await sum()).toMatchObject({ premiums: 30, payouts: 50 });
    p = (await store.get<InsurancePolicy>(ins.policyPath(id)))!;
    expect(p.hasPending).toBe(false);
    const ledger = await store.list<LedgerEntry>(repo.path('ledger'));
    expect(ledger.find((e) => e.type === 'insurance_payout')).toMatchObject({ from: 'insurance', to: 'slot:4', amount: 50 });

    await ins.undoDecision(id, cid, 'teacher');
    expect((await sum()).payouts).toBe(0);
    await ins.decide(id, cid, false, 'teacher');
    p = (await store.get<InsurancePolicy>(ins.policyPath(id)))!;
    expect(claimsLeft(p)).toBe(1); // 거절은 횟수에 안 셈
    expect(policyState(p, '2026-12-28')).toBe('expired');
    await expect(ins.claim(id, '늦은 청구', 'slot:8', '2026-12-28')).rejects.toThrow(/기간/);
    await ins.cancelPolicy(id, 'teacher');
    expect((await sum()).premiums).toBe(0);
  });

  it('디지털 모드: 보험료는 통장에서, 잔액이 모자라면 가입 못 함', async () => {
    const { store, repo, ins, product } = await setup(true);
    await expect(ins.enroll(2, product, 'teacher')).rejects.toThrow(/잔액/);
    const { StudentRepo } = await import('./studentRepo');
    await new StudentRepo(repo).adjust(2, 100, '시작', 'teacher');
    const id = await ins.enroll(2, product, 'teacher');
    const cid = await ins.claim(id, '우유를 쏟았어요', 'teacher');
    await ins.decide(id, cid, true, 'teacher');
    expect((await store.get<Wallet>(repo.walletPath(2)))!.balance).toBe(100 - 30 + 50);
  });
});
