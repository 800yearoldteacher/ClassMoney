// 학생용(디지털 모드) 저장소: 학생 가입·승인·PIN 초기화, 통장, 자동이체, 학생끼리 임대료 보내기
import { todaySeoul, type ISODate } from '../domain/dates';
import { installmentState } from '../domain/savings';
import { seatRent } from '../domain/seats';
import { AppError, type ClassRepo } from './repo';
import { ID_FIELD, type WithId } from './store';
import type {
  AccountIndex,
  Actor,
  BankAccount,
  ClassCodeDoc,
  ClassDoc,
  JoinRequest,
  LedgerEntry,
  MemberDoc,
  ModuleDoc,
  RentTransfer,
  RoundsMeta,
  SeatMapDoc,
  Slot,
  Wallet,
} from './types';

const nowISO = () => new Date().toISOString();

/** 학생 가상 로그인 주소에 쓰는 이름: 학급코드-번호-세대 */
export function studentLoginName(classCode: string, slotNo: number, gen: number): string {
  return `s-${classCode.toLowerCase()}-${slotNo}-${gen}`;
}

/** 4자리 PIN을 Firebase 비밀번호(6자 이상)로: PIN + 학급별 고정 문자열 */
export function studentPassword(classCode: string, pin: string): string {
  return `${pin}#${classCode.toUpperCase()}`;
}

export function classCodePath(code: string) {
  return `classCodes/${code.trim().toUpperCase()}`;
}

/** 담당 직업 학생이 학생용 화면에서 쓸 모듈 종류 */
export function moduleRolesFor(jobId: string | null, modules: Pick<ModuleDoc, 'type' | 'placement' | 'jobIds'>[]): string[] {
  if (!jobId) return [];
  return modules
    .filter((m) => (m.placement === 'student' || m.placement === 'both') && m.jobIds.includes(jobId))
    .map((m) => m.type)
    .sort();
}

export class StudentRepo {
  constructor(readonly repo: ClassRepo) {}

  private get store() {
    return this.repo.store;
  }

  // ── 학급 코드 문서(로그인 전 공개) ─────────────────────

  /** 교사 화면이 열릴 때: 학급 코드 문서를 지금 번호 칸 상태에 맞춥니다(바뀐 것이 있을 때만 씀). */
  async syncClassCode(cls: ClassDoc, slots: Slot[]) {
    const path = classCodePath(cls.classCode);
    const cur = await this.store.get<ClassCodeDoc>(path);
    const states: ClassCodeDoc['states'] = {};
    for (const s of slots) states[String(s.no)] = s.uid && s.status === 'active' ? 'active' : 'none';
    const next: ClassCodeDoc = {
      classId: this.repo.classId,
      name: cls.name,
      studentCount: cls.studentCount,
      gens: cur?.gens ?? {},
      states,
      updatedAt: cur?.updatedAt ?? nowISO(),
    };
    const same =
      cur &&
      cur.classId === next.classId &&
      cur.name === next.name &&
      cur.studentCount === next.studentCount &&
      JSON.stringify(sortKeys(cur.states ?? {})) === JSON.stringify(sortKeys(states));
    if (!same) await this.store.set(path, { ...next, updatedAt: nowISO() });
  }

  // ── 가입 요청·승인 ─────────────────────────────────────

  joinPath(uid: string) {
    return this.repo.path('joins', uid);
  }

  /** 학생이 계정을 만든 직후 부릅니다. */
  static async requestJoin(repo: ClassRepo, uid: string, req: JoinRequest) {
    await repo.store.set(repo.path('joins', uid), req);
  }

  async approve(uid: string, join: JoinRequest, cls: ClassDoc, modules: Pick<ModuleDoc, 'type' | 'placement' | 'jobIds'>[]) {
    const slot = await this.store.get<Slot>(this.repo.path('slots', join.slotNo));
    if (!slot) throw new AppError('번호 칸을 찾을 수 없습니다.');
    // 이미 다른 계정이 연결된 번호면 그 계정을 먼저 끊습니다.
    if (slot.uid && slot.uid !== uid) await this.disconnect(slot.no, cls, false);
    const member: MemberDoc = {
      role: 'student',
      slotNo: join.slotNo,
      moduleRoles: moduleRolesFor(slot.jobId, modules),
      label: `${join.slotNo}번`,
      createdAt: nowISO(),
    };
    const index: AccountIndex = { classId: this.repo.classId, role: 'student', label: `${join.slotNo}번`, slotNo: join.slotNo };
    await this.store.set(this.repo.path('members', uid), member);
    await this.store.set(`accounts/${uid}`, index);
    await this.store.update(this.repo.path('slots', join.slotNo), { uid, status: 'active', nickname: join.nickname.trim() || slot.nickname });
    await this.store.update(classCodePath(cls.classCode), { [`states.${join.slotNo}`]: 'active', updatedAt: nowISO() });
    await this.store.remove(this.joinPath(uid));
  }

  reject(uid: string) {
    return this.store.remove(this.joinPath(uid));
  }

  /**
   * PIN 초기화(연결 끊기): 그 번호의 계정 연결을 풀고 세대를 하나 올립니다.
   * 학생은 같은 번호로 새 PIN을 정해 다시 가입하고, 교사가 다시 승인합니다. 별명·직업·통장은 그대로입니다.
   */
  async disconnect(slotNo: number, cls: ClassDoc, bumpGen = true) {
    const slot = await this.store.get<Slot>(this.repo.path('slots', slotNo));
    if (!slot) throw new AppError('번호 칸을 찾을 수 없습니다.');
    if (slot.uid) {
      await this.store.remove(this.repo.path('members', slot.uid));
      await this.store.remove(`accounts/${slot.uid}`);
    }
    await this.store.update(this.repo.path('slots', slotNo), { uid: null, status: slot.nickname ? 'active' : 'empty' });
    const code = await this.store.get<ClassCodeDoc>(classCodePath(cls.classCode));
    const gen = (code?.gens?.[String(slotNo)] ?? 0) + (bumpGen ? 1 : 0);
    if (code) await this.store.update(classCodePath(cls.classCode), { [`gens.${slotNo}`]: gen, [`states.${slotNo}`]: 'none', updatedAt: nowISO() });
  }

  /** 직업·모듈 담당이 바뀌면 학생 계정의 모듈 권한(moduleRoles)을 다시 맞춥니다(바뀐 학생만 씀). */
  async syncModuleRoles(members: WithId<MemberDoc>[], slots: Slot[], modules: Pick<ModuleDoc, 'type' | 'placement' | 'jobIds'>[]) {
    const bySlot = new Map(slots.map((s) => [s.no, s]));
    const ops: Promise<void>[] = [];
    for (const m of members) {
      if (m.role !== 'student' || m.slotNo === null) continue;
      const want = moduleRolesFor(bySlot.get(m.slotNo)?.jobId ?? null, modules);
      if (JSON.stringify([...(m.moduleRoles ?? [])].sort()) !== JSON.stringify(want)) {
        ops.push(this.store.update(this.repo.path('members', m.id), { moduleRoles: want }));
      }
    }
    await Promise.all(ops);
    return ops.length;
  }

  // ── 통장 ───────────────────────────────────────────────

  /** 교사가 통장에 넣거나 뺍니다(시작 자금, 상·벌 등). 음수면 뺍니다. */
  async adjust(slotNo: number, delta: number, memo: string, by: Actor) {
    if (!this.repo.digital) throw new AppError('디지털 모드에서만 통장을 씁니다.');
    if (!Number.isInteger(delta) || delta === 0) throw new AppError('금액을 정수로 입력해 주세요.');
    await this.store.transaction(async (tx) => {
      const who = `slot:${slotNo}`;
      this.repo.ledgerWrite(tx, {
        type: 'adjust',
        amount: Math.abs(delta),
        from: delta > 0 ? 'issue' : who,
        to: delta > 0 ? who : 'external',
        bucket: 'payroll',
        memo: memo.trim() || (delta > 0 ? '선생님이 넣음' : '선생님이 뺌'),
        createdBy: by,
      });
    });
  }

  /** 학생 한 명의 최근 거래(받은 것·보낸 것을 합쳐 최근 n개). 색인 없이 문서 ID(시간순) 순서로 읽습니다. */
  async recentLedger(slotNo: number, n = 20): Promise<WithId<LedgerEntry>[]> {
    const who = `slot:${slotNo}`;
    const opts = (field: 'from' | 'to') => ({ where: [{ field, op: '==' as const, value: who }], orderBy: { field: ID_FIELD }, limitToLast: n });
    const [out, inc] = await Promise.all([
      this.store.list<LedgerEntry>(this.repo.path('ledger'), opts('from')),
      this.store.list<LedgerEntry>(this.repo.path('ledger'), opts('to')),
    ]);
    return [...out, ...inc].sort((a, b) => b.id.localeCompare(a.id)).slice(0, n);
  }

  // ── 적금: 통장에서 넣기, 자동이체 ──────────────────────

  async setAutopay(accountId: string, on: boolean, amount: number) {
    await this.store.update(this.repo.path('bankAccounts', accountId), { autopay: on, autopayAmount: amount });
  }

  /**
   * 자동이체: 납입일이 된 적금 회차를 통장에서 넣습니다(회차마다 한 번, 멱등).
   * 잔액이 모자라면 넣지 않고 넘어갑니다. 다음 회차 날이 지나면 그 회차는 미납이 됩니다.
   * slotNo를 주면 그 학생 계좌만(학생 화면), 없으면 모든 학생(교사·학급 화면).
   */
  async runAutopay(today: ISODate = todaySeoul(), slotNo?: number): Promise<{ paid: number; short: number }> {
    if (!this.repo.digital) return { paid: 0, short: 0 };
    const where = [
      { field: 'autopay', op: '==' as const, value: true },
      { field: 'status', op: '==' as const, value: 'open' },
      ...(slotNo !== undefined ? [{ field: 'slotNo', op: '==' as const, value: slotNo }] : []),
    ];
    const accounts = await this.store.list<BankAccount>(this.repo.path('bankAccounts'), { where });
    let paid = 0;
    let short = 0;
    for (const acc of accounts) {
      if (acc.product.kind !== 'savings' || !acc.autopayAmount) continue;
      const dates = acc.installments.map((i) => i.dueDate);
      for (const ins of acc.installments) {
        if (ins.paid || ins.dueDate > today) continue;
        if (installmentState(dates, ins.n, acc.maturityDate, ins.paid, today) !== 'open') continue;
        try {
          await this.repo.recordInstallment(acc.id, ins.n, acc.autopayAmount, 'auto', today);
          paid++;
        } catch (e) {
          if (e instanceof AppError && /잔액/.test(e.message)) short++;
          else if (!(e instanceof AppError)) throw e;
        }
      }
    }
    return { paid, short };
  }

  // ── 학생끼리 임대료 보내기 ──────────────────────────────

  /** 지금 임대료 회차 ID(임대료 주기가 없으면 null) */
  async currentRentRound(): Promise<string | null> {
    const meta = await this.store.get<RoundsMeta>(this.repo.path('meta', 'rounds'));
    const ids = Object.values(meta?.currentRent ?? {});
    return ids.length ? ids.sort((a, b) => a.slice(-10).localeCompare(b.slice(-10)))[ids.length - 1] : null;
  }

  transferPath(roundId: string, seatId: string) {
    return this.repo.path('rentP2P', `${roundId}_${seatId}`);
  }

  /** 세입자 학생이 집주인 학생에게 이번 회차 임대료를 보냅니다(허용된 목적의 송금). */
  async sendRent(seatId: string, fromSlot: number, by: Actor): Promise<RentTransfer> {
    if (!this.repo.digital) throw new AppError('디지털 모드에서만 보낼 수 있습니다.');
    const [cls, roundId] = await Promise.all([this.repo.getClass(), this.currentRentRound()]);
    if (!cls) throw new AppError('학급 정보가 없습니다.');
    if (!roundId) throw new AppError('아직 임대료 회차가 없습니다. 선생님께 임대료 주기를 정해 달라고 해 주세요.');
    const path = this.transferPath(roundId, seatId);
    return this.store.transaction(async (tx) => {
      const map = await tx.get<SeatMapDoc>(this.repo.path('seatMap', 'main'));
      const seat = map?.seats?.[seatId];
      if (!map || !seat) throw new AppError('자리를 찾을 수 없습니다.');
      if (seat.tenant !== fromSlot) throw new AppError('내가 빌린 자리가 아닙니다.');
      if (seat.owner === null) throw new AppError('나라 자리 임대료는 임대료 판에서 냅니다.');
      if (await tx.get<RentTransfer>(path)) throw new AppError('이번 회차 임대료는 이미 보냈습니다.');
      const amount = seatRent(seat, map, cls.minUnit, cls.rounding);
      await this.repo.assertBalance(tx, fromSlot, amount, cls.currency);
      const ledgerId = this.repo.ledgerWrite(tx, {
        type: 'rent_p2p',
        amount,
        from: `slot:${fromSlot}`,
        to: `slot:${seat.owner}`,
        bucket: 'rent',
        refType: 'rentP2P',
        refId: `${roundId}_${seatId}`,
        memo: `${seat.no}번 자리 임대료`,
        createdBy: by,
      }, { lastRentRef: `${roundId}_${seatId}` }); // 보안 규칙이 이 기록으로 받는 학생 통장 증가를 확인합니다.
      const t: RentTransfer = { roundId, seatId, seatNo: seat.no, from: fromSlot, to: seat.owner, amount, ledgerId, at: nowISO() };
      tx.set(path, t);
      return t;
    });
  }

  listTransfers(roundId: string) {
    return this.store.list<RentTransfer>(this.repo.path('rentP2P'), { where: [{ field: 'roundId', op: '==', value: roundId }] });
  }

  readWallet(slotNo: number) {
    return this.store.get<Wallet>(this.repo.walletPath(slotNo));
  }
}

function sortKeys(o: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
}
