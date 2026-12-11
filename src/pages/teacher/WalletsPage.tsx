// 학생 통장(디지털 모드, 교사용): 잔액 보기, 넣기·빼기(시작 자금·상벌), 거래 내역
import { useMemo, useState } from 'react';
import { slotLabel, type ClassData } from '../../app/classData';
import { useList, useRepo } from '../../app/session';
import { StudentRepo } from '../../data/studentRepo';
import type { Wallet } from '../../data/types';
import { Modal, Money, useAction, useToast } from '../../ui/components';
import { feedback } from '../../ui/feedback';
import { LedgerList } from '../student/LedgerList';

export function WalletsPage({ data }: { data: ClassData }) {
  const repo = useRepo();
  const cls = data.cls!;
  const wallets = useList<Wallet>(repo.path('wallets'));
  const byNo = new Map(wallets.data.map((w) => [Number(w.id), w.balance]));
  const [adjust, setAdjust] = useState<number[] | null>(null);
  const [view, setView] = useState<number | null>(null);
  const total = data.slots.reduce((s, x) => s + (byNo.get(x.no) ?? 0), 0);
  return (
    <div>
      <h1>👛 학생 통장</h1>
      {cls.mode !== 'digital' && <div className="notice">지금은 실물 모드입니다. 학급 설정에서 디지털 모드로 바꾸면 통장을 씁니다.</div>}
      <div className="stats">
        <div className="stat">
          <div className="label">학생 통장 합계</div>
          <div className="value">
            <Money value={total} unit={cls.currency} />
          </div>
        </div>
      </div>
      <div className="panel">
        <div className="row" style={{ marginBottom: '0.6em' }}>
          <h2 style={{ margin: 0 }}>잔액</h2>
          <span className="spacer" />
          <button className="btn" onClick={() => setAdjust(data.slots.map((s) => s.no))}>
            ➕ 모두에게 넣기·빼기
          </button>
        </div>
        <div className="table-wrap">
          <table className="grid">
            <thead>
              <tr>
                <th>번호</th>
                <th>별명</th>
                <th className="r">잔액</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.slots.map((s) => {
                const b = byNo.get(s.no) ?? 0;
                return (
                  <tr key={s.no}>
                    <td className="num" style={{ fontWeight: 800 }}>
                      {s.no}
                    </td>
                    <td>{s.nickname}</td>
                    <td className="r num" style={{ fontWeight: 800, color: b < 0 ? 'var(--arrears)' : undefined }}>
                      {b}
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button className="btn sm" onClick={() => setAdjust([s.no])}>
                        넣기·빼기
                      </button>{' '}
                      <button className="btn sm" onClick={() => setView(s.no)}>
                        거래 내역
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="small muted" style={{ marginBottom: 0 }}>
          잔액은 장부 기록(월급·세금·예적금·간식·임대료·넣기·빼기)과 함께 자동으로 바뀝니다. 잘못 넣었으면 같은 금액을 '빼기'로 바로잡습니다(장부는 고치지 않습니다).
        </p>
      </div>
      {adjust && <AdjustModal data={data} slots={adjust} onClose={() => setAdjust(null)} />}
      {view !== null && (
        <Modal title={`${slotLabel(data.slotMap.get(view), view)} 거래 내역`} onClose={() => setView(null)}>
          <LedgerList slotNo={view} unit={cls.currency} />
        </Modal>
      )}
    </div>
  );
}

function AdjustModal({ data, slots, onClose }: { data: ClassData; slots: number[]; onClose: () => void }) {
  const repo = useRepo();
  const toast = useToast();
  const { busy, run } = useAction();
  const sr = useMemo(() => new StudentRepo(repo), [repo]);
  const [sign, setSign] = useState<1 | -1>(1);
  const [amount, setAmount] = useState(0);
  const [memo, setMemo] = useState('');
  const cls = data.cls!;
  const who = slots.length === 1 ? slotLabel(data.slotMap.get(slots[0]), slots[0]) : `학생 ${slots.length}명 모두`;
  return (
    <Modal title={`${who} 통장`} onClose={onClose}>
      <div className="row">
        <button className={`btn ${sign === 1 ? 'primary' : ''}`} onClick={() => setSign(1)}>
          ➕ 넣기
        </button>
        <button className={`btn ${sign === -1 ? 'primary' : ''}`} onClick={() => setSign(-1)}>
          ➖ 빼기
        </button>
      </div>
      <div className="row" style={{ marginTop: '0.6em' }}>
        <label className="field">
          <span>금액({cls.currency})</span>
          <input className="w-num" type="number" min={0} step={cls.minUnit} value={amount || ''} onChange={(e) => setAmount(Math.max(0, Math.floor(Number(e.target.value))))} />
        </label>
        <label className="field" style={{ flex: 1 }}>
          <span>까닭(학생 거래 내역에 보입니다)</span>
          <input value={memo} maxLength={30} placeholder={sign === 1 ? '예: 시작 자금, 칭찬 상금' : '예: 약속 어김 벌금'} onChange={(e) => setMemo(e.target.value)} />
        </label>
      </div>
      <div className="row end">
        <button
          className="btn primary"
          disabled={busy || amount <= 0}
          onClick={() =>
            run(async () => {
              for (const no of slots) await sr.adjust(no, sign * amount, memo, 'teacher');
              feedback('ok');
              toast.done(`${who} 통장에 ${amount}${cls.currency}를 ${sign === 1 ? '넣었습니다' : '뺐습니다'}.`);
              onClose();
            })
          }
        >
          {sign === 1 ? '넣기' : '빼기'}
        </button>
      </div>
    </Modal>
  );
}
