// 간식소(교사용): 판매 판, 설정, 승인 대기함, 간식 요청 처리, 매출 기록
import { useEffect, useState } from 'react';
import { actorLabel, type ClassData } from '../../app/classData';
import { useList, useRepo } from '../../app/session';
import { addDays, formatKoreanDate, isISODate, todaySeoul } from '../../domain/dates';
import {
  describeLimit,
  describeWindow,
  LIMIT_PERIOD_LABELS,
  LIMIT_SCOPE_LABELS,
  REVENUE_LABELS,
  revenueSplit,
  vatOf,
  type LimitPeriod,
  type LimitScope,
  type RevenueTo,
} from '../../domain/snack';
import type { SnackRepo } from '../../data/moduleRepos';
import type { WithId } from '../../data/store';
import type { SnackChange, SnackConfig, SnackDay, SnackOrder, SnackOrderStatus } from '../../data/types';
import { Modal, NumInput, useAction, useToast } from '../../ui/components';
import type { RoundingMode } from '../../domain/money';
import { Icon } from '../../ui/icons';
import { describeChange, ORDER_STATUS_LABELS, SnackBoard, useSnack } from './SnackBoard';

const WD = ['일', '월', '화', '수', '목', '금', '토'];

type Tab = 'board' | 'settings' | 'approve' | 'orders' | 'history';

export function SnackTeacher({ data }: { data: ClassData }) {
  const repo = useRepo();
  const mod = data.modules.find((m) => m.type === 'snack');
  const ctx = useSnack();
  const [tab, setTab] = useState<Tab>('board');
  const pending = useList<SnackChange>(repo.path('snackChanges'), { where: [{ field: 'status', op: '==', value: 'pending' }] });
  const orders = useList<SnackOrder>(repo.path('snackOrders'), { orderBy: { field: 'at', dir: 'desc' }, limit: 50 });
  const openOrders = orders.data.filter((o) => o.status === 'requested').length;
  const tabs: { id: Tab; label: string }[] = [
    { id: 'board', label: '판매 판' },
    { id: 'settings', label: '설정' },
    { id: 'approve', label: `승인 대기함${pending.data.length ? ` (${pending.data.length})` : ''}` },
    { id: 'orders', label: `간식 요청${openOrders ? ` (${openOrders})` : ''}` },
    { id: 'history', label: '매출 기록' },
  ];
  return (
    <div>
      <h1>
        <Icon value={mod?.icon ?? '🍪'} /> {mod?.label ?? '간식소'}
      </h1>
      <div className="row" style={{ marginBottom: '1em' }}>
        {tabs.map((t) => (
          <button key={t.id} className={`btn ${tab === t.id ? 'primary' : ''}`} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'board' && <SnackBoard data={data} actor="teacher" />}
      {tab === 'settings' && !ctx.loading && <SettingsPanel cfg={ctx.cfg} snack={ctx.snack} unit={data.cls!.currency} minUnit={data.cls!.minUnit} rounding={data.cls!.rounding} />}
      {tab === 'approve' && <ApprovePanel data={data} changes={pending.data} snack={ctx.snack} />}
      {tab === 'orders' && <OrdersPanel data={data} orders={orders.data} ctx={ctx} />}
      {tab === 'history' && !ctx.loading && <HistoryPanel snack={ctx.snack} cfg={ctx.cfg} unit={data.cls!.currency} minUnit={data.cls!.minUnit} rounding={data.cls!.rounding} />}
    </div>
  );
}

function SettingsPanel({
  cfg,
  snack,
  unit,
  minUnit,
  rounding,
}: {
  cfg: SnackConfig;
  snack: SnackRepo;
  unit: string;
  minUnit: number;
  rounding: RoundingMode;
}) {
  const toast = useToast();
  const { busy, run } = useAction();
  const [f, setF] = useState<SnackConfig>(cfg);
  const [w, setW] = useState({ weekday: 1, start: '12:30', end: '13:00' });
  const [l, setL] = useState<{ period: LimitPeriod; scope: LimitScope; max: number }>({ period: 'day', scope: 'total', max: 2 });
  const sample = revenueSplit(30, f.revenueTo, f.treasuryPercent, minUnit, rounding);
  return (
    <div>
      <div className="panel">
        <h2>⏰ 판매 시간</h2>
        <p className="muted small">하나도 없으면 언제나 팝니다. 판매 시간이 아니면 학생은 팔 수 없고, 선생님은 팔 수 있습니다.</p>
        {f.windows.map((x, i) => (
          <div key={i} className="row">
            <span>{describeWindow(x)}</span>
            <button className="btn sm" onClick={() => setF({ ...f, windows: f.windows.filter((_, j) => j !== i) })}>
              빼기
            </button>
          </div>
        ))}
        <div className="row" style={{ marginTop: '0.5em' }}>
          <select value={w.weekday} onChange={(e) => setW({ ...w, weekday: Number(e.target.value) })}>
            {WD.map((d, i) => (
              <option key={d} value={i}>
                {d}요일
              </option>
            ))}
          </select>
          <input type="time" value={w.start} onChange={(e) => setW({ ...w, start: e.target.value })} />~
          <input type="time" value={w.end} onChange={(e) => setW({ ...w, end: e.target.value })} />
          <button
            className="btn sm"
            onClick={() => {
              if (!(w.start < w.end)) return toast.fail(new Error('끝 시각이 시작 시각보다 늦어야 합니다.'));
              setF({ ...f, windows: [...f.windows, { ...w }].sort((a, b) => a.weekday - b.weekday || a.start.localeCompare(b.start)) });
            }}
          >
            ＋ 넣기
          </button>
        </div>
      </div>
      <div className="panel">
        <h2>🚦 구매 제한</h2>
        <p className="muted small">기간과 대상을 섞어 여러 개 정할 수 있습니다. 예) 하루 전체 2개 + 하루 같은 품목 1개</p>
        {f.limits.map((x, i) => (
          <div key={i} className="row">
            <span>{describeLimit(x)}</span>
            <button className="btn sm" onClick={() => setF({ ...f, limits: f.limits.filter((_, j) => j !== i) })}>
              빼기
            </button>
          </div>
        ))}
        <div className="row" style={{ marginTop: '0.5em' }}>
          <select value={l.period} onChange={(e) => setL({ ...l, period: e.target.value as LimitPeriod })}>
            {(Object.keys(LIMIT_PERIOD_LABELS) as LimitPeriod[]).map((p) => (
              <option key={p} value={p}>
                {LIMIT_PERIOD_LABELS[p]}
              </option>
            ))}
          </select>
          <select value={l.scope} onChange={(e) => setL({ ...l, scope: e.target.value as LimitScope })}>
            {(Object.keys(LIMIT_SCOPE_LABELS) as LimitScope[]).map((p) => (
              <option key={p} value={p}>
                {LIMIT_SCOPE_LABELS[p]}
              </option>
            ))}
          </select>
          <NumInput className="w-num" min={0} value={l.max} onChange={(e) => setL({ ...l, max: Number(e.target.value) })} />
          개까지
          <button className="btn sm" onClick={() => setF({ ...f, limits: [...f.limits, { ...l }] })}>
            ＋ 넣기
          </button>
        </div>
      </div>
      <div className="panel">
        <h2>💰 매출이 가는 곳</h2>
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <label className="field">
            <span>매출</span>
            <select value={f.revenueTo} onChange={(e) => setF({ ...f, revenueTo: e.target.value as RevenueTo })}>
              {(Object.keys(REVENUE_LABELS) as RevenueTo[]).map((r) => (
                <option key={r} value={r}>
                  {REVENUE_LABELS[r]}
                </option>
              ))}
            </select>
          </label>
          {f.revenueTo === 'split' && (
            <label className="field">
              <span>나라 금고 몫(%)</span>
              <NumInput className="w-num" min={0} max={100} value={f.treasuryPercent} onChange={(e) => setF({ ...f, treasuryPercent: Number(e.target.value) })} />
            </label>
          )}
          <label className="field">
            <span>재고 부족 알림(개 이하)</span>
            <NumInput className="w-num" min={0} value={f.lowStock} onChange={(e) => setF({ ...f, lowStock: Number(e.target.value) })} />
          </label>
        </div>
        <div className="notice info small">
          미리보기: 30{unit}짜리를 팔면 나라 금고 <b>{sample.treasury}</b>
          {unit}
          {f.revenueTo === 'split' || f.revenueTo === 'operator' ? `, 간식소 학생 ${sample.operator}${unit}` : ''}. 실물 모드에서 간식소 학생 몫은 학생이 실물로 가지며 앱에는 매출로만 남습니다.
        </div>
      </div>
      <div className="panel">
        <h2>🧾 부가가치세</h2>
        <label className="row" style={{ gap: '0.4em' }}>
          <input type="checkbox" checked={f.vatOn} onChange={(e) => setF({ ...f, vatOn: e.target.checked })} />
          간식소 매출의 부가세를 따로 보여 주고, [매출 기록]에서 나라 금고에 넣기
        </label>
        {f.vatOn && (
          <>
            <div className="row" style={{ marginTop: '0.5em' }}>
              <label className="field">
                <span>부가세율(매출의 %)</span>
                <NumInput className="w-num" min={0} max={100} value={f.vatPercent} onChange={(e) => setF({ ...f, vatPercent: Number(e.target.value) })} />
              </label>
            </div>
            <div className="notice info small">
              미리보기: 하루 매출이 100{unit}이면 부가세 <b>{vatOf(100, f.vatPercent, minUnit, rounding)}</b>
              {unit}, 30{unit}이면 <b>{vatOf(30, f.vatPercent, minUnit, rounding)}</b>
              {unit}. 하루 매출 합계에서 한 번만 최소 금액 단위({minUnit}
              {unit})로 맞춥니다.
            </div>
            {f.revenueTo === 'treasury' && (
              <div className="notice error small" style={{ marginTop: '0.5em' }}>
                매출이 모두 나라 금고로 들어가는 설정이라, 부가세는 보여 주기만 하고 금고에 따로 넣지 않습니다(두 번 들어가지 않게).
              </div>
            )}
          </>
        )}
      </div>
      <div className="row end">
        <button
          className="btn primary big"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await snack.saveConfig(f);
              toast.done('간식소 설정을 저장했습니다.');
            })
          }
        >
          설정 저장
        </button>
      </div>
    </div>
  );
}

function ApprovePanel({ data, changes, snack }: { data: ClassData; changes: WithId<SnackChange>[]; snack: SnackRepo }) {
  const toast = useToast();
  const { busy, run } = useAction();
  return (
    <div className="panel">
      <h2>승인 대기함</h2>
      <p className="muted small">간식소 학생이 이미 등록한 물건을 바꾸려 할 때 여기에 쌓입니다. 승인하면 바뀌고, 그사이 팔려서 줄어든 재고는 그대로 반영합니다.</p>
      {changes.length === 0 && <p className="muted">기다리는 요청이 없습니다.</p>}
      {changes.map((c) => (
        <div key={c.id} className="row" style={{ padding: '0.5em 0', borderBottom: '1px solid var(--line)' }}>
          <Icon value={c.after.icon} size="1.5rem" />
          <b>{c.itemName}</b>
          <span>{describeChange(c)}</span>
          <span className="muted small">{actorLabel(c.by, data.slotMap)}</span>
          <span className="spacer" />
          <button className="btn sm" disabled={busy} onClick={() => run(async () => (await snack.decideChange(c, false), toast.done('거절했습니다.')))}>
            거절
          </button>
          <button className="btn sm primary" disabled={busy} onClick={() => run(async () => (await snack.decideChange(c, true), toast.done('승인했습니다.')))}>
            승인
          </button>
        </div>
      ))}
    </div>
  );
}

function OrdersPanel({ data, orders, ctx }: { data: ClassData; orders: WithId<SnackOrder>[]; ctx: ReturnType<typeof useSnack> }) {
  const toast = useToast();
  const { busy, run } = useAction();
  const [receiving, setReceiving] = useState<WithId<SnackOrder> | null>(null);
  const setStatus = (o: WithId<SnackOrder>, s: SnackOrderStatus) => run(() => ctx.snack.setOrderStatus(o.id, s));
  return (
    <div className="panel">
      <h2>간식 요청</h2>
      {orders.length === 0 && <p className="muted">요청이 없습니다.</p>}
      {orders.map((o) => (
        <div key={o.id} className="row" style={{ padding: '0.5em 0', borderBottom: '1px solid var(--line)' }}>
          <b>
            {o.name} × {o.qty}
          </b>
          {o.memo && <span className="muted small">{o.memo}</span>}
          <span className="muted small">
            {actorLabel(o.by, data.slotMap)} · {formatKoreanDate(o.at.slice(0, 10), false)}
          </span>
          <span className="spacer" />
          <span className={`badge ${o.status === 'bought' ? 'paid' : o.status === 'held' ? 'arrears' : 'wait'}`}>{ORDER_STATUS_LABELS[o.status]}</span>
          {o.status !== 'bought' && (
            <>
              <button className="btn sm" disabled={busy} onClick={() => setStatus(o, 'planned')}>
                구매 예정
              </button>
              <button className="btn sm" disabled={busy} onClick={() => setStatus(o, 'held')}>
                보류
              </button>
              <button className="btn sm primary" disabled={busy} onClick={() => setReceiving(o)}>
                구매 완료·입고
              </button>
            </>
          )}
        </div>
      ))}
      {receiving && (
        <ReceiveModal
          order={receiving}
          ctx={ctx}
          onClose={() => setReceiving(null)}
          onDone={() => {
            toast.done('재고에 넣었습니다.');
            setReceiving(null);
          }}
        />
      )}
    </div>
  );
}

function ReceiveModal({ order, ctx, onClose, onDone }: { order: WithId<SnackOrder>; ctx: ReturnType<typeof useSnack>; onClose: () => void; onDone: () => void }) {
  const { busy, run } = useAction();
  const match = ctx.items.find((i) => i.name === order.name);
  const [itemId, setItemId] = useState<string>(match?.id ?? 'new');
  const [qty, setQty] = useState(order.qty);
  const [price, setPrice] = useState(10);
  return (
    <Modal title={`${order.name} 입고`} onClose={onClose}>
      <label className="field">
        <span>어느 물건 재고에 넣을까요?</span>
        <select value={itemId} onChange={(e) => setItemId(e.target.value)}>
          <option value="new">새 물건으로 등록: {order.name}</option>
          {ctx.items.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}(지금 {i.stock}개)
            </option>
          ))}
        </select>
      </label>
      <div className="row">
        <label className="field">
          <span>들어온 수량</span>
          <NumInput className="w-num" min={1} value={qty} onChange={(e) => setQty(Number(e.target.value))} />
        </label>
        {itemId === 'new' && (
          <label className="field">
            <span>가격</span>
            <NumInput className="w-num" min={0} value={price} onChange={(e) => setPrice(Number(e.target.value))} />
          </label>
        )}
      </div>
      <div className="row end">
        <button
          className="btn primary"
          disabled={busy}
          onClick={() =>
            run(async () => {
              if (itemId === 'new') {
                const id = await ctx.snack.addItem({ name: order.name, icon: '🍪', price, stock: 0 }, 'teacher', ctx.items.length);
                await ctx.snack.receiveOrder(order.id, id, qty);
              } else {
                await ctx.snack.receiveOrder(order.id, itemId, qty);
              }
              onDone();
            })
          }
        >
          구매 완료로 표시하고 재고 넣기
        </button>
      </div>
    </Modal>
  );
}

function HistoryPanel({ snack, cfg, unit, minUnit, rounding }: { snack: SnackRepo; cfg: SnackConfig; unit: string; minUnit: number; rounding: RoundingMode }) {
  const toast = useToast();
  const { busy, run } = useAction();
  const today = todaySeoul();
  const [from, setFrom] = useState(addDays(today, -13));
  const [to, setTo] = useState(today);
  const [days, setDays] = useState<SnackDay[] | null>(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (!isISODate(from) || !isISODate(to) || from > to) return;
    let alive = true;
    snack
      .listDays(from, to)
      .then((d) => alive && setDays(d.sort((a, b) => b.date.localeCompare(a.date))))
      .catch((e) => toast.fail(e));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snack, from, to, reload]);
  const list = days ?? [];
  const total = list.reduce((s, d) => s + d.revenue, 0);
  const count = list.reduce((s, d) => s + d.count, 0);
  const vatOn = cfg.vatOn;
  const canPay = vatOn && cfg.revenueTo !== 'treasury';
  const vatDue = (d: SnackDay) => vatOf(d.revenue, cfg.vatPercent, minUnit, rounding);
  const vatTotal = list.reduce((s, d) => s + vatDue(d), 0);
  const vatPaid = list.reduce((s, d) => s + (d.vat?.paid ?? 0), 0);
  const unpaid = list.filter((d) => vatDue(d) - (d.vat?.paid ?? 0) > 0);
  const vatLeft = unpaid.reduce((s, d) => s + vatDue(d) - (d.vat?.paid ?? 0), 0);
  const pay = (dates: string[], label: string) =>
    run(async () => {
      const n = await snack.payVat(dates, cfg, 'teacher');
      toast.done(`${label} 부가세 ${n}${unit}를 나라 금고에 넣었습니다.`);
      setReload((x) => x + 1);
    });
  return (
    <div className="panel">
      <h2>매출 기록</h2>
      <div className="row">
        <label className="field">
          <span>시작</span>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="field">
          <span>끝</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <span>
          합계 <b>{count}</b>개 · <b>{total}</b>
          {unit}
        </span>
      </div>
      {vatOn && (
        <div className="stats" style={{ margin: '0.8em 0' }}>
          <div className="stat">
            <div className="label">부가세({cfg.vatPercent}%)</div>
            <div className="value">
              {vatTotal}
              <span style={{ fontSize: '0.6em' }}>{unit}</span>
            </div>
          </div>
          {canPay && (
            <>
              <div className="stat paid">
                <div className="label">나라 금고에 넣음</div>
                <div className="value">
                  {vatPaid}
                  <span style={{ fontSize: '0.6em' }}>{unit}</span>
                </div>
              </div>
              <div className={`stat ${vatLeft ? 'arrears' : ''}`}>
                <div className="label">아직 안 넣음</div>
                <div className="value">
                  {vatLeft}
                  <span style={{ fontSize: '0.6em' }}>{unit}</span>
                </div>
              </div>
            </>
          )}
        </div>
      )}
      {canPay && vatLeft > 0 && (
        <div className="row end" style={{ marginBottom: '0.6em' }}>
          <button
            className="btn primary"
            disabled={busy}
            onClick={() => {
              if (!confirm(`이 기간에 아직 안 넣은 부가세 ${vatLeft}${unit}(${unpaid.length}일)를 나라 금고 수입으로 기록합니다.`)) return;
              void pay(
                unpaid.map((d) => d.date),
                '이 기간',
              );
            }}
          >
            안 넣은 부가세 모두 나라 금고에 넣기({vatLeft}
            {unit})
          </button>
        </div>
      )}
      <div className="table-wrap">
        <table className="grid">
          <thead>
            <tr>
              <th>날짜</th>
              <th className="r">판매 개수</th>
              <th className="r">매출</th>
              {vatOn && <th className="r">부가세</th>}
              {canPay && <th>나라 금고</th>}
            </tr>
          </thead>
          <tbody>
            {list.map((d) => {
              const due = vatDue(d);
              const paid = d.vat?.paid ?? 0;
              return (
                <tr key={d.date}>
                  <td>{formatKoreanDate(d.date)}</td>
                  <td className="r num">{d.count}</td>
                  <td className="r num">{d.revenue}</td>
                  {vatOn && <td className="r num">{due}</td>}
                  {canPay && (
                    <td>
                      <div className="row" style={{ gap: '0.4em' }}>
                        {paid > 0 && (
                          <span className="badge paid">
                            {paid}
                            {unit} 넣음
                          </span>
                        )}
                        {due > paid && (
                          <button className="btn sm" disabled={busy} onClick={() => void pay([d.date], formatKoreanDate(d.date, false))}>
                            {due - paid}
                            {unit} 넣기
                          </button>
                        )}
                        {paid > due && <span className="small muted">판매 취소로 부가세가 줄었습니다. 취소 후 다시 넣어 주세요.</span>}
                        {paid > 0 && (
                          <button
                            className="btn sm danger"
                            disabled={busy}
                            onClick={() => {
                              if (!confirm(`${formatKoreanDate(d.date, false)}에 넣은 부가세 ${paid}${unit}를 취소합니다. 장부에는 취소 기록이 남습니다.`)) return;
                              void run(async () => {
                                await snack.cancelVat(d.date, 'teacher');
                                toast.done('부가세 기록을 취소했습니다.');
                                setReload((x) => x + 1);
                              });
                            }}
                          >
                            취소
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
