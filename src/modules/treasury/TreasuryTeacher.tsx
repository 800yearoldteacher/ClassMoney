// 나라 금고(교사용): 잔액, 지출 입력, 기록 보기·취소
import { useCallback, useEffect, useState } from 'react';
import { actorLabel, type ClassData } from '../../app/classData';
import { useDoc, useRepo } from '../../app/session';
import { formatKoreanDate, isISODate, todaySeoul } from '../../domain/dates';
import type { WithId } from '../../data/store';
import type { LedgerEntry, TreasurySummary } from '../../data/types';
import { Money, NumInput, useAction, useToast } from '../../ui/components';

export function TreasuryTeacher({ data }: { data: ClassData }) {
  const repo = useRepo();
  const cls = data.cls!;
  const summary = useDoc<TreasurySummary>(repo.path('treasury', 'summary'));
  const toast = useToast();
  const { busy, run } = useAction();
  const [date, setDate] = useState(todaySeoul());
  const [memo, setMemo] = useState('');
  const [amount, setAmount] = useState('');
  const [entries, setEntries] = useState<WithId<LedgerEntry>[]>([]);
  const [limit, setLimit] = useState(30);

  const load = useCallback(async () => setEntries(await repo.listTreasuryEntries(limit)), [repo, limit]);
  useEffect(() => {
    void load();
  }, [load, summary.data?.updatedAt]);

  const reversed = new Set(entries.filter((e) => e.reversalOf).map((e) => e.reversalOf));
  const amt = Number(amount);
  const valid = memo.trim() && Number.isInteger(amt) && amt > 0 && isISODate(date);
  const s = summary.data;

  return (
    <div>
      <h1>💰 나라 금고</h1>
      <div className="stats">
        <div className="stat paid">
          <div className="label">수입(세금·밀린 세금·연체료·부가세 등)</div>
          <div className="value">
            <Money value={s?.income ?? 0} unit={cls.currency} />
          </div>
        </div>
        <div className="stat arrears">
          <div className="label">지출</div>
          <div className="value">
            <Money value={s?.expense ?? 0} unit={cls.currency} />
          </div>
        </div>
        <div className="stat">
          <div className="label">잔액</div>
          <div className="value">
            <Money value={s?.balance ?? 0} unit={cls.currency} />
          </div>
        </div>
      </div>

      <div className="panel" style={{ marginTop: '1.1em' }}>
        <h2>지출 입력</h2>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid) return;
            void run(async () => {
              await repo.addExpense(date, memo.trim(), amt, 'teacher');
              setMemo('');
              setAmount('');
              toast.done('지출을 기록했습니다.');
            });
          }}
        >
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="날짜" />
          <input placeholder="용도(예: 학급 파티 간식)" value={memo} onChange={(e) => setMemo(e.target.value)} style={{ flex: '1 1 220px' }} aria-label="용도" />
          <NumInput className="w-num" min={1} placeholder="금액" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="금액" />
          <span>{cls.currency}</span>
          <button className="btn primary" disabled={!valid || busy}>
            기록
          </button>
        </form>
      </div>

      <div className="panel">
        <h2>기록</h2>
        <p className="muted small">장부는 고치거나 지우지 않습니다. 잘못 넣은 지출은 '취소'를 누르면 취소 기록이 추가됩니다.</p>
        <div className="table-wrap">
          <table className="grid">
            <thead>
              <tr>
                <th>날짜</th>
                <th>내용</th>
                <th>누가</th>
                <th className="r">수입</th>
                <th className="r">지출</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => {
                const isIncome = e.to === 'treasury';
                const isReversed = reversed.has(e.id);
                return (
                  <tr key={e.id} style={{ opacity: isReversed ? 0.5 : 1 }}>
                    <td className="small">{formatKoreanDate(e.date)}</td>
                    <td>
                      {e.type === 'reversal' && <span className="badge arrears">취소</span>} {e.memo}
                      {e.from.startsWith('slot:') && <span className="muted small"> · {actorLabel(e.from, data.slotMap)}</span>}
                      {isReversed && <span className="badge">취소됨</span>}
                    </td>
                    <td className="small muted">{actorLabel(e.createdBy, data.slotMap)}</td>
                    <td className="r num">{isIncome ? e.amount : ''}</td>
                    <td className="r num">{isIncome ? '' : e.amount}</td>
                    <td className="r">
                      {e.type === 'expense' && !isReversed && (
                        <button
                          className="btn sm danger"
                          disabled={busy}
                          onClick={() => {
                            if (!confirm(`'${e.memo}' 지출 ${e.amount}${cls.currency}를 취소합니다.`)) return;
                            void run(() => repo.reverseTreasuryEntry(e, 'teacher'));
                          }}
                        >
                          취소
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {entries.length >= limit && (
          <div className="row end" style={{ marginTop: '0.6em' }}>
            <button className="btn sm" onClick={() => setLimit(limit + 30)}>
              더 보기
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
