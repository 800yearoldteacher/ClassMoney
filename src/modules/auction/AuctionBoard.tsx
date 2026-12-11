// 자리 경매 판(학급용·담당 학생용·교사용 공용): 진행 중 경매 고르기 → 부르기 → 낙찰
import { useMemo, useState } from 'react';
import { slotLabel, type ClassData } from '../../app/classData';
import { useList, useRepo } from '../../app/session';
import { AuctionRepo, minNextBid } from '../../data/auctionRepo';
import type { WithId } from '../../data/store';
import type { Actor, AuctionDoc } from '../../data/types';
import { useAction, useToast } from '../../ui/components';
import { feedback } from '../../ui/feedback';

export const KIND_LABEL: Record<AuctionDoc['kind'], string> = { buy: '사기(주인 되기)', lease: '빌리기(세입자 되기)' };

export function useAuctions() {
  const repo = useRepo();
  const ar = useMemo(() => new AuctionRepo(repo), [repo]);
  const open = useList<AuctionDoc>(repo.path('auctions'), { where: [{ field: 'status', op: '==', value: 'open' }] });
  return { ar, open: [...open.data].sort((a, b) => a.seatNo - b.seatNo) };
}

export function AuctionBoard({ data, actor }: { data: ClassData; actor: Actor }) {
  const { open } = useAuctions();
  const [sel, setSel] = useState<string | null>(null);
  const cur = open.find((a) => a.id === sel);
  const cls = data.cls!;
  if (cur) return <LiveAuction a={cur} data={data} actor={actor} onBack={() => setSel(null)} />;
  if (open.length === 0) return <div className="panel muted">지금 진행 중인 경매가 없습니다. 선생님이 교사용 → 자리 경매에서 경매를 엽니다.</div>;
  return (
    <div>
      <h2>어느 경매를 할까요?</h2>
      <div className="tile-grid">
        {open.map((a) => (
          <button key={a.id} className="tile" onClick={() => setSel(a.id)}>
            <span className="icon">🪑</span>
            {a.seatNo}번 자리
            <span className="sub">
              {KIND_LABEL[a.kind]} · 지금 {a.bids.length ? `${a.bids[a.bids.length - 1].amount}${cls.currency}` : `${a.startPrice}${cls.currency}부터`}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function LiveAuction({ a, data, actor, onBack }: { a: WithId<AuctionDoc>; data: ClassData; actor: Actor; onBack: () => void }) {
  const { ar } = useAuctions();
  const toast = useToast();
  const { busy, run } = useAction();
  const cls = data.cls!;
  const min = minNextBid(a);
  const [extra, setExtra] = useState(0);
  const amount = min + extra * a.step;
  const top = a.bids[a.bids.length - 1];
  return (
    <div>
      <div className="row" style={{ marginBottom: '1em' }}>
        <button className="btn big" onClick={onBack}>
          ← 경매 목록
        </button>
        <h2 style={{ margin: 0 }}>
          🔨 {a.seatNo}번 자리 · {KIND_LABEL[a.kind]}
        </h2>
      </div>
      <div className="panel" style={{ textAlign: 'center' }}>
        <div className="muted" style={{ fontWeight: 700 }}>
          {top ? '지금 가장 높게 부른 값' : '시작 가격'}
        </div>
        <div style={{ fontSize: '4rem', fontWeight: 900, lineHeight: 1.1 }}>
          {top ? top.amount : a.startPrice}
          <span style={{ fontSize: '1.6rem' }}> {cls.currency}</span>
        </div>
        <div style={{ fontSize: '1.4rem', fontWeight: 800, minHeight: '1.6em' }}>{top ? `🙋 ${slotLabel(data.slotMap.get(top.slotNo), top.slotNo)}` : '아직 부른 친구가 없어요'}</div>
        {a.kind === 'lease' && <p className="small muted">빌리기 경매는 낙찰가가 이 자리의 임대료가 됩니다(임대료 날마다 냄).</p>}
      </div>
      <div className="panel">
        <div className="row" style={{ justifyContent: 'center' }}>
          <button className="btn big" aria-label="한 단계 낮추기" disabled={extra <= 0} onClick={() => setExtra(extra - 1)}>
            −{a.step}
          </button>
          <span style={{ fontSize: '2.2rem', fontWeight: 900, minWidth: '5em', textAlign: 'center' }}>
            {amount}
            <span style={{ fontSize: '1rem' }}>{cls.currency}</span>
          </span>
          <button className="btn big" aria-label="한 단계 올리기" onClick={() => setExtra(extra + 1)}>
            ＋{a.step}
          </button>
        </div>
        <p className="muted" style={{ textAlign: 'center' }}>
          값을 정하고, 손을 든 친구를 누르세요.
        </p>
        <div className="card-grid">
          {data.slots
            .filter((s) => s.nickname)
            .map((s) => (
              <button
                key={s.no}
                className={`s-card ${top?.slotNo === s.no ? 'selected' : ''}`}
                disabled={busy || top?.slotNo === s.no}
                onClick={() =>
                  run(async () => {
                    await ar.bid(a.id, s.no, amount, actor);
                    feedback('ok');
                    setExtra(0);
                  })
                }
              >
                <span className="no">{s.no}번</span>
                <span className="nick">{s.nickname}</span>
              </button>
            ))}
        </div>
      </div>
      <div className="row end">
        <button
          className="btn"
          disabled={busy || a.bids.length === 0}
          onClick={() =>
            run(async () => {
              await ar.undoBid(a.id);
              feedback('undo');
            })
          }
        >
          ↩ 마지막 부름 지우기
        </button>
        <button
          className="btn green big"
          disabled={busy}
          onClick={() =>
            confirm(top ? `${slotLabel(data.slotMap.get(top.slotNo), top.slotNo)}에게 ${top.amount}${cls.currency}에 낙찰할까요?` : '부른 친구가 없어 유찰로 끝낼까요?') &&
            run(async () => {
              const done = await ar.close(a.id, actor);
              feedback('ok');
              toast.done(
                done.winner !== null
                  ? `🔨 낙찰! ${slotLabel(data.slotMap.get(done.winner), done.winner)} · ${done.price}${cls.currency}${a.kind === 'buy' && cls.mode === 'physical' ? ' (실물 돈을 받아 주세요)' : ''}`
                  : '유찰로 끝냈습니다.',
                () => ar.undoClose(a.id, actor),
              );
              onBack();
            })
          }
        >
          🔨 {top ? '낙찰!' : '유찰로 끝내기'}
        </button>
      </div>
      {a.bids.length > 0 && (
        <div className="panel small">
          <b>부른 순서</b>
          <div className="row" style={{ gap: '0.3em 1em', marginTop: '0.3em' }}>
            {a.bids.map((b, i) => (
              <span key={i}>
                {slotLabel(data.slotMap.get(b.slotNo), b.slotNo)} {b.amount}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
