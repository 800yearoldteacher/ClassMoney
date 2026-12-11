// 학급 주식 저장소: 종목·시세(한 문서), 학생별 보유 주식, 매매 기록
// 장부·나라 금고 쓰기는 ClassRepo의 함수만 거칩니다.
import { todaySeoul, type ISODate } from '../domain/dates';
import { costRemoved, tradeAmounts } from '../domain/stock';
import { AppError, type ClassRepo } from './repo';
import { ID_FIELD, type WithId } from './store';
import type { Actor, LedgerRef, StockHolding, StockItem, StockMarketDoc, StockSummary, StockTrade } from './types';

const nowISO = () => new Date().toISOString();
const HISTORY_MAX = 40;
const NEWS_MAX = 10;

export const DEFAULT_MARKET: StockMarketDoc = { stocks: {}, feePercent: 0, open: true, news: [], updatedAt: '' };

export class StockRepo {
  constructor(private readonly repo: ClassRepo) {}

  get marketPath() {
    return this.repo.path('stockMarket', 'main');
  }
  holdingPath(slotNo: number) {
    return this.repo.path('stockHoldings', slotNo);
  }
  get summaryPath() {
    return this.repo.path('summaries', 'stock');
  }

  private async market(): Promise<StockMarketDoc> {
    return (await this.repo.store.get<StockMarketDoc>(this.marketPath)) ?? DEFAULT_MARKET;
  }

  // ── 종목·시세(선생님) ─────────────────────────────────

  /** 종목 추가·고치기. id가 없으면 새로 만들고 첫 시세를 남깁니다. */
  async saveStock(id: string | null, f: { name: string; icon: string; price: number; active: boolean }, today: ISODate = todaySeoul()): Promise<string> {
    const cls = await this.repo.getClass();
    if (!cls) throw new AppError('학급 정보가 없습니다.');
    const name = f.name.trim();
    if (!name) throw new AppError('종목 이름을 적어 주세요.');
    this.checkPrice(f.price, cls.minUnit, cls.currency);
    const m = await this.market();
    const sid = id ?? this.repo.store.newId();
    const cur = m.stocks[sid];
    const item: StockItem = cur
      ? { ...cur, name, icon: f.icon, active: f.active }
      : { name, icon: f.icon, price: f.price, active: f.active, order: Object.keys(m.stocks).length, history: [{ d: today, p: f.price }] };
    await this.repo.store.set(this.marketPath, { ...m, stocks: { ...m.stocks, [sid]: item }, updatedAt: nowISO() });
    // 이미 있는 종목의 값 바꾸기는 시세 입력으로만 합니다(기록이 남도록).
    if (cur && cur.price !== f.price) await this.setPrices({ [sid]: f.price }, '', today);
    return sid;
  }

  private checkPrice(price: number, minUnit: number, currency: string) {
    if (!Number.isInteger(price) || price < minUnit || price % minUnit !== 0) throw new AppError(`주가는 ${minUnit}${currency} 단위로, ${minUnit}${currency} 이상이어야 합니다.`);
  }

  /** 오늘 시세 입력: 같은 날 다시 입력하면 그날 값을 바꿉니다. memo가 있으면 소식으로도 남깁니다. */
  async setPrices(prices: Record<string, number>, memo: string, today: ISODate = todaySeoul()) {
    const cls = await this.repo.getClass();
    if (!cls) throw new AppError('학급 정보가 없습니다.');
    const m = await this.market();
    const stocks = { ...m.stocks };
    for (const [id, p] of Object.entries(prices)) {
      const s = stocks[id];
      if (!s) continue;
      this.checkPrice(p, cls.minUnit, cls.currency);
      const hist = [...s.history];
      const point = { d: today, p, ...(memo.trim() ? { memo: memo.trim() } : {}) };
      if (hist.length && hist[hist.length - 1].d === today) hist[hist.length - 1] = point;
      else hist.push(point);
      stocks[id] = { ...s, price: p, history: hist.slice(-HISTORY_MAX) };
    }
    const news = memo.trim() ? [{ d: today, text: memo.trim() }, ...m.news].slice(0, NEWS_MAX) : m.news;
    await this.repo.store.set(this.marketPath, { ...m, stocks, news, updatedAt: nowISO() });
  }

  async saveSettings(data: Partial<Pick<StockMarketDoc, 'feePercent' | 'open'>>) {
    if (data.feePercent !== undefined && (!(data.feePercent >= 0) || data.feePercent > 100)) throw new AppError('수수료는 0~100% 사이로 적어 주세요.');
    const m = await this.market();
    await this.repo.store.set(this.marketPath, { ...m, ...data, updatedAt: nowISO() });
  }

  async removeNews(index: number) {
    const m = await this.market();
    await this.repo.store.set(this.marketPath, { ...m, news: m.news.filter((_, i) => i !== index), updatedAt: nowISO() });
  }

  // ── 매매(증권사 담당 학생·선생님) ─────────────────────

  /**
   * 사기·팔기. 실물 모드는 돈을 먼저 주고받은 뒤 기록하고, 디지털 모드는 통장에서 바로 오갑니다.
   * 사면: 학생 → 증권사(stock), 수수료는 학생 → 나라 금고. 팔면: 증권사 → 학생, 수수료는 학생 → 나라 금고.
   */
  async trade(slotNo: number, stockId: string, side: 'buy' | 'sell', qty: number, by: Actor): Promise<string> {
    const cls = await this.repo.getClass();
    if (!cls) throw new AppError('학급 정보가 없습니다.');
    const tradeId = this.repo.store.newId();
    await this.repo.store.transaction(async (tx) => {
      const m = (await tx.get<StockMarketDoc>(this.marketPath)) ?? DEFAULT_MARKET;
      const stock = m.stocks[stockId];
      if (!stock || !stock.active) throw new AppError('거래할 수 없는 종목입니다.');
      if (!m.open && by !== 'teacher') throw new AppError('지금은 거래 시간이 아닙니다. 선생님이 거래를 열어야 합니다.');
      const amt = tradeAmounts(side, stock.price, qty, m.feePercent, cls.minUnit, cls.rounding);
      const holding = (await tx.get<StockHolding>(this.holdingPath(slotNo))) ?? ({ positions: {}, updatedAt: '' } as StockHolding);
      const pos = holding.positions[stockId] ?? { qty: 0, cost: 0 };
      if (side === 'sell' && pos.qty < qty) throw new AppError(`가진 주식이 ${pos.qty}주뿐입니다.`);
      const summary = (await tx.get<StockSummary>(this.summaryPath)) ?? { cash: 0, fees: 0, updatedAt: '' };
      const treasury = amt.fee > 0 ? await this.repo.readTreasury(tx) : null;
      if (side === 'buy') await this.repo.assertBalance(tx, slotNo, amt.total, cls.currency);
      // 쓰기 시작
      const who = `slot:${slotNo}`;
      const entries: LedgerRef[] = [];
      const main = this.repo.ledgerWrite(tx, {
        type: side === 'buy' ? 'stock_buy' : 'stock_sell',
        amount: amt.gross,
        from: side === 'buy' ? who : 'stock',
        to: side === 'buy' ? 'stock' : who,
        bucket: 'stock',
        refType: 'stockTrade',
        refId: tradeId,
        memo: `${stock.name} ${qty}주 ${side === 'buy' ? '사기' : '팔기'}`,
        createdBy: by,
      });
      entries.push({ id: main, amount: amt.gross, from: side === 'buy' ? who : 'stock', to: side === 'buy' ? 'stock' : who, bucket: 'stock' });
      if (amt.fee > 0 && treasury) {
        const feeId = this.repo.ledgerWrite(tx, {
          type: 'stock_fee',
          amount: amt.fee,
          from: who,
          to: 'treasury',
          bucket: 'treasury',
          refType: 'stockTrade',
          refId: tradeId,
          memo: `${stock.name} 매매 수수료`,
          createdBy: by,
        });
        entries.push({ id: feeId, amount: amt.fee, from: who, to: 'treasury', bucket: 'treasury' });
        this.repo.writeTreasury(tx, treasury, amt.fee, 0);
      }
      const removed = side === 'sell' ? costRemoved(pos.cost, pos.qty, qty) : 0;
      const next = side === 'buy' ? { qty: pos.qty + qty, cost: pos.cost + amt.gross } : { qty: pos.qty - qty, cost: pos.cost - removed };
      tx.set(this.holdingPath(slotNo), { positions: { ...holding.positions, [stockId]: next }, updatedAt: nowISO() } as StockHolding);
      tx.set(this.summaryPath, {
        cash: summary.cash + (side === 'buy' ? amt.gross : -amt.gross),
        fees: summary.fees + amt.fee,
        updatedAt: nowISO(),
      } as StockSummary);
      const t: StockTrade = {
        slotNo,
        stockId,
        stockName: stock.name,
        side,
        qty,
        price: stock.price,
        gross: amt.gross,
        fee: amt.fee,
        total: amt.total,
        costRemoved: removed,
        ledgerIds: entries.map((e) => e.id),
        entries,
        by,
        at: nowISO(),
        cancelledAt: null,
      };
      tx.set(this.repo.path('stockTrades', tradeId), t);
    });
    return tradeId;
  }

  /** 매매 취소: 장부에 취소 기록을 남기고 보유 주식을 되돌립니다. */
  async cancelTrade(tradeId: string, by: Actor) {
    await this.repo.store.transaction(async (tx) => {
      const t = await tx.get<StockTrade>(this.repo.path('stockTrades', tradeId));
      if (!t) throw new AppError('매매 기록을 찾을 수 없습니다.');
      if (t.cancelledAt) throw new AppError('이미 취소한 매매입니다.');
      const holding = (await tx.get<StockHolding>(this.holdingPath(t.slotNo))) ?? ({ positions: {}, updatedAt: '' } as StockHolding);
      const pos = holding.positions[t.stockId] ?? { qty: 0, cost: 0 };
      if (t.side === 'buy' && pos.qty < t.qty) throw new AppError('산 주식을 이미 팔아서 취소할 수 없습니다. 판 기록부터 취소해 주세요.');
      const summary = (await tx.get<StockSummary>(this.summaryPath)) ?? { cash: 0, fees: 0, updatedAt: '' };
      const treasury = t.fee > 0 ? await this.repo.readTreasury(tx) : null;
      for (const e of t.entries) this.repo.reversalWrite(tx, e, by, `${t.stockName} ${t.side === 'buy' ? '사기' : '팔기'} 취소`);
      if (treasury) this.repo.writeTreasury(tx, treasury, -t.fee, 0);
      const next = t.side === 'buy' ? { qty: pos.qty - t.qty, cost: pos.cost - t.gross } : { qty: pos.qty + t.qty, cost: pos.cost + t.costRemoved };
      tx.set(this.holdingPath(t.slotNo), { positions: { ...holding.positions, [t.stockId]: next }, updatedAt: nowISO() } as StockHolding);
      tx.set(this.summaryPath, {
        cash: summary.cash - (t.side === 'buy' ? t.gross : -t.gross),
        fees: summary.fees - t.fee,
        updatedAt: nowISO(),
      } as StockSummary);
      tx.update(this.repo.path('stockTrades', tradeId), { cancelledAt: nowISO() });
    });
  }

  /** 최근 매매(필요할 때만 읽음) */
  recentTrades(n = 30, slotNo?: number): Promise<WithId<StockTrade>[]> {
    return this.repo.store
      .list<StockTrade>(this.repo.path('stockTrades'), {
        ...(slotNo !== undefined ? { where: [{ field: 'slotNo', op: '==' as const, value: slotNo }] } : {}),
        orderBy: { field: ID_FIELD },
        limitToLast: n,
      })
      .then((l) => l.reverse());
  }
}
