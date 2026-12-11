// 보험(교사용): 상품 만들기, 보험금 청구 승인·거절, 가입 현황, 보험사 돈
import { useState } from 'react';
import { actorLabel, slotLabel, type ClassData } from '../../app/classData';
import { useDoc } from '../../app/session';
import { todaySeoul } from '../../domain/dates';
import { policyState } from '../../data/insuranceRepo';
import type { WithId } from '../../data/store';
import type { InsuranceProduct, InsuranceSummary } from '../../data/types';
import { Modal, Money, useAction, useToast } from '../../ui/components';
import { feedback } from '../../ui/feedback';
import { Icon } from '../../ui/icons';
import { PolicyCard, useInsurance } from './InsuranceBoard';

export function InsuranceTeacher({ data }: { data: ClassData }) {
  const { ir, products, policies } = useInsurance();
  const toast = useToast();
  const { busy, run } = useAction();
  const cls = data.cls!;
  const sum = useDoc<InsuranceSummary>(ir.summaryPath).data;
  const mod = data.modules.find((m) => m.type === 'insurance');
  const [edit, setEdit] = useState<WithId<InsuranceProduct> | 'new' | null>(null);
  const today = todaySeoul();
  const pending = policies.flatMap((p) => p.claims.filter((c) => c.status === 'pending').map((c) => ({ p, c })));
  const live = policies.filter((p) => policyState(p, today) === 'active').sort((a, b) => a.slotNo - b.slotNo);
  const balance = (sum?.premiums ?? 0) - (sum?.payouts ?? 0);
  return (
    <div>
      <h1>
        <Icon value={mod?.icon ?? '🛡️'} /> {mod?.label ?? '보험'}
      </h1>
      <p className="muted">
        학생은 보험료를 한 번 내고 정해진 기간 동안 보장을 받습니다. 정한 일이 생기면 보험 담당이 청구하고, 선생님이 승인하면 보험금을 받습니다.
        {cls.mode === 'physical' ? ' 실물 모드에서는 승인 뒤 보험 담당이 실물로 보험금을 내줍니다.' : ' 디지털 모드에서는 통장으로 오갑니다.'}
      </p>
      {mod?.placement === 'off' && <div className="notice">지금은 모듈이 꺼져 있어 학급용·학생용에 보이지 않습니다. 교사용 → 모듈에서 표시 위치를 정해 주세요.</div>}
      <div className="stats">
        <div className="stat">
          <div className="label">받은 보험료</div>
          <div className="value">
            <Money value={sum?.premiums ?? 0} unit={cls.currency} />
          </div>
        </div>
        <div className="stat arrears">
          <div className="label">내준 보험금</div>
          <div className="value">
            <Money value={sum?.payouts ?? 0} unit={cls.currency} />
          </div>
        </div>
        <div className={`stat ${balance < 0 ? 'arrears' : 'paid'}`}>
          <div className="label">보험사가 가진 돈</div>
          <div className="value">
            <Money value={balance} unit={cls.currency} />
          </div>
        </div>
      </div>

      {balance < 0 && <p className="notice small">내준 보험금이 받은 보험료보다 많습니다. 실물 모드라면 모자란 만큼 선생님이 보험사에 돈을 채워 주세요(보험료나 보험금을 다시 정해 보는 것도 좋은 공부입니다).</p>}
      <div className="panel">
        <h2 style={{ marginTop: 0 }}>🔔 승인 기다리는 청구 {pending.length > 0 && <span className="badge wait">{pending.length}</span>}</h2>
        {pending.length === 0 && <p className="muted">기다리는 청구가 없습니다.</p>}
        {pending.map(({ p, c }) => (
          <div key={c.id} className="row" style={{ padding: '0.5em 0', borderBottom: '1px solid var(--line)' }}>
            <b>{slotLabel(data.slotMap.get(p.slotNo), p.slotNo)}</b>
            <span>
              <Icon value={p.product.icon} /> {p.product.name}
            </span>
            <span>“{c.reason}”</span>
            <span className="small muted">{actorLabel(c.by, data.slotMap)} 적음</span>
            <span className="spacer" />
            <button
              className="btn"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await ir.decide(p.id, c.id, false, 'teacher');
                  toast.done('거절했습니다.', () => ir.undoDecision(p.id, c.id, 'teacher'));
                })
              }
            >
              거절
            </button>
            <button
              className="btn green"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await ir.decide(p.id, c.id, true, 'teacher');
                  feedback('ok');
                  toast.done(`${c.amount}${cls.currency} 보험금을 승인했습니다.`, () => ir.undoDecision(p.id, c.id, 'teacher'));
                })
              }
            >
              승인 ({c.amount}
              {cls.currency})
            </button>
          </div>
        ))}
      </div>

      <div className="panel">
        <div className="row">
          <h2 style={{ margin: 0 }}>📦 보험 상품</h2>
          <span className="spacer" />
          <button className="btn primary" onClick={() => setEdit('new')}>
            ＋ 상품 추가
          </button>
        </div>
        {products.length === 0 && <p className="muted">예: 준비물 보험(준비물을 잃어버리면), 우유 보험(우유를 쏟으면), 건강 보험(아파서 결석하면).</p>}
        <table className="grid" style={{ marginTop: '0.6em' }}>
          <tbody>
            {products.map((p) => (
              <tr key={p.id} style={{ opacity: p.active ? 1 : 0.5 }}>
                <td>
                  <Icon value={p.icon} /> <b>{p.name}</b>
                </td>
                <td className="small">{p.covers}</td>
                <td className="small">
                  보험료 {p.premium} → 보험금 {p.payout}
                  {cls.currency}
                </td>
                <td className="small">
                  {p.termWeeks}주 · {p.maxClaims}번
                </td>
                <td>
                  <button className="btn sm" onClick={() => setEdit(p)}>
                    고치기
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="panel">
        <h2 style={{ marginTop: 0 }}>📋 가입 중 {live.length}건</h2>
        <div className="stack">
          {live.map((p) => (
            <div key={p.id}>
              <div className="small" style={{ fontWeight: 700 }}>
                {slotLabel(data.slotMap.get(p.slotNo), p.slotNo)}
              </div>
              <PolicyCard p={p} data={data}>
                {p.claims.every((c) => c.status === 'rejected') && (
                  <div className="row end">
                    <button
                      className="btn sm danger"
                      disabled={busy}
                      onClick={() =>
                        confirm('가입을 취소하고 보험료를 돌려줄까요? 장부에 취소 기록이 남습니다.') &&
                        run(async () => {
                          await ir.cancelPolicy(p.id, 'teacher');
                          feedback('undo');
                        })
                      }
                    >
                      가입 취소(보험료 돌려줌)
                    </button>
                  </div>
                )}
              </PolicyCard>
            </div>
          ))}
        </div>
      </div>
      {edit && <ProductModal data={data} product={edit === 'new' ? null : edit} order={products.length} onClose={() => setEdit(null)} />}
    </div>
  );
}

function ProductModal({ data, product, order, onClose }: { data: ClassData; product: WithId<InsuranceProduct> | null; order: number; onClose: () => void }) {
  const { ir } = useInsurance();
  const { busy, run } = useAction();
  const cls = data.cls!;
  const [f, setF] = useState<InsuranceProduct>(
    product ?? { name: '', icon: '🛡️', premium: cls.minUnit * 6, payout: cls.minUnit * 10, termWeeks: 4, maxClaims: 1, covers: '', active: true, order },
  );
  const num = (k: keyof InsuranceProduct, label: string, step = 1) => (
    <label className="field">
      <span>{label}</span>
      <input className="w-num" type="number" min={step} step={step} value={f[k] as number} onChange={(e) => setF({ ...f, [k]: Number(e.target.value) })} />
    </label>
  );
  return (
    <Modal title={product ? '보험 상품 고치기' : '보험 상품 추가'} onClose={onClose}>
      <div className="row">
        <label className="field">
          <span>그림</span>
          <input value={f.icon} style={{ width: '4em' }} onChange={(e) => setF({ ...f, icon: e.target.value })} />
        </label>
        <label className="field" style={{ flex: 1 }}>
          <span>이름</span>
          <input value={f.name} maxLength={20} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </label>
      </div>
      <label className="field">
        <span>어떤 일이 생기면 받나요?(학생에게 보임)</span>
        <input value={f.covers} maxLength={40} placeholder="예: 준비물을 잃어버렸을 때" onChange={(e) => setF({ ...f, covers: e.target.value })} />
      </label>
      <div className="row">
        {num('premium', `보험료(${cls.currency})`, cls.minUnit)}
        {num('payout', `보험금(${cls.currency})`, cls.minUnit)}
        {num('termWeeks', '보장 기간(주)')}
        {num('maxClaims', '청구 횟수')}
      </div>
      <label className="row" style={{ gap: '0.4em' }}>
        <input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />
        지금 팔기(끄면 새 가입만 막고, 가입한 학생은 그대로)
      </label>
      <p className="small muted">상품을 고쳐도 이미 가입한 학생의 조건은 가입할 때 그대로입니다.</p>
      <div className="row end">
        <button className="btn" onClick={onClose}>
          닫기
        </button>
        <button
          className="btn primary"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await ir.saveProduct(product?.id ?? null, f);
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
