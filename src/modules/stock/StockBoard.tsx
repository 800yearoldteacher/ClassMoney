// 주식 판(학급용·담당 학생용): 시세판, 사고팔기, 친구별 주식
import { useMemo, useState } from 'react';
import { slotLabel, type ClassData } from '../../app/classData';
import { useDoc, useList, useRepo } from '../../app/session';
import { formatKoreanDate } from '../../domain/dates';
import { holdingValue, priceChange, tradeAmounts } from '../../domain/stock';
import { DEFAULT_MARKET, StockRepo } from '../../data/stockRepo';
import type { WithId } from '../../data/store';
import type { Actor, StockHolding, StockItem, StockMarketDoc } from '../../data/types';
import { Money, useAction, useToast } from '../../ui/components';
import { feedback } from '../../ui/feedback';
import { Icon } from '../../ui/icons';
import { Sparkline } from '../../ui/Sparkline';

type Tab = 'board' | 'trade' | 'holders';

export function useMarket() {
  const repo = useRepo();
  const sr = useMemo(() => new StockRepo(repo), [repo]);
  const m = useDoc<StockMarketDoc>(sr.marketPath);
  const market = m.data ?? DEFAULT_MARKET;
  const stocks = Object.entries(market.stocks)
    .map(([id, s]) => ({ ...s, id }))
    .filter((s) => s.active)
    .sort((a, b) => a.order - b.order);
  return { sr, market, stocks, loading: m.loading };
}

export function prevPrice(s: StockItem): number | null {
  return s.history.length >= 2 ? s.history[s.history.length - 2].p : null;
}

/** 오르면 빨강 ▲, 내리면 파랑 ▼(색만으로 구분하지 않도록 화살표와 글자를 함께) */
export function ChangeTag({ s, big }: { s: StockItem; big?: boolean }) {
  const c = priceChange(prevPrice(s), s.price);
  const color = c.dir === 'up' ? 'var(--up)' : c.dir === 'down' ? 'var(--down)' : 'var(--ink-soft)';
  return (
    <span style={{ color, fontWeight: 800, fontSize: big ? '1.2rem' : undefined, whiteSpace: 'nowrap' }}>
      {c.dir === 'up' ? '▲' : c.dir === 'down' ? '▼' : '−'} {c.dir === 'same' ? '그대로' : `${Math.abs(c.diff)} (${Math.abs(c.percent)}%)`}
    </span>
  );
}

export function StockBoard({ data, actor }: { data: ClassData; actor: Actor }) {
  const [tab, setTab] = useState<Tab>('board');
  const { market } = useMarket();
  return (
    <div>
      <div className="row" style={{ marginBottom: '1em' }}>
        <button className={`btn big ${tab === 'board' ? 'primary' : ''}`} onClick={() => setTab('board')}>
          📈 시세판
        </button>
        <button className={`btn big ${tab === 'trade' ? 'primary' : ''}`} onClick={() => setTab('trade')}>
          🛒 사고팔기
        </button>
        <button className={`btn big ${tab === 'holders' ? 'primary' : ''}`} onClick={() => setTab('holders')}>
          💼 친구별 주식
        </button>
        <span className="spacer" />
        {!market.open && <span className="badge wait">지금은 거래 시간이 아닙니다</span>}
      </div>
      {tab === 'board' && <PriceBoard data={data} />}
      {tab === 'trade' && <TradeTab data={data} actor={actor} />}
      {tab === 'holders' && <HoldersTab data={data} />}
    </div>
  );
}

export function PriceBoard({ data }: { data: ClassData }) {
  const { market, stocks } = useMarket();
  const cls = data.cls!;
  if (stocks.length === 0) return <div className="panel muted">선생님이 아직 종목을 만들지 않았습니다(교사용 → 주식).</div>;
  return (
    <div>
      <div className="stock-grid">
        {stocks.map((s) => (
          <div key={s.id} className="panel stock-card">
            <div className="row">
              <Icon value={s.icon} size="2.4rem" />
              <div style={{ fontWeight: 800, fontSize: '1.3rem' }}>{s.name}</div>
            </div>
            <div className="row" style={{ alignItems: 'flex-end', marginTop: '0.4em' }}>
              <div>
                <div style={{ fontSize: '2.4rem', fontWeight: 900, lineHeight: 1.1 }}>
                  <Money value={s.price} unit={cls.currency} />
                </div>
                <ChangeTag s={s} big />
              </div>
              <span className="spacer" />
              <Sparkline points={s.history} unit={cls.currency} label={s.name} />
            </div>
          </div>
        ))}
      </div>
      {market.news.length > 0 && (
        <div className="panel">
          <h2 style={{ marginTop: 0 }}>📰 소식</h2>
          {market.news.map((n, i) => (
            <div key={i} className="row" style={{ padding: '0.3em 0', borderBottom: '1px solid var(--line)' }}>
              <span className="muted small" style={{ minWidth: '6em' }}>
                {formatKoreanDate(n.d)}
              </span>
              <span style={{ fontWeight: 600 }}>{n.text}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function useHoldings() {
  const repo = useRepo();
  const list = useList<StockHolding>(repo.path('stockHoldings'));
  return useMemo(() => new Map(list.data.map((h) => [Number(h.id), h])), [list.data]);
}

/** 보유 주식의 지금 평가 금액·손익 합계 */
export function portfolio(h: StockHolding | undefined, stocks: (StockItem & { id: string })[]) {
  let value = 0;
  let profit = 0;
  let count = 0;
  const priceOf = new Map(stocks.map((s) => [s.id, s.price]));
  for (const [id, pos] of Object.entries(h?.positions ?? {})) {
    if (pos.qty <= 0) continue;
    const price = priceOf.get(id);
    if (price === undefined) continue;
    const v = holdingValue(pos.qty, pos.cost, price);
    value += v.value;
    profit += v.profit;
    count += pos.qty;
  }
  return { value, profit, count };
}

function HoldersTab({ data }: { data: ClassData }) {
  const { stocks } = useMarket();
  const holdings = useHoldings();
  const cls = data.cls!;
  return (
    <div className="card-grid">
      {data.slots
        .filter((s) => s.nickname)
        .map((s) => {
          const p = portfolio(holdings.get(s.no), stocks);
          return (
            <div key={s.no} className={`s-card ${p.count ? 'selected' : ''}`}>
              <span className="no">{s.no}번</span>
              <span className="nick">{s.nickname}</span>
              <span className="state">{p.count ? `${p.count}주 · ${p.value}${cls.currency}` : '　'}</span>
            </div>
          );
        })}
    </div>
  );
}

function TradeTab({ data, actor }: { data: ClassData; actor: Actor }) {
  const [slotNo, setSlotNo] = useState<number | null>(null);
  const { stocks } = useMarket();
  const holdings = useHoldings();
  if (slotNo === null) {
    return (
      <div>
        <h2>누가 사고파나요?</h2>
        <div className="card-grid">
          {data.slots
            .filter((s) => s.nickname)
            .map((s) => {
              const p = portfolio(holdings.get(s.no), stocks);
              return (
                <button key={s.no} className="s-card" onClick={() => setSlotNo(s.no)}>
                  <span className="no">{s.no}번</span>
                  <span className="nick">{s.nickname}</span>
                  <span className="state">{p.count ? `${p.count}주` : '　'}</span>
                </button>
              );
            })}
        </div>
      </div>
    );
  }
  return <StudentTrade data={data} actor={actor} slotNo={slotNo} holding={holdings.get(slotNo)} onBack={() => setSlotNo(null)} />;
}

function StudentTrade({
  data,
  actor,
  slotNo,
  holding,
  onBack,
}: {
  data: ClassData;
  actor: Actor;
  slotNo: number;
  holding: WithId<StockHolding> | undefined;
  onBack: () => void;
}) {
  const { sr, market, stocks } = useMarket();
  const toast = useToast();
  const { busy, run } = useAction();
  const cls = data.cls!;
  const [qty, setQty] = useState<Record<string, number>>({});
  const p = portfolio(holding, stocks);
  const digital = cls.mode === 'digital';
  const who = slotLabel(data.slotMap.get(slotNo), slotNo);
  return (
    <div>
      <div className="row" style={{ marginBottom: '1em' }}>
        <button className="btn big" onClick={onBack}>
          ← 다른 친구
        </button>
        <h2 style={{ margin: 0 }}>{who}</h2>
        <span className="spacer" />
        <span className="muted">
          가진 주식 평가 <b>{p.value}</b>
          {cls.currency} · 손익{' '}
          <b style={{ color: p.profit > 0 ? 'var(--up)' : p.profit < 0 ? 'var(--down)' : undefined }}>
            {p.profit > 0 ? '+' : ''}
            {p.profit}
          </b>
          {cls.currency}
        </span>
      </div>
      <div className="stack">
        {stocks.map((s) => {
          const pos = holding?.positions[s.id] ?? { qty: 0, cost: 0 };
          const n = qty[s.id] ?? 1;
          const buy = tradeAmounts('buy', s.price, n, market.feePercent, cls.minUnit, cls.rounding);
          const sell = tradeAmounts('sell', s.price, n, market.feePercent, cls.minUnit, cls.rounding);
          const doTrade = (side: 'buy' | 'sell') =>
            run(async () => {
              const id = await sr.trade(slotNo, s.id, side, n, actor);
              feedback('ok');
              toast.done(`${who} ${s.name} ${n}주를 ${side === 'buy' ? '샀습니다' : '팔았습니다'}.`, () => sr.cancelTrade(id, actor));
            });
          return (
            <div key={s.id} className="panel" style={{ margin: 0 }}>
              <div className="row">
                <Icon value={s.icon} size="2rem" />
                <div>
                  <div style={{ fontWeight: 800, fontSize: '1.2rem' }}>{s.name}</div>
                  <div className="small">
                    지금 <b>{s.price}</b>
                    {cls.currency} <ChangeTag s={s} /> · 가진 주식 <b>{pos.qty}</b>주
                  </div>
                </div>
                <span className="spacer" />
                <div className="row" style={{ gap: '0.3em' }}>
                  <button className="btn big" aria-label="한 주 줄이기" disabled={n <= 1} onClick={() => setQty({ ...qty, [s.id]: n - 1 })}>
                    −
                  </button>
                  <span style={{ minWidth: '3em', textAlign: 'center', fontSize: '1.6rem', fontWeight: 900 }}>{n}주</span>
                  <button className="btn big" aria-label="한 주 늘리기" onClick={() => setQty({ ...qty, [s.id]: n + 1 })}>
                    ＋
                  </button>
                </div>
              </div>
              <div className="row end" style={{ marginTop: '0.6em' }}>
                <button className="btn big danger" disabled={busy || pos.qty < n} onClick={() => doTrade('sell')}>
                  {digital ? '팔기' : '돈을 내줬어요 · 팔기'} (+{sell.total}
                  {cls.currency})
                </button>
                <button className="btn big primary" disabled={busy} onClick={() => doTrade('buy')}>
                  {digital ? '사기' : '돈을 받았어요 · 사기'} (−{buy.total}
                  {cls.currency})
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <p className="muted small" style={{ marginTop: '1em' }}>
        {digital ? '사고팔면 통장에서 바로 돈이 오갑니다.' : '실물 돈을 먼저 받거나 내준 뒤 누릅니다.'}
        {market.feePercent > 0 && ` 수수료 ${market.feePercent}%는 나라 금고로 갑니다.`}
      </p>
    </div>
  );
}
