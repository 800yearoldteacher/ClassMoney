// 은행(교사용): 상품 만들기, 이자 현황, 계좌 관리
import { useState } from 'react';
import type { ClassData } from '../../app/classData';
import { useDoc, useList, useRepo } from '../../app/session';
import { todaySeoul, weekRange } from '../../domain/dates';
import { depositInterest, savingsInterest } from '../../domain/interest';
import {
  BANK_CYCLE_LABELS,
  cycleDates,
  cycleDayLabel,
  cycleTermLabel,
  cycleUnitLabel,
  effectiveBankCycle,
  normalizeBankCycle,
  type BankCycle,
  type BankCycleKind,
} from '../../domain/savings';
import { formatKoreanDate } from '../../domain/dates';
import { ClassRepo } from '../../data/repo';
import type { BankAccount, BankConfig, BankProduct, BankSummary, ClassDoc } from '../../data/types';
import { Modal, Money, NumInput, useAction, useToast } from '../../ui/components';
import { BankBoard } from './BankBoard';
import { Icon } from '../../ui/icons';

export function BankTeacher({ data }: { data: ClassData }) {
  const repo = useRepo();
  const cls = data.cls!;
  const products = useList<BankProduct>(repo.path('bankProducts'));
  const accounts = useList<BankAccount>(repo.path('bankAccounts'), { where: [{ field: 'status', op: '==', value: 'open' }] });
  const summary = useDoc<BankSummary>(repo.path('summaries', 'bank'));
  const bankCfg = useDoc<BankConfig>(repo.path('config', 'bank'));
  const [editing, setEditing] = useState<{ id: string | null; p: BankProduct } | null>(null);
  const today = todaySeoul();
  const weekEnd = weekRange(today).end;
  const maturingThisWeek = accounts.data.filter((a) => a.maturityDate <= weekEnd);
  const interestNeeded = maturingThisWeek.reduce((s, a) => s + ClassRepo.payoutPreview(a, cls, a.maturityDate).interest, 0);
  const sorted = [...products.data].sort((a, b) => a.order - b.order);

  return (
    <div>
      <h1>🏦 은행</h1>
      <div className="stats">
        <div className="stat">
          <div className="label">열려 있는 통장</div>
          <div className="value">{accounts.data.length}개</div>
        </div>
        <div className="stat wait">
          <div className="label">이번 주 만기에 필요한 이자(실물)</div>
          <div className="value">
            <Money value={interestNeeded} unit={cls.currency} />
          </div>
        </div>
        <div className="stat paid">
          <div className="label">지금까지 발행된 이자</div>
          <div className="value">
            <Money value={summary.data?.issuedInterest ?? 0} unit={cls.currency} />
          </div>
        </div>
      </div>

      {!bankCfg.loading && <CycleSettings saved={bankCfg.data} />}

      <div className="panel" style={{ marginTop: '1.1em' }}>
        <div className="row">
          <h2 style={{ margin: 0 }}>상품</h2>
          <span className="spacer" />
          <button className="btn primary sm" onClick={() => setEditing({ id: null, p: newProduct('deposit', sorted.length) })}>
            + 예금 상품
          </button>
          <button className="btn primary sm" onClick={() => setEditing({ id: null, p: newProduct('savings', sorted.length) })}>
            + 적금 상품
          </button>
        </div>
        {sorted.length === 0 && <p className="muted">아직 상품이 없습니다. 예금·적금 상품을 만들어 주세요.</p>}
        <div className="table-wrap" style={{ marginTop: '0.6em' }}>
          <table className="grid">
            <tbody>
              {sorted.map((p) => (
                <tr key={p.id} style={{ opacity: p.active ? 1 : 0.5 }}>
                  <td><Icon value={p.icon} size="1.5rem" /></td>
                  <td>
                    <b>{p.name}</b> <span className="badge">{p.kind === 'deposit' ? '예금' : '적금'}</span> {!p.active && <span className="badge">숨김</span>}
                    <div className="small muted">{describeProduct(p, cls, effectiveBankCycle(bankCfg.data, p))}</div>
                  </td>
                  <td className="r">
                    <button className="btn sm" onClick={() => setEditing({ id: p.id, p: { ...p } })}>
                      고치기
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <h2>통장 관리(선생님으로 기록)</h2>
        <BankBoard data={data} actor="teacher" />
      </div>
      {editing && <ProductEditor editing={editing} cls={cls} cycle={effectiveBankCycle(bankCfg.data, editing.p)} onClose={() => setEditing(null)} />}
    </div>
  );
}

function newProduct(kind: BankProduct['kind'], order: number): BankProduct {
  return {
    kind,
    name: kind === 'deposit' ? '도토리 예금' : '도토리 적금',
    icon: kind === 'deposit' ? '🐿️' : '🌱',
    termPeriods: 4,
    periodUnit: 'week',
    ratePercent: 5,
    compounding: 'simple',
    minAmount: kind === 'deposit' ? 50 : null,
    maxAmount: kind === 'deposit' ? 500 : null,
    installmentMin: kind === 'savings' ? 50 : null,
    installmentMax: kind === 'savings' ? 50 : null,
    installmentDayMode: 'sameWeekday',
    installmentWeekday: null,
    active: true,
    order,
  };
}

const WD = ['일', '월', '화', '수', '목', '금', '토'];

function describeProduct(p: BankProduct, cls: ClassDoc, cycle: BankCycle): string {
  const unit = cycleUnitLabel(cycle);
  const rate = `${unit}마다 ${p.ratePercent}% ${p.compounding === 'compound' ? '복리' : '단리'}`;
  if (p.kind === 'deposit') {
    const range = `${p.minAmount ?? 0}~${p.maxAmount ?? '제한 없음'}${cls.currency}`;
    return `${cycleTermLabel(cycle, p.termPeriods)} 뒤 만기 · ${rate} · ${range}`;
  }
  const amt = p.installmentMin === p.installmentMax ? `매회 ${p.installmentMin}${cls.currency}` : `매회 ${p.installmentMin ?? 0}~${p.installmentMax ?? '제한 없음'}${cls.currency}`;
  return `${p.termPeriods}회 · ${rate} · ${amt} · 1회차는 가입일, 2회차부터 ${cycleDayLabel(cycle)}`;
}

/** 은행 공통 주기: 예금·적금 모든 상품이 함께 씁니다. */
function CycleSettings({ saved }: { saved: BankConfig | null }) {
  const repo = useRepo();
  const toast = useToast();
  const { busy, run } = useAction();
  const [c, setC] = useState<BankCycle>(normalizeBankCycle(saved));
  const today = todaySeoul();
  const sample = cycleDates(today, 4, c);
  const kinds = Object.keys(BANK_CYCLE_LABELS) as BankCycleKind[];
  return (
    <div className="panel" style={{ marginTop: '1.1em' }}>
      <h2 style={{ marginTop: 0 }}>은행 주기</h2>
      <p className="small muted" style={{ marginTop: 0 }}>
        예금과 적금 모든 상품이 이 주기 하나를 함께 씁니다. 적금은 이 주기마다 돈을 넣고, 예금·적금 이자는 모두 '이 주기마다 몇 %'로 붙습니다.
        바꾸면 새로 만드는 통장부터 적용되고, 이미 만든 통장의 날짜와 이자는 그대로입니다.
      </p>
      {!saved && <div className="notice info small">아직 은행 주기를 저장하지 않아, 상품마다 예전 설정(적금은 매주)으로 계산하고 있습니다.</div>}
      <div className="row" style={{ alignItems: 'flex-start', marginTop: '0.6em' }}>
        <label className="field">
          <span>주기</span>
          <select value={c.kind} onChange={(e) => setC({ ...c, kind: e.target.value as BankCycleKind })}>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {BANK_CYCLE_LABELS[k]}
              </option>
            ))}
          </select>
        </label>
        {(c.kind === 'weekly' || c.kind === 'biweekly') && (
          <label className="field">
            <span>2회차부터 넣는 요일</span>
            <div className="row">
              <select value={c.dayMode} onChange={(e) => setC({ ...c, dayMode: e.target.value as BankCycle['dayMode'] })}>
                <option value="joinDay">가입한 날과 같은 요일</option>
                <option value="fixed">정한 요일</option>
              </select>
              {c.dayMode === 'fixed' && (
                <select value={c.weekday} onChange={(e) => setC({ ...c, weekday: Number(e.target.value) })}>
                  {WD.map((w, i) => (
                    <option key={w} value={i}>
                      {w}요일
                    </option>
                  ))}
                </select>
              )}
            </div>
          </label>
        )}
        {c.kind === 'monthly' && (
          <label className="field">
            <span>2회차부터 넣는 날짜</span>
            <div className="row">
              <select value={c.dayMode} onChange={(e) => setC({ ...c, dayMode: e.target.value as BankCycle['dayMode'] })}>
                <option value="joinDay">가입한 날과 같은 날짜</option>
                <option value="fixed">정한 날짜</option>
              </select>
              {c.dayMode === 'fixed' && (
                <>
                  <NumInput className="w-num" min={1} max={31} value={c.dayOfMonth} onChange={(e) => setC({ ...c, dayOfMonth: Number(e.target.value) })} />
                  <span>일</span>
                </>
              )}
            </div>
          </label>
        )}
        {c.kind === 'everyNDays' && (
          <label className="field">
            <span>며칠마다</span>
            <NumInput className="w-num" min={1} max={365} value={c.everyN} onChange={(e) => setC({ ...c, everyN: Number(e.target.value) })} />
          </label>
        )}
        {c.kind === 'daily' && (
          <label className="row" style={{ gap: '0.4em', alignSelf: 'center' }}>
            <input type="checkbox" checked={c.weekdaysOnly} onChange={(e) => setC({ ...c, weekdaysOnly: e.target.checked })} />
            토·일 건너뛰기
          </label>
        )}
      </div>
      <div className="notice info small">
        오늘 가입하면: {sample.map((d, i) => `${i + 1}회차 ${formatKoreanDate(d)}`).join(' → ')} …
      </div>
      <div className="row end" style={{ marginTop: '0.6em' }}>
        <button
          className="btn primary"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await repo.saveBankConfig(c);
              toast.done('은행 주기를 저장했습니다. 새로 만드는 통장부터 적용됩니다.');
            })
          }
        >
          주기 저장
        </button>
      </div>
    </div>
  );
}

function ProductEditor({
  editing,
  cls,
  cycle,
  onClose,
}: {
  editing: { id: string | null; p: BankProduct };
  cls: ClassDoc;
  cycle: BankCycle;
  onClose: () => void;
}) {
  const repo = useRepo();
  const toast = useToast();
  const { busy, run } = useAction();
  const [p, setP] = useState<BankProduct>(editing.p);
  const isDeposit = p.kind === 'deposit';
  const unit = cycleUnitLabel(cycle);
  const fixed = !isDeposit && p.installmentMin === p.installmentMax;
  const numOrNull = (v: string) => (v === '' ? null : Number(v));
  const valid = p.name.trim() && p.termPeriods >= 1 && Number.isInteger(p.termPeriods) && p.ratePercent >= 0;

  // 미리보기
  const sampleDeposit = p.minAmount ?? 100;
  const sampleInstallment = p.installmentMin ?? 50;
  const preview = isDeposit
    ? `${sampleDeposit}${cls.currency}를 넣으면 만기에 이자 ${depositInterest(sampleDeposit, p.ratePercent, p.compounding, p.termPeriods, cls.minUnit, cls.rounding)}${cls.currency}`
    : `매회 ${sampleInstallment}${cls.currency}씩 ${p.termPeriods}번 모두 넣으면 만기에 이자 ${savingsInterest(
        Array.from({ length: p.termPeriods }, (_, i) => ({ n: i + 1, amount: sampleInstallment, paid: true })),
        p.termPeriods,
        p.ratePercent,
        p.compounding,
        cls.minUnit,
        cls.rounding,
      )}${cls.currency}`;

  return (
    <Modal title={`${isDeposit ? '예금' : '적금'} 상품 ${editing.id ? '고치기' : '만들기'}`} onClose={onClose}>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <label className="field">
          <span>그림</span>
          <input value={p.icon} onChange={(e) => setP({ ...p, icon: e.target.value })} style={{ width: '4em' }} />
        </label>
        <label className="field" style={{ flex: 1 }}>
          <span>상품 이름</span>
          <input value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} />
        </label>
      </div>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <label className="field">
          <span>{isDeposit ? `기간(${unit} 몇 번)` : `회차 수(${unit}마다 1번)`}</span>
          <NumInput className="w-num" min={1} value={p.termPeriods} onChange={(e) => setP({ ...p, termPeriods: Number(e.target.value) })} />
        </label>
        <label className="field">
          <span>{unit}마다 이율(%)</span>
          <NumInput className="w-num" min={0} step="0.1" value={p.ratePercent} onChange={(e) => setP({ ...p, ratePercent: Number(e.target.value) })} />
        </label>
        <label className="field">
          <span>계산</span>
          <select value={p.compounding} onChange={(e) => setP({ ...p, compounding: e.target.value as BankProduct['compounding'] })}>
            <option value="simple">단리</option>
            <option value="compound">복리</option>
          </select>
        </label>
      </div>
      {isDeposit ? (
        <div className="row">
          <label className="field">
            <span>최소 금액</span>
            <NumInput className="w-num" min={0} value={p.minAmount ?? ''} onChange={(e) => setP({ ...p, minAmount: numOrNull(e.target.value) })} />
          </label>
          <label className="field">
            <span>최대 금액(빈칸: 제한 없음)</span>
            <NumInput className="w-num" min={0} value={p.maxAmount ?? ''} onChange={(e) => setP({ ...p, maxAmount: numOrNull(e.target.value) })} />
          </label>
        </div>
      ) : (
        <>
          <label className="row" style={{ gap: '0.4em', marginBottom: '0.6em' }}>
            <input type="checkbox" checked={fixed} onChange={(e) => setP({ ...p, installmentMax: e.target.checked ? p.installmentMin : null })} />
            매회 같은 금액
          </label>
          <div className="row">
            <label className="field">
              <span>{fixed ? '1회 금액' : '1회 최소'}</span>
              <NumInput
                className="w-num"
                min={0}
                value={p.installmentMin ?? ''}
                onChange={(e) => {
                  const v = numOrNull(e.target.value);
                  setP({ ...p, installmentMin: v, installmentMax: fixed ? v : p.installmentMax });
                }}
              />
            </label>
            {!fixed && (
              <label className="field">
                <span>1회 최대(빈칸: 제한 없음)</span>
                <NumInput className="w-num" min={0} value={p.installmentMax ?? ''} onChange={(e) => setP({ ...p, installmentMax: numOrNull(e.target.value) })} />
              </label>
            )}
          </div>
          <div className="small muted">1회차는 가입한 날, 2회차부터 {cycleDayLabel(cycle)}에 넣습니다(위의 '은행 주기'에서 바꿉니다).</div>
        </>
      )}
      {isDeposit && <div className="small muted">만기는 가입하고 {cycleTermLabel(cycle, p.termPeriods)} 뒤입니다(위의 '은행 주기'에서 바꿉니다).</div>}
      <div className="notice info small">미리보기: {preview}</div>
      <label className="row" style={{ gap: '0.4em', margin: '0.8em 0' }}>
        <input type="checkbox" checked={p.active} onChange={(e) => setP({ ...p, active: e.target.checked })} />
        학급용에 보이기(끄면 새로 가입할 수 없고, 이미 만든 통장은 그대로입니다)
      </label>
      <div className="row end">
        <button className="btn" onClick={onClose}>
          취소
        </button>
        <button
          className="btn primary"
          disabled={!valid || busy}
          onClick={() =>
            run(async () => {
              await repo.saveProduct(editing.id, { ...p, name: p.name.trim() });
              toast.done('상품을 저장했습니다. 이미 만든 통장은 가입할 때의 조건 그대로입니다.');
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

