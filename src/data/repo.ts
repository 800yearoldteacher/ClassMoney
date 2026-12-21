// 학급 저장소: 화면은 이 함수들만 불러 데이터를 읽고 씁니다.
import type { UsageLimit } from './usage';
import { addDays, maxDate, todaySeoul, type ISODate } from '../domain/dates';
import { depositInterest, savingsInterest } from '../domain/interest';
import { computeTax } from '../domain/payroll';
import { depositMaturityDate, effectiveBankCycle, installmentDates, installmentState, normalizeBankCycle, savingsMaturityDate } from '../domain/savings';
import { seatRent } from '../domain/seats';
import { occurrences, roundId as makeRoundId } from '../domain/schedule';
import type { DocStore, Tx, WithId } from './store';
import type { ClassTemplate } from './template';
import type {
  ModuleType,
  AccountIndex,
  Actor,
  ArrearsDoc,
  BankAccount,
  BankConfig,
  BankProduct,
  BankSummary,
  ClassCodeDoc,
  ClassDoc,
  InterestPolicyDoc,
  Job,
  LedgerEntry,
  LedgerRef,
  MemberDoc,
  ModuleDoc,
  PayrollLine,
  RoundDoc,
  RoundItem,
  RoundItemStatus,
  RoundsMeta,
  ScheduleDoc,
  SeatMapDoc,
  Slot,
  TaxDoc,
  TreasurySummary,
  UnemploymentConfig,
  UnemploymentSummary,
  Wallet,
} from './types';

const nowISO = () => new Date().toISOString();

/** 회차를 거슬러 올라가 만드는 최대 기간(처음 열 때 너무 오래된 회차가 쌓이지 않게) */
const MAX_BACKFILL_DAYS = 56;

export class AppError extends Error {}

export async function hashLock(classId: string, pin: string): Promise<string> {
  const data = new TextEncoder().encode(`classmoney:${classId}:${pin}`);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function makeClassCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  const rnd = crypto.getRandomValues(new Uint8Array(6));
  for (const b of rnd) s += chars[b % chars.length];
  return s;
}

/** 이미 쓰는 학급 코드와 겹치지 않는 코드(여러 학급 배포 대비, 몇 번 다시 뽑음) */
async function uniqueClassCode(store: DocStore): Promise<string> {
  for (let i = 0; i < 6; i++) {
    const code = makeClassCode();
    if (!(await store.get(`classCodes/${code}`))) return code;
  }
  throw new AppError('학급 코드를 만들지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
}

export type LedgerInput = Omit<LedgerEntry, 'createdAt' | 'treasuryAt' | 'reversalOf' | 'refType' | 'refId' | 'memo' | 'date'> &
  Partial<Pick<LedgerEntry, 'refType' | 'refId' | 'memo' | 'date' | 'reversalOf'>>;

export interface PayoutPreview {
  early: boolean;
  principal: number;
  interest: number;
  total: number;
}

export class ClassRepo {
  readonly store: DocStore;
  readonly classId: string;
  /**
   * 디지털 모드면 장부 기록에 학생(slot:번호)이 들어갈 때 그 학생 통장(wallets) 잔액도 함께 바꿉니다.
   * 화면이 학급 문서를 읽으면 setMode로 맞춥니다.
   */
  digital = false;

  constructor(store: DocStore, classId: string) {
    this.store = store;
    this.classId = classId;
  }

  setMode(mode: ClassDoc['mode']) {
    this.digital = mode === 'digital';
  }

  walletPath(slotNo: number | string) {
    return this.path('wallets', String(slotNo));
  }

  path(...segs: (string | number)[]): string {
    return ['classes', this.classId, ...segs].join('/');
  }

  get classPath() {
    return `classes/${this.classId}`;
  }

  // ── 학급 만들기 ────────────────────────────────────────

  static async createClass(
    store: DocStore,
    ownerUid: string,
    tpl: ClassTemplate,
    lockPin: string,
    today: ISODate = todaySeoul(),
  ): Promise<string> {
    const classId = store.newId();
    const repo = new ClassRepo(store, classId);
    const cls: ClassDoc = {
      name: tpl.name,
      currency: tpl.currency,
      currencyIcon: tpl.currencyIcon,
      denominations: tpl.denominations,
      minUnit: tpl.minUnit,
      rounding: tpl.rounding,
      mode: tpl.mode ?? 'physical',
      ownerUid,
      classCode: await uniqueClassCode(store),
      studentCount: tpl.studentCount,
      teacherLockHash: await hashLock(classId, lockPin),
      lateFeeScope: 'total',
      pauses: [],
      createdAt: nowISO(),
    };
    // 보안 규칙이 학급 문서의 ownerUid로 교사를 확인하므로, 학급 문서를 먼저 만듭니다.
    await store.set(repo.classPath, cls);
    const member: MemberDoc = { role: 'teacher', slotNo: null, moduleRoles: [], label: '선생님', createdAt: nowISO() };
    await store.set(repo.path('members', ownerUid), member);
    const index: AccountIndex = { classId, role: 'teacher', label: '선생님' };
    await store.set(`accounts/${ownerUid}`, index);
    const codeDoc: ClassCodeDoc = { classId, name: cls.name, studentCount: cls.studentCount, gens: {}, states: {}, updatedAt: nowISO() };
    await store.set(`classCodes/${cls.classCode}`, codeDoc);

    const writes: Promise<void>[] = [];
    for (let no = 1; no <= tpl.studentCount; no++) {
      const slot: Slot = { no, nickname: '', jobId: null, status: 'empty', uid: null };
      writes.push(store.set(repo.path('slots', no), slot));
    }
    const jobIdsByModule: Record<string, string[]> = {};
    tpl.jobs.forEach((j, i) => {
      const id = store.newId();
      const job: Job = {
        name: j.name,
        icon: j.icon,
        capacity: j.capacity,
        duty: j.duty ?? '',
        qualification: j.qualification ?? '',
        salary: j.salary,
        order: i,
      };
      for (const m of j.modules ?? []) (jobIdsByModule[m] ??= []).push(id);
      writes.push(store.set(repo.path('jobs', id), job));
    });
    tpl.modules.forEach((m, i) => {
      const mod: ModuleDoc = { ...m, jobIds: jobIdsByModule[m.type] ?? [], order: i };
      writes.push(store.set(repo.path('modules', m.type), mod));
    });
    const salarySchedule: ScheduleDoc = { purpose: 'salary', kind: 'weekly', weekday: tpl.salaryWeekday, startDate: today };
    const taxScheduleId = 'tax-main';
    const taxSchedule: ScheduleDoc = { purpose: 'tax', kind: 'weekly', weekday: tpl.taxWeekday, startDate: today };
    writes.push(store.set(repo.path('schedules', 'salary-main'), salarySchedule));
    writes.push(store.set(repo.path('schedules', taxScheduleId), taxSchedule));
    const policyId = 'late-tax';
    const { name: policyName, ...policy } = tpl.lateFee;
    writes.push(store.set(repo.path('interestPolicies', policyId), { name: policyName, ...policy } as InterestPolicyDoc));
    const tax: TaxDoc = {
      name: tpl.taxName,
      base: 'salary',
      method: 'rate',
      value: tpl.taxRatePercent,
      scheduleId: taxScheduleId,
      lateFeePolicyId: policyId,
      active: true,
    };
    writes.push(store.set(repo.path('taxes', 'main'), tax));
    const treasury: TreasurySummary = { income: 0, expense: 0, balance: 0, updatedAt: nowISO() };
    writes.push(store.set(repo.path('treasury', 'summary'), treasury));
    const bank: BankSummary = { issuedInterest: 0, updatedAt: nowISO() };
    writes.push(store.set(repo.path('summaries', 'bank'), bank));
    const meta: RoundsMeta = { lastGenerated: {}, currentTax: {}, recentSalary: [] };
    writes.push(store.set(repo.path('meta', 'rounds'), meta));
    await Promise.all(writes);
    return classId;
  }

  // ── 설정 ──────────────────────────────────────────────

  getClass() {
    return this.store.get<ClassDoc>(this.classPath);
  }

  updateClass(data: Partial<ClassDoc>) {
    return this.store.update(this.classPath, data as Record<string, unknown>);
  }

  async setLock(pin: string) {
    await this.updateClass({ teacherLockHash: await hashLock(this.classId, pin) });
  }

  async checkLock(pin: string): Promise<boolean> {
    const cls = await this.getClass();
    return !!cls && cls.teacherLockHash === (await hashLock(this.classId, pin));
  }

  async setStudentCount(n: number) {
    if (!Number.isInteger(n) || n < 1 || n > 60) throw new AppError('학생 수는 1~60명으로 정해 주세요.');
    const slots = await this.store.list<Slot>(this.path('slots'));
    const have = new Set(slots.map((s) => s.no));
    const ops: Promise<void>[] = [];
    for (let no = 1; no <= n; no++) {
      if (!have.has(no)) ops.push(this.store.set(this.path('slots', no), { no, nickname: '', jobId: null, status: 'empty', uid: null } as Slot));
    }
    for (const s of slots) if (s.no > n) ops.push(this.store.remove(this.path('slots', s.no)));
    ops.push(this.updateClass({ studentCount: n }));
    await Promise.all(ops);
  }

  updateSlot(no: number, data: Partial<Slot>) {
    return this.store.update(this.path('slots', no), data as Record<string, unknown>);
  }

  async saveJob(id: string | null, job: Job) {
    await this.store.set(this.path('jobs', id ?? this.store.newId()), job);
  }

  async deleteJob(id: string) {
    const slots = await this.store.list<Slot>(this.path('slots'), { where: [{ field: 'jobId', op: '==', value: id }] });
    await Promise.all(slots.map((s) => this.updateSlot(s.no, { jobId: null })));
    const modules = await this.store.list<ModuleDoc>(this.path('modules'));
    await Promise.all(
      modules
        .filter((m) => m.jobIds.includes(id))
        .map((m) => this.store.update(this.path('modules', m.id), { jobIds: m.jobIds.filter((j) => j !== id) })),
    );
    await this.store.remove(this.path('jobs', id));
  }

  /**
   * 새 버전에서 생긴 모듈 종류가 학급에 없으면 시작 설정(꺼짐)으로 만들어 둡니다.
   * 교사 화면이 열릴 때 부르며, 이미 있으면 아무것도 쓰지 않습니다.
   */
  async ensureModules(existing: { id: string; type: ModuleType }[], template: ClassTemplate['modules']): Promise<number> {
    const have = new Set(existing.map((m) => m.type));
    const missing = template.filter((m) => !have.has(m.type));
    const start = existing.length;
    await Promise.all(missing.map((m, i) => this.store.set(this.path('modules', m.type), { ...m, placement: 'off', jobIds: [], order: start + i } as ModuleDoc)));
    return missing.length;
  }

  saveModule(id: string, data: Partial<ModuleDoc>) {
    return this.store.update(this.path('modules', id), data as Record<string, unknown>);
  }

  /** 주기를 바꾸면 오늘 회차부터 다시 계산하게 합니다. */
  async saveSchedule(id: string, data: ScheduleDoc, today: ISODate = todaySeoul()) {
    await this.store.set(this.path('schedules', id), data);
    await this.store.update(this.path('meta', 'rounds'), { [`lastGenerated.${id}`]: addDays(today, -1) });
  }

  /** config/usage: 학급 하루 사용량 알림 기준 */
  async saveUsageLimit(cfg: UsageLimit) {
    for (const v of [cfg.reads, cfg.writes]) if (!Number.isInteger(v) || v < 0) throw new AppError('횟수는 0 이상의 정수로 적어 주세요(0은 알림 없음).');
    await this.store.set(this.path('config', 'usage'), { on: !!cfg.on, reads: cfg.reads, writes: cfg.writes });
  }

  async saveUnemployment(cfg: UnemploymentConfig) {
    const cls = await this.getClass();
    if (!cls) throw new AppError('학급 정보가 없습니다.');
    if (!Number.isInteger(cfg.amount) || cfg.amount < 0 || cfg.amount % cls.minUnit !== 0) throw new AppError(`금액은 ${cls.minUnit}${cls.currency} 단위로 적어 주세요.`);
    if (!Number.isInteger(cfg.maxCount) || cfg.maxCount < 0) throw new AppError('최대 횟수는 0 이상의 정수로 적어 주세요(0은 제한 없음).');
    await this.store.set(this.path('config', 'unemployment'), cfg);
  }

  /** 실업급여 받은 횟수를 0으로(선생님이 다시 받을 수 있게 할 때) */
  async resetUnemploymentCount(slotNo: number) {
    const cur = await this.store.get<UnemploymentSummary>(this.path('summaries', 'unemployment'));
    await this.store.set(this.path('summaries', 'unemployment'), { counts: { ...(cur?.counts ?? {}), [String(slotNo)]: 0 }, updatedAt: nowISO() });
  }

  saveTax(id: string, data: Partial<TaxDoc>) {
    return this.store.update(this.path('taxes', id), data as Record<string, unknown>);
  }

  saveInterestPolicy(id: string, data: InterestPolicyDoc) {
    return this.store.set(this.path('interestPolicies', id), data);
  }

  // ── 장부 ──────────────────────────────────────────────

  /** 장부 기록 하나(트랜잭션 안에서). 모듈 저장소도 이 함수로만 장부를 씁니다. */
  ledgerWrite(tx: Tx, input: LedgerInput, walletExtra?: Record<string, unknown>): string {
    const id = this.store.newId();
    const createdAt = nowISO();
    const entry: LedgerEntry = {
      refType: null,
      refId: null,
      memo: '',
      date: todaySeoul(),
      reversalOf: null,
      ...input,
      createdAt,
      // 나라 금고 기록만 이 값이 있어, 큰 색인 없이 금고 기록만 시간순으로 읽을 수 있습니다.
      treasuryAt: input.bucket === 'treasury' ? createdAt : null,
    };
    tx.set(this.path('ledger', id), entry);
    if (this.digital) {
      const now = nowISO();
      const slotOf = (who: string) => (who.startsWith('slot:') ? who.slice(5) : null);
      const from = slotOf(entry.from);
      const to = slotOf(entry.to);
      if (from) tx.addNumber(this.walletPath(from), 'balance', -entry.amount, { updatedAt: now, ...walletExtra });
      if (to) tx.addNumber(this.walletPath(to), 'balance', entry.amount, { updatedAt: now, ...walletExtra });
    }
    return id;
  }

  /** 디지털 모드에서 학생 통장 잔액이 충분한지 확인합니다(트랜잭션 안, 쓰기 전에 부름). */
  async assertBalance(tx: Tx, slotNo: number, amount: number, currency = '') {
    if (!this.digital) return;
    const w = await tx.get<Wallet>(this.walletPath(slotNo));
    const bal = w?.balance ?? 0;
    if (bal < amount) throw new AppError(`통장 잔액이 모자랍니다(잔액 ${bal}${currency}, 필요 ${amount}${currency}).`);
  }

  /** 취소 기록: 원래 기록과 반대 방향으로 같은 금액을 남깁니다. */
  reversalWrite(tx: Tx, original: LedgerRef, by: Actor, memo = '취소'): string {
    return this.ledgerWrite(tx, {
      type: 'reversal',
      amount: original.amount,
      from: original.to,
      to: original.from,
      bucket: original.bucket,
      createdBy: by,
      reversalOf: original.id,
      memo,
    });
  }

  async readTreasury(tx: Tx): Promise<TreasurySummary> {
    return (await tx.get<TreasurySummary>(this.path('treasury', 'summary'))) ?? { income: 0, expense: 0, balance: 0, updatedAt: '' };
  }

  writeTreasury(tx: Tx, cur: TreasurySummary, incomeDelta: number, expenseDelta: number) {
    const income = cur.income + incomeDelta;
    const expense = cur.expense + expenseDelta;
    const next: TreasurySummary = { income, expense, balance: income - expense, updatedAt: nowISO() };
    tx.set(this.path('treasury', 'summary'), next);
  }

  listTreasuryEntries(limit = 40) {
    return this.store.list<LedgerEntry>(this.path('ledger'), {
      where: [{ field: 'treasuryAt', op: '>', value: '' }],
      orderBy: { field: 'treasuryAt', dir: 'desc' },
      limit,
    });
  }

  // ── 회차 만들기(멱등) ──────────────────────────────────

  /** 앱을 열 때 부릅니다. 오늘까지 생겨야 하는 월급·세금 회차를 한 번씩만 만듭니다. */
  async ensureRounds(today: ISODate = todaySeoul()): Promise<number> {
    const [cls, schedules, taxes, metaDoc] = await Promise.all([
      this.getClass(),
      this.store.list<ScheduleDoc>(this.path('schedules')),
      this.store.list<TaxDoc>(this.path('taxes')),
      this.store.get<RoundsMeta>(this.path('meta', 'rounds')),
    ]);
    if (!cls) return 0;
    const meta: RoundsMeta = metaDoc ?? { lastGenerated: {}, currentTax: {}, recentSalary: [] };
    let created = 0;
    for (const s of schedules) {
      if (s.purpose !== 'salary' && s.purpose !== 'tax' && s.purpose !== 'rent') continue;
      const last = meta.lastGenerated?.[s.id];
      if (last && last >= today) continue;
      const from = last ? addDays(last, 1) : maxDate(s.startDate, addDays(today, -MAX_BACKFILL_DAYS));
      const dates = occurrences(s, from, today, cls.pauses ?? []);
      const linkedTaxes = s.purpose === 'tax' ? taxes.filter((t) => t.scheduleId === s.id && t.active) : [];
      for (const date of dates) {
        if (s.purpose === 'salary' || s.purpose === 'rent') {
          if (await this.createRound(s.purpose, s.id, null, date)) created++;
        } else {
          for (const t of linkedTaxes) if (await this.createRound('tax', s.id, t.id, date)) created++;
        }
      }
      await this.store.update(this.path('meta', 'rounds'), { [`lastGenerated.${s.id}`]: today });
    }
    return created;
  }

  private async buildItems(purpose: 'salary' | 'tax' | 'rent', taxId: string | null): Promise<Record<string, RoundItem>> {
    if (purpose === 'rent') return this.buildRentItems();
    const [cls, slots, jobs, tax, unemp, unempSum] = await Promise.all([
      this.getClass(),
      this.store.list<Slot>(this.path('slots')),
      this.store.list<Job>(this.path('jobs')),
      taxId ? this.store.get<TaxDoc>(this.path('taxes', taxId)) : Promise.resolve(null),
      purpose === 'salary' ? this.store.get<UnemploymentConfig>(this.path('config', 'unemployment')) : Promise.resolve(null),
      purpose === 'salary' ? this.store.get<UnemploymentSummary>(this.path('summaries', 'unemployment')) : Promise.resolve(null),
    ]);
    if (!cls) throw new AppError('학급 정보가 없습니다.');
    const jobMap = new Map(jobs.map((j) => [j.id, j]));
    const items: Record<string, RoundItem> = {};
    for (const s of slots) {
      const salary = s.jobId ? (jobMap.get(s.jobId)?.salary ?? 0) : 0;
      let amount = 0;
      if (purpose === 'salary') amount = salary;
      // 실업급여: 직업이 없는(별명이 있는) 학생, 최대 횟수 안에서
      if (purpose === 'salary' && !s.jobId && s.nickname && unemp?.on && unemp.amount > 0) {
        const used = unempSum?.counts?.[String(s.no)] ?? 0;
        if (!unemp.maxCount || used < unemp.maxCount) {
          items[String(s.no)] = { amount: unemp.amount, kind: 'unemployment', status: 'due', at: null, by: null, ledgerId: null };
          continue;
        }
      }
      else if (tax) {
        if (tax.base === 'salary') amount = computeTax(salary, tax.method, tax.value, cls.minUnit, cls.rounding);
        else if (tax.base === 'flat') amount = s.nickname ? Math.max(0, tax.value) : 0;
      }
      if (amount > 0) items[String(s.no)] = { amount, status: 'due', at: null, by: null, ledgerId: null };
    }
    return items;
  }

  /** 임대료 회차 항목: 나라 소유 자리의 세입자마다 그 자리 임대료(여러 자리면 합계) */
  private async buildRentItems(): Promise<Record<string, RoundItem>> {
    const [cls, map] = await Promise.all([this.getClass(), this.store.get<SeatMapDoc>(this.path('seatMap', 'main'))]);
    const items: Record<string, RoundItem> = {};
    if (!cls || !map) return items;
    for (const seat of Object.values(map.seats ?? {})) {
      if (seat.owner !== null || seat.tenant === null) continue;
      const amount = seatRent(seat, map, cls.minUnit, cls.rounding);
      if (amount <= 0) continue;
      const key = String(seat.tenant);
      const cur = items[key];
      items[key] = { amount: (cur?.amount ?? 0) + amount, status: 'due', at: null, by: null, ledgerId: null };
    }
    return items;
  }

  /** 회차 하나 만들기. 이미 있으면 아무것도 하지 않고 false */
  async createRound(purpose: 'salary' | 'tax' | 'rent', scheduleId: string, taxId: string | null, date: ISODate): Promise<boolean> {
    const rid = makeRoundId(purpose === 'tax' ? `tax_${taxId}` : purpose, scheduleId, date);
    const items = await this.buildItems(purpose, taxId);
    const tax = taxId ? await this.store.get<TaxDoc>(this.path('taxes', taxId)) : null;
    return this.store.transaction(async (tx) => {
      const existing = await tx.get<RoundDoc>(this.path('rounds', rid));
      if (existing) return false;
      const meta: RoundsMeta = (await tx.get<RoundsMeta>(this.path('meta', 'rounds'))) ?? { lastGenerated: {}, currentTax: {}, recentSalary: [] };
      let prev: WithId<RoundDoc> | null = null;
      if (purpose === 'tax' && taxId && meta.currentTax?.[taxId]) {
        prev = await tx.get<RoundDoc>(this.path('rounds', meta.currentTax[taxId]));
      }
      if (purpose === 'rent' && meta.currentRent?.[scheduleId]) {
        prev = await tx.get<RoundDoc>(this.path('rounds', meta.currentRent[scheduleId]));
      }
      // 쓰기 시작
      const round: RoundDoc = {
        purpose,
        scheduleId,
        taxId,
        dueDate: date,
        createdAt: nowISO(),
        closedAt: null,
        items,
        payout: null,
      };
      tx.set(this.path('rounds', rid), round);
      if (purpose === 'tax' && taxId) {
        if (prev && !prev.closedAt && prev.dueDate < date) {
          // 지난 회차를 닫고, 아무 표시도 없던 학생은 자동으로 체납 처리합니다.
          const updates: Record<string, unknown> = { closedAt: nowISO() };
          for (const [slotKey, item] of Object.entries(prev.items)) {
            if (item.status !== 'due') continue;
            updates[`items.${slotKey}.status`] = 'arrears';
            updates[`items.${slotKey}.by`] = 'auto';
            updates[`items.${slotKey}.at`] = nowISO();
            tx.set(this.path('arrears', `${prev.id}_${slotKey}`), this.arrearsDoc(prev, Number(slotKey), item.amount, tax, 'auto'));
          }
          tx.update(this.path('rounds', prev.id), updates);
        }
        if (!prev || prev.dueDate < date) tx.update(this.path('meta', 'rounds'), { [`currentTax.${taxId}`]: rid });
      } else if (purpose === 'rent') {
        if (prev && !prev.closedAt && prev.dueDate < date) {
          // 지난 임대료 회차를 닫고, 표시가 없던 학생은 '못 냄'으로 남깁니다(임대료 관리에서 나중에 받을 수 있음).
          const updates: Record<string, unknown> = { closedAt: nowISO() };
          for (const [slotKey, item] of Object.entries(prev.items)) {
            if (item.status !== 'due') continue;
            updates[`items.${slotKey}.status`] = 'arrears';
            updates[`items.${slotKey}.by`] = 'auto';
            updates[`items.${slotKey}.at`] = nowISO();
          }
          tx.update(this.path('rounds', prev.id), updates);
        }
        const updates: Record<string, unknown> = {};
        if (!prev || prev.dueDate < date) updates[`currentRent.${scheduleId}`] = rid;
        updates.recentRent = [...(meta.recentRent ?? []).filter((r) => r !== rid), rid].sort((a, b) => a.slice(-10).localeCompare(b.slice(-10))).slice(-30);
        tx.update(this.path('meta', 'rounds'), updates);
      } else if (purpose === 'salary') {
        const list = [...(meta.recentSalary ?? []).filter((r) => r !== rid), rid].sort((a, b) => a.slice(-10).localeCompare(b.slice(-10))).slice(-30);
        tx.update(this.path('meta', 'rounds'), { recentSalary: list });
      }
      return true;
    });
  }

  private arrearsDoc(round: { id: string; dueDate: ISODate; taxId: string | null }, slotNo: number, principal: number, tax: TaxDoc | null, by: Actor): ArrearsDoc {
    return {
      slotNo,
      sourceRoundId: round.id,
      taxId: round.taxId,
      principal,
      policyId: tax?.lateFeePolicyId ?? null,
      since: round.dueDate,
      createdBy: by,
      createdAt: nowISO(),
      settledAt: null,
      settledRoundId: null,
      cancelledAt: null,
    };
  }

  // ── 세금 납부 표시(국세청 판) ──────────────────────────

  /** 학생 한 명의 이번 회차 상태를 바꿉니다: 납부(paid) / 못 냄(arrears) / 처음으로(due) */
  async markTax(rid: string, slotNo: number, status: RoundItemStatus, by: Actor): Promise<void> {
    const key = String(slotNo);
    const arrearsPath = this.path('arrears', `${rid}_${key}`);
    await this.store.transaction(async (tx) => {
      const round = await tx.get<RoundDoc>(this.path('rounds', rid));
      if (!round) throw new AppError('회차를 찾을 수 없습니다.');
      const item = round.items[key];
      if (!item) throw new AppError('이번 회차에 낼 세금이 없는 학생입니다.');
      if (item.status === status) return;
      const treasury = await this.readTreasury(tx);
      const arrears = await tx.get<ArrearsDoc>(arrearsPath);
      const tax = round.taxId ? await tx.get<TaxDoc>(this.path('taxes', round.taxId)) : null;
      if (item.status === 'arrears' && arrears?.settledAt) {
        throw new AppError('이 체납은 이미 월급에서 뗐습니다. 월급날 정산표에서 지급 취소를 먼저 해 주세요.');
      }
      let incomeDelta = 0;
      // 이전 상태 되돌리기
      if (item.status === 'paid' && item.ledgerId) {
        this.reversalWrite(tx, { id: item.ledgerId, amount: item.amount, from: `slot:${key}`, to: 'treasury', bucket: 'treasury' }, by, '세금 납부 취소');
        incomeDelta -= item.amount;
      }
      if (item.status === 'arrears' && arrears && !arrears.cancelledAt) {
        tx.update(arrearsPath, { cancelledAt: nowISO() });
      }
      // 새 상태
      let ledgerId: string | null = null;
      if (status === 'paid') {
        ledgerId = this.ledgerWrite(tx, {
          type: 'tax',
          amount: item.amount,
          from: `slot:${key}`,
          to: 'treasury',
          bucket: 'treasury',
          refType: 'round',
          refId: rid,
          memo: `${tax?.name ?? '세금'} ${round.dueDate}`,
          createdBy: by,
        });
        incomeDelta += item.amount;
      }
      if (status === 'arrears') {
        tx.set(arrearsPath, this.arrearsDoc({ ...round, id: rid }, slotNo, item.amount, tax, by));
      }
      if (incomeDelta !== 0) this.writeTreasury(tx, treasury, incomeDelta, 0);
      const next: RoundItem = {
        ...item,
        status,
        at: status === 'due' ? null : nowISO(),
        by: status === 'due' ? null : by,
        ledgerId,
      };
      tx.update(this.path('rounds', rid), { [`items.${key}`]: next });
    });
  }

  // ── 월급날 정산 ───────────────────────────────────────

  listOpenArrears() {
    return this.store.list<ArrearsDoc>(this.path('arrears'), {
      where: [
        { field: 'settledAt', op: '==', value: null },
        { field: 'cancelledAt', op: '==', value: null },
      ],
    });
  }

  /**
   * 월급 지급 완료 처리: 월급 발행, 체납·연체료 정산을 장부와 나라 금고에 남깁니다.
   * 디지털 모드에서는 통장에 월급이 들어가고, 지금 열린 세금 회차의 '낼 차례' 세금을 함께 떼어 냅니다(원천징수).
   */
  async processPayroll(rid: string, lines: Record<string, PayrollLine>, asOf: ISODate, by: Actor) {
    await this.store.transaction(async (tx) => {
      const round = await tx.get<RoundDoc>(this.path('rounds', rid));
      if (!round) throw new AppError('회차를 찾을 수 없습니다.');
      if (round.payout) throw new AppError('이미 지급 완료 처리한 회차입니다.');
      const treasury = await this.readTreasury(tx);
      const arrearsIds = Object.values(lines).flatMap((l) => l.arrearsIds);
      const arrearsDocs = await Promise.all(arrearsIds.map((id) => tx.get<ArrearsDoc>(this.path('arrears', id))));
      for (const a of arrearsDocs) {
        if (!a || a.settledAt || a.cancelledAt) throw new AppError('체납 정보가 바뀌었습니다. 정산표를 새로 불러온 뒤 다시 눌러 주세요.');
      }
      // 디지털 모드: 원천징수할 세금 회차(쓰기 전에 모두 읽음)
      const taxRounds: { rid: string; round: RoundDoc; name: string }[] = [];
      if (this.digital) {
        const meta = await tx.get<RoundsMeta>(this.path('meta', 'rounds'));
        for (const [taxId, trid] of Object.entries(meta?.currentTax ?? {})) {
          const tr = await tx.get<RoundDoc>(this.path('rounds', trid));
          const tax = await tx.get<TaxDoc>(this.path('taxes', taxId));
          if (tr && !tr.closedAt) taxRounds.push({ rid: trid, round: tr, name: tax?.name ?? '세금' });
        }
      }
      const unempSum = await tx.get<UnemploymentSummary>(this.path('summaries', 'unemployment'));
      const counts: Record<string, number> = { ...(unempSum?.counts ?? {}) };
      const unemp = { paid: [] as string[], reset: {} as Record<string, number> };
      const entries: LedgerRef[] = [];
      const withheld: { rid: string; key: string; amount: number }[] = [];
      let income = 0;
      const add = (input: LedgerInput) => {
        const id = this.ledgerWrite(tx, input);
        entries.push({ id, amount: input.amount, from: input.from, to: input.to, bucket: input.bucket });
        return id;
      };
      for (const [slotKey, line] of Object.entries(lines)) {
        const who = `slot:${slotKey}`;
        const isUnemp = round.items[slotKey]?.kind === 'unemployment';
        if (line.gross > 0) {
          add({
            type: isUnemp ? 'unemployment' : 'salary',
            amount: line.gross,
            from: 'issue',
            to: who,
            bucket: 'payroll',
            refType: 'round',
            refId: rid,
            memo: `${isUnemp ? '실업급여' : '월급'} ${round.dueDate}`,
            createdBy: by,
          });
          // 실업급여 받은 횟수: 받으면 +1, 직업으로 월급을 받으면 0부터 다시
          if (isUnemp) {
            counts[slotKey] = (counts[slotKey] ?? 0) + 1;
            unemp.paid.push(slotKey);
          } else if (counts[slotKey]) {
            unemp.reset[slotKey] = counts[slotKey];
            counts[slotKey] = 0;
          }
        }
        if (line.principal > 0) add({ type: 'tax_arrears', amount: line.principal, from: who, to: 'treasury', bucket: 'treasury', refType: 'round', refId: rid, memo: '밀린 세금(월급에서 뗌)', createdBy: by });
        if (line.lateFee > 0) add({ type: 'late_fee', amount: line.lateFee, from: who, to: 'treasury', bucket: 'treasury', refType: 'round', refId: rid, memo: '연체료(월급에서 뗌)', createdBy: by });
        income += line.principal + line.lateFee;
        for (const t of taxRounds) {
          const item = t.round.items[slotKey];
          if (!item || item.status !== 'due' || item.amount <= 0) continue;
          const ledgerId = add({ type: 'tax', amount: item.amount, from: who, to: 'treasury', bucket: 'treasury', refType: 'round', refId: t.rid, memo: `${t.name} ${t.round.dueDate}(월급에서 원천징수)`, createdBy: by });
          tx.update(this.path('rounds', t.rid), { [`items.${slotKey}`]: { ...item, status: 'paid', at: nowISO(), by, ledgerId } as RoundItem });
          withheld.push({ rid: t.rid, key: slotKey, amount: item.amount });
          income += item.amount;
        }
      }
      for (const id of arrearsIds) tx.update(this.path('arrears', id), { settledAt: nowISO(), settledRoundId: rid });
      if (income) this.writeTreasury(tx, treasury, income, 0);
      const unempChanged = unemp.paid.length > 0 || Object.keys(unemp.reset).length > 0;
      if (unempChanged) tx.set(this.path('summaries', 'unemployment'), { counts, updatedAt: nowISO() } as UnemploymentSummary);
      tx.update(this.path('rounds', rid), {
        closedAt: nowISO(),
        payout: {
          processedAt: nowISO(),
          processedBy: by,
          asOf,
          lines,
          ledgerIds: entries.map((e) => e.id),
          entries,
          ...(withheld.length ? { withheld } : {}),
          ...(unempChanged ? { unemp } : {}),
        },
      });
    });
  }

  /** 지급 취소: 취소 기록을 남기고 체납을 다시 열어 둡니다. */
  async cancelPayroll(rid: string, by: Actor) {
    await this.store.transaction(async (tx) => {
      const round = await tx.get<RoundDoc>(this.path('rounds', rid));
      if (!round?.payout) throw new AppError('지급 완료 처리한 회차가 아닙니다.');
      const treasury = await this.readTreasury(tx);
      const unemp = round.payout.unemp;
      const unempSum = unemp ? await tx.get<UnemploymentSummary>(this.path('summaries', 'unemployment')) : null;
      if (unemp) {
        const counts: Record<string, number> = { ...(unempSum?.counts ?? {}) };
        for (const k of unemp.paid) counts[k] = Math.max(0, (counts[k] ?? 0) - 1);
        for (const [k, n] of Object.entries(unemp.reset)) counts[k] = n;
        tx.set(this.path('summaries', 'unemployment'), { counts, updatedAt: nowISO() } as UnemploymentSummary);
      }
      let income = 0;
      for (const e of round.payout.entries ?? []) {
        this.reversalWrite(tx, e, by, '월급 지급 취소');
        if (e.to === 'treasury') income -= e.amount;
      }
      for (const line of Object.values(round.payout.lines)) {
        for (const id of line.arrearsIds) tx.update(this.path('arrears', id), { settledAt: null, settledRoundId: null });
      }
      for (const w of round.payout.withheld ?? []) {
        tx.update(this.path('rounds', w.rid), { [`items.${w.key}.status`]: 'due', [`items.${w.key}.at`]: null, [`items.${w.key}.by`]: null, [`items.${w.key}.ledgerId`]: null });
      }
      if (income) this.writeTreasury(tx, treasury, income, 0);
      tx.update(this.path('rounds', rid), { closedAt: null, payout: null });
    });
  }

  // ── 나라 금고 지출 ────────────────────────────────────

  async addExpense(date: ISODate, memo: string, amount: number, by: Actor) {
    if (!Number.isInteger(amount) || amount <= 0) throw new AppError('금액은 1 이상의 정수로 입력해 주세요.');
    await this.store.transaction(async (tx) => {
      const treasury = await this.readTreasury(tx);
      this.ledgerWrite(tx, { type: 'expense', amount, from: 'treasury', to: 'external', bucket: 'treasury', memo, date, createdBy: by });
      this.writeTreasury(tx, treasury, 0, amount);
    });
  }

  /** 나라 금고 기록 취소(지출 잘못 입력 등) */
  async reverseTreasuryEntry(entry: WithId<LedgerEntry>, by: Actor) {
    if (entry.type === 'reversal') throw new AppError('취소 기록은 다시 취소할 수 없습니다.');
    if (entry.type !== 'expense') throw new AppError('이 기록은 그 기록을 만든 판(국세청·월급날 정산표·간식소·자리·임대료)에서 취소해 주세요.');
    const already = await this.store.list<LedgerEntry>(this.path('ledger'), { where: [{ field: 'reversalOf', op: '==', value: entry.id }] });
    if (already.length) throw new AppError('이미 취소한 기록입니다.');
    await this.store.transaction(async (tx) => {
      const treasury = await this.readTreasury(tx);
      this.reversalWrite(tx, entry, by, `지출 취소: ${entry.memo}`);
      this.writeTreasury(tx, treasury, 0, -entry.amount);
    });
  }

  // ── 은행 ──────────────────────────────────────────────

  saveProduct(id: string | null, p: BankProduct) {
    return this.store.set(this.path('bankProducts', id ?? this.store.newId()), p);
  }

  /** config/bank: 은행 공통 주기. 새로 만드는 예금·적금 통장부터 적용됩니다(이미 만든 통장의 날짜는 그대로). */
  async saveBankConfig(cfg: BankConfig) {
    if (cfg.kind === 'everyNDays' && (!Number.isInteger(cfg.everyN) || cfg.everyN < 1 || cfg.everyN > 365)) {
      throw new AppError('며칠마다인지 1~365 사이의 정수로 적어 주세요.');
    }
    if (cfg.kind === 'monthly' && cfg.dayMode === 'fixed' && (!Number.isInteger(cfg.dayOfMonth) || cfg.dayOfMonth < 1 || cfg.dayOfMonth > 31)) {
      throw new AppError('날짜는 1~31 사이로 적어 주세요.');
    }
    await this.store.set(this.path('config', 'bank'), normalizeBankCycle(cfg));
  }

  async openAccount(slotNo: number, product: WithId<BankProduct>, amount: number, by: Actor, today: ISODate = todaySeoul()): Promise<string> {
    if (!Number.isInteger(amount) || amount <= 0) throw new AppError('금액을 입력해 주세요.');
    const cls = await this.getClass();
    if (!cls) throw new AppError('학급 정보가 없습니다.');
    if (amount % cls.minUnit !== 0) throw new AppError(`금액은 ${cls.minUnit}${cls.currency} 단위로 넣어 주세요.`);
    const isDeposit = product.kind === 'deposit';
    const min = isDeposit ? product.minAmount : product.installmentMin;
    const max = isDeposit ? product.maxAmount : product.installmentMax;
    if (min && amount < min) throw new AppError(`${min}${cls.currency} 이상 넣어야 합니다.`);
    if (max && amount > max) throw new AppError(`${max}${cls.currency}까지만 넣을 수 있습니다.`);
    const id = this.store.newId();
    await this.store.transaction(async (tx) => {
      await this.assertBalance(tx, slotNo, amount, cls.currency);
      const cycle = effectiveBankCycle(await tx.get<BankConfig>(this.path('config', 'bank')), product);
      const ledgerId = this.ledgerWrite(tx, {
        type: 'bank_deposit',
        amount,
        from: `slot:${slotNo}`,
        to: 'bank',
        bucket: 'bank',
        refType: 'bankAccount',
        refId: id,
        memo: isDeposit ? `${product.name} 가입` : `${product.name} 1회차`,
        createdBy: by,
      });
      let installments: BankAccount['installments'] = [];
      let maturityDate: ISODate;
      if (isDeposit) {
        maturityDate = depositMaturityDate(today, product.termPeriods, cycle);
      } else {
        const dates = installmentDates(today, product.termPeriods, cycle);
        maturityDate = savingsMaturityDate(today, product.termPeriods, cycle);
        installments = dates.map((d, i) => ({
          n: i + 1,
          dueDate: d,
          paid: i === 0,
          amount: i === 0 ? amount : 0,
          paidAt: i === 0 ? nowISO() : null,
          by: i === 0 ? by : null,
          ledgerId: i === 0 ? ledgerId : null,
        }));
      }
      const account: BankAccount = {
        slotNo,
        productId: product.id,
        product: {
          kind: product.kind,
          name: product.name,
          icon: product.icon,
          termPeriods: product.termPeriods,
          periodUnit: product.periodUnit,
          ratePercent: product.ratePercent,
          compounding: product.compounding,
          cycle,
        },
        openedBy: by,
        openedAt: nowISO(),
        startDate: today,
        maturityDate,
        principal: isDeposit ? amount : 0,
        installments,
        depositLedgerId: isDeposit ? ledgerId : null,
        status: 'open',
        payout: null,
      };
      tx.set(this.path('bankAccounts', id), account);
    });
    return id;
  }

  /** 계좌 개설 취소(방금 잘못 만든 계좌 되돌리기) */
  async cancelAccount(accountId: string, by: Actor) {
    await this.store.transaction(async (tx) => {
      const acc = await tx.get<BankAccount>(this.path('bankAccounts', accountId));
      if (!acc || acc.status !== 'open') throw new AppError('취소할 수 없는 계좌입니다.');
      if (acc.depositLedgerId) {
        this.reversalWrite(tx, { id: acc.depositLedgerId, amount: acc.principal, from: `slot:${acc.slotNo}`, to: 'bank', bucket: 'bank' }, by, '계좌 개설 취소');
      }
      for (const ins of acc.installments) {
        if (ins.paid && ins.ledgerId) {
          this.reversalWrite(tx, { id: ins.ledgerId, amount: ins.amount, from: `slot:${acc.slotNo}`, to: 'bank', bucket: 'bank' }, by, '계좌 개설 취소');
        }
      }
      tx.update(this.path('bankAccounts', accountId), { status: 'cancelled' });
    });
  }

  async recordInstallment(accountId: string, n: number, amount: number, by: Actor, today: ISODate = todaySeoul()) {
    const cls = await this.getClass();
    if (!cls) throw new AppError('학급 정보가 없습니다.');
    if (!Number.isInteger(amount) || amount <= 0 || amount % cls.minUnit !== 0) throw new AppError(`금액은 ${cls.minUnit}${cls.currency} 단위로 넣어 주세요.`);
    await this.store.transaction(async (tx) => {
      const acc = await tx.get<BankAccount>(this.path('bankAccounts', accountId));
      if (!acc || acc.status !== 'open') throw new AppError('열려 있는 계좌가 아닙니다.');
      const product = await tx.get<BankProduct>(this.path('bankProducts', acc.productId));
      if (product?.installmentMin && amount < product.installmentMin) throw new AppError(`${product.installmentMin}${cls.currency} 이상 넣어야 합니다.`);
      if (product?.installmentMax && amount > product.installmentMax) throw new AppError(`${product.installmentMax}${cls.currency}까지만 넣을 수 있습니다.`);
      const ins = acc.installments.find((i) => i.n === n);
      if (!ins) throw new AppError('회차를 찾을 수 없습니다.');
      await this.assertBalance(tx, acc.slotNo, amount, cls.currency);
      const dates = acc.installments.map((i) => i.dueDate);
      const state = installmentState(dates, n, acc.maturityDate, ins.paid, today);
      if (state !== 'open') {
        throw new AppError(state === 'paid' ? '이미 넣은 회차입니다.' : state === 'missed' ? '기록할 수 있는 날이 지난 회차입니다(미납).' : '아직 넣는 날이 아닙니다.');
      }
      const ledgerId = this.ledgerWrite(tx, {
        type: 'bank_deposit',
        amount,
        from: `slot:${acc.slotNo}`,
        to: 'bank',
        bucket: 'bank',
        refType: 'bankAccount',
        refId: accountId,
        memo: `${acc.product.name} ${n}회차`,
        createdBy: by,
      });
      const installments = acc.installments.map((i) => (i.n === n ? { ...i, paid: true, amount, paidAt: nowISO(), by, ledgerId } : i));
      tx.update(this.path('bankAccounts', accountId), { installments });
    });
  }

  async undoInstallment(accountId: string, n: number, by: Actor) {
    await this.store.transaction(async (tx) => {
      const acc = await tx.get<BankAccount>(this.path('bankAccounts', accountId));
      if (!acc || acc.status !== 'open') throw new AppError('열려 있는 계좌가 아닙니다.');
      const ins = acc.installments.find((i) => i.n === n);
      if (!ins?.paid || !ins.ledgerId) throw new AppError('넣은 기록이 없는 회차입니다.');
      this.reversalWrite(tx, { id: ins.ledgerId, amount: ins.amount, from: `slot:${acc.slotNo}`, to: 'bank', bucket: 'bank' }, by, `${n}회차 납입 취소`);
      const installments = acc.installments.map((i) => (i.n === n ? { ...i, paid: false, amount: 0, paidAt: null, by: null, ledgerId: null } : i));
      tx.update(this.path('bankAccounts', accountId), { installments });
    });
  }

  /** 지금 찾으면 받을 금액(만기 전이면 중도 해지: 이자 0) */
  static payoutPreview(acc: BankAccount, cls: ClassDoc, today: ISODate): PayoutPreview {
    const early = today < acc.maturityDate;
    const p = acc.product;
    if (p.kind === 'deposit') {
      const interest = early ? 0 : depositInterest(acc.principal, p.ratePercent, p.compounding, p.termPeriods, cls.minUnit, cls.rounding);
      return { early, principal: acc.principal, interest, total: acc.principal + interest };
    }
    const principal = acc.installments.filter((i) => i.paid).reduce((s, i) => s + i.amount, 0);
    const interest = early
      ? 0
      : savingsInterest(acc.installments, acc.installments.length, p.ratePercent, p.compounding, cls.minUnit, cls.rounding);
    return { early, principal, interest, total: principal + interest };
  }

  /** 만기 지급 또는 중도 해지 지급 완료 */
  async payout(accountId: string, by: Actor, today: ISODate = todaySeoul()) {
    const cls = await this.getClass();
    if (!cls) throw new AppError('학급 정보가 없습니다.');
    await this.store.transaction(async (tx) => {
      const acc = await tx.get<BankAccount>(this.path('bankAccounts', accountId));
      if (!acc || acc.status !== 'open') throw new AppError('이미 지급했거나 닫힌 계좌입니다.');
      const summary = (await tx.get<BankSummary>(this.path('summaries', 'bank'))) ?? { issuedInterest: 0, updatedAt: '' };
      const pv = ClassRepo.payoutPreview(acc, cls, today);
      const ledgerIds: string[] = [];
      if (pv.principal > 0) {
        ledgerIds.push(
          this.ledgerWrite(tx, { type: 'bank_payout', amount: pv.principal, from: 'bank', to: `slot:${acc.slotNo}`, bucket: 'bank', refType: 'bankAccount', refId: accountId, memo: `${acc.product.name} ${pv.early ? '중도 해지' : '만기'} 원금`, createdBy: by }),
        );
      }
      if (pv.interest > 0) {
        ledgerIds.push(
          this.ledgerWrite(tx, { type: 'bank_interest', amount: pv.interest, from: 'issue', to: `slot:${acc.slotNo}`, bucket: 'bank', refType: 'bankAccount', refId: accountId, memo: `${acc.product.name} 이자`, createdBy: by }),
        );
        tx.set(this.path('summaries', 'bank'), { issuedInterest: summary.issuedInterest + pv.interest, updatedAt: nowISO() } as BankSummary);
      }
      tx.update(this.path('bankAccounts', accountId), {
        status: pv.early ? 'closedEarly' : 'paidOut',
        payout: { principal: pv.principal, interest: pv.interest, at: nowISO(), by, early: pv.early, ledgerIds },
      });
    });
  }

  /** 지급 완료 되돌리기 */
  async undoPayout(accountId: string, by: Actor) {
    await this.store.transaction(async (tx) => {
      const acc = await tx.get<BankAccount>(this.path('bankAccounts', accountId));
      if (!acc?.payout) throw new AppError('지급 기록이 없습니다.');
      const summary = (await tx.get<BankSummary>(this.path('summaries', 'bank'))) ?? { issuedInterest: 0, updatedAt: '' };
      const [principalId, interestId] = acc.payout.principal > 0 ? acc.payout.ledgerIds : [null, acc.payout.ledgerIds[0]];
      if (principalId) this.reversalWrite(tx, { id: principalId, amount: acc.payout.principal, from: 'bank', to: `slot:${acc.slotNo}`, bucket: 'bank' }, by, '지급 취소');
      if (interestId && acc.payout.interest > 0) {
        this.reversalWrite(tx, { id: interestId, amount: acc.payout.interest, from: 'issue', to: `slot:${acc.slotNo}`, bucket: 'bank' }, by, '이자 지급 취소');
        tx.set(this.path('summaries', 'bank'), { issuedInterest: summary.issuedInterest - acc.payout.interest, updatedAt: nowISO() } as BankSummary);
      }
      tx.update(this.path('bankAccounts', accountId), { status: 'open', payout: null });
    });
  }
}
