// 자리 경매 저장소: 나라 자리를 '사기'(주인) 또는 '빌리기'(세입자·임대료)로 경매합니다.
// 사기 낙찰: 낙찰가를 장부(학생 → 나라 금고)와 나라 금고 수입에 남기고 주인을 바꿉니다.
// 빌리기 낙찰: 세입자를 바꾸고 임대료를 낙찰가로 정합니다(돈은 임대료 회차에서 냄).
import { AppError, type ClassRepo } from './repo';
import type { WithId } from './store';
import type { Actor, AuctionBid, AuctionDoc, SeatMapDoc } from './types';

const nowISO = () => new Date().toISOString();

/** 다음에 부를 수 있는 가장 낮은 값 */
export function minNextBid(a: Pick<AuctionDoc, 'bids' | 'startPrice' | 'step'>): number {
  const top = a.bids[a.bids.length - 1];
  return top ? top.amount + a.step : a.startPrice;
}

export class AuctionRepo {
  constructor(private readonly repo: ClassRepo) {}

  path(id: string) {
    return this.repo.path('auctions', id);
  }
  get mapPath() {
    return this.repo.path('seatMap', 'main');
  }

  async open(seatId: string, kind: AuctionDoc['kind'], startPrice: number, step: number, by: Actor): Promise<string> {
    const cls = await this.repo.getClass();
    if (!cls) throw new AppError('학급 정보가 없습니다.');
    for (const [v, label] of [
      [startPrice, '시작 가격'],
      [step, '한 번에 올리는 값'],
    ] as const) {
      if (!Number.isInteger(v) || v < cls.minUnit || v % cls.minUnit !== 0) throw new AppError(`${label}은 ${cls.minUnit}${cls.currency} 단위로 적어 주세요.`);
    }
    const open = await this.repo.store.list<AuctionDoc>(this.repo.path('auctions'), { where: [{ field: 'status', op: '==', value: 'open' }] });
    if (open.some((a) => a.seatId === seatId)) throw new AppError('이 자리는 이미 경매 중입니다.');
    const map = await this.repo.store.get<SeatMapDoc>(this.mapPath);
    const seat = map?.seats?.[seatId];
    if (!seat) throw new AppError('자리를 찾을 수 없습니다.');
    if (seat.owner !== null) throw new AppError('나라 소유 자리만 경매할 수 있습니다.');
    const id = this.repo.store.newId();
    const doc: AuctionDoc = {
      seatId,
      seatNo: seat.no,
      kind,
      startPrice,
      step,
      bids: [],
      status: 'open',
      winner: null,
      price: null,
      ledgerId: null,
      before: null,
      createdBy: by,
      createdAt: nowISO(),
      closedAt: null,
    };
    await this.repo.store.set(this.path(id), doc);
    return id;
  }

  async bid(id: string, slotNo: number, amount: number, by: Actor) {
    const cls = await this.repo.getClass();
    if (!cls) throw new AppError('학급 정보가 없습니다.');
    await this.repo.store.transaction(async (tx) => {
      const a = await tx.get<AuctionDoc>(this.path(id));
      if (!a || a.status !== 'open') throw new AppError('진행 중인 경매가 아닙니다.');
      const min = minNextBid(a);
      if (!Number.isInteger(amount) || amount % cls.minUnit !== 0) throw new AppError(`${cls.minUnit}${cls.currency} 단위로 불러 주세요.`);
      if (amount < min) throw new AppError(`${min}${cls.currency} 이상 불러야 합니다.`);
      const top = a.bids[a.bids.length - 1];
      if (top?.slotNo === slotNo) throw new AppError('이미 가장 높게 부른 친구입니다.');
      // 디지털 모드 사기 경매: 통장에 부른 값이 있어야 합니다.
      if (a.kind === 'buy') await this.repo.assertBalance(tx, slotNo, amount, cls.currency);
      const b: AuctionBid = { slotNo, amount, by, at: nowISO() };
      tx.update(this.path(id), { bids: [...a.bids, b] });
    });
  }

  /** 마지막으로 부른 값 지우기(잘못 눌렀을 때) */
  async undoBid(id: string) {
    await this.repo.store.transaction(async (tx) => {
      const a = await tx.get<AuctionDoc>(this.path(id));
      if (!a || a.status !== 'open' || a.bids.length === 0) throw new AppError('지울 값이 없습니다.');
      tx.update(this.path(id), { bids: a.bids.slice(0, -1) });
    });
  }

  /** 낙찰(망치 땅!): 가장 높게 부른 친구에게. 부른 친구가 없으면 유찰로 닫습니다. */
  async close(id: string, by: Actor): Promise<WithId<AuctionDoc>> {
    const cls = await this.repo.getClass();
    if (!cls) throw new AppError('학급 정보가 없습니다.');
    await this.repo.store.transaction(async (tx) => {
      const a = await tx.get<AuctionDoc>(this.path(id));
      if (!a || a.status !== 'open') throw new AppError('진행 중인 경매가 아닙니다.');
      const top = a.bids[a.bids.length - 1];
      if (!top) {
        tx.update(this.path(id), { status: 'closed', closedAt: nowISO() });
        return;
      }
      const map = await tx.get<SeatMapDoc>(this.mapPath);
      const seat = map?.seats?.[a.seatId];
      if (!map || !seat) throw new AppError('자리를 찾을 수 없습니다.');
      if (seat.owner !== null) throw new AppError('경매 중에 자리 주인이 바뀌었습니다. 경매를 취소해 주세요.');
      const treasury = a.kind === 'buy' ? await this.repo.readTreasury(tx) : null;
      if (a.kind === 'buy') await this.repo.assertBalance(tx, top.slotNo, top.amount, cls.currency);
      const before = { owner: seat.owner, tenant: seat.tenant, auctionRent: seat.auctionRent ?? null };
      let ledgerId: string | null = null;
      const s = `seats.${a.seatId}`;
      if (a.kind === 'buy' && treasury) {
        ledgerId = this.repo.ledgerWrite(tx, {
          type: 'auction',
          amount: top.amount,
          from: `slot:${top.slotNo}`,
          to: 'treasury',
          bucket: 'treasury',
          refType: 'auction',
          refId: id,
          memo: `${seat.no}번 자리 경매 낙찰(사기)`,
          createdBy: by,
        });
        this.repo.writeTreasury(tx, treasury, top.amount, 0);
        tx.update(this.mapPath, { [`${s}.owner`]: top.slotNo, [`${s}.tenant`]: seat.tenant === top.slotNo ? null : seat.tenant, updatedAt: nowISO() });
      } else {
        tx.update(this.mapPath, { [`${s}.tenant`]: top.slotNo, [`${s}.auctionRent`]: top.amount, updatedAt: nowISO() });
      }
      tx.update(this.path(id), { status: 'closed', winner: top.slotNo, price: top.amount, ledgerId, before, closedAt: nowISO() });
    });
    const after = await this.repo.store.get<AuctionDoc>(this.path(id));
    return after!;
  }

  /** 낙찰 되돌리기: 자리를 경매 전으로 돌리고(사기면 장부에 취소 기록) 다시 '진행 중'으로 */
  async undoClose(id: string, by: Actor) {
    await this.repo.store.transaction(async (tx) => {
      const a = await tx.get<AuctionDoc>(this.path(id));
      if (!a || a.status !== 'closed') throw new AppError('낙찰된 경매가 아닙니다.');
      if (a.winner !== null && a.before) {
        const map = await tx.get<SeatMapDoc>(this.mapPath);
        const seat = map?.seats?.[a.seatId];
        if (!seat) throw new AppError('자리를 찾을 수 없습니다.');
        const changed = a.kind === 'buy' ? seat.owner !== a.winner : seat.tenant !== a.winner;
        if (changed) throw new AppError('그 뒤에 자리 주인·세입자가 바뀌어 되돌릴 수 없습니다.');
        const treasury = a.kind === 'buy' && a.ledgerId ? await this.repo.readTreasury(tx) : null;
        if (treasury && a.ledgerId && a.price !== null) {
          this.repo.reversalWrite(tx, { id: a.ledgerId, amount: a.price, from: `slot:${a.winner}`, to: 'treasury', bucket: 'treasury' }, by, `${a.seatNo}번 자리 경매 낙찰 취소`);
          this.repo.writeTreasury(tx, treasury, -a.price, 0);
        }
        const s = `seats.${a.seatId}`;
        tx.update(this.mapPath, { [`${s}.owner`]: a.before.owner, [`${s}.tenant`]: a.before.tenant, [`${s}.auctionRent`]: a.before.auctionRent, updatedAt: nowISO() });
      }
      tx.update(this.path(id), { status: 'open', winner: null, price: null, ledgerId: null, before: null, closedAt: null });
    });
  }

  async cancel(id: string) {
    await this.repo.store.transaction(async (tx) => {
      const a = await tx.get<AuctionDoc>(this.path(id));
      if (!a || a.status !== 'open') throw new AppError('진행 중인 경매만 취소할 수 있습니다.');
      tx.update(this.path(id), { status: 'cancelled', closedAt: nowISO() });
    });
  }

  /** 최근 끝난 경매(필요할 때만 읽음) */
  async recentClosed(n = 20): Promise<WithId<AuctionDoc>[]> {
    const list = await this.repo.store.list<AuctionDoc>(this.repo.path('auctions'), { where: [{ field: 'status', op: '==', value: 'closed' }] });
    return list.sort((x, y) => (y.closedAt ?? '').localeCompare(x.closedAt ?? '')).slice(0, n);
  }
}
