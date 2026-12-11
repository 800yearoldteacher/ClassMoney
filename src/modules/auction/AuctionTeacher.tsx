// 자리 경매(교사용): 나라 자리로 경매 열기, 진행 중 경매(바로 진행·취소), 끝난 경매
import { useMemo, useState } from 'react';
import { slotLabel, type ClassData } from '../../app/classData';
import { useDoc, useRepo } from '../../app/session';
import { seatRent, seatSalePrice } from '../../domain/seats';
import type { WithId } from '../../data/store';
import type { AuctionDoc, SeatMapDoc } from '../../data/types';
import { useAction, useToast } from '../../ui/components';
import { feedback } from '../../ui/feedback';
import { Icon } from '../../ui/icons';
import { KIND_LABEL, LiveAuction, useAuctions } from './AuctionBoard';

export function AuctionTeacher({ data }: { data: ClassData }) {
  const repo = useRepo();
  const { ar, open } = useAuctions();
  const toast = useToast();
  const { busy, run } = useAction();
  const cls = data.cls!;
  const mod = data.modules.find((m) => m.type === 'auction');
  const map = useDoc<SeatMapDoc>(repo.path('seatMap', 'main')).data;
  const nationSeats = useMemo(
    () =>
      Object.entries(map?.seats ?? {})
        .map(([id, s]) => ({ ...s, id }))
        .filter((s) => s.owner === null)
        .sort((a, b) => a.no - b.no),
    [map],
  );
  const [seatId, setSeatId] = useState('');
  const [kind, setKind] = useState<AuctionDoc['kind']>('lease');
  const [start, setStart] = useState(0);
  const [step, setStep] = useState(cls.minUnit * 2);
  const [live, setLive] = useState<string | null>(null);
  const [closed, setClosed] = useState<WithId<AuctionDoc>[] | null>(null);
  const seat = nationSeats.find((s) => s.id === seatId);
  const rent = seat && map ? seatRent(seat, map, cls.minUnit, cls.rounding) : 0;
  const suggested = kind === 'buy' && map ? seatSalePrice(rent, map.saleMultiplier, cls.minUnit, cls.rounding) : rent;
  const liveA = open.find((a) => a.id === live);
  if (liveA) return <LiveAuction a={liveA} data={data} actor="teacher" onBack={() => setLive(null)} />;
  return (
    <div>
      <h1>
        <Icon value={mod?.icon ?? '🔨'} /> {mod?.label ?? '자리 경매'}
      </h1>
      <p className="muted">
        나라 소유 자리를 경매로 정합니다. <b>빌리기</b> 경매는 가장 높게 부른 친구가 세입자가 되고 낙찰가가 그 자리의 임대료가 됩니다(세입자가 바뀌면 원래 가격
        방식으로 돌아감). <b>사기</b> 경매는 낙찰가를 나라 금고에 내고 자리 주인이 됩니다.
      </p>
      {mod?.placement === 'off' && <div className="notice">지금은 모듈이 꺼져 있어 학급용에 보이지 않습니다. 이 화면에서 바로 진행해도 됩니다.</div>}
      <div className="panel">
        <h2 style={{ marginTop: 0 }}>✨ 경매 열기</h2>
        {!map || nationSeats.length === 0 ? (
          <p className="muted">나라 소유 자리가 없습니다. 교사용 → 자리에서 배치를 먼저 만들어 주세요.</p>
        ) : (
          <>
            <div className="row" style={{ alignItems: 'flex-end' }}>
              <label className="field" style={{ margin: 0 }}>
                <span>자리</span>
                <select
                  value={seatId}
                  onChange={(e) => {
                    setSeatId(e.target.value);
                    setStart(0);
                  }}
                >
                  <option value="">고르기</option>
                  {nationSeats.map((s) => (
                    <option key={s.id} value={s.id} disabled={open.some((a) => a.seatId === s.id)}>
                      {s.no}번 자리{s.tenant !== null ? ` (지금 ${slotLabel(data.slotMap.get(s.tenant), s.tenant)})` : ' (빈자리)'}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field" style={{ margin: 0 }}>
                <span>종류</span>
                <select value={kind} onChange={(e) => setKind(e.target.value as AuctionDoc['kind'])}>
                  <option value="lease">{KIND_LABEL.lease}</option>
                  <option value="buy">{KIND_LABEL.buy}</option>
                </select>
              </label>
              <label className="field" style={{ margin: 0 }}>
                <span>시작 가격({cls.currency})</span>
                <input
                  className="w-num"
                  type="number"
                  min={cls.minUnit}
                  step={cls.minUnit}
                  value={start || suggested || ''}
                  onChange={(e) => setStart(Number(e.target.value))}
                />
              </label>
              <label className="field" style={{ margin: 0 }}>
                <span>한 번에 올리는 값</span>
                <input className="w-num" type="number" min={cls.minUnit} step={cls.minUnit} value={step} onChange={(e) => setStep(Number(e.target.value))} />
              </label>
              <button
                className="btn primary"
                disabled={busy || !seat}
                onClick={() =>
                  run(async () => {
                    const id = await ar.open(seatId, kind, start || suggested, step, 'teacher');
                    feedback('ok');
                    toast.done(`${seat!.no}번 자리 경매를 열었습니다.`, () => ar.cancel(id));
                    setSeatId('');
                    setStart(0);
                  })
                }
              >
                경매 열기
              </button>
            </div>
            {seat && (
              <p className="small muted" style={{ marginBottom: 0 }}>
                참고: 지금 임대료 {rent}
                {cls.currency}
                {kind === 'buy' && map && ` · 지금 매매가 ${suggested}${cls.currency}`}. 시작 가격을 비워 두면 이 값으로 시작합니다.
              </p>
            )}
          </>
        )}
      </div>
      <div className="panel">
        <h2 style={{ marginTop: 0 }}>🔨 진행 중 {open.length}건</h2>
        {open.length === 0 && <p className="muted">진행 중인 경매가 없습니다.</p>}
        {open.map((a) => (
          <div key={a.id} className="row" style={{ padding: '0.4em 0', borderBottom: '1px solid var(--line)' }}>
            <b>{a.seatNo}번 자리</b>
            <span className="badge">{KIND_LABEL[a.kind]}</span>
            <span className="small">
              {a.bids.length ? `지금 ${a.bids[a.bids.length - 1].amount}${cls.currency} · ${slotLabel(data.slotMap.get(a.bids[a.bids.length - 1].slotNo))}` : `${a.startPrice}${cls.currency}부터`}
            </span>
            <span className="spacer" />
            <button
              className="btn sm danger"
              disabled={busy}
              onClick={() =>
                confirm('이 경매를 취소할까요? 자리는 그대로입니다.') &&
                run(async () => {
                  await ar.cancel(a.id);
                  feedback('undo');
                })
              }
            >
              취소
            </button>
            <button className="btn primary" onClick={() => setLive(a.id)}>
              여기서 진행하기
            </button>
          </div>
        ))}
      </div>
      <div className="panel">
        <div className="row">
          <h2 style={{ margin: 0 }}>📜 끝난 경매</h2>
          <span className="spacer" />
          <button className="btn" onClick={() => void ar.recentClosed().then(setClosed)}>
            {closed ? '새로 읽기' : '불러오기'}
          </button>
        </div>
        {closed && closed.length === 0 && <p className="muted">끝난 경매가 없습니다.</p>}
        {closed?.map((a) => (
          <div key={a.id} className="row small" style={{ padding: '0.3em 0', borderBottom: '1px solid var(--line)' }}>
            <b>{a.seatNo}번 자리</b> {KIND_LABEL[a.kind]} ·{' '}
            {a.winner !== null ? (
              <>
                {slotLabel(data.slotMap.get(a.winner), a.winner)} {a.price}
                {cls.currency} 낙찰
              </>
            ) : (
              '유찰'
            )}
            <span className="spacer" />
            <button
              className="btn sm"
              disabled={busy}
              onClick={() =>
                confirm('낙찰을 되돌리고 경매를 다시 진행 중으로 돌릴까요?') &&
                run(async () => {
                  await ar.undoClose(a.id, 'teacher');
                  feedback('undo');
                  setClosed(await ar.recentClosed());
                })
              }
            >
              되돌리기
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
