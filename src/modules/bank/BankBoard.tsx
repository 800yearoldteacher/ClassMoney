// 은행 판(학급용·교사용 공용): 계좌 개설, 적금 납입 기록, 만기 알림·지급, 중도 해지
import { useMemo, useState } from 'react';
import { slotLabel, type ClassData } from '../../app/classData';
import { useDoc, useList, useRepo } from '../../app/session';
import { formatKoreanDate, todaySeoul, weekRange } from '../../domain/dates';
import { accountCycleUnitLabel, cycleTermLabel, cycleUnitLabel, effectiveBankCycle, installmentState } from '../../domain/savings';
import { ClassRepo } from '../../data/repo';
import type { WithId } from '../../data/store';
import type { Actor, BankAccount, BankConfig, BankProduct, Installment } from '../../data/types';
import { AmountPicker } from '../../ui/AmountPicker';
import { Modal, Money, useAction, useToast } from '../../ui/components';
import { feedback } from '../../ui/feedback';
import { Icon } from '../../ui/icons';

type Tab = 'alerts' | 'accounts' | 'open';

export function BankBoard({ data, actor }: { data: ClassData; actor: Actor }) {
  const repo = useRepo();
  const cls = data.cls!;
  const accounts = useList<BankAccount>(repo.path('bankAccounts'), { where: [{ field: 'status', op: '==', value: 'open' }] });
  const products = useList<BankProduct>(repo.path('bankProducts'));
  const today = todaySeoul();
  const weekEnd = weekRange(today).end;
  const maturing = accounts.data.filter((a) => a.maturityDate <= weekEnd).sort((a, b) => a.maturityDate.localeCompare(b.maturityDate));
  const [tab, setTab] = useState<Tab>(maturing.length ? 'alerts' : 'accounts');
  const activeProducts = products.data.filter((p) => p.active).sort((a, b) => a.order - b.order);

  return (
    <div>
      <div className="row" style={{ marginBottom: '1em' }}>
        <button className={`btn big ${tab === 'accounts' ? 'primary' : ''}`} onClick={() => setTab('accounts')}>
          📒 통장 보기
        </button>
        <button className={`btn big ${tab === 'open' ? 'primary' : ''}`} onClick={() => setTab('open')}>
          ✨ 새 통장 만들기
        </button>
        <button className={`btn big ${tab === 'alerts' ? 'primary' : ''}`} onClick={() => setTab('alerts')}>
          🔔 이번 주 만기 {maturing.length > 0 && <span className="badge arrears">{maturing.length}</span>}
        </button>
      </div>
      {tab === 'accounts' && <AccountsTab data={data} accounts={accounts.data} actor={actor} />}
      {tab === 'open' && <OpenTab data={data} products={activeProducts} actor={actor} onDone={() => setTab('accounts')} />}
      {tab === 'alerts' && (
        <div className="stack">
          {maturing.length === 0 && <div className="panel muted">이번 주에 만기가 되는 통장이 없습니다.</div>}
          {maturing.map((a) => (
            <AccountCard key={a.id} acc={a} data={data} actor={actor} showOwner />
          ))}
        </div>
      )}
      {cls.mode === 'physical' && (
        <p className="muted small" style={{ marginTop: '1.2em' }}>
          실물 돈을 먼저 받거나 내준 뒤에 앱에 기록합니다. 이자는 새로 생기는 돈이라 나라 금고에서 나가지 않습니다.
        </p>
      )}
    </div>
  );
}

function AccountsTab({ data, accounts, actor }: { data: ClassData; accounts: WithId<BankAccount>[]; actor: Actor }) {
  const [slotNo, setSlotNo] = useState<number | null>(null);
  const bySlot = useMemo(() => {
    const m = new Map<number, WithId<BankAccount>[]>();
    for (const a of accounts) m.set(a.slotNo, [...(m.get(a.slotNo) ?? []), a]);
    return m;
  }, [accounts]);
  const today = todaySeoul();
  if (slotNo !== null) {
    const mine = (bySlot.get(slotNo) ?? []).sort((a, b) => a.openedAt.localeCompare(b.openedAt));
    return (
      <div>
        <div className="row" style={{ marginBottom: '1em' }}>
          <button className="btn big" onClick={() => setSlotNo(null)}>
            ← 다른 친구
          </button>
          <h2 style={{ margin: 0 }}>{slotLabel(data.slotMap.get(slotNo), slotNo)}의 통장</h2>
        </div>
        {mine.length === 0 && <div className="panel muted">열려 있는 통장이 없습니다.</div>}
        <div className="stack">
          {mine.map((a) => (
            <AccountCard key={a.id} acc={a} data={data} actor={actor} />
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="card-grid">
      {data.slots
        .filter((s) => s.nickname)
        .map((s) => {
          const list = bySlot.get(s.no) ?? [];
          const due = list.some((a) => a.installments.some((i) => installmentState(a.installments.map((x) => x.dueDate), i.n, a.maturityDate, i.paid, today) === 'open'));
          return (
            <button key={s.no} className={`s-card ${list.length ? 'selected' : ''}`} onClick={() => setSlotNo(s.no)}>
              <span className="no">{s.no}번</span>
              <span className="nick">{s.nickname}</span>
              <span className="state">{list.length ? `통장 ${list.length}개` : '　'}</span>
              {due && <span className="corner badge wait">넣는 날</span>}
            </button>
          );
        })}
    </div>
  );
}

const STATE_LABEL: Record<string, { text: string; cls: string }> = {
  paid: { text: '넣음', cls: 'paid' },
  open: { text: '넣는 날', cls: 'wait' },
  upcoming: { text: '아직', cls: '' },
  missed: { text: '못 넣음', cls: 'arrears' },
};

function AccountCard({ acc, data, actor, showOwner }: { acc: WithId<BankAccount>; data: ClassData; actor: Actor; showOwner?: boolean }) {
  const repo = useRepo();
  const toast = useToast();
  const { busy, run } = useAction();
  const cls = data.cls!;
  const today = todaySeoul();
  const [paying, setPaying] = useState<Installment | null>(null);
  const [cashOut, setCashOut] = useState(false);
  const dates = acc.installments.map((i) => i.dueDate);
  const pv = ClassRepo.payoutPreview(acc, cls, today);
  const atMaturity = ClassRepo.payoutPreview(acc, cls, acc.maturityDate);
  const matured = today >= acc.maturityDate;
  return (
    <div className="panel" style={{ margin: 0, borderColor: matured ? 'var(--paid)' : undefined, borderWidth: matured ? 2 : 1 }}>
      <div className="row">
        <Icon value={acc.product.icon} size="2rem" />
        <div>
          <div style={{ fontWeight: 800, fontSize: '1.2rem' }}>
            {showOwner && <span>{slotLabel(data.slotMap.get(acc.slotNo), acc.slotNo)} · </span>}
            {acc.product.name}
          </div>
          <div className="small muted">
            {acc.product.kind === 'deposit' ? '예금' : '적금'} · {formatKoreanDate(acc.startDate)} 가입 · 만기 {formatKoreanDate(acc.maturityDate)} · {accountCycleUnitLabel(acc.product)}마다{' '}
            {acc.product.ratePercent}% {acc.product.compounding === 'compound' ? '복리' : '단리'}
          </div>
        </div>
        <span className="spacer" />
        <div style={{ textAlign: 'right' }}>
          <div className="small muted">넣은 돈</div>
          <div style={{ fontWeight: 800, fontSize: '1.4rem' }}>
            <Money value={pv.principal} unit={cls.currency} />
          </div>
          <div className="small muted">
            만기에 받을 돈 <b>{atMaturity.total}</b>
            {cls.currency}
          </div>
        </div>
      </div>
      {acc.product.kind === 'savings' && (
        <div className="row" style={{ gap: '0.4em', marginTop: '0.8em' }}>
          {acc.installments.map((i) => {
            const st = installmentState(dates, i.n, acc.maturityDate, i.paid, today);
            const lab = STATE_LABEL[st];
            return (
              <button
                key={i.n}
                className={`btn sm ${st === 'open' ? 'primary' : ''}`}
                disabled={busy || (st !== 'open' && st !== 'paid')}
                title={formatKoreanDate(i.dueDate)}
                onClick={() => {
                  if (st === 'open') setPaying(i);
                  else if (st === 'paid' && confirm(`${i.n}회차 ${i.amount}${cls.currency} 넣은 기록을 취소할까요?`)) {
                    void run(async () => {
                      await repo.undoInstallment(acc.id, i.n, actor);
                      feedback('undo');
                    });
                  }
                }}
              >
                {i.n}회 <span className={`badge ${lab.cls}`}>{st === 'paid' ? `${i.amount}` : lab.text}</span>
              </button>
            );
          })}
        </div>
      )}
      <div className="row end" style={{ marginTop: '0.8em' }}>
        <button className={`btn ${matured ? 'green big' : 'danger'}`} disabled={busy} onClick={() => setCashOut(true)}>
          {matured ? '🎉 만기 — 돈 찾기' : '중도 해지'}
        </button>
      </div>
      {paying && (
        <InstallmentModal
          acc={acc}
          ins={paying}
          data={data}
          onClose={() => setPaying(null)}
          onSubmit={(amount) =>
            run(async () => {
              await repo.recordInstallment(acc.id, paying.n, amount, actor);
              feedback('ok');
              setPaying(null);
              toast.done(`${paying.n}회차 ${amount}${cls.currency}를 넣었습니다.`, () => repo.undoInstallment(acc.id, paying.n, actor));
            })
          }
        />
      )}
      {cashOut && (
        <Modal title={matured ? '만기 — 돈 찾기' : '중도 해지'} onClose={() => setCashOut(false)}>
          {!matured && <div className="notice">만기 전에 찾으면 <b>이자는 0</b>이고 넣은 돈(원금)만 돌려받습니다.</div>}
          <div className="stats" style={{ margin: '1em 0' }}>
            <div className="stat">
              <div className="label">넣은 돈</div>
              <div className="value">{pv.principal}</div>
            </div>
            <div className="stat paid">
              <div className="label">이자</div>
              <div className="value">{pv.interest}</div>
            </div>
            <div className="stat">
              <div className="label">돌려줄 돈</div>
              <div className="value">{pv.total}</div>
            </div>
          </div>
          <p>
            은행원은 실물 <b>{pv.total}{cls.currency}</b>를 먼저 내준 뒤 '지급 완료'를 누르세요.
          </p>
          <div className="row end">
            <button className="btn" onClick={() => setCashOut(false)}>
              닫기
            </button>
            <button
              className="btn green big"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await repo.payout(acc.id, actor);
                  feedback('ok');
                  setCashOut(false);
                  toast.done(`${pv.total}${cls.currency} 지급 완료`, () => repo.undoPayout(acc.id, actor));
                })
              }
            >
              지급 완료
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function InstallmentModal({
  acc,
  ins,
  data,
  onClose,
  onSubmit,
}: {
  acc: WithId<BankAccount>;
  ins: Installment;
  data: ClassData;
  onClose: () => void;
  onSubmit: (amount: number) => void;
}) {
  const repo = useRepo();
  const products = useList<BankProduct>(repo.path('bankProducts'));
  const p = products.data.find((x) => x.id === acc.productId);
  const fixed = p && p.installmentMin && p.installmentMin === p.installmentMax ? p.installmentMin : null;
  const [amount, setAmount] = useState(0);
  const value = fixed ?? amount;
  const cls = data.cls!;
  return (
    <Modal title={`${ins.n}회차 넣기`} onClose={onClose}>
      <p style={{ marginTop: 0 }}>
        {slotLabel(data.slotMap.get(acc.slotNo), acc.slotNo)} · {acc.product.name}
      </p>
      {fixed ? (
        <div style={{ textAlign: 'center', fontSize: '3rem', fontWeight: 900 }}>
          {fixed}
          <span style={{ fontSize: '1.4rem' }}>{cls.currency}</span>
        </div>
      ) : (
        <AmountPicker value={amount} onChange={setAmount} denominations={cls.denominations} unit={cls.currency} min={p?.installmentMin} max={p?.installmentMax} />
      )}
      <div className="row end" style={{ marginTop: '1em' }}>
        <button className="btn" onClick={onClose}>
          닫기
        </button>
        <button className="btn primary big" disabled={value <= 0} onClick={() => onSubmit(value)}>
          돈을 받았어요
        </button>
      </div>
    </Modal>
  );
}

function OpenTab({ data, products, actor, onDone }: { data: ClassData; products: WithId<BankProduct>[]; actor: Actor; onDone: () => void }) {
  const repo = useRepo();
  const toast = useToast();
  const { busy, run } = useAction();
  const cls = data.cls!;
  const [slotNo, setSlotNo] = useState<number | null>(null);
  const [product, setProduct] = useState<WithId<BankProduct> | null>(null);
  const [amount, setAmount] = useState(0);
  const bankCfg = useDoc<BankConfig>(repo.path('config', 'bank'));
  if (products.length === 0) return <div className="panel muted">선생님이 아직 은행 상품을 만들지 않았습니다(교사용 → 은행).</div>;
  if (slotNo === null) {
    return (
      <div>
        <h2>누구의 통장인가요?</h2>
        <div className="card-grid">
          {data.slots
            .filter((s) => s.nickname)
            .map((s) => (
              <button key={s.no} className="s-card" onClick={() => setSlotNo(s.no)}>
                <span className="no">{s.no}번</span>
                <span className="nick">{s.nickname}</span>
              </button>
            ))}
        </div>
      </div>
    );
  }
  if (!product) {
    return (
      <div>
        <div className="row" style={{ marginBottom: '1em' }}>
          <button className="btn big" onClick={() => setSlotNo(null)}>
            ←
          </button>
          <h2 style={{ margin: 0 }}>{slotLabel(data.slotMap.get(slotNo), slotNo)} · 어떤 상품인가요?</h2>
        </div>
        <div className="tile-grid">
          {products.map((p) => (
            <button
              key={p.id}
              className="tile"
              onClick={() => {
                setProduct(p);
                setAmount(p.kind === 'savings' && p.installmentMin && p.installmentMin === p.installmentMax ? p.installmentMin : 0);
              }}
            >
              <span className="icon"><Icon value={p.icon} /></span>
              {p.name}
              <span className="sub">
                {p.kind === 'deposit' ? '예금' : '적금'} ·{' '}
                {p.kind === 'deposit' ? cycleTermLabel(effectiveBankCycle(bankCfg.data, p), p.termPeriods) : `${p.termPeriods}회`} ·{' '}
                {cycleUnitLabel(effectiveBankCycle(bankCfg.data, p))}마다 {p.ratePercent}%
              </span>
            </button>
          ))}
        </div>
      </div>
    );
  }
  const isDeposit = product.kind === 'deposit';
  const fixed = !isDeposit && product.installmentMin && product.installmentMin === product.installmentMax;
  return (
    <div className="panel" style={{ maxWidth: 640 }}>
      <div className="row" style={{ marginBottom: '0.6em' }}>
        <button className="btn big" onClick={() => setProduct(null)}>
          ←
        </button>
        <h2 style={{ margin: 0 }}>
          {slotLabel(data.slotMap.get(slotNo), slotNo)} · <Icon value={product.icon} /> {product.name}
        </h2>
      </div>
      <p className="muted" style={{ marginTop: 0 }}>
        {isDeposit ? '가입할 때 한 번에 넣는 돈' : '오늘 넣는 1회차 돈'}을 받고 금액을 맞춰 주세요.
      </p>
      {fixed ? (
        <div style={{ textAlign: 'center', fontSize: '3rem', fontWeight: 900 }}>
          {amount}
          <span style={{ fontSize: '1.4rem' }}>{cls.currency}</span>
        </div>
      ) : (
        <AmountPicker
          value={amount}
          onChange={setAmount}
          denominations={cls.denominations}
          unit={cls.currency}
          min={isDeposit ? product.minAmount : product.installmentMin}
          max={isDeposit ? product.maxAmount : product.installmentMax}
        />
      )}
      <div className="row end" style={{ marginTop: '1em' }}>
        <button
          className="btn primary big"
          disabled={busy || amount <= 0}
          onClick={() =>
            run(async () => {
              const id = await repo.openAccount(slotNo, product, amount, actor);
              feedback('ok');
              toast.done(`${slotLabel(data.slotMap.get(slotNo), slotNo)} ${product.name} 통장을 만들었습니다.`, () => repo.cancelAccount(id, actor));
              setProduct(null);
              setSlotNo(null);
              onDone();
            })
          }
        >
          돈을 받았어요 · 통장 만들기
        </button>
      </div>
    </div>
  );
}
