// 국세청 판(다했어요판 방식): 카드를 누르면 납부, '못 냄'을 누르면 체납
import { useState } from 'react';
import { slotLabel, type ClassData } from '../../app/classData';
import { useDoc, useList, useRepo } from '../../app/session';
import { formatKoreanDate } from '../../domain/dates';
import type { WithId } from '../../data/store';
import type { Actor, RoundDoc, RoundItemStatus, RoundsMeta, TaxDoc } from '../../data/types';
import { useToast } from '../../ui/components';
import { feedback } from '../../ui/feedback';

export function TaxBoard({ data, actor }: { data: ClassData; actor: Actor }) {
  const repo = useRepo();
  const meta = useDoc<RoundsMeta>(repo.path('meta', 'rounds'));
  const taxes = useList<TaxDoc>(repo.path('taxes'));
  const active = taxes.data.filter((t) => t.active);
  const [taxId, setTaxId] = useState<string | null>(null);
  const tax = active.find((t) => t.id === taxId) ?? active[0];
  const rid = tax ? meta.data?.currentTax?.[tax.id] : undefined;
  return (
    <div>
      {active.length > 1 && (
        <div className="row" style={{ marginBottom: '1em' }}>
          {active.map((t) => (
            <button key={t.id} className={`btn big ${t.id === tax?.id ? 'primary' : ''}`} onClick={() => setTaxId(t.id)}>
              {t.name}
            </button>
          ))}
        </div>
      )}
      {!meta.loading && !rid && (
        <div className="panel" style={{ textAlign: 'center' }}>
          <h2>아직 걷을 세금이 없습니다</h2>
          <p className="muted">세금 걷는 날이 되면 이 화면에 학생 카드가 나타납니다.</p>
        </div>
      )}
      {rid && tax && <RoundBoard rid={rid} tax={tax} data={data} actor={actor} />}
    </div>
  );
}

function RoundBoard({ rid, tax, data, actor }: { rid: string; tax: WithId<TaxDoc>; data: ClassData; actor: Actor }) {
  const repo = useRepo();
  const toast = useToast();
  const { data: round } = useDoc<RoundDoc>(repo.path('rounds', rid));
  const [pending, setPending] = useState<string | null>(null);
  const cls = data.cls!;
  if (!round) return null;
  const items = Object.entries(round.items)
    .map(([k, v]) => ({ no: Number(k), ...v }))
    .sort((a, b) => a.no - b.no);
  const expected = items.reduce((s, i) => s + i.amount, 0);
  const collected = items.filter((i) => i.status === 'paid').reduce((s, i) => s + i.amount, 0);
  const notYet = items.filter((i) => i.status === 'due').length;
  const arrears = items.filter((i) => i.status === 'arrears').length;
  const closed = !!round.closedAt;

  const mark = async (no: number, status: RoundItemStatus, prev: RoundItemStatus) => {
    const key = `${no}`;
    if (pending) return;
    setPending(key);
    try {
      await repo.markTax(rid, no, status, actor);
      feedback(status === 'paid' ? 'ok' : status === 'arrears' ? 'warn' : 'undo');
      const who = slotLabel(data.slotMap.get(no), no);
      const msg = status === 'paid' ? `${who} 납부 완료` : status === 'arrears' ? `${who} 못 냄(체납)` : `${who} 처음으로 되돌림`;
      toast.done(msg, status === 'due' ? undefined : () => repo.markTax(rid, no, prev, actor));
    } catch (e) {
      toast.fail(e);
    } finally {
      setPending(null);
    }
  };

  return (
    <div>
      <div className="row" style={{ marginBottom: '0.8em' }}>
        <h2 style={{ margin: 0 }}>
          {formatKoreanDate(round.dueDate)} {tax.name}
        </h2>
        {closed && <span className="badge">지난 회차(닫힘)</span>}
      </div>
      <div className="stats" style={{ marginBottom: '1em' }}>
        <div className="stat">
          <div className="label">걷을 돈</div>
          <div className="value">{expected}</div>
        </div>
        <div className="stat paid">
          <div className="label">걷은 돈</div>
          <div className="value">{collected}</div>
        </div>
        <div className="stat wait">
          <div className="label">아직 안 냄</div>
          <div className="value">{notYet}명</div>
        </div>
        <div className="stat arrears">
          <div className="label">못 냄</div>
          <div className="value">{arrears}명</div>
        </div>
      </div>
      <div className="card-grid">
        {items.map((i) => {
          const slot = data.slotMap.get(i.no);
          const stateText = i.status === 'paid' ? '✔ 냈어요' : i.status === 'arrears' ? '✖ 못 냄' : '';
          return (
            <div
              key={i.no}
              role="button"
              tabIndex={0}
              aria-label={`${slotLabel(slot, i.no)} ${i.amount}${cls.currency} ${stateText || '안 냄'}`}
              className={`s-card ${i.status === 'paid' ? 'paid' : i.status === 'arrears' ? 'arrears' : ''}`}
              style={{ opacity: pending === `${i.no}` ? 0.6 : 1 }}
              onClick={() => i.status === 'due' && !closed && void mark(i.no, 'paid', 'due')}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && i.status === 'due' && !closed && void mark(i.no, 'paid', 'due')}
            >
              <span className="no">{i.no}번</span>
              <span className="nick">{slot?.nickname || '　'}</span>
              <span className="amt">
                {i.amount}
                <span style={{ fontSize: '0.75em' }}>{cls.currency}</span>
              </span>
              <span className="state">{stateText || '　'}</span>
              {!closed && (
                <div className="row" style={{ gap: '0.3em', marginTop: '0.3em' }} onClick={(e) => e.stopPropagation()}>
                  {i.status === 'due' ? (
                    <button className="btn sm danger" onClick={() => void mark(i.no, 'arrears', 'due')}>
                      못 냄
                    </button>
                  ) : (
                    <button className="btn sm" onClick={() => void mark(i.no, 'due', i.status)} aria-label="처음으로 되돌리기">
                      ↩
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <p className="muted small" style={{ marginTop: '1em' }}>
        카드를 누르면 <b>냈어요</b>, '못 냄'을 누르면 체납입니다. 못 낸 세금은 월급날에 연체료와 함께 월급에서 뗍니다. 다음 회차가 시작될 때까지 표시하지 않은 친구는
        자동으로 '못 냄'이 됩니다.
      </p>
    </div>
  );
}
