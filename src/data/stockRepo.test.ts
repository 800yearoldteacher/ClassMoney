import { describe, expect, it } from 'vitest';
import { costRemoved, priceChange, suggestPrice, tradeAmounts } from '../domain/stock';
import { LocalStore } from './localStore';
import { ClassRepo } from './repo';
import { StockRepo } from './stockRepo';
import { STARTER_TEMPLATE } from './template';
import type { LedgerEntry, StockHolding, StockMarketDoc, StockSummary, TreasurySummary, Wallet } from './types';

function memStore() {
  const m = new Map<string, string>();
  return new LocalStore({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }, 'test');
}

async function setup(digital = false) {
  const store = memStore();
  const classId = await ClassRepo.createClass(store, 'teacher-1', STARTER_TEMPLATE, '1234', '2026-12-10');
  const repo = new ClassRepo(store, classId);
  if (digital) {
    await repo.updateClass({ mode: 'digital' });
    repo.setMode('digital');
  }
  return { store, repo, s: new StockRepo(repo) };
}

describe('주식 계산', () => {
  it('매매 금액과 수수료(최소 단위 반올림)', () => {
    expect(tradeAmounts('buy', 120, 3, 0, 5, 'half_up')).toEqual({ gross: 360, fee: 0, total: 360 });
    expect(tradeAmounts('buy', 120, 3, 3, 5, 'half_up')).toEqual({ gross: 360, fee: 10, total: 370 }); // 10.8 → 10
    expect(tradeAmounts('sell', 120, 3, 3, 5, 'up')).toEqual({ gross: 360, fee: 15, total: 345 });
    expect(() => tradeAmounts('buy', 120, 0, 0, 5, 'half_up')).toThrow();
  });
  it('평균 단가로 줄어드는 매입 금액, 등락, 시세 제안', () => {
    expect(costRemoved(300, 3, 1)).toBe(100);
    expect(costRemoved(310, 3, 3)).toBe(310);
    expect(priceChange(100, 110)).toEqual({ diff: 10, percent: 10, dir: 'up' });
    expect(priceChange(null, 110).dir).toBe('same');
    expect(suggestPrice(100, 10, 5, 'half_up', () => 1 - 1e-9)).toBe(110);
    expect(suggestPrice(100, 10, 5, 'half_up', () => 0)).toBe(90);
    expect(suggestPrice(5, 50, 5, 'down', () => 0)).toBe(5); // 최소 1단위
  });
});

describe('주식 저장소', () => {
  it('시세 입력: 같은 날은 바꾸고, 다른 날은 쌓고, 소식을 남김', async () => {
    const { s, repo } = await setup();
    const id = await s.saveStock(null, { name: '도토리전자', icon: '📱', price: 100, active: true }, '2026-12-10');
    await s.setPrices({ [id]: 110 }, '', '2026-12-10');
    await s.setPrices({ [id]: 120 }, '새 제품 출시', '2026-12-11');
    const m = (await repo.store.get<StockMarketDoc>(s.marketPath))!;
    expect(m.stocks[id].price).toBe(120);
    expect(m.stocks[id].history.map((h) => h.p)).toEqual([110, 120]);
    expect(m.news[0].text).toBe('새 제품 출시');
    await expect(s.setPrices({ [id]: 123 }, '', '2026-12-12')).rejects.toThrow(/단위/);
  });

  it('사기·팔기: 보유 주식, 장부, 증권사 돈, 수수료는 나라 금고, 취소', async () => {
    const { s, repo, store } = await setup();
    const id = await s.saveStock(null, { name: '도토리전자', icon: '📱', price: 100, active: true });
    await s.saveSettings({ feePercent: 10 });
    const t1 = await s.trade(3, id, 'buy', 3, 'slot:9');
    let h = (await store.get<StockHolding>(s.holdingPath(3)))!;
    expect(h.positions[id]).toEqual({ qty: 3, cost: 300 });
    await s.setPrices({ [id]: 150 }, '', '2026-12-20');
    const t2 = await s.trade(3, id, 'sell', 2, 'slot:9');
    h = (await store.get<StockHolding>(s.holdingPath(3)))!;
    expect(h.positions[id]).toEqual({ qty: 1, cost: 100 });
    const sum = (await store.get<StockSummary>(s.summaryPath))!;
    expect(sum.cash).toBe(300 - 300);
    expect(sum.fees).toBe(30 + 30);
    expect((await store.get<TreasurySummary>(repo.path('treasury', 'summary')))!.income).toBe(60);
    await expect(s.trade(3, id, 'sell', 5, 'slot:9')).rejects.toThrow(/1주/);
    await expect(s.cancelTrade(t1, 'teacher')).rejects.toThrow(/판 기록부터/);
    await s.cancelTrade(t2, 'teacher');
    await s.cancelTrade(t1, 'teacher');
    h = (await store.get<StockHolding>(s.holdingPath(3)))!;
    expect(h.positions[id]).toEqual({ qty: 0, cost: 0 });
    expect((await store.get<StockSummary>(s.summaryPath))!).toMatchObject({ cash: 0, fees: 0 });
    expect((await store.get<TreasurySummary>(repo.path('treasury', 'summary')))!.income).toBe(0);
    const ledger = await store.list<LedgerEntry>(repo.path('ledger'));
    expect(ledger.filter((e) => e.type === 'reversal').length).toBe(4);
    expect((await s.recentTrades(10, 3)).length).toBe(2);
  });

  it('거래가 닫히면 선생님만, 디지털 모드는 잔액 확인과 통장 반영', async () => {
    const { s, repo, store } = await setup(true);
    const id = await s.saveStock(null, { name: '숲건설', icon: '🏗️', price: 50, active: true });
    await s.saveSettings({ open: false });
    await expect(s.trade(1, id, 'buy', 1, 'slot:9')).rejects.toThrow(/거래 시간/);
    await expect(s.trade(1, id, 'buy', 1, 'teacher')).rejects.toThrow(/잔액/);
    const { StudentRepo } = await import('./studentRepo');
    await new StudentRepo(repo).adjust(1, 120, '시작', 'teacher');
    await s.trade(1, id, 'buy', 2, 'teacher');
    expect((await store.get<Wallet>(repo.walletPath(1)))!.balance).toBe(20);
    await s.saveSettings({ open: true });
    await s.trade(1, id, 'sell', 1, 'slot:9');
    expect((await store.get<Wallet>(repo.walletPath(1)))!.balance).toBe(70);
  });
});
