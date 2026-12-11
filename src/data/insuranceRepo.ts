// 보험 저장소: 상품, 가입(보험료 한 번), 보험금 청구 → 선생님 승인 → 지급
// 보험료는 학생 → 보험사(insurance), 보험금은 보험사 → 학생. 보험사 돈은 summaries/insurance에 모읍니다.
import { addDays, todaySeoul, type ISODate } from '../domain/dates';
import { AppError, type ClassRepo } from './repo';
import type { WithId } from './store';
import type { Actor, InsuranceClaim, InsurancePolicy, InsuranceProduct, InsuranceSummary } from './types';

const nowISO = () => new Date().toISOString();

/** 보험 기간 안에서 아직 청구할 수 있는 횟수(대기·승인 청구를 셈) */
export function claimsLeft(p: Pick<InsurancePolicy, 'claims' | 'product'>): number {
  const used = p.claims.filter((c) => c.status !== 'rejected').length;
  return Math.max(0, p.product.maxClaims - used);
}

export function policyState(p: Pick<InsurancePolicy, 'status' | 'startDate' | 'endDate'>, today: ISODate): 'active' | 'expired' | 'cancelled' {
  if (p.status === 'cancelled') return 'cancelled';
  return today > p.endDate ? 'expired' : 'active';
}

export class InsuranceRepo {
  constructor(private readonly repo: ClassRepo) {}

  get summaryPath() {
    return this.repo.path('summaries', 'insurance');
  }
  policyPath(id: string) {
    return this.repo.path('insurancePolicies', id);
  }

  async saveProduct(id: string | null, p: InsuranceProduct): Promise<string> {
    const cls = await this.repo.getClass();
    if (!cls) throw new AppError('학급 정보가 없습니다.');
    if (!p.name.trim()) throw new AppError('보험 이름을 적어 주세요.');
    for (const [v, label] of [
      [p.premium, '보험료'],
      [p.payout, '보험금'],
    ] as const) {
      if (!Number.isInteger(v) || v <= 0 || v % cls.minUnit !== 0) throw new AppError(`${label}는 ${cls.minUnit}${cls.currency} 단위로 적어 주세요.`);
    }
    if (!Number.isInteger(p.termWeeks) || p.termWeeks < 1) throw new AppError('보장 기간은 1주 이상이어야 합니다.');
    if (!Number.isInteger(p.maxClaims) || p.maxClaims < 1) throw new AppError('청구 횟수는 1번 이상이어야 합니다.');
    const pid = id ?? this.repo.store.newId();
    const { id: _drop, ...fields } = p as InsuranceProduct & { id?: string };
    void _drop;
    await this.repo.store.set(this.repo.path('insuranceProducts', pid), { ...fields, name: p.name.trim(), covers: p.covers.trim() });
    return pid;
  }

  /** 가입: 보험료를 한 번 받고 보장 기간을 시작합니다. 같은 상품을 보장 기간 안에 또 가입할 수 없습니다. */
  async enroll(slotNo: number, product: WithId<InsuranceProduct>, by: Actor, today: ISODate = todaySeoul()): Promise<string> {
    const cls = await this.repo.getClass();
    if (!cls) throw new AppError('학급 정보가 없습니다.');
    if (!product.active) throw new AppError('지금 팔지 않는 보험입니다.');
    const mine = await this.repo.store.list<InsurancePolicy>(this.repo.path('insurancePolicies'), {
      where: [
        { field: 'slotNo', op: '==', value: slotNo },
        { field: 'status', op: '==', value: 'active' },
      ],
    });
    if (mine.some((p) => p.productId === product.id && p.endDate >= today)) throw new AppError('이미 이 보험에 가입되어 있습니다.');
    const id = this.repo.store.newId();
    await this.repo.store.transaction(async (tx) => {
      const sum = (await tx.get<InsuranceSummary>(this.summaryPath)) ?? { premiums: 0, payouts: 0, updatedAt: '' };
      await this.repo.assertBalance(tx, slotNo, product.premium, cls.currency);
      const ledgerId = this.repo.ledgerWrite(tx, {
        type: 'insurance_premium',
        amount: product.premium,
        from: `slot:${slotNo}`,
        to: 'insurance',
        bucket: 'insurance',
        refType: 'insurancePolicy',
        refId: id,
        memo: `${product.name} 보험료`,
        createdBy: by,
      });
      const policy: InsurancePolicy = {
        slotNo,
        productId: product.id,
        product: {
          name: product.name,
          icon: product.icon,
          premium: product.premium,
          payout: product.payout,
          termWeeks: product.termWeeks,
          maxClaims: product.maxClaims,
          covers: product.covers,
        },
        startDate: today,
        endDate: addDays(today, product.termWeeks * 7 - 1),
        premiumLedgerId: ledgerId,
        openedBy: by,
        openedAt: nowISO(),
        status: 'active',
        claims: [],
        hasPending: false,
      };
      tx.set(this.policyPath(id), policy);
      tx.set(this.summaryPath, { premiums: sum.premiums + product.premium, payouts: sum.payouts, updatedAt: nowISO() } as InsuranceSummary);
    });
    return id;
  }

  /** 가입 취소(청구가 없을 때만): 보험료를 돌려줍니다. */
  async cancelPolicy(id: string, by: Actor) {
    await this.repo.store.transaction(async (tx) => {
      const p = await tx.get<InsurancePolicy>(this.policyPath(id));
      if (!p || p.status !== 'active') throw new AppError('가입 중인 보험이 아닙니다.');
      if (p.claims.some((c) => c.status !== 'rejected')) throw new AppError('청구한 기록이 있어 가입을 취소할 수 없습니다.');
      const sum = (await tx.get<InsuranceSummary>(this.summaryPath)) ?? { premiums: 0, payouts: 0, updatedAt: '' };
      this.repo.reversalWrite(tx, { id: p.premiumLedgerId, amount: p.product.premium, from: `slot:${p.slotNo}`, to: 'insurance', bucket: 'insurance' }, by, `${p.product.name} 가입 취소`);
      tx.update(this.policyPath(id), { status: 'cancelled' });
      tx.set(this.summaryPath, { premiums: sum.premiums - p.product.premium, payouts: sum.payouts, updatedAt: nowISO() } as InsuranceSummary);
    });
  }

  /** 보험금 청구: 담당 학생이 적으면 '승인 대기', 선생님이 적으면 바로 승인할 수 있습니다. */
  async claim(policyId: string, reason: string, by: Actor, today: ISODate = todaySeoul()): Promise<string> {
    const text = reason.trim();
    if (!text) throw new AppError('무슨 일이 있었는지 적어 주세요.');
    const cid = this.repo.store.newId();
    await this.repo.store.transaction(async (tx) => {
      const p = await tx.get<InsurancePolicy>(this.policyPath(policyId));
      if (!p) throw new AppError('보험을 찾을 수 없습니다.');
      const st = policyState(p, today);
      if (st !== 'active') throw new AppError(st === 'expired' ? '보장 기간이 끝난 보험입니다.' : '취소된 보험입니다.');
      if (claimsLeft(p) <= 0) throw new AppError(`이 보험은 ${p.product.maxClaims}번까지만 청구할 수 있습니다.`);
      const c: InsuranceClaim = { id: cid, reason: text.slice(0, 60), by, at: nowISO(), status: 'pending', amount: p.product.payout, decidedAt: null, ledgerId: null };
      tx.update(this.policyPath(policyId), { claims: [...p.claims, c], hasPending: true });
    });
    return cid;
  }

  /** 선생님 승인·거절. 승인하면 보험금이 장부(보험사 → 학생)에 남습니다. */
  async decide(policyId: string, claimId: string, approve: boolean, by: Actor) {
    await this.repo.store.transaction(async (tx) => {
      const p = await tx.get<InsurancePolicy>(this.policyPath(policyId));
      const c = p?.claims.find((x) => x.id === claimId);
      if (!p || !c) throw new AppError('청구를 찾을 수 없습니다.');
      if (c.status !== 'pending') throw new AppError('이미 처리한 청구입니다.');
      const sum = (await tx.get<InsuranceSummary>(this.summaryPath)) ?? { premiums: 0, payouts: 0, updatedAt: '' };
      let ledgerId: string | null = null;
      if (approve) {
        ledgerId = this.repo.ledgerWrite(tx, {
          type: 'insurance_payout',
          amount: c.amount,
          from: 'insurance',
          to: `slot:${p.slotNo}`,
          bucket: 'insurance',
          refType: 'insurancePolicy',
          refId: policyId,
          memo: `${p.product.name} 보험금: ${c.reason}`,
          createdBy: by,
        });
        tx.set(this.summaryPath, { premiums: sum.premiums, payouts: sum.payouts + c.amount, updatedAt: nowISO() } as InsuranceSummary);
      }
      const claims = p.claims.map((x) => (x.id === claimId ? { ...x, status: approve ? 'approved' : 'rejected', decidedAt: nowISO(), ledgerId } : x)) as InsuranceClaim[];
      tx.update(this.policyPath(policyId), { claims, hasPending: claims.some((x) => x.status === 'pending') });
    });
  }

  /** 승인·거절 되돌리기(다시 '승인 대기'로). 승인했던 것이면 장부에 취소 기록 */
  async undoDecision(policyId: string, claimId: string, by: Actor) {
    await this.repo.store.transaction(async (tx) => {
      const p = await tx.get<InsurancePolicy>(this.policyPath(policyId));
      const c = p?.claims.find((x) => x.id === claimId);
      if (!p || !c || c.status === 'pending') throw new AppError('되돌릴 결정이 없습니다.');
      const sum = (await tx.get<InsuranceSummary>(this.summaryPath)) ?? { premiums: 0, payouts: 0, updatedAt: '' };
      if (c.status === 'approved' && c.ledgerId) {
        this.repo.reversalWrite(tx, { id: c.ledgerId, amount: c.amount, from: 'insurance', to: `slot:${p.slotNo}`, bucket: 'insurance' }, by, `${p.product.name} 보험금 취소`);
        tx.set(this.summaryPath, { premiums: sum.premiums, payouts: sum.payouts - c.amount, updatedAt: nowISO() } as InsuranceSummary);
      }
      const claims = p.claims.map((x) => (x.id === claimId ? { ...x, status: 'pending', decidedAt: null, ledgerId: null } : x)) as InsuranceClaim[];
      tx.update(this.policyPath(policyId), { claims, hasPending: true });
    });
  }

  /** 청구 취소(승인 대기일 때만, 잘못 적었을 때) */
  async withdrawClaim(policyId: string, claimId: string) {
    await this.repo.store.transaction(async (tx) => {
      const p = await tx.get<InsurancePolicy>(this.policyPath(policyId));
      const c = p?.claims.find((x) => x.id === claimId);
      if (!p || !c || c.status !== 'pending') throw new AppError('승인 대기 중인 청구만 지울 수 있습니다.');
      const claims = p.claims.filter((x) => x.id !== claimId);
      tx.update(this.policyPath(policyId), { claims, hasPending: claims.some((x) => x.status === 'pending') });
    });
  }
}
