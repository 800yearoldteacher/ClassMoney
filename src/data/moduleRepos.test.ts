import { describe, expect, it } from 'vitest';
import { LocalStore } from './localStore';
import { DEFAULT_SNACK_CONFIG, RENT_SCHEDULE_ID, RentRepo, SeatRepo, SnackRepo, WorklogRepo } from './moduleRepos';
import { ClassRepo } from './repo';
import { STARTER_TEMPLATE } from './template';
import type { LedgerEntry, RentSummary, RoundDoc, RoundsMeta, SeatMapDoc, SnackDay, SnackItem, TreasurySummary, WorklogDay } from './types';

function memStore() {
  const m = new Map<string, string>();
  return new LocalStore({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }, 'test');
}

async function setup() {
  const store = memStore();
  const classId = await ClassRepo.createClass(store, 'teacher-1', STARTER_TEMPLATE, '1234', '2026-12-10');
  const repo = new ClassRepo(store, classId);
  return { store, repo };
}

const treasuryOf = async (repo: ClassRepo) => (await repo.store.get<TreasurySummary>(repo.path('treasury', 'summary')))!;

describe('업무 체크판', () => {
  it('하루 문서 하나에 했음 표시·지우기, 기간 조회', async () => {
    const { repo } = await setup();
    const w = new WorklogRepo(repo);
    await w.setDone('2026-12-14', 3, true, 'slot:1');
    await w.setDone('2026-12-14', 4, true, 'teacher');
    await w.setDone('2026-12-14', 3, false, 'teacher');
    await w.setDone('2026-12-15', 4, true, 'teacher');
    const day = await repo.store.get<WorklogDay>(w.dayPath('2026-12-14'));
    expect(Object.keys(day!.checks)).toEqual(['4']);
    expect((await w.listRange('2026-12-14', '2026-12-15')).length).toBe(2);
    expect((await w.listRange('2026-12-15', '2026-12-20')).length).toBe(1);
  });
});

describe('간식소', () => {
  it('판매: 재고·하루 요약, 구매 제한, 나라 금고 몫, 판매 취소', async () => {
    const { repo, store } = await setup();
    const s = new SnackRepo(repo);
    const a = await s.addItem({ name: '젤리', icon: '🍬', price: 30, stock: 3 }, 'slot:7', 0);
    const b = await s.addItem({ name: '과자', icon: '🍪', price: 20, stock: 5 }, 'slot:7', 1);
    const cfg = {
      ...DEFAULT_SNACK_CONFIG,
      revenueTo: 'split' as const,
      treasuryPercent: 50,
      limits: [
        { period: 'day' as const, scope: 'total' as const, max: 2 },
        { period: 'day' as const, scope: 'perItem' as const, max: 1 },
      ],
    };
    const sale1 = await s.sell(a, 5, cfg, 'slot:7', { date: '2026-12-14', windowIndex: null });
    await expect(s.sell(a, 5, cfg, 'slot:7', { date: '2026-12-14', windowIndex: null })).rejects.toThrow('구매 제한');
    await s.sell(b, 5, cfg, 'slot:7', { date: '2026-12-14', windowIndex: null });
    await expect(s.sell(b, 5, cfg, 'slot:7', { date: '2026-12-14', windowIndex: null })).rejects.toThrow('구매 제한');
    // 다음 날은 다시 살 수 있음
    await s.sell(a, 5, cfg, 'slot:7', { date: '2026-12-15', windowIndex: null });
    // 선생님은 제한을 넘겨 팔 수 있음
    await s.sell(a, 6, { ...cfg, limits: [{ period: 'day', scope: 'total', max: 0 }] }, 'teacher', { date: '2026-12-15', windowIndex: null, force: true });
    expect((await store.get<SnackItem>(s.itemPath(a)))!.stock).toBe(0);
    await expect(s.sell(a, 8, cfg, 'slot:7', { date: '2026-12-15', windowIndex: null })).rejects.toThrow('재고');
    const day = (await store.get<SnackDay>(s.dayPath('2026-12-14')))!;
    expect(day.count).toBe(2);
    expect(day.revenue).toBe(50);
    expect((await treasuryOf(repo)).income).toBe(15 + 10 + 15 + 15);

    await s.cancelSale(sale1, 'teacher');
    await expect(s.cancelSale(sale1, 'teacher')).rejects.toThrow('이미');
    expect((await store.get<SnackItem>(s.itemPath(a)))!.stock).toBe(1);
    const day2 = (await store.get<SnackDay>(s.dayPath('2026-12-14')))!;
    expect(day2.count).toBe(1);
    expect(day2.buys['5']).toEqual({ [b]: 1 });
    expect((await treasuryOf(repo)).income).toBe(40);
    const ledger = await store.list<LedgerEntry>(repo.path('ledger'));
    expect(ledger.filter((e) => e.type === 'reversal')).toHaveLength(1);
  });

  it('주 단위 제한과 기록만 함', async () => {
    const { repo } = await setup();
    const s = new SnackRepo(repo);
    const a = await s.addItem({ name: '젤리', icon: '🍬', price: 30, stock: 10 }, 'teacher', 0);
    const cfg = { ...DEFAULT_SNACK_CONFIG, limits: [{ period: 'week' as const, scope: 'total' as const, max: 2 }] };
    await s.sell(a, 1, cfg, 'teacher', { date: '2026-12-14', windowIndex: null }); // 월
    await s.sell(a, 1, cfg, 'teacher', { date: '2026-12-16', windowIndex: null }); // 수
    await expect(s.sell(a, 1, cfg, 'teacher', { date: '2026-12-18', windowIndex: null })).rejects.toThrow('구매 제한');
    await s.sell(a, 1, cfg, 'teacher', { date: '2026-12-21', windowIndex: null }); // 다음 주 월
    expect((await treasuryOf(repo)).income).toBe(0);
  });

  it('부가가치세: 모자란 만큼만 나라 금고에 넣고, 판매가 이어져도 기록은 남고, 취소하면 되돌림', async () => {
    const { repo, store } = await setup(); // 최소 금액 단위 5, 반올림
    const s = new SnackRepo(repo);
    const a = await s.addItem({ name: '젤리', icon: '🍬', price: 50, stock: 10 }, 'teacher', 0);
    const cfg = { ...DEFAULT_SNACK_CONFIG, vatOn: true, vatPercent: 10 };
    await s.sell(a, 1, cfg, 'teacher', { date: '2026-12-14', windowIndex: null });
    await s.sell(a, 2, cfg, 'teacher', { date: '2026-12-14', windowIndex: null }); // 매출 100 → 부가세 10
    await s.sell(a, 3, cfg, 'teacher', { date: '2026-12-15', windowIndex: null }); // 매출 50 → 5
    expect(await s.payVat(['2026-12-14', '2026-12-15', '2026-12-16'], cfg, 'teacher')).toBe(15);
    expect((await treasuryOf(repo)).income).toBe(15);
    await expect(s.payVat(['2026-12-14', '2026-12-15'], cfg, 'teacher')).rejects.toThrow('더 넣을');
    // 넣은 뒤에 더 팔면 그 차이만 넣음, 판매 기록이 부가세 기록을 지우지 않음
    await s.sell(a, 4, cfg, 'teacher', { date: '2026-12-14', windowIndex: null }); // 매출 150 → 15
    expect((await store.get<SnackDay>(s.dayPath('2026-12-14')))!.vat?.paid).toBe(10);
    expect(await s.payVat(['2026-12-14'], cfg, 'teacher')).toBe(5);
    expect((await treasuryOf(repo)).income).toBe(20);
    const vats = (await store.list<LedgerEntry>(repo.path('ledger'))).filter((e) => e.type === 'snack_vat');
    expect(vats.map((e) => e.amount).sort()).toEqual([10, 5, 5].sort());
    // 취소: 그날 넣은 부가세를 모두 되돌림
    await s.cancelVat('2026-12-14', 'teacher');
    expect((await treasuryOf(repo)).income).toBe(5);
    expect((await store.get<SnackDay>(s.dayPath('2026-12-14')))!.vat?.paid).toBe(0);
    await expect(s.cancelVat('2026-12-14', 'teacher')).rejects.toThrow('없습니다');
    // 매출이 모두 금고로 가는 설정이면 따로 넣지 않음
    await expect(s.payVat(['2026-12-14'], { ...cfg, revenueTo: 'treasury' }, 'teacher')).rejects.toThrow('따로');
  });

  it('바꾸기 요청 승인: 그사이 팔린 재고는 살림', async () => {
    const { repo, store } = await setup();
    const s = new SnackRepo(repo);
    const a = await s.addItem({ name: '젤리', icon: '🍬', price: 30, stock: 5 }, 'slot:7', 0);
    const item = (await store.get<SnackItem>(s.itemPath(a)))!;
    await s.requestChange(item, { name: '곰젤리', icon: '🍬', price: 35, stock: 10 }, 'slot:7');
    await s.sell(a, 2, DEFAULT_SNACK_CONFIG, 'slot:7', { date: '2026-12-14', windowIndex: null });
    const [change] = await store.list(repo.path('snackChanges'));
    await s.decideChange(change as never, true);
    const after = (await store.get<SnackItem>(s.itemPath(a)))!;
    expect(after.name).toBe('곰젤리');
    expect(after.price).toBe(35);
    expect(after.stock).toBe(4 + 5);
  });
});

describe('자리와 임대료', () => {
  async function withSeats() {
    const ctx = await setup();
    const seats = new SeatRepo(ctx.repo);
    await seats.saveLayout({
      width: 20,
      height: 14,
      teacherDesk: 'top',
      landmarks: {},
      seats: {
        a: { x: 1, y: 5, no: 1, owner: null, tenant: null, manualRent: null, prefCount: 0 },
        b: { x: 3, y: 5, no: 2, owner: null, tenant: null, manualRent: null, prefCount: 0 },
        c: { x: 5, y: 5, no: 3, owner: null, tenant: null, manualRent: null, prefCount: 0 },
      },
    });
    await seats.updateSeat('a', { tenant: 1, prefCount: 3 }); // 65
    await seats.updateSeat('b', { tenant: 2 }); // 50
    await seats.updateSeat('c', { owner: 3 }); // 학생 소유 → 나라 임대료 없음
    return { ...ctx, seats };
  }

  it('배치 저장은 소유·임대 정보를 살림, 나라 자리 판매와 되돌리기', async () => {
    const { repo, store, seats } = await withSeats();
    await seats.saveLayout({ width: 20, height: 14, teacherDesk: 'top', landmarks: {}, seats: { a: { x: 9, y: 5, no: 1, owner: null, tenant: null, manualRent: null, prefCount: 0 } } });
    const map = (await store.get<SeatMapDoc>(seats.mapPath))!;
    expect(map.seats.a).toMatchObject({ x: 9, tenant: 1, prefCount: 3 });
    expect(map.seats.b).toBeUndefined();
    const sold = await seats.sellNationSeat('a', 1, 'teacher');
    expect(sold.price).toBe(325);
    expect((await treasuryOf(repo)).income).toBe(325);
    const after = (await store.get<SeatMapDoc>(seats.mapPath))!;
    expect(after.seats.a.owner).toBe(1);
    expect(after.seats.a.tenant).toBeNull();
    await seats.undoSeatSale('a', 1, sold.ledgerId, sold.price, 'teacher');
    expect((await treasuryOf(repo)).income).toBe(0);
    expect((await store.get<SeatMapDoc>(seats.mapPath))!.seats.a.owner).toBeNull();
  });

  it('임대료 회차: 나라 자리 세입자만, 납부·못 냄·늦게 냄(연체료), 금고 포함 여부', async () => {
    const { repo, store } = await withSeats();
    const rent = new RentRepo(repo);
    await rent.ensureSchedule('2026-12-10'); // 매주 월요일
    await repo.saveInterestPolicy('late-rent', { name: '임대료 연체료', method: 'flatPerPeriod', amount: 5, compounding: 'simple', periodUnit: 'week' });
    await rent.saveConfig({ includeTreasury: false, lateFeeOn: true, lateFeePolicyId: 'late-rent' });
    expect(await repo.ensureRounds('2026-12-14')).toBe(3); // 월급·세금·임대료
    const meta = (await store.get<RoundsMeta>(repo.path('meta', 'rounds')))!;
    const rid = meta.currentRent![RENT_SCHEDULE_ID];
    const round = (await store.get<RoundDoc>(repo.path('rounds', rid)))!;
    expect(round.items['1'].amount).toBe(65);
    expect(round.items['2'].amount).toBe(50);
    expect(round.items['3']).toBeUndefined();

    await rent.mark(rid, 1, 'paid', 'slot:9', '2026-12-14');
    const sum1 = (await store.get<RentSummary>(repo.path('summaries', 'rent')))!;
    expect(sum1.collected).toBe(65);
    expect((await treasuryOf(repo)).income).toBe(0);

    // 다음 주: 지난 회차의 안 낸 학생은 자동 '못 냄'
    await repo.ensureRounds('2026-12-21');
    const closed = (await store.get<RoundDoc>(repo.path('rounds', rid)))!;
    expect(closed.closedAt).not.toBeNull();
    expect(closed.items['2'].status).toBe('arrears');
    await expect(rent.mark(rid, 2, 'due', 'teacher', '2026-12-28')).rejects.toThrow('지난 회차');
    // 2주 뒤 늦게 냄 → 주마다 5 = 10
    await rent.mark(rid, 2, 'paid', 'teacher', '2026-12-28');
    const late = (await store.get<RoundDoc>(repo.path('rounds', rid)))!.items['2'];
    expect(late.lateFee).toBe(10);
    expect((await store.get<RentSummary>(repo.path('summaries', 'rent')))!.collected).toBe(65 + 60);
    // 되돌리기: 못 냄으로
    await rent.mark(rid, 2, 'arrears', 'teacher', '2026-12-28');
    expect((await store.get<RentSummary>(repo.path('summaries', 'rent')))!.collected).toBe(65);

    // 나라 금고 포함으로 바꾸면 새 납부부터 금고 수입
    await rent.saveConfig({ includeTreasury: true, lateFeeOn: false, lateFeePolicyId: 'late-rent' });
    await rent.mark(rid, 2, 'paid', 'teacher', '2026-12-28');
    expect((await treasuryOf(repo)).income).toBe(50);
    // 처음 납부는 따로 모은 돈 칸에서 취소됨
    await rent.mark(rid, 1, 'arrears', 'teacher', '2026-12-28');
    expect((await store.get<RentSummary>(repo.path('summaries', 'rent')))!.collected).toBe(0);
    expect((await treasuryOf(repo)).income).toBe(50);
  });
});

describe('자리 배치 보관', () => {
  it('지금 배치를 이름 붙여 보관하고, 목록·지우기를 합니다', async () => {
    const { repo } = await setup();
    const seats = new SeatRepo(repo);
    const map = {
      width: 20,
      height: 14,
      teacherDesk: 'top' as const,
      seats: {
        a: { x: 1, y: 5, no: 1, owner: 3, tenant: 4, manualRent: null, prefCount: 0 },
        b: { x: 3, y: 5, no: 2, owner: null, tenant: null, manualRent: null, prefCount: 0 },
      },
      landmarks: { t: { type: 'tv' as const, label: 'TV', x: 8, y: 0, w: 3, h: 0.8, pref: 2 } },
    };
    const id1 = await seats.saveAs('1학기 배치', map);
    const id2 = await seats.saveAs('', map);
    const list = await seats.listSaved();
    expect(Object.keys(list).sort()).toEqual([id1, id2].sort());
    expect(list[id1].name).toBe('1학기 배치');
    expect(list[id2].name).toBe('이름 없는 배치');
    // 앉은 학생 = 세입자가 있으면 세입자
    expect(list[id1].seats.a.occupant).toBe(4);
    expect(list[id1].seats.b.occupant).toBeNull();
    expect(list[id1].landmarks.t.pref).toBe(2);
    await seats.removeSaved(id1);
    expect(Object.keys(await seats.listSaved())).toEqual([id2]);
  });
});
