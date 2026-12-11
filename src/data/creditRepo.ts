// 신용등급 저장소: 최근 기간의 세금·임대료 회차와 적금 납입 기록으로 점수를 계산해 요약 문서 하나에 씁니다.
// 학급·학생 화면은 그 요약 문서(summaries/credit)만 읽습니다. 교사 화면이 열릴 때 하루 한 번 다시 계산합니다.
import { creditGrade, creditScore, type CreditEvent } from '../domain/credit';
import { addDays, todaySeoul, type ISODate } from '../domain/dates';
import { installmentState } from '../domain/savings';
import { AppError, type ClassRepo } from './repo';
import type { BankAccount, CreditConfig, CreditSummary, RoundDoc, Slot } from './types';

export const DEFAULT_CREDIT: CreditConfig = {
  windowDays: 56,
  base: 500,
  taxPaid: 10,
  taxLate: -30,
  rentPaid: 10,
  rentLate: -30,
  insPaid: 5,
  insMissed: -15,
  grades: [
    { label: '1등급', min: 800 },
    { label: '2등급', min: 650 },
    { label: '3등급', min: 500 },
    { label: '4등급', min: 350 },
    { label: '5등급', min: 0 },
  ],
  adjust: {},
};

export class CreditRepo {
  constructor(private readonly repo: ClassRepo) {}

  get configPath() {
    return this.repo.path('config', 'credit');
  }
  get summaryPath() {
    return this.repo.path('summaries', 'credit');
  }

  async config(): Promise<CreditConfig> {
    return { ...DEFAULT_CREDIT, ...((await this.repo.store.get<CreditConfig>(this.configPath)) ?? {}) };
  }

  async saveConfig(cfg: CreditConfig) {
    if (!Number.isInteger(cfg.windowDays) || cfg.windowDays < 7 || cfg.windowDays > 365) throw new AppError('계산 기간은 7~365일로 적어 주세요.');
    const grades = cfg.grades.map((g) => ({ label: g.label.trim(), min: Math.round(g.min) })).filter((g) => g.label);
    if (grades.length < 2) throw new AppError('등급을 두 개 이상 정해 주세요.');
    if (!grades.some((g) => g.min <= 0)) throw new AppError('가장 낮은 등급의 최소 점수는 0이어야 합니다.');
    const { id: _drop, ...rest } = cfg as CreditConfig & { id?: string };
    void _drop;
    await this.repo.store.set(this.configPath, { ...rest, grades });
  }

  async setAdjust(slotNo: number, points: number) {
    const cfg = await this.config();
    const { id: _drop, ...rest } = cfg as CreditConfig & { id?: string };
    void _drop;
    await this.repo.store.set(this.configPath, { ...rest, adjust: { ...cfg.adjust, [String(slotNo)]: Math.round(points) } });
  }

  /** 기간 안의 기록을 세어 점수·등급을 계산하고 요약 문서에 씁니다. */
  async compute(today: ISODate = todaySeoul()): Promise<CreditSummary> {
    const cfg = await this.config();
    const from = addDays(today, -cfg.windowDays + 1);
    const [slots, rounds, accounts] = await Promise.all([
      this.repo.store.list<Slot>(this.repo.path('slots')),
      this.repo.store.list<RoundDoc>(this.repo.path('rounds'), { where: [{ field: 'dueDate', op: '>=', value: from }] }),
      this.repo.store.list<BankAccount>(this.repo.path('bankAccounts')),
    ]);
    const counts: Record<string, Partial<Record<CreditEvent, number>>> = {};
    const add = (key: string, ev: CreditEvent) => {
      const c = (counts[key] ??= {});
      c[ev] = (c[ev] ?? 0) + 1;
    };
    for (const r of rounds) {
      if (r.dueDate > today || (r.purpose !== 'tax' && r.purpose !== 'rent')) continue;
      for (const [key, item] of Object.entries(r.items)) {
        if (item.amount <= 0) continue;
        const late = item.status === 'arrears' || (item.lateFee ?? 0) > 0;
        if (item.status === 'due') continue; // 아직 낼 차례(지금 회차)
        if (r.purpose === 'tax') add(key, late ? 'taxLate' : 'taxPaid');
        else add(key, late ? 'rentLate' : 'rentPaid');
      }
    }
    for (const acc of accounts) {
      if (acc.product.kind !== 'savings' || acc.status === 'cancelled') continue;
      const dates = acc.installments.map((i) => i.dueDate);
      for (const ins of acc.installments) {
        if (ins.dueDate < from || ins.dueDate > today) continue;
        const st = installmentState(dates, ins.n, acc.maturityDate, ins.paid, today);
        if (st === 'paid') add(String(acc.slotNo), 'insPaid');
        else if (st === 'missed') add(String(acc.slotNo), 'insMissed');
      }
    }
    const scores: CreditSummary['scores'] = {};
    for (const s of slots) {
      if (!s.nickname) continue;
      const key = String(s.no);
      const c = counts[key] ?? {};
      const score = creditScore(c, cfg, cfg.adjust[key] ?? 0);
      scores[key] = { score, grade: creditGrade(score, cfg.grades), counts: c as Record<string, number> };
    }
    const summary: CreditSummary = { computedAt: new Date().toISOString(), from, to: today, scores };
    await this.repo.store.set(this.summaryPath, summary);
    return summary;
  }
}
