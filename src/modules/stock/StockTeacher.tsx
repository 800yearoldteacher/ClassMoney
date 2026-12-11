// 주식(교사용): 종목 만들기, 오늘 시세 입력(무작위 제안), 수수료·거래 열기, 매매 기록·취소
import { useEffect, useState } from 'react';
import { actorLabel, slotLabel, type ClassData } from '../../app/classData';
import { useDoc } from '../../app/session';
import { formatKoreanDate, todaySeoul } from '../../domain/dates';
import { suggestPrice } from '../../domain/stock';
import type { WithId } from '../../data/store';
import type { StockSummary, StockTrade } from '../../data/types';
import { Modal, Money, useAction, useToast } from '../../ui/components';
import { feedback } from '../../ui/feedback';
import { Icon } from '../../ui/icons';
import { ChangeTag, PriceBoard, useMarket } from './StockBoard';

export function StockTeacher({ data }: { data: ClassData }) {
  const { sr, market } = useMarket();
  const { run } = useAction();
  const cls = data.cls!;
  const summary = useDoc<StockSummary>(sr.summaryPath).data;
  const mod = data.modules.find((m) => m.type === 'stock');
  const [fee, setFee] = useState(String(market.feePercent));
  useEffect(() => setFee(String(market.feePercent)), [market.feePercent]);
  return (
    <div>
      <h1>
        <Icon value={mod?.icon ?? '📈'} /> {mod?.label ?? '주식'}
      </h1>
      <p className="muted">
        선생님이 종목과 시세를 정하면 학급용 화면의 시세판에 보입니다. 사고팔기는 담당 직업 학생(모듈에서 지정)이나 선생님이 기록합니다.{' '}
        {cls.mode === 'physical' ? '실물 모드에서는 돈을 먼저 주고받은 뒤 기록합니다.' : '디지털 모드에서는 통장에서 바로 돈이 오갑니다.'}
      </p>
      {mod?.placement === 'off' && <div className="notice">지금은 모듈이 꺼져 있어 학급용·학생용에 보이지 않습니다. 교사용 → 모듈에서 표시 위치를 정해 주세요.</div>}
      <div className="stats">
        <div className="stat">
          <div className="label">증권사가 가진 돈(산 돈 − 판 돈)</div>
          <div className="value">
            <Money value={summary?.cash ?? 0} unit={cls.currency} />
          </div>
        </div>
        <div className="stat paid">
          <div className="label">수수료 합계(나라 금고 수입)</div>
          <div className="value">
            <Money value={summary?.fees ?? 0} unit={cls.currency} />
          </div>
        </div>
      </div>
      {(summary?.cash ?? 0) < 0 && (
        <p className="notice small">학생들이 번 돈만큼 증권사 돈이 0보다 적습니다. 실물 모드라면 그만큼 선생님이 증권사에 돈을 채워 주세요.</p>
      )}
      <div className="panel">
        <div className="row">
          <label className="row" style={{ gap: '0.4em' }}>
            <input type="checkbox" checked={market.open} onChange={(e) => run(() => sr.saveSettings({ open: e.target.checked }))} />
            거래 열기(끄면 선생님만 기록)
          </label>
          <span className="spacer" />
          <label className="field" style={{ margin: 0 }}>
            <span>매매 수수료(%)</span>
            <input className="w-num" type="number" min={0} max={100} step={0.5} value={fee} onChange={(e) => setFee(e.target.value)} />
          </label>
          <button className="btn" disabled={Number(fee) === market.feePercent} onClick={() => run(() => sr.saveSettings({ feePercent: Number(fee) || 0 }))}>
            저장
          </button>
        </div>
      </div>
      <PricesPanel data={data} />
      <StocksPanel data={data} />
      <h2>시세판 미리보기</h2>
      <PriceBoard data={data} />
      <TradesPanel data={data} />
    </div>
  );
}

/** 오늘 시세 입력 */
function PricesPanel({ data }: { data: ClassData }) {
  const { sr, market, stocks } = useMarket();
  const toast = useToast();
  const { busy, run } = useAction();
  const cls = data.cls!;
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [memo, setMemo] = useState('');
  const [pct, setPct] = useState(10);
  const reset = () => setPrices(Object.fromEntries(stocks.map((s) => [s.id, String(s.price)])));
  const key = stocks.map((s) => `${s.id}:${s.price}`).join(',');
  useEffect(reset, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (stocks.length === 0) return null;
  const changed = stocks.filter((s) => Number(prices[s.id]) !== s.price);
  return (
    <div className="panel">
      <h2 style={{ marginTop: 0 }}>📝 오늘({formatKoreanDate(todaySeoul())}) 시세 입력</h2>
      <table className="grid">
        <thead>
          <tr>
            <th>종목</th>
            <th className="r">지금</th>
            <th>지난번 대비</th>
            <th className="r">새 시세</th>
          </tr>
        </thead>
        <tbody>
          {stocks.map((s) => (
            <tr key={s.id}>
              <td>
                <Icon value={s.icon} /> {s.name}
              </td>
              <td className="r">{s.price}</td>
              <td>
                <ChangeTag s={s} />
              </td>
              <td className="r">
                <input
                  className="w-num"
                  type="number"
                  min={cls.minUnit}
                  step={cls.minUnit}
                  value={prices[s.id] ?? ''}
                  onChange={(e) => setPrices({ ...prices, [s.id]: e.target.value })}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row" style={{ marginTop: '0.6em' }}>
        <button
          className="btn"
          onClick={() => setPrices(Object.fromEntries(stocks.map((s) => [s.id, String(suggestPrice(s.price, pct, cls.minUnit, cls.rounding))])))}
        >
          🎲 무작위 제안
        </button>
        <label className="row" style={{ gap: '0.3em' }}>
          ±
          <input className="w-num" type="number" min={1} max={50} value={pct} onChange={(e) => setPct(Math.max(1, Math.min(50, Number(e.target.value) || 1)))} />% 안에서
        </label>
        <button className="btn" onClick={reset}>
          되돌리기
        </button>
      </div>
      <label className="field" style={{ marginTop: '0.6em' }}>
        <span>소식(값이 바뀐 까닭, 시세판에 보임 · 비워도 됨)</span>
        <input value={memo} maxLength={60} placeholder="예: 비가 와서 우산 회사 주가가 올랐어요" onChange={(e) => setMemo(e.target.value)} />
      </label>
      <div className="row end">
        <button
          className="btn primary big"
          disabled={busy || (changed.length === 0 && !memo.trim())}
          onClick={() =>
            run(async () => {
              await sr.setPrices(Object.fromEntries(stocks.map((s) => [s.id, Number(prices[s.id])])), memo);
              setMemo('');
              feedback('ok');
              toast.done(`시세를 저장했습니다(${changed.length}종목 바뀜).`);
            })
          }
        >
          시세 저장
        </button>
      </div>
      {market.news.length > 0 && (
        <details style={{ marginTop: '0.6em' }}>
          <summary className="small">소식 {market.news.length}개 관리</summary>
          {market.news.map((n, i) => (
            <div key={i} className="row small">
              {formatKoreanDate(n.d)} {n.text}
              <span className="spacer" />
              <button className="btn sm" onClick={() => run(() => sr.removeNews(i))}>
                지우기
              </button>
            </div>
          ))}
        </details>
      )}
    </div>
  );
}

function StocksPanel({ data }: { data: ClassData }) {
  const { market } = useMarket();
  const [edit, setEdit] = useState<{ id: string | null } | null>(null);
  const all = Object.entries(market.stocks)
    .map(([id, s]) => ({ ...s, id }))
    .sort((a, b) => a.order - b.order);
  return (
    <div className="panel">
      <div className="row">
        <h2 style={{ margin: 0 }}>🏢 종목</h2>
        <span className="spacer" />
        <button className="btn primary" onClick={() => setEdit({ id: null })}>
          ＋ 종목 추가
        </button>
      </div>
      {all.length === 0 && <p className="muted">학급 생활과 이어지는 회사를 만들어 보세요(예: 날씨 우산 회사, 급식 회사, 체육 용품 회사).</p>}
      <div className="row" style={{ marginTop: '0.6em' }}>
        {all.map((s) => (
          <button key={s.id} className="btn" onClick={() => setEdit({ id: s.id })}>
            <Icon value={s.icon} /> {s.name} {!s.active && <span className="badge">숨김</span>}
          </button>
        ))}
      </div>
      {edit && <StockModal data={data} id={edit.id} onClose={() => setEdit(null)} />}
    </div>
  );
}

function StockModal({ data, id, onClose }: { data: ClassData; id: string | null; onClose: () => void }) {
  const { sr, market } = useMarket();
  const { busy, run } = useAction();
  const cls = data.cls!;
  const cur = id ? market.stocks[id] : null;
  const [name, setName] = useState(cur?.name ?? '');
  const [icon, setIcon] = useState(cur?.icon ?? '🏢');
  const [price, setPrice] = useState(cur?.price ?? cls.minUnit * 20);
  const [active, setActive] = useState(cur?.active ?? true);
  return (
    <Modal title={id ? '종목 고치기' : '종목 추가'} onClose={onClose}>
      <div className="row">
        <label className="field">
          <span>그림</span>
          <input value={icon} style={{ width: '4em' }} onChange={(e) => setIcon(e.target.value)} />
        </label>
        <label className="field" style={{ flex: 1 }}>
          <span>이름</span>
          <input value={name} maxLength={20} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          <span>
            {id ? '지금 시세' : '처음 시세'}({cls.currency})
          </span>
          <input className="w-num" type="number" min={cls.minUnit} step={cls.minUnit} value={price} onChange={(e) => setPrice(Number(e.target.value))} />
        </label>
      </div>
      <label className="row" style={{ gap: '0.4em' }}>
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
        시세판에 보이고 거래하기(끄면 숨김)
      </label>
      <div className="row end" style={{ marginTop: '1em' }}>
        <button className="btn" onClick={onClose}>
          닫기
        </button>
        <button
          className="btn primary"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await sr.saveStock(id, { name, icon, price, active });
              feedback('ok');
              onClose();
            })
          }
        >
          저장
        </button>
      </div>
    </Modal>
  );
}

function TradesPanel({ data }: { data: ClassData }) {
  const { sr } = useMarket();
  const { busy, run } = useAction();
  const [list, setList] = useState<WithId<StockTrade>[] | null>(null);
  const cls = data.cls!;
  const load = () => sr.recentTrades(40).then(setList);
  return (
    <div className="panel">
      <div className="row">
        <h2 style={{ margin: 0 }}>🧾 최근 매매</h2>
        <span className="spacer" />
        <button className="btn" onClick={() => void load()}>
          {list ? '새로 읽기' : '불러오기'}
        </button>
      </div>
      {list && list.length === 0 && <p className="muted">아직 매매가 없습니다.</p>}
      {list && list.length > 0 && (
        <table className="grid" style={{ marginTop: '0.6em' }}>
          <thead>
            <tr>
              <th>때</th>
              <th>학생</th>
              <th>내용</th>
              <th className="r">금액</th>
              <th>기록한 사람</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((t) => (
              <tr key={t.id} style={{ opacity: t.cancelledAt ? 0.5 : 1 }}>
                <td className="small">{new Date(t.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</td>
                <td>{slotLabel(data.slotMap.get(t.slotNo), t.slotNo)}</td>
                <td>
                  {t.stockName} {t.qty}주 {t.side === 'buy' ? '사기' : '팔기'} ({t.price}
                  {cls.currency})
                </td>
                <td className="r">
                  {t.side === 'buy' ? '−' : '+'}
                  {t.total}
                  {t.fee > 0 && <span className="muted small"> (수수료 {t.fee})</span>}
                </td>
                <td className="small">{actorLabel(t.by, data.slotMap)}</td>
                <td>
                  {t.cancelledAt ? (
                    <span className="badge">취소됨</span>
                  ) : (
                    <button
                      className="btn sm"
                      disabled={busy}
                      onClick={() =>
                        confirm('이 매매를 취소할까요? 장부에 취소 기록이 남습니다.') &&
                        run(async () => {
                          await sr.cancelTrade(t.id, 'teacher');
                          feedback('undo');
                          await load();
                        })
                      }
                    >
                      취소
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
