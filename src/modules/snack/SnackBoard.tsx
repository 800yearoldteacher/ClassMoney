// 간식소 판: 팔기, 오늘 판매, 물건 등록·바꾸기 요청, 간식 요청
import { useCallback, useEffect, useMemo, useState } from 'react';
import { actorLabel, slotLabel, type ClassData } from '../../app/classData';
import { useDoc, useList, useRepo } from '../../app/session';
import { formatKoreanDate, nowSeoulTime, todaySeoul } from '../../domain/dates';
import { describeWindow, saleWindowAt, vatOf, violatedLimit } from '../../domain/snack';
import { DEFAULT_SNACK_CONFIG, SnackRepo } from '../../data/moduleRepos';
import { AppError } from '../../data/repo';
import type { WithId } from '../../data/store';
import type { Actor, SnackChange, SnackConfig, SnackDay, SnackItem, SnackItemFields, SnackOrder, SnackOrderStatus, SnackSale } from '../../data/types';
import { Modal, NumInput, useAction, useToast } from '../../ui/components';
import { feedback } from '../../ui/feedback';
import { Icon } from '../../ui/icons';

export const ORDER_STATUS_LABELS: Record<SnackOrderStatus, string> = {
  requested: '요청함',
  planned: '구매 예정',
  bought: '구매 완료',
  held: '보류',
};

export function useSnack() {
  const repo = useRepo();
  const snack = useMemo(() => new SnackRepo(repo), [repo]);
  const cfgDoc = useDoc<SnackConfig>(snack.configPath);
  const cfg: SnackConfig = { ...DEFAULT_SNACK_CONFIG, ...(cfgDoc.data ?? {}) };
  const items = useList<SnackItem>(repo.path('snackItems'));
  const sorted = [...items.data].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  return { snack, cfg, items: sorted, loading: cfgDoc.loading || items.loading };
}

/** 30초마다 지금 시각을 다시 봅니다(판매 시간 표시용). */
function useClock() {
  const [now, setNow] = useState(() => ({ date: todaySeoul(), time: nowSeoulTime() }));
  useEffect(() => {
    const t = window.setInterval(() => setNow({ date: todaySeoul(), time: nowSeoulTime() }), 30000);
    return () => window.clearInterval(t);
  }, []);
  return now;
}

type Tab = 'sell' | 'sales' | 'items' | 'orders';

export function SnackBoard({ data, actor }: { data: ClassData; actor: Actor }) {
  const [tab, setTab] = useState<Tab>('sell');
  const ctx = useSnack();
  const tabs: { id: Tab; label: string }[] = [
    { id: 'sell', label: '🛒 팔기' },
    { id: 'sales', label: '📋 오늘 판매' },
    { id: 'items', label: '📦 물건' },
    { id: 'orders', label: '📝 간식 요청' },
  ];
  return (
    <div>
      <div className="row" style={{ marginBottom: '1em' }}>
        {tabs.map((t) => (
          <button key={t.id} className={`btn big ${tab === t.id ? 'primary' : ''}`} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'sell' && <SellTab data={data} actor={actor} ctx={ctx} />}
      {tab === 'sales' && <SalesTab data={data} actor={actor} snack={ctx.snack} />}
      {tab === 'items' && <ItemsTab actor={actor} ctx={ctx} />}
      {tab === 'orders' && <OrdersTab data={data} actor={actor} snack={ctx.snack} />}
    </div>
  );
}

function SellTab({ data, actor, ctx }: { data: ClassData; actor: Actor; ctx: ReturnType<typeof useSnack> }) {
  const repo = useRepo();
  const toast = useToast();
  const { snack, cfg, items } = ctx;
  const now = useClock();
  const { data: day } = useDoc<SnackDay>(snack.dayPath(now.date));
  const [picked, setPicked] = useState<WithId<SnackItem> | null>(null);
  const [busy, setBusy] = useState(false);
  const win = saleWindowAt(cfg.windows, now.date, now.time);
  const isTeacher = actor === 'teacher';
  const cls = data.cls!;
  const visible = items.filter((i) => i.active);
  const low = visible.filter((i) => i.stock <= cfg.lowStock);

  const sell = async (item: WithId<SnackItem>, buyer: number, force = false) => {
    setBusy(true);
    try {
      const saleId = await snack.sell(item.id, buyer, cfg, actor, { date: now.date, windowIndex: win.index, force });
      feedback('ok');
      setPicked(null);
      toast.done(`${slotLabel(data.slotMap.get(buyer), buyer)} · ${item.name} ${item.price}${cls.currency}`, () => snack.cancelSale(saleId, actor));
    } catch (e) {
      if (isTeacher && e instanceof AppError && e.message.startsWith('구매 제한') && confirm(`${e.message}\n선생님 권한으로 그래도 팔까요?`)) {
        setBusy(false);
        return sell(item, buyer, true);
      }
      toast.fail(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="stats" style={{ marginBottom: '1em' }}>
        <div className="stat paid">
          <div className="label">오늘 판매</div>
          <div className="value">{day?.count ?? 0}개</div>
        </div>
        <div className="stat">
          <div className="label">오늘 매출</div>
          <div className="value">
            {day?.revenue ?? 0}
            <span style={{ fontSize: '0.6em' }}>{cls.currency}</span>
          </div>
        </div>
        {cfg.vatOn && (
          <div className="stat">
            <div className="label">오늘 부가세({cfg.vatPercent}%)</div>
            <div className="value">
              {vatOf(day?.revenue ?? 0, cfg.vatPercent, cls.minUnit, cls.rounding)}
              <span style={{ fontSize: '0.6em' }}>{cls.currency}</span>
            </div>
          </div>
        )}
        <div className={`stat ${low.length ? 'arrears' : ''}`}>
          <div className="label">재고 부족</div>
          <div className="value">{low.length}개</div>
        </div>
      </div>
      {!win.open && (
        <div className="notice" style={{ marginBottom: '1em' }}>
          ⏰ 지금은 판매 시간이 아닙니다. 판매 시간: {cfg.windows.map(describeWindow).join(', ')}
          {isTeacher && ' (선생님은 팔 수 있습니다)'}
        </div>
      )}
      {low.length > 0 && <div className="notice error small" style={{ marginBottom: '1em' }}>재고 부족: {low.map((i) => `${i.name} ${i.stock}개`).join(', ')}</div>}
      {visible.length === 0 && <div className="panel muted">팔 물건이 없습니다. '📦 물건'에서 먼저 등록해 주세요.</div>}
      <div className="tile-grid">
        {visible.map((i) => (
          <button
            key={i.id}
            className="tile"
            disabled={i.stock <= 0 || (!win.open && !isTeacher)}
            style={{ opacity: i.stock <= 0 || (!win.open && !isTeacher) ? 0.45 : 1 }}
            onClick={() => setPicked(i)}
          >
            <span className="icon">
              <Icon value={i.icon} />
            </span>
            {i.name}
            <span className="sub">
              {i.price}
              {cls.currency} · {i.stock}개 남음
            </span>
          </button>
        ))}
      </div>
      {picked && (
        <Modal title={`${picked.name} — 누가 사나요?`} onClose={() => setPicked(null)}>
          <div className="card-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))' }}>
            {data.slots
              .map((s) => {
                const key = String(s.no);
                const counts = {
                  day: day?.buys?.[key] ?? {},
                  week: {},
                  window: win.index === null ? {} : (day?.wbuys?.[String(win.index)]?.[key] ?? {}),
                };
                const over = violatedLimit(
                  cfg.limits.filter((l) => l.period !== 'week'),
                  counts,
                  picked.id,
                  win.index,
                );
                return (
                  <button
                    key={s.no}
                    className={`s-card ${over ? 'arrears' : ''}`}
                    style={{ minHeight: 110 }}
                    disabled={busy}
                    onClick={() => void sell(picked, s.no)}
                  >
                    <span className="no">{s.no}번</span>
                    <span className="nick">{s.nickname || '　'}</span>
                    <span className="state small">{over ? '제한 넘음' : '　'}</span>
                  </button>
                );
              })}
          </div>
          <p className="muted small" style={{ marginBottom: 0 }}>
            {cfg.limits.length ? '빨간 카드는 오늘 더 살 수 없는 친구입니다.' : '구매 제한이 없습니다.'} 돈을 받은 뒤 사는 친구 카드를 눌러 주세요.
          </p>
        </Modal>
      )}
      <p className="muted small" style={{ marginTop: '1em' }}>
        기록하는 사람: {actorLabel(actor, data.slotMap)} · 잘못 눌렀으면 바로 나오는 '되돌리기'나 '📋 오늘 판매'에서 취소합니다. {repo.store.kind === 'local' ? '(시험판)' : ''}
      </p>
    </div>
  );
}

function SalesTab({ data, actor, snack }: { data: ClassData; actor: Actor; snack: SnackRepo }) {
  const toast = useToast();
  const { busy, run } = useAction();
  const today = todaySeoul();
  const [sales, setSales] = useState<WithId<SnackSale>[] | null>(null);
  const cls = data.cls!;
  const load = useCallback(() => {
    snack
      .listSales(today)
      .then((s) => setSales(s.sort((a, b) => b.at.localeCompare(a.at))))
      .catch((e) => toast.fail(e));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snack, today]);
  useEffect(load, [load]);
  if (!sales) return <p className="muted">불러오는 중…</p>;
  return (
    <div className="panel">
      <div className="row">
        <h2 style={{ margin: 0 }}>{formatKoreanDate(today)} 판매 기록</h2>
        <span className="spacer" />
        <button className="btn sm" onClick={load}>
          새로 고침
        </button>
      </div>
      {sales.length === 0 && <p className="muted">오늘 판매가 없습니다.</p>}
      <div className="table-wrap">
        <table>
          <tbody>
            {sales.map((s) => (
              <tr key={s.id} style={{ opacity: s.cancelledAt ? 0.5 : 1 }}>
                <td className="small">{new Date(s.at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}</td>
                <td>
                  <Icon value={s.icon} /> {s.itemName}
                </td>
                <td>{slotLabel(data.slotMap.get(s.buyer), s.buyer)}</td>
                <td className="num">
                  {s.price}
                  {cls.currency}
                </td>
                <td className="small muted">{actorLabel(s.by, data.slotMap)}</td>
                <td>
                  {s.cancelledAt ? (
                    <span className="badge">취소됨</span>
                  ) : (
                    <button
                      className="btn sm danger"
                      disabled={busy}
                      onClick={() => {
                        if (!confirm(`${slotLabel(data.slotMap.get(s.buyer), s.buyer)}의 ${s.itemName} 판매를 취소할까요? 재고가 1개 돌아옵니다.`)) return;
                        void run(async () => {
                          await snack.cancelSale(s.id, actor);
                          feedback('undo');
                          load();
                        });
                      }}
                    >
                      취소
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ItemsTab({ actor, ctx }: { actor: Actor; ctx: ReturnType<typeof useSnack> }) {
  const repo = useRepo();
  const { snack, items } = ctx;
  const isTeacher = actor === 'teacher';
  const pending = useList<SnackChange>(repo.path('snackChanges'), { where: [{ field: 'status', op: '==', value: 'pending' }] });
  const [editing, setEditing] = useState<{ item: WithId<SnackItem> | null; f: SnackItemFields } | null>(null);
  return (
    <div>
      <div className="row" style={{ marginBottom: '1em' }}>
        <button className="btn big primary" onClick={() => setEditing({ item: null, f: { name: '', icon: '🍪', price: 10, stock: 10 } })}>
          ＋ 새 물건 등록
        </button>
        {!isTeacher && <span className="muted small">이미 등록한 물건을 바꾸면 선생님 승인을 기다립니다. 팔면 재고는 저절로 줄어듭니다.</span>}
      </div>
      <div className="table-wrap panel">
        <table>
          <thead>
            <tr>
              <th>그림</th>
              <th>이름</th>
              <th>가격</th>
              <th>재고</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.id} style={{ opacity: i.active ? 1 : 0.5 }}>
                <td>
                  <Icon value={i.icon} size="1.6rem" />
                </td>
                <td>
                  {i.name} {!i.active && <span className="badge">숨김</span>}
                </td>
                <td className="num">{i.price}</td>
                <td className="num">{i.stock}</td>
                <td>
                  <button className="btn sm" onClick={() => setEditing({ item: i, f: { name: i.name, icon: i.icon, price: i.price, stock: i.stock } })}>
                    바꾸기
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pending.data.length > 0 && (
        <div className="panel">
          <h2>선생님 승인을 기다리는 바꾸기 요청</h2>
          {pending.data.map((c) => (
            <p key={c.id} className="small">
              {c.itemName}: {describeChange(c)}
            </p>
          ))}
        </div>
      )}
      {editing && <ItemEditor editing={editing} actor={actor} snack={snack} order={items.length} onClose={() => setEditing(null)} />}
    </div>
  );
}

export function describeChange(c: Pick<SnackChange, 'before' | 'after'>): string {
  const parts: string[] = [];
  if (c.before.name !== c.after.name) parts.push(`이름 ${c.before.name} → ${c.after.name}`);
  if (c.before.icon !== c.after.icon) parts.push(`그림 ${c.before.icon} → ${c.after.icon}`);
  if (c.before.price !== c.after.price) parts.push(`가격 ${c.before.price} → ${c.after.price}`);
  if (c.before.stock !== c.after.stock) parts.push(`재고 ${c.before.stock} → ${c.after.stock}`);
  return parts.join(', ');
}

function ItemEditor({
  editing,
  actor,
  snack,
  order,
  onClose,
}: {
  editing: { item: WithId<SnackItem> | null; f: SnackItemFields };
  actor: Actor;
  snack: SnackRepo;
  order: number;
  onClose: () => void;
}) {
  const toast = useToast();
  const { busy, run } = useAction();
  const [f, setF] = useState(editing.f);
  const [active, setActive] = useState(editing.item?.active ?? true);
  const isTeacher = actor === 'teacher';
  const save = () =>
    run(async () => {
      if (!editing.item) {
        await snack.addItem(f, actor, order);
        toast.done(`${f.name} 등록했습니다.`);
      } else if (isTeacher) {
        await snack.updateItem(editing.item.id, { ...f, active });
        toast.done('바꿨습니다.');
      } else {
        await snack.requestChange(editing.item, f, actor);
        toast.done('선생님 승인을 기다립니다.');
      }
      feedback('ok');
      onClose();
    });
  return (
    <Modal title={editing.item ? '물건 바꾸기' : '새 물건 등록'} onClose={onClose}>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <label className="field">
          <span>그림</span>
          <input value={f.icon} style={{ width: '4em', fontSize: '1.4rem' }} onChange={(e) => setF({ ...f, icon: e.target.value })} />
        </label>
        <label className="field">
          <span>이름</span>
          <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </label>
        <label className="field">
          <span>가격</span>
          <NumInput className="w-num" min={0} value={f.price} onChange={(e) => setF({ ...f, price: Number(e.target.value) })} />
        </label>
        <label className="field">
          <span>재고</span>
          <NumInput className="w-num" min={0} value={f.stock} onChange={(e) => setF({ ...f, stock: Number(e.target.value) })} />
        </label>
      </div>
      {isTeacher && editing.item && (
        <label className="row" style={{ gap: '0.4em' }}>
          <input type="checkbox" checked={!active} onChange={(e) => setActive(!e.target.checked)} /> 판매 판에서 숨기기
        </label>
      )}
      {!isTeacher && editing.item && <p className="notice small">이미 등록한 물건이라 선생님이 승인하면 바뀝니다.</p>}
      <div className="row end" style={{ marginTop: '1em' }}>
        <button className="btn" onClick={onClose}>
          닫기
        </button>
        <button className="btn primary" disabled={busy} onClick={() => void save()}>
          {editing.item && !isTeacher ? '승인 요청' : '저장'}
        </button>
      </div>
    </Modal>
  );
}

function OrdersTab({ data, actor, snack }: { data: ClassData; actor: Actor; snack: SnackRepo }) {
  const repo = useRepo();
  const toast = useToast();
  const { busy, run } = useAction();
  const orders = useList<SnackOrder>(repo.path('snackOrders'), { orderBy: { field: 'at', dir: 'desc' }, limit: 30 });
  const [f, setF] = useState({ name: '', qty: 1, memo: '' });
  return (
    <div>
      <div className="panel">
        <h2>선생님께 간식 요청하기</h2>
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <label className="field">
            <span>무엇</span>
            <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="예: 젤리" />
          </label>
          <label className="field">
            <span>몇 개</span>
            <NumInput className="w-num" min={1} value={f.qty} onChange={(e) => setF({ ...f, qty: Number(e.target.value) })} />
          </label>
          <label className="field" style={{ flex: 1 }}>
            <span>메모</span>
            <input value={f.memo} onChange={(e) => setF({ ...f, memo: e.target.value })} placeholder="예: 인기 많아요" />
          </label>
        </div>
        <div className="row end">
          <button
            className="btn primary"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await snack.addOrder(f.name, f.qty, f.memo, actor);
                feedback('ok');
                toast.done('요청을 보냈습니다.');
                setF({ name: '', qty: 1, memo: '' });
              })
            }
          >
            요청 보내기
          </button>
        </div>
      </div>
      <div className="panel">
        <h2>요청 목록</h2>
        {orders.data.length === 0 && <p className="muted">아직 요청이 없습니다.</p>}
        {orders.data.map((o) => (
          <div key={o.id} className="row" style={{ padding: '0.3em 0', borderBottom: '1px solid var(--line)' }}>
            <b>
              {o.name} × {o.qty}
            </b>
            {o.memo && <span className="muted small">{o.memo}</span>}
            <span className="spacer" />
            <span className="small muted">{actorLabel(o.by, data.slotMap)}</span>
            <span className={`badge ${o.status === 'bought' ? 'paid' : o.status === 'held' ? 'arrears' : 'wait'}`}>{ORDER_STATUS_LABELS[o.status]}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
