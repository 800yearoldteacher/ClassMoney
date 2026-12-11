// 보험 판(학급용·담당 학생용): 가입하기, 보험금 청구, 가입 현황
import { useMemo, useState, type ReactNode } from 'react';
import { slotLabel, type ClassData } from '../../app/classData';
import { useList, useRepo } from '../../app/session';
import { formatKoreanDate, todaySeoul } from '../../domain/dates';
import { claimsLeft, InsuranceRepo, policyState } from '../../data/insuranceRepo';
import type { WithId } from '../../data/store';
import type { Actor, InsuranceClaim, InsurancePolicy, InsuranceProduct } from '../../data/types';
import { useAction, useToast } from '../../ui/components';
import { feedback } from '../../ui/feedback';
import { Icon } from '../../ui/icons';

type Tab = 'join' | 'claim' | 'list';

export function useInsurance() {
  const repo = useRepo();
  const ir = useMemo(() => new InsuranceRepo(repo), [repo]);
  const products = useList<InsuranceProduct>(repo.path('insuranceProducts'));
  const policies = useList<InsurancePolicy>(repo.path('insurancePolicies'), { where: [{ field: 'status', op: '==', value: 'active' }] });
  return {
    ir,
    products: [...products.data].sort((a, b) => a.order - b.order),
    policies: policies.data,
  };
}

export const CLAIM_LABEL: Record<InsuranceClaim['status'], { text: string; cls: string }> = {
  pending: { text: '선생님 확인 중', cls: 'wait' },
  approved: { text: '받음', cls: 'paid' },
  rejected: { text: '안 됨', cls: 'arrears' },
};

export function InsuranceBoard({ data, actor }: { data: ClassData; actor: Actor }) {
  const [tab, setTab] = useState<Tab>('join');
  return (
    <div>
      <div className="row" style={{ marginBottom: '1em' }}>
        <button className={`btn big ${tab === 'join' ? 'primary' : ''}`} onClick={() => setTab('join')}>
          ✍️ 가입하기
        </button>
        <button className={`btn big ${tab === 'claim' ? 'primary' : ''}`} onClick={() => setTab('claim')}>
          🆘 보험금 청구
        </button>
        <button className={`btn big ${tab === 'list' ? 'primary' : ''}`} onClick={() => setTab('list')}>
          📋 가입 현황
        </button>
      </div>
      {tab === 'join' && <JoinTab data={data} actor={actor} />}
      {tab === 'claim' && <ClaimTab data={data} actor={actor} />}
      {tab === 'list' && <ListTab data={data} />}
    </div>
  );
}

function StudentPicker({ data, title, badge, onPick }: { data: ClassData; title: string; badge?: (no: number) => string; onPick: (no: number) => void }) {
  return (
    <div>
      <h2>{title}</h2>
      <div className="card-grid">
        {data.slots
          .filter((s) => s.nickname)
          .map((s) => (
            <button key={s.no} className="s-card" onClick={() => onPick(s.no)}>
              <span className="no">{s.no}번</span>
              <span className="nick">{s.nickname}</span>
              <span className="state">{badge?.(s.no) || '　'}</span>
            </button>
          ))}
      </div>
    </div>
  );
}

function JoinTab({ data, actor }: { data: ClassData; actor: Actor }) {
  const { ir, products, policies } = useInsurance();
  const toast = useToast();
  const { busy, run } = useAction();
  const cls = data.cls!;
  const [slotNo, setSlotNo] = useState<number | null>(null);
  const today = todaySeoul();
  const sellable = products.filter((p) => p.active);
  if (sellable.length === 0) return <div className="panel muted">선생님이 아직 보험 상품을 만들지 않았습니다(교사용 → 보험).</div>;
  if (slotNo === null) return <StudentPicker data={data} title="누가 가입하나요?" onPick={setSlotNo} />;
  const who = slotLabel(data.slotMap.get(slotNo), slotNo);
  return (
    <div>
      <div className="row" style={{ marginBottom: '1em' }}>
        <button className="btn big" onClick={() => setSlotNo(null)}>
          ← 다른 친구
        </button>
        <h2 style={{ margin: 0 }}>{who} · 어떤 보험인가요?</h2>
      </div>
      <div className="stack">
        {sellable.map((p) => {
          const has = policies.some((x) => x.slotNo === slotNo && x.productId === p.id && policyState(x, today) === 'active');
          return (
            <div key={p.id} className="panel" style={{ margin: 0 }}>
              <div className="row">
                <Icon value={p.icon} size="2.2rem" />
                <div>
                  <div style={{ fontWeight: 800, fontSize: '1.2rem' }}>{p.name}</div>
                  <div className="small">
                    {p.covers || '선생님이 정한 일'} → <b>{p.payout}</b>
                    {cls.currency} 받아요 · {p.termWeeks}주 동안 {p.maxClaims}번까지
                  </div>
                </div>
                <span className="spacer" />
                {has ? (
                  <span className="badge paid">가입 중</span>
                ) : (
                  <button
                    className="btn primary big"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const id = await ir.enroll(slotNo, p, actor);
                        feedback('ok');
                        toast.done(`${who} ${p.name}에 가입했습니다.`, () => ir.cancelPolicy(id, actor));
                        setSlotNo(null);
                      })
                    }
                  >
                    {cls.mode === 'digital' ? '가입' : '돈을 받았어요 · 가입'} ({p.premium}
                    {cls.currency})
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ClaimTab({ data, actor }: { data: ClassData; actor: Actor }) {
  const { ir, policies } = useInsurance();
  const toast = useToast();
  const { busy, run } = useAction();
  const cls = data.cls!;
  const today = todaySeoul();
  const [slotNo, setSlotNo] = useState<number | null>(null);
  const [reason, setReason] = useState<Record<string, string>>({});
  const live = policies.filter((p) => policyState(p, today) === 'active');
  if (slotNo === null) {
    return (
      <StudentPicker
        data={data}
        title="누구에게 일이 생겼나요?"
        badge={(no) => {
          const n = live.filter((p) => p.slotNo === no).length;
          return n ? `보험 ${n}개` : '';
        }}
        onPick={setSlotNo}
      />
    );
  }
  const mine = live.filter((p) => p.slotNo === slotNo);
  const who = slotLabel(data.slotMap.get(slotNo), slotNo);
  return (
    <div>
      <div className="row" style={{ marginBottom: '1em' }}>
        <button className="btn big" onClick={() => setSlotNo(null)}>
          ← 다른 친구
        </button>
        <h2 style={{ margin: 0 }}>{who}의 보험</h2>
      </div>
      {mine.length === 0 && <div className="panel muted">가입한 보험이 없습니다.</div>}
      <div className="stack">
        {mine.map((p) => (
          <PolicyCard key={p.id} p={p} data={data}>
            {claimsLeft(p) > 0 ? (
              <div className="row" style={{ marginTop: '0.6em' }}>
                <input
                  style={{ flex: 1, minWidth: '12em' }}
                  value={reason[p.id] ?? ''}
                  maxLength={60}
                  placeholder="무슨 일이 있었나요? 예: 지우개를 잃어버렸어요"
                  onChange={(e) => setReason({ ...reason, [p.id]: e.target.value })}
                />
                <button
                  className="btn primary big"
                  disabled={busy || !(reason[p.id] ?? '').trim()}
                  onClick={() =>
                    run(async () => {
                      const cid = await ir.claim(p.id, reason[p.id] ?? '', actor);
                      if (actor === 'teacher') await ir.decide(p.id, cid, true, actor);
                      feedback('ok');
                      setReason({ ...reason, [p.id]: '' });
                      toast.done(
                        actor === 'teacher' ? `${p.product.payout}${cls.currency} 보험금을 지급했습니다.` : '청구했습니다. 선생님이 확인하면 보험금을 받습니다.',
                        actor === 'teacher' ? () => ir.undoDecision(p.id, cid, actor).then(() => ir.withdrawClaim(p.id, cid)) : () => ir.withdrawClaim(p.id, cid),
                      );
                    })
                  }
                >
                  {actor === 'teacher' ? '청구·바로 지급' : '청구하기'}
                </button>
              </div>
            ) : (
              <p className="small muted" style={{ marginBottom: 0 }}>
                청구할 수 있는 횟수를 다 썼습니다.
              </p>
            )}
          </PolicyCard>
        ))}
      </div>
    </div>
  );
}

export function PolicyCard({ p, data, children }: { p: WithId<InsurancePolicy>; data: ClassData; children?: ReactNode }) {
  const cls = data.cls!;
  return (
    <div className="panel" style={{ margin: 0 }}>
      <div className="row">
        <Icon value={p.product.icon} size="2rem" />
        <div>
          <div style={{ fontWeight: 800 }}>{p.product.name}</div>
          <div className="small muted">
            {p.product.covers} · {p.product.payout}
            {cls.currency} · {formatKoreanDate(p.endDate)}까지 · 남은 청구 {claimsLeft(p)}번
          </div>
        </div>
      </div>
      {p.claims.length > 0 && (
        <div className="small" style={{ marginTop: '0.4em' }}>
          {p.claims.map((c) => (
            <div key={c.id}>
              <span className={`badge ${CLAIM_LABEL[c.status].cls}`}>{CLAIM_LABEL[c.status].text}</span> {c.reason}
            </div>
          ))}
        </div>
      )}
      {children}
    </div>
  );
}

function ListTab({ data }: { data: ClassData }) {
  const { policies } = useInsurance();
  const today = todaySeoul();
  const live = policies.filter((p) => policyState(p, today) === 'active').sort((a, b) => a.slotNo - b.slotNo || a.endDate.localeCompare(b.endDate));
  if (live.length === 0) return <div className="panel muted">지금 가입한 친구가 없습니다.</div>;
  return (
    <div className="panel">
      <table className="grid">
        <tbody>
          {live.map((p) => (
            <tr key={p.id}>
              <td>{slotLabel(data.slotMap.get(p.slotNo), p.slotNo)}</td>
              <td>
                <Icon value={p.product.icon} /> {p.product.name}
              </td>
              <td className="small">{formatKoreanDate(p.endDate)}까지</td>
              <td className="small">남은 청구 {claimsLeft(p)}번</td>
              <td>{p.hasPending && <span className="badge wait">확인 중</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
