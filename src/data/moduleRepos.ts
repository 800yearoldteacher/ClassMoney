// 1-B단계 모듈 저장소: 업무 체크, 간식소, 자리, 임대료
// 장부·나라 금고 쓰기는 ClassRepo의 함수만 거칩니다.
import { datesBetween, maxDate, todaySeoul, weekRange, type ISODate } from '../domain/dates';
import { lateFeeTotal } from '../domain/interest';
import { seatRent, seatSalePrice } from '../domain/seats';
import { describeLimit, revenueSplit, vatOf, violatedLimit, type BuyCounts } from '../domain/snack';
import { AppError, type ClassRepo } from './repo';
import { DELETE_FIELD, type WithId } from './store';
import type {
  Actor,
  InterestPolicyDoc,
  LedgerBucket,
  RentConfig,
  RentSummary,
  RoundDoc,
  RoundItem,
  RoundItemStatus,
  Seat,
  SeatMapDoc,
  SavedLayout,
  SavedLayoutsDoc,
  SnackChange,
  SnackConfig,
  SnackDay,
  SnackItem,
  SnackItemFields,
  SnackOrder,
  SnackOrderStatus,
  SnackSale,
  WorklogDay,
} from './types';

const nowISO = () => new Date().toISOString();

// ── 업무 체크판 ──────────────────────────────────────────

export class WorklogRepo {
  constructor(private readonly repo: ClassRepo) {}

  dayPath(date: ISODate) {
    return this.repo.path('worklog', date);
  }

  /** '했음' 표시를 켜고 끕니다. done이 true면 표시, false면 지움 */
  async setDone(date: ISODate, slotNo: number, done: boolean, by: Actor) {
    const path = this.dayPath(date);
    await this.repo.store.transaction(async (tx) => {
      const day = await tx.get<WorklogDay>(path);
      if (!day) {
        if (!done) return;
        tx.set(path, { date, checks: { [String(slotNo)]: { by, at: nowISO() } } } as WorklogDay);
        return;
      }
      tx.update(path, { [`checks.${slotNo}`]: done ? { by, at: nowISO() } : DELETE_FIELD });
    });
  }

  /** 기간의 기록(성실성 기록 조회용). 날짜 하나에 문서 하나라 기간이 길어도 읽기가 적습니다. */
  listRange(from: ISODate, to: ISODate) {
    return this.repo.store.list<WorklogDay>(this.repo.path('worklog'), {
      where: [
        { field: 'date', op: '>=', value: from },
        { field: 'date', op: '<=', value: to },
      ],
    });
  }
}

// ── 간식소 ──────────────────────────────────────────────

export const DEFAULT_SNACK_CONFIG: SnackConfig = { windows: [], limits: [], revenueTo: 'record', treasuryPercent: 50, lowStock: 2, vatOn: false, vatPercent: 10 };

function emptyDay(date: ISODate): SnackDay {
  return { date, count: 0, revenue: 0, buys: {}, wbuys: {} };
}

function cleanFields(f: SnackItemFields): SnackItemFields {
  const name = f.name.trim();
  if (!name) throw new AppError('물건 이름을 적어 주세요.');
  if (!Number.isInteger(f.price) || f.price < 0) throw new AppError('가격은 0 이상의 정수로 적어 주세요.');
  if (!Number.isInteger(f.stock) || f.stock < 0) throw new AppError('재고는 0 이상의 정수로 적어 주세요.');
  return { name, icon: f.icon.trim() || '🍪', price: f.price, stock: f.stock };
}

export interface SellOptions {
  date?: ISODate;
  windowIndex: number | null;
  /** 판매 시간·구매 제한을 넘어도 선생님이 팔기로 함 */
  force?: boolean;
}

export class SnackRepo {
  constructor(private readonly repo: ClassRepo) {}

  get configPath() {
    return this.repo.path('config', 'snack');
  }

  saveConfig(cfg: SnackConfig) {
    return this.repo.store.set(this.configPath, cfg);
  }

  itemPath(id: string) {
    return this.repo.path('snackItems', id);
  }

  dayPath(date: ISODate) {
    return this.repo.path('snackDays', date);
  }

  /** 새 물건 등록(간식소 학생도 바로 등록할 수 있음) */
  async addItem(fields: SnackItemFields, by: Actor, order: number): Promise<string> {
    const f = cleanFields(fields);
    const id = this.repo.store.newId();
    const item: SnackItem = { ...f, active: true, order, createdBy: by, createdAt: nowISO(), updatedAt: nowISO() };
    await this.repo.store.set(this.itemPath(id), item);
    return id;
  }

  /** 선생님이 바로 고침 */
  async updateItem(id: string, data: Partial<SnackItemFields & { active: boolean; order: number }>) {
    const cur = await this.repo.store.get<SnackItem>(this.itemPath(id));
    if (!cur) throw new AppError('물건을 찾을 수 없습니다.');
    const merged = cleanFields({ name: cur.name, icon: cur.icon, price: cur.price, stock: cur.stock, ...data });
    await this.repo.store.update(this.itemPath(id), { ...data, ...merged, updatedAt: nowISO() });
  }

  /** 간식소 학생이 이미 등록한 물건을 바꾸려 하면 승인 대기함으로 보냅니다. */
  async requestChange(item: WithId<SnackItem>, after: SnackItemFields, by: Actor) {
    const f = cleanFields(after);
    const before: SnackItemFields = { name: item.name, icon: item.icon, price: item.price, stock: item.stock };
    if (JSON.stringify(before) === JSON.stringify(f)) throw new AppError('바뀐 내용이 없습니다.');
    const change: SnackChange = { itemId: item.id, itemName: item.name, before, after: f, by, at: nowISO(), status: 'pending', decidedAt: null };
    await this.repo.store.set(this.repo.path('snackChanges', this.repo.store.newId()), change);
  }

  /** 승인: 승인하는 순간의 재고 변화(판매로 줄어든 만큼)는 그대로 살립니다. */
  async decideChange(change: WithId<SnackChange>, approve: boolean) {
    await this.repo.store.transaction(async (tx) => {
      const cur = await tx.get<SnackChange>(this.repo.path('snackChanges', change.id));
      if (!cur || cur.status !== 'pending') throw new AppError('이미 처리한 요청입니다.');
      const item = await tx.get<SnackItem>(this.itemPath(change.itemId));
      if (approve) {
        if (!item) throw new AppError('물건이 지워져 승인할 수 없습니다.');
        const stockDelta = cur.after.stock - cur.before.stock;
        tx.update(this.itemPath(change.itemId), {
          name: cur.after.name,
          icon: cur.after.icon,
          price: cur.after.price,
          stock: Math.max(0, item.stock + stockDelta),
          updatedAt: nowISO(),
        });
      }
      tx.update(this.repo.path('snackChanges', change.id), { status: approve ? 'approved' : 'rejected', decidedAt: nowISO() });
    });
  }

  /** 학생 한 명이 이번 날·주·판매 시간에 이미 산 개수 */
  private countsFrom(days: (SnackDay | null)[], today: SnackDay, slotNo: number, windowIndex: number | null): BuyCounts {
    const key = String(slotNo);
    const week: Record<string, number> = {};
    for (const d of days) {
      for (const [item, n] of Object.entries(d?.buys?.[key] ?? {})) week[item] = (week[item] ?? 0) + n;
    }
    return {
      day: { ...(today.buys?.[key] ?? {}) },
      week,
      window: windowIndex === null ? {} : { ...(today.wbuys?.[String(windowIndex)]?.[key] ?? {}) },
    };
  }

  /** 팔기: 재고 1 줄이고, 하루 요약과 (설정에 따라) 나라 금고 수입을 남깁니다. */
  async sell(itemId: string, buyer: number, cfg: SnackConfig, by: Actor, opts: SellOptions): Promise<string> {
    const date = opts.date ?? todaySeoul();
    const cls = await this.repo.getClass();
    if (!cls) throw new AppError('학급 정보가 없습니다.');
    const needWeek = cfg.limits.some((l) => l.period === 'week');
    const weekDates = needWeek ? datesBetween(weekRange(date).start, date).filter((d) => d !== date) : [];
    const saleId = this.repo.store.newId();
    await this.repo.store.transaction(async (tx) => {
      const item = await tx.get<SnackItem>(this.itemPath(itemId));
      if (!item || !item.active) throw new AppError('팔 수 없는 물건입니다.');
      if (item.stock <= 0) throw new AppError(`${item.name} 재고가 없습니다.`);
      const today = (await tx.get<SnackDay>(this.dayPath(date))) ?? emptyDay(date);
      const others = await Promise.all(weekDates.map((d) => tx.get<SnackDay>(this.dayPath(d))));
      if (!opts.force) {
        const counts = this.countsFrom([...others, today], today, buyer, opts.windowIndex);
        const v = violatedLimit(cfg.limits, counts, itemId, opts.windowIndex);
        if (v) throw new AppError(`구매 제한을 넘습니다: ${describeLimit(v)}`);
      }
      const treasury = await this.repo.readTreasury(tx);
      const split = revenueSplit(item.price, cfg.revenueTo, cfg.treasuryPercent, cls.minUnit, cls.rounding);
      let ledgerId: string | null = null;
      if (split.treasury > 0) {
        ledgerId = this.repo.ledgerWrite(tx, {
          type: 'snack_sale',
          amount: split.treasury,
          from: `slot:${buyer}`,
          to: 'treasury',
          bucket: 'treasury',
          refType: 'snackSale',
          refId: saleId,
          memo: `간식소 ${item.name}`,
          date,
          createdBy: by,
        });
        this.repo.writeTreasury(tx, treasury, split.treasury, 0);
      }
      const sale: SnackSale = {
        itemId,
        itemName: item.name,
        icon: item.icon,
        price: item.price,
        buyer,
        date,
        windowIndex: opts.windowIndex,
        by,
        at: nowISO(),
        treasuryAmount: split.treasury,
        ledgerId,
        cancelledAt: null,
        cancelledBy: null,
      };
      tx.set(this.repo.path('snackSales', saleId), sale);
      tx.update(this.itemPath(itemId), { stock: item.stock - 1, updatedAt: nowISO() });
      const key = String(buyer);
      const next: SnackDay = structuredClone({ ...emptyDay(date), ...today });
      next.count += 1;
      next.revenue += item.price;
      next.buys[key] = { ...(next.buys[key] ?? {}), [itemId]: (next.buys[key]?.[itemId] ?? 0) + 1 };
      if (opts.windowIndex !== null) {
        const w = String(opts.windowIndex);
        next.wbuys[w] = { ...(next.wbuys[w] ?? {}) };
        next.wbuys[w][key] = { ...(next.wbuys[w][key] ?? {}), [itemId]: (next.wbuys[w][key]?.[itemId] ?? 0) + 1 };
      }
      const { id: _drop, ...plain } = next as SnackDay & { id?: string };
      void _drop;
      tx.set(this.dayPath(date), plain);
    });
    return saleId;
  }

  /** 판매 취소: 판매 기록에 취소 표시, 재고·요약·나라 금고를 되돌립니다(장부에는 취소 기록). */
  async cancelSale(saleId: string, by: Actor) {
    await this.repo.store.transaction(async (tx) => {
      const sale = await tx.get<SnackSale>(this.repo.path('snackSales', saleId));
      if (!sale || sale.cancelledAt) throw new AppError('이미 취소한 판매입니다.');
      const item = await tx.get<SnackItem>(this.itemPath(sale.itemId));
      const day = (await tx.get<SnackDay>(this.dayPath(sale.date))) ?? emptyDay(sale.date);
      const treasury = await this.repo.readTreasury(tx);
      if (sale.ledgerId && sale.treasuryAmount > 0) {
        this.repo.reversalWrite(tx, { id: sale.ledgerId, amount: sale.treasuryAmount, from: `slot:${sale.buyer}`, to: 'treasury', bucket: 'treasury' }, by, `간식소 판매 취소: ${sale.itemName}`);
        this.repo.writeTreasury(tx, treasury, -sale.treasuryAmount, 0);
      }
      if (item) tx.update(this.itemPath(sale.itemId), { stock: item.stock + 1, updatedAt: nowISO() });
      const key = String(sale.buyer);
      const next: SnackDay = structuredClone({ ...emptyDay(sale.date), ...day });
      next.count = Math.max(0, next.count - 1);
      next.revenue = Math.max(0, next.revenue - sale.price);
      const dec = (m: Record<string, number> | undefined) => {
        if (!m) return;
        m[sale.itemId] = Math.max(0, (m[sale.itemId] ?? 0) - 1);
        if (m[sale.itemId] === 0) delete m[sale.itemId];
      };
      dec(next.buys[key]);
      if (sale.windowIndex !== null) dec(next.wbuys[String(sale.windowIndex)]?.[key]);
      const { id: _drop, ...plain } = next as SnackDay & { id?: string };
      void _drop;
      tx.set(this.dayPath(sale.date), plain);
      tx.update(this.repo.path('snackSales', saleId), { cancelledAt: nowISO(), cancelledBy: by });
    });
  }

  /**
   * 부가가치세를 나라 금고에 넣기: 날짜마다 (그날 매출의 부가세 − 이미 넣은 부가세)가 0보다 크면 그만큼 넣습니다.
   * 같은 날을 여러 번 눌러도 모자란 만큼만 더 넣으므로 두 번 들어가지 않습니다. 넣은 합계를 돌려줍니다.
   */
  async payVat(dates: ISODate[], cfg: SnackConfig, by: Actor): Promise<number> {
    if (cfg.revenueTo === 'treasury') throw new AppError('매출이 모두 나라 금고로 들어가므로 부가세를 따로 넣지 않습니다.');
    const cls = await this.repo.getClass();
    if (!cls) throw new AppError('학급 정보가 없습니다.');
    let total = 0;
    await this.repo.store.transaction(async (tx) => {
      total = 0;
      const unique = [...new Set(dates)];
      const days = await Promise.all(unique.map((d) => tx.get<SnackDay>(this.dayPath(d))));
      const treasury = await this.repo.readTreasury(tx);
      unique.forEach((date, i) => {
        const day = days[i];
        if (!day) return;
        const paid = day.vat?.paid ?? 0;
        const diff = vatOf(day.revenue, cfg.vatPercent, cls.minUnit, cls.rounding) - paid;
        if (diff <= 0) return;
        const id = this.repo.ledgerWrite(tx, {
          type: 'snack_vat',
          amount: diff,
          from: 'snack',
          to: 'treasury',
          bucket: 'treasury',
          refType: 'snackDay',
          refId: date,
          memo: `간식소 부가세(${date.slice(5).replace('-', '/')} 매출 ${day.revenue})`,
          date,
          createdBy: by,
        });
        tx.update(this.dayPath(date), { vat: { paid: paid + diff, entries: [...(day.vat?.entries ?? []), { id, amount: diff }] } });
        total += diff;
      });
      if (total > 0) this.repo.writeTreasury(tx, treasury, total, 0);
    });
    if (total === 0) throw new AppError('나라 금고에 더 넣을 부가세가 없습니다.');
    return total;
  }

  /** 그날 넣은 부가세를 모두 취소합니다(장부에는 취소 기록). 판매 취소로 매출이 줄었을 때 취소 후 다시 넣습니다. */
  async cancelVat(date: ISODate, by: Actor) {
    await this.repo.store.transaction(async (tx) => {
      const day = await tx.get<SnackDay>(this.dayPath(date));
      if (!day?.vat?.entries.length) throw new AppError('이날 넣은 부가세가 없습니다.');
      const treasury = await this.repo.readTreasury(tx);
      for (const e of day.vat.entries) {
        this.repo.reversalWrite(tx, { id: e.id, amount: e.amount, from: 'snack', to: 'treasury', bucket: 'treasury' }, by, `간식소 부가세 취소(${date.slice(5).replace('-', '/')})`);
      }
      this.repo.writeTreasury(tx, treasury, -day.vat.paid, 0);
      tx.update(this.dayPath(date), { vat: { paid: 0, entries: [] } });
    });
  }

  listSales(date: ISODate) {
    return this.repo.store.list<SnackSale>(this.repo.path('snackSales'), { where: [{ field: 'date', op: '==', value: date }] });
  }

  listDays(from: ISODate, to: ISODate) {
    return this.repo.store.list<SnackDay>(this.repo.path('snackDays'), {
      where: [
        { field: 'date', op: '>=', value: from },
        { field: 'date', op: '<=', value: to },
      ],
    });
  }

  async addOrder(name: string, qty: number, memo: string, by: Actor) {
    if (!name.trim()) throw new AppError('무엇이 필요한지 적어 주세요.');
    if (!Number.isInteger(qty) || qty <= 0) throw new AppError('수량은 1 이상으로 적어 주세요.');
    const order: SnackOrder = { name: name.trim(), qty, memo: memo.trim(), by, at: nowISO(), status: 'requested', itemId: null, updatedAt: nowISO() };
    await this.repo.store.set(this.repo.path('snackOrders', this.repo.store.newId()), order);
  }

  setOrderStatus(orderId: string, status: SnackOrderStatus) {
    return this.repo.store.update(this.repo.path('snackOrders', orderId), { status, updatedAt: nowISO() });
  }

  /** 구매 완료 → 재고 입고 */
  async receiveOrder(orderId: string, itemId: string, qty: number) {
    if (!Number.isInteger(qty) || qty <= 0) throw new AppError('들어온 수량을 적어 주세요.');
    await this.repo.store.transaction(async (tx) => {
      const item = await tx.get<SnackItem>(this.itemPath(itemId));
      if (!item) throw new AppError('물건을 찾을 수 없습니다.');
      tx.update(this.itemPath(itemId), { stock: item.stock + qty, updatedAt: nowISO() });
      tx.update(this.repo.path('snackOrders', orderId), { status: 'bought', itemId, updatedAt: nowISO() });
    });
  }
}

// ── 자리 ────────────────────────────────────────────────

export const DEFAULT_SEAT_MAP: SeatMapDoc = {
  width: 20,
  height: 14,
  teacherDesk: 'top',
  seats: {},
  landmarks: {},
  priceMode: 'survey',
  baseRent: 50,
  perPref: 5,
  perPoint: 10,
  saleMultiplier: 5,
  showEmpty: true,
  updatedAt: '',
};

export class SeatRepo {
  constructor(private readonly repo: ClassRepo) {}

  get mapPath() {
    return this.repo.path('seatMap', 'main');
  }

  /** 배치 편집 저장: 자리 위치·번호와 기준물만 바꾸고, 소유·임대 정보는 지금 저장된 값을 살립니다. */
  async saveLayout(layout: Pick<SeatMapDoc, 'width' | 'height' | 'teacherDesk' | 'seats' | 'landmarks'>) {
    await this.repo.store.transaction(async (tx) => {
      const cur = (await tx.get<SeatMapDoc>(this.mapPath)) ?? DEFAULT_SEAT_MAP;
      const seats: Record<string, Seat> = {};
      for (const [id, s] of Object.entries(layout.seats)) {
        const old = cur.seats?.[id];
        seats[id] = { ...s, owner: old?.owner ?? s.owner ?? null, tenant: old?.tenant ?? s.tenant ?? null, manualRent: old?.manualRent ?? s.manualRent ?? null, prefCount: old?.prefCount ?? s.prefCount ?? 0 };
      }
      const { id: _drop, ...base } = cur as SeatMapDoc & { id?: string };
      void _drop;
      tx.set(this.mapPath, { ...DEFAULT_SEAT_MAP, ...base, ...layout, seats, updatedAt: nowISO() } as SeatMapDoc);
    });
  }

  get savedPath() {
    return this.repo.path('seatMap', 'saved');
  }

  /** 저장한 배치 목록(구독하지 않고 필요할 때 한 번 읽습니다) */
  async listSaved(): Promise<Record<string, SavedLayout>> {
    const d = await this.repo.store.get<SavedLayoutsDoc>(this.savedPath);
    return d?.layouts ?? {};
  }

  /** 지금 배치를 이름 붙여 저장합니다. */
  async saveAs(name: string, map: Pick<SeatMapDoc, 'width' | 'height' | 'teacherDesk' | 'seats' | 'landmarks'>): Promise<string> {
    const id = this.repo.store.newId();
    const seats: SavedLayout['seats'] = {};
    for (const [sid, s] of Object.entries(map.seats)) seats[sid] = { x: s.x, y: s.y, no: s.no, occupant: s.tenant ?? s.owner ?? null };
    const layout: SavedLayout = { name: name.trim() || '이름 없는 배치', savedAt: nowISO(), width: map.width, height: map.height, teacherDesk: map.teacherDesk, seats, landmarks: map.landmarks };
    const cur = await this.repo.store.get<SavedLayoutsDoc>(this.savedPath);
    if (cur) await this.repo.store.update(this.savedPath, { [`layouts.${id}`]: layout });
    else await this.repo.store.set(this.savedPath, { layouts: { [id]: layout } });
    return id;
  }

  async removeSaved(id: string) {
    const cur = await this.repo.store.get<SavedLayoutsDoc>(this.savedPath);
    if (!cur?.layouts?.[id]) return;
    const { [id]: _gone, ...rest } = cur.layouts;
    await this.repo.store.set(this.savedPath, { layouts: rest });
  }

  async savePricing(data: Partial<Pick<SeatMapDoc, 'priceMode' | 'baseRent' | 'perPref' | 'perPoint' | 'saleMultiplier' | 'showEmpty'>>) {
    const cur = await this.repo.store.get<SeatMapDoc>(this.mapPath);
    if (!cur) await this.repo.store.set(this.mapPath, { ...DEFAULT_SEAT_MAP, ...data, updatedAt: nowISO() });
    else await this.repo.store.update(this.mapPath, { ...data, updatedAt: nowISO() });
  }

  /** 자리 한 곳의 소유·임대·가격 정보 */
  async updateSeat(seatId: string, data: Partial<Pick<Seat, 'owner' | 'tenant' | 'manualRent' | 'prefCount' | 'auctionRent'>>) {
    const updates: Record<string, unknown> = { updatedAt: nowISO() };
    for (const [k, v] of Object.entries(data)) updates[`seats.${seatId}.${k}`] = v;
    // 세입자가 바뀌면 경매로 정한 임대료는 끝납니다.
    if ('tenant' in data && !('auctionRent' in data)) updates[`seats.${seatId}.auctionRent`] = null;
    await this.repo.store.update(this.mapPath, updates);
  }

  /** 나라 자리를 학생에게 팔기: 주인을 바꾸고 매매가를 나라 금고 수입으로 남깁니다. */
  async sellNationSeat(seatId: string, buyer: number, by: Actor): Promise<{ ledgerId: string; price: number }> {
    const cls = await this.repo.getClass();
    if (!cls) throw new AppError('학급 정보가 없습니다.');
    let result = { ledgerId: '', price: 0 };
    await this.repo.store.transaction(async (tx) => {
      const map = await tx.get<SeatMapDoc>(this.mapPath);
      const seat = map?.seats?.[seatId];
      if (!map || !seat) throw new AppError('자리를 찾을 수 없습니다.');
      if (seat.owner !== null) throw new AppError('나라 소유 자리만 팔 수 있습니다.');
      const price = seatSalePrice(seatRent(seat, map, cls.minUnit, cls.rounding), map.saleMultiplier, cls.minUnit, cls.rounding);
      const treasury = await this.repo.readTreasury(tx);
      const ledgerId = this.repo.ledgerWrite(tx, {
        type: 'seat_sale',
        amount: price,
        from: `slot:${buyer}`,
        to: 'treasury',
        bucket: 'treasury',
        refType: 'seat',
        refId: seatId,
        memo: `${seat.no}번 자리 판매`,
        createdBy: by,
      });
      this.repo.writeTreasury(tx, treasury, price, 0);
      tx.update(this.mapPath, { [`seats.${seatId}.owner`]: buyer, [`seats.${seatId}.tenant`]: seat.tenant === buyer ? null : seat.tenant, updatedAt: nowISO() });
      result = { ledgerId, price };
    });
    return result;
  }

  /** 방금 한 판매 되돌리기: 나라 소유로 돌리고 장부에 취소 기록 */
  async undoSeatSale(seatId: string, buyer: number, ledgerId: string, price: number, by: Actor) {
    await this.repo.store.transaction(async (tx) => {
      const map = await tx.get<SeatMapDoc>(this.mapPath);
      if (!map?.seats?.[seatId] || map.seats[seatId].owner !== buyer) throw new AppError('자리 주인이 바뀌어 되돌릴 수 없습니다.');
      const treasury = await this.repo.readTreasury(tx);
      this.repo.reversalWrite(tx, { id: ledgerId, amount: price, from: `slot:${buyer}`, to: 'treasury', bucket: 'treasury' }, by, '자리 판매 취소');
      this.repo.writeTreasury(tx, treasury, -price, 0);
      tx.update(this.mapPath, { [`seats.${seatId}.owner`]: null, updatedAt: nowISO() });
    });
  }
}

// ── 임대료 ──────────────────────────────────────────────

export const DEFAULT_RENT_CONFIG: RentConfig = { includeTreasury: false, lateFeeOn: false, lateFeePolicyId: null };
export const RENT_SCHEDULE_ID = 'rent-main';

export class RentRepo {
  constructor(private readonly repo: ClassRepo) {}

  get configPath() {
    return this.repo.path('config', 'rent');
  }

  saveConfig(cfg: RentConfig) {
    return this.repo.store.set(this.configPath, cfg);
  }

  /** 임대료 주기가 없으면 매주 월요일로 만듭니다. */
  async ensureSchedule(today: ISODate = todaySeoul()) {
    const cur = await this.repo.store.get(this.repo.path('schedules', RENT_SCHEDULE_ID));
    if (!cur) await this.repo.saveSchedule(RENT_SCHEDULE_ID, { purpose: 'rent', kind: 'weekly', weekday: 1, startDate: today }, today);
  }

  /**
   * 임대료 납부 표시: 납부(paid) / 못 냄(arrears) / 처음으로(due).
   * 지난 회차의 '못 냄'도 나중에 '납부'로 바꿀 수 있고, 연체료를 켰으면 그때 연체료를 붙입니다.
   */
  async mark(rid: string, slotNo: number, status: RoundItemStatus, by: Actor, today: ISODate = todaySeoul()) {
    const key = String(slotNo);
    const cls = await this.repo.getClass();
    if (!cls) throw new AppError('학급 정보가 없습니다.');
    const cfg = (await this.repo.store.get<RentConfig>(this.configPath)) ?? DEFAULT_RENT_CONFIG;
    const policy = cfg.lateFeeOn && cfg.lateFeePolicyId ? await this.repo.store.get<InterestPolicyDoc>(this.repo.path('interestPolicies', cfg.lateFeePolicyId)) : null;
    await this.repo.store.transaction(async (tx) => {
      const round = await tx.get<RoundDoc>(this.repo.path('rounds', rid));
      if (!round || round.purpose !== 'rent') throw new AppError('임대료 회차를 찾을 수 없습니다.');
      const item = round.items[key];
      if (!item) throw new AppError('이번 회차에 낼 임대료가 없는 학생입니다.');
      if (item.status === status) return;
      if (round.closedAt && status === 'due') throw new AppError('지난 회차는 처음으로 되돌릴 수 없습니다. 납부 또는 못 냄으로 표시해 주세요.');
      const treasury = await this.repo.readTreasury(tx);
      const summary = (await tx.get<RentSummary>(this.repo.path('summaries', 'rent'))) ?? { collected: 0, updatedAt: '' };
      let treasuryDelta = 0;
      let rentDelta = 0;
      const addTo = (bucket: LedgerBucket, amount: number) => {
        if (bucket === 'treasury') treasuryDelta += amount;
        else rentDelta += amount;
      };
      // 이전 납부 되돌리기
      if (item.status === 'paid') {
        const bucket = item.bucket ?? 'rent';
        const to = bucket === 'treasury' ? 'treasury' : 'rent';
        if (item.ledgerId) this.repo.reversalWrite(tx, { id: item.ledgerId, amount: item.amount, from: `slot:${key}`, to, bucket }, by, '임대료 납부 취소');
        if (item.lateFeeLedgerId && item.lateFee) this.repo.reversalWrite(tx, { id: item.lateFeeLedgerId, amount: item.lateFee, from: `slot:${key}`, to, bucket }, by, '임대료 연체료 취소');
        addTo(bucket, -(item.amount + (item.lateFee ?? 0)));
      }
      const next: RoundItem = { ...item, status, at: status === 'due' ? null : nowISO(), by: status === 'due' ? null : by, ledgerId: null, lateFee: 0, lateFeeLedgerId: null };
      if (status === 'paid') {
        const bucket: LedgerBucket = cfg.includeTreasury ? 'treasury' : 'rent';
        const to = bucket === 'treasury' ? 'treasury' : 'rent';
        next.bucket = bucket;
        next.ledgerId = this.repo.ledgerWrite(tx, { type: 'rent', amount: item.amount, from: `slot:${key}`, to, bucket, refType: 'round', refId: rid, memo: `임대료 ${round.dueDate}`, createdBy: by });
        // 납부일이 지나 낸 경우에만 연체료(연체료를 켰을 때)
        const fee = policy && today > round.dueDate && item.status === 'arrears'
          ? lateFeeTotal([{ principal: item.amount, since: round.dueDate }], policy, today, cls.minUnit, cls.rounding, 'total')
          : 0;
        if (fee > 0) {
          next.lateFee = fee;
          next.lateFeeLedgerId = this.repo.ledgerWrite(tx, { type: 'rent_late_fee', amount: fee, from: `slot:${key}`, to, bucket, refType: 'round', refId: rid, memo: `임대료 연체료 ${round.dueDate}`, createdBy: by });
        }
        addTo(bucket, item.amount + fee);
      }
      if (treasuryDelta) this.repo.writeTreasury(tx, treasury, treasuryDelta, 0);
      if (rentDelta) tx.set(this.repo.path('summaries', 'rent'), { collected: summary.collected + rentDelta, updatedAt: nowISO() } as RentSummary);
      tx.update(this.repo.path('rounds', rid), { [`items.${key}`]: next });
    });
  }

  /** 연체료 미리보기(못 냄을 지금 받으면) */
  static previewLateFee(item: RoundItem, dueDate: ISODate, policy: InterestPolicyDoc | null, minUnit: number, rounding: Parameters<typeof lateFeeTotal>[4], today: ISODate) {
    if (!policy || item.status !== 'arrears') return 0;
    return lateFeeTotal([{ principal: item.amount, since: dueDate }], policy, maxDate(today, dueDate), minUnit, rounding, 'total');
  }
}
