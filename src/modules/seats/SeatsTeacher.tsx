// 자리(교사용): 대형 고르기·끌어다 놓기 편집, 소유·임대·가격
import { useEffect, useMemo, useRef, useState } from 'react';
import { slotLabel, type ClassData } from '../../app/classData';
import { useDoc, useRepo } from '../../app/session';
import {
  COLUMN_PRESETS,
  DESK_H,
  DESK_W,
  generateLayout,
  numberSeats,
  occupantOf,
  seatRent,
  seatSalePrice,
  seatScore,
  snap,
  type LayoutTemplate,
  type NumberingOrder,
  type PriceMode,
  type TeacherDeskSide,
} from '../../domain/seats';
import { DEFAULT_SEAT_MAP, SeatRepo } from '../../data/moduleRepos';
import type { ClassDoc, Landmark, LandmarkType, SavedLayout, Seat, SeatMapDoc } from '../../data/types';
import { Modal, useAction, useToast } from '../../ui/components';
import { feedback } from '../../ui/feedback';
import { Icon } from '../../ui/icons';
import { koreanDate, PrintHeader, printElement, printPage } from '../../ui/print';
import { roundToUnit } from '../../domain/money';
import { LANDMARK_INFO, landmarkKey, SeatMapView, seatKey, type LayoutDraft } from './SeatMapView';

export function useSeatMap() {
  const repo = useRepo();
  const seats = useMemo(() => new SeatRepo(repo), [repo]);
  const doc = useDoc<SeatMapDoc>(seats.mapPath);
  const map: SeatMapDoc = { ...DEFAULT_SEAT_MAP, ...(doc.data ?? {}) };
  return { seats, map, exists: !!doc.data, loading: doc.loading };
}

/** "자리 22개 · 학생 20명 · 빈자리 2개" + 자리 없는 학생 */
export function SeatSummary({ map, data }: { map: SeatMapDoc; data: ClassData }) {
  const seatList = Object.values(map.seats);
  const empty = seatList.filter((s) => occupantOf(s) === null).length;
  const seated = new Set(seatList.map(occupantOf).filter((x): x is number => x !== null));
  const students = data.slots;
  const noSeat = students.filter((s) => !seated.has(s.no));
  return (
    <div>
      <p style={{ margin: '0 0 0.3em', fontWeight: 700 }}>
        자리 {seatList.length}개 · 학생 {data.cls!.studentCount}명 · 빈자리 {empty}개
      </p>
      {seatList.length > 0 && noSeat.length > 0 && <p className="small muted" style={{ margin: 0 }}>아직 자리가 없는 학생: {noSeat.map((s) => slotLabel(s, s.no)).join(', ')}</p>}
    </div>
  );
}

export function SeatsTeacher({ data }: { data: ClassData }) {
  const mod = data.modules.find((m) => m.type === 'seats');
  const ctx = useSeatMap();
  const [tab, setTab] = useState<'own' | 'edit'>('own');
  const noSeats = Object.keys(ctx.map.seats).length === 0;
  // 처음(자리가 하나도 없을 때)은 배치 편집부터 보여 줍니다. 첫 저장 뒤에도 편집 화면에 그대로 머뭅니다.
  useEffect(() => {
    if (!ctx.loading && noSeats) setTab('edit');
  }, [ctx.loading, noSeats]);
  if (ctx.loading) return <p className="muted">불러오는 중…</p>;
  return (
    <div>
      <h1 className="no-print">
        <Icon value={mod?.icon ?? '🪑'} /> {mod?.label ?? '자리'}
      </h1>
      <div className="row no-print" style={{ marginBottom: '1em' }}>
        <button className={`btn ${tab === 'own' ? 'primary' : ''}`} onClick={() => setTab('own')}>
          소유·임대·가격
        </button>
        <button className={`btn ${tab === 'edit' ? 'primary' : ''}`} onClick={() => setTab('edit')}>
          배치 편집
        </button>
      </div>
      {tab === 'edit' ? <LayoutEditor data={data} ctx={ctx} /> : <OwnershipPanel data={data} ctx={ctx} />}
    </div>
  );
}

// ── 배치 편집 ────────────────────────────────────────────

let idSeq = 0;
const newId = (p: string) => `${p}${Date.now().toString(36)}${(idSeq++).toString(36)}`;

function draftFrom(map: SeatMapDoc): LayoutDraft {
  return structuredClone({ width: map.width, height: map.height, teacherDesk: map.teacherDesk, seats: map.seats, landmarks: map.landmarks });
}

function LayoutEditor({ data, ctx }: { data: ClassData; ctx: ReturnType<typeof useSeatMap> }) {
  const toast = useToast();
  const { busy, run } = useAction();
  const cls = data.cls!;
  const [draft, setDraft] = useState<LayoutDraft>(() => draftFrom(ctx.map));
  const [dirty, setDirty] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [history, setHistory] = useState<LayoutDraft[]>([]);
  const [tplOpen, setTplOpen] = useState(Object.keys(ctx.map.seats).length === 0);
  const [lmType, setLmType] = useState<LandmarkType>('tv');
  const [savedOpen, setSavedOpen] = useState(false);
  const dragBase = useRef<LayoutDraft | null>(null);
  const shift = useRef(false);

  // 저장한 뒤 다른 곳에서 바뀌면(편집 중이 아닐 때) 새 값으로
  useEffect(() => {
    if (!dirty) setDraft(draftFrom(ctx.map));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx.map.updatedAt]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => (shift.current = e.shiftKey || e.ctrlKey || e.metaKey);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', down);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', down);
    };
  }, []);

  const change = (next: LayoutDraft) => {
    setHistory((h) => [...h.slice(-30), draft]);
    setDraft(next);
    setDirty(true);
  };

  const selSeatIds = [...selected].filter((k) => k.startsWith('seat:')).map((k) => k.slice(5));
  const selLmIds = [...selected].filter((k) => k.startsWith('lm:')).map((k) => k.slice(3));

  const onItemDown = (key: string) => {
    setSelected((cur) => {
      if (shift.current) {
        const n = new Set(cur);
        if (n.has(key)) n.delete(key);
        else n.add(key);
        return n;
      }
      return cur.has(key) ? cur : new Set([key]);
    });
    dragBase.current = draft;
  };

  const onDrag = (dx: number, dy: number, phase: 'move' | 'end') => {
    const base = dragBase.current;
    if (!base) return;
    const next = structuredClone(base);
    for (const key of selected) {
      if (key.startsWith('seat:')) {
        const s = next.seats[key.slice(5)];
        const o = base.seats[key.slice(5)];
        if (s && o) {
          s.x = clamp(snap(o.x + dx), 0, base.width - DESK_W);
          s.y = clamp(snap(o.y + dy), 0, base.height - DESK_H);
        }
      } else {
        const l = next.landmarks[key.slice(3)];
        const o = base.landmarks[key.slice(3)];
        if (l && o) {
          l.x = clamp(snap(o.x + dx), 0, base.width - o.w);
          l.y = clamp(snap(o.y + dy), 0, base.height - o.h);
        }
      }
    }
    if (phase === 'move') setDraft(next);
    else {
      setHistory((h) => [...h.slice(-30), base]);
      setDraft(next);
      setDirty(true);
      dragBase.current = null;
    }
  };

  const freeSpot = (): { x: number; y: number } => {
    for (let y = 1; y < draft.height - DESK_H; y += DESK_H) {
      for (let x = 1; x < draft.width - DESK_W; x += DESK_W) {
        const hit = Object.values(draft.seats).some((s) => Math.abs(s.x - x) < DESK_W && Math.abs(s.y - y) < DESK_H);
        if (!hit) return { x, y };
      }
    }
    return { x: 0, y: 0 };
  };

  const addSeat = () => {
    const id = newId('s');
    const p = freeSpot();
    const maxNo = Object.values(draft.seats).reduce((m, s) => Math.max(m, s.no), 0);
    change({ ...draft, seats: { ...draft.seats, [id]: { ...p, no: maxNo + 1, owner: null, tenant: null, manualRent: null, prefCount: 0 } } });
    setSelected(new Set([seatKey(id)]));
  };

  const addLandmark = () => {
    const id = newId('l');
    const info = LANDMARK_INFO[lmType];
    const l: Landmark = { type: lmType, label: info.label, x: 0.5, y: 0.5, w: info.w, h: info.h, pref: 0 };
    change({ ...draft, landmarks: { ...draft.landmarks, [id]: l } });
    setSelected(new Set([landmarkKey(id)]));
  };

  const duplicate = () => {
    const next = structuredClone(draft);
    const sel = new Set<string>();
    let maxNo = Object.values(draft.seats).reduce((m, s) => Math.max(m, s.no), 0);
    for (const id of selSeatIds) {
      const nid = newId('s');
      const s = draft.seats[id];
      next.seats[nid] = { ...s, x: clamp(s.x + 0.5, 0, draft.width - DESK_W), y: clamp(s.y + 0.5, 0, draft.height - DESK_H), no: ++maxNo, owner: null, tenant: null, manualRent: null, prefCount: 0 };
      sel.add(seatKey(nid));
    }
    for (const id of selLmIds) {
      const nid = newId('l');
      const l = draft.landmarks[id];
      next.landmarks[nid] = { ...l, x: l.x + 0.5, y: l.y + 0.5 };
      sel.add(landmarkKey(nid));
    }
    change(next);
    setSelected(sel);
  };

  const remove = () => {
    const owned = selSeatIds.filter((id) => draft.seats[id]?.owner !== null || draft.seats[id]?.tenant !== null);
    if (owned.length && !confirm(`주인이나 세입자가 있는 자리 ${owned.length}개도 지웁니다. 계속할까요?`)) return;
    const next = structuredClone(draft);
    for (const id of selSeatIds) delete next.seats[id];
    for (const id of selLmIds) delete next.landmarks[id];
    change(next);
    setSelected(new Set());
  };

  const align = (axis: 'x' | 'y') => {
    if (selSeatIds.length < 2) return toast.fail(new Error('자리를 두 개 이상 고른 뒤 눌러 주세요. (Shift 또는 Ctrl을 누른 채로 여러 개 고르기)'));
    const next = structuredClone(draft);
    const first = draft.seats[selSeatIds[0]];
    const sorted = [...selSeatIds].sort((a, b) => (axis === 'y' ? draft.seats[a].x - draft.seats[b].x : draft.seats[a].y - draft.seats[b].y));
    sorted.forEach((id, i) => {
      if (axis === 'y') {
        next.seats[id].y = first.y;
        next.seats[id].x = clamp(draft.seats[sorted[0]].x + i * DESK_W, 0, draft.width - DESK_W);
      } else {
        next.seats[id].x = first.x;
        next.seats[id].y = clamp(draft.seats[sorted[0]].y + i * DESK_H, 0, draft.height - DESK_H);
      }
    });
    change(next);
  };

  const renumber = (order: NumberingOrder) => {
    const list = Object.entries(draft.seats).map(([id, s]) => ({ id, x: s.x, y: s.y }));
    const numbered = numberSeats(list, draft.teacherDesk, order);
    const next = structuredClone(draft);
    for (const p of numbered) next.seats[p.id].no = p.no;
    change(next);
  };

  const applyTemplate = (tpl: LayoutTemplate, n: number, side: TeacherDeskSide, order: NumberingOrder) => {
    const g = generateLayout(tpl, n, side, order);
    const seats: Record<string, Seat> = {};
    for (const s of g.seats) seats[newId('s')] = { ...s, owner: null, tenant: null, manualRent: null, prefCount: 0 };
    const deskInfo = LANDMARK_INFO.teacherDesk;
    const landmarks: Record<string, Landmark> = { [newId('l')]: { type: 'teacherDesk', label: deskInfo.label, ...g.desk, pref: 0 } };
    change({ width: g.width, height: g.height, teacherDesk: side, seats, landmarks });
    setSelected(new Set());
    setTplOpen(false);
  };

  const oneLm = selLmIds.length === 1 && selSeatIds.length === 0 ? draft.landmarks[selLmIds[0]] : null;

  return (
    <div>
      <div className="panel no-print">
        <div className="row" style={{ gap: '0.4em' }}>
          <button className="btn" onClick={() => setTplOpen(true)}>
            🧩 새 대형 고르기
          </button>
          <button className="btn" onClick={addSeat}>
            ＋ 자리
          </button>
          <select value={lmType} onChange={(e) => setLmType(e.target.value as LandmarkType)} aria-label="기준물 종류">
            {(Object.keys(LANDMARK_INFO) as LandmarkType[]).map((t) => (
              <option key={t} value={t}>
                {LANDMARK_INFO[t].icon} {LANDMARK_INFO[t].label}
              </option>
            ))}
          </select>
          <button className="btn" onClick={addLandmark}>
            ＋ 기준물
          </button>
          <button className="btn" onClick={() => setSavedOpen(true)}>
            📂 배치 저장·불러오기
          </button>
          <button className="btn" onClick={() => printSeatMap()}>
            🖨️ 인쇄
          </button>
          <span className="spacer" />
          <button className="btn" disabled={!history.length} onClick={() => (setDraft(history[history.length - 1]), setHistory((h) => h.slice(0, -1)), setDirty(true))}>
            ↩ 되돌리기
          </button>
          <button
            className="btn primary"
            disabled={busy || !dirty}
            onClick={() =>
              run(async () => {
                await ctx.seats.saveLayout(draft);
                setDirty(false);
                feedback('ok');
                toast.done('자리 배치를 저장했습니다.');
              })
            }
          >
            {dirty ? '저장' : '저장됨'}
          </button>
        </div>
        <div className="row" style={{ gap: '0.4em', marginTop: '0.5em' }}>
          <span className="small muted">고른 것 {selected.size}개:</span>
          <button className="btn sm" disabled={!selected.size} onClick={duplicate}>
            복제
          </button>
          <button className="btn sm" disabled={!selected.size} onClick={remove}>
            삭제
          </button>
          <button className="btn sm" disabled={selSeatIds.length < 2} onClick={() => align('y')}>
            가로 한 줄로
          </button>
          <button className="btn sm" disabled={selSeatIds.length < 2} onClick={() => align('x')}>
            세로 한 줄로
          </button>
          <button className="btn sm" onClick={() => setSelected(new Set([...Object.keys(draft.seats).map(seatKey), ...Object.keys(draft.landmarks).map(landmarkKey)]))}>
            모두 고르기
          </button>
          <span className="spacer" />
          <button className="btn sm" onClick={() => renumber('rows')}>
            번호 다시: 번호순
          </button>
          <button className="btn sm" onClick={() => renumber('zigzag')}>
            지그재그
          </button>
        </div>
        {oneLm && (
          <div className="row" style={{ marginTop: '0.5em' }}>
            <label className="field" style={{ margin: 0 }}>
              <span>기준물 이름</span>
              <input
                value={oneLm.label}
                onChange={(e) => change({ ...draft, landmarks: { ...draft.landmarks, [selLmIds[0]]: { ...oneLm, label: e.target.value } } })}
              />
            </label>
            <label className="field" style={{ margin: 0 }}>
              <span>가로</span>
              <input className="w-num" type="number" step={0.5} min={0.5} value={oneLm.w} onChange={(e) => change({ ...draft, landmarks: { ...draft.landmarks, [selLmIds[0]]: { ...oneLm, w: Number(e.target.value) || 0.5 } } })} />
            </label>
            <label className="field" style={{ margin: 0 }}>
              <span>세로</span>
              <input className="w-num" type="number" step={0.5} min={0.5} value={oneLm.h} onChange={(e) => change({ ...draft, landmarks: { ...draft.landmarks, [selLmIds[0]]: { ...oneLm, h: Number(e.target.value) || 0.5 } } })} />
            </label>
            <label className="field" style={{ margin: 0 }}>
              <span>선호 강도(자동 가격)</span>
              <select value={oneLm.pref ?? 0} onChange={(e) => change({ ...draft, landmarks: { ...draft.landmarks, [selLmIds[0]]: { ...oneLm, pref: Number(e.target.value) } } })}>
                {PREF_CHOICES.map((c) => (
                  <option key={c.v} value={c.v}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        <div className="row" style={{ marginTop: '0.5em' }}>
          <label className="row small" style={{ gap: '0.3em' }}>
            판 크기
            <input className="w-num" type="number" min={8} max={60} value={draft.width} onChange={(e) => change({ ...draft, width: clamp(Number(e.target.value), 8, 60) })} />×
            <input className="w-num" type="number" min={6} max={40} value={draft.height} onChange={(e) => change({ ...draft, height: clamp(Number(e.target.value), 6, 40) })} />칸
          </label>
          <label className="row small" style={{ gap: '0.3em' }}>
            교탁
            <select value={draft.teacherDesk} onChange={(e) => change({ ...draft, teacherDesk: e.target.value as TeacherDeskSide })}>
              <option value="top">위쪽</option>
              <option value="bottom">아래쪽</option>
            </select>
          </label>
          <span className="small muted">끌어서 옮기면 0.5칸 격자에 맞춰집니다. Shift·Ctrl을 누른 채 누르면 여러 개를 고릅니다.</span>
        </div>
      </div>
      <div className="panel seat-print" style={{ padding: '0.6em' }}>
        <SeatMapView
          map={{ ...ctx.map, ...draft }}
          slotMap={data.slotMap}
          cls={cls}
          selected={selected}
          editable
          onItemDown={onItemDown}
          onDrag={onDrag}
          onBackground={() => !shift.current && setSelected(new Set())}
        />
      </div>
      <PrintHeader cls={cls} title="자리 배치" />
      {savedOpen && (
        <SavedLayoutsModal
          data={data}
          ctx={ctx}
          current={{ ...ctx.map, ...draft }}
          dirty={dirty}
          onLoad={(l) => {
            change(layoutToDraft(l, draft));
            setSelected(new Set());
            setSavedOpen(false);
            toast.done(`'${l.name}' 배치를 불러왔습니다. 확인한 뒤 [저장]을 누르면 학급에 적용됩니다.`);
          }}
          onClose={() => setSavedOpen(false)}
        />
      )}
      {tplOpen && <TemplateModal count={cls.studentCount} hasOwners={Object.values(draft.seats).some((s) => s.owner !== null || s.tenant !== null)} onApply={applyTemplate} onClose={() => setTplOpen(false)} />}
    </div>
  );
}

function clamp(v: number, lo: number, hi: number) {
  return Math.min(Math.max(v, lo), Math.max(lo, hi));
}

type TplChoice = 'col0' | 'col1' | 'col2' | 'col3' | 'grid' | 'pods4' | 'pods6' | 'u' | 'empty';

function TemplateModal({
  count,
  hasOwners,
  onApply,
  onClose,
}: {
  count: number;
  hasOwners: boolean;
  onApply: (t: LayoutTemplate, n: number, side: TeacherDeskSide, order: NumberingOrder) => void;
  onClose: () => void;
}) {
  const [choice, setChoice] = useState<TplChoice>('u');
  const [n, setN] = useState(count);
  const [rows, setRows] = useState(4);
  const [cols, setCols] = useState(5);
  const [side, setSide] = useState<TeacherDeskSide>('top');
  const [order, setOrder] = useState<NumberingOrder>('rows');
  const options: { id: TplChoice; label: string }[] = [
    ...COLUMN_PRESETS.map((p, i) => ({ id: `col${i}` as TplChoice, label: `분단 ${p.label}` })),
    { id: 'grid', label: '행×열 직접' },
    { id: 'pods4', label: '모둠 4인' },
    { id: 'pods6', label: '모둠 6인' },
    { id: 'u', label: 'ㄷ자' },
    { id: 'empty', label: '빈 판' },
  ];
  const tpl = (): LayoutTemplate => {
    if (choice.startsWith('col')) return { kind: 'columns', groups: COLUMN_PRESETS[Number(choice.slice(3))].groups };
    if (choice === 'grid') return { kind: 'grid', rows, cols };
    if (choice === 'pods4') return { kind: 'pods', size: 4 };
    if (choice === 'pods6') return { kind: 'pods', size: 6 };
    if (choice === 'u') return { kind: 'u' };
    return { kind: 'empty' };
  };
  return (
    <Modal title="대형 고르기" onClose={onClose}>
      <div className="row" style={{ gap: '0.4em' }}>
        {options.map((o) => (
          <button key={o.id} className={`btn ${choice === o.id ? 'primary' : ''}`} onClick={() => setChoice(o.id)}>
            {o.label}
          </button>
        ))}
      </div>
      <div className="row" style={{ marginTop: '0.8em', alignItems: 'flex-start' }}>
        {choice === 'grid' ? (
          <>
            <label className="field">
              <span>행</span>
              <input className="w-num" type="number" min={1} max={12} value={rows} onChange={(e) => setRows(Number(e.target.value))} />
            </label>
            <label className="field">
              <span>열</span>
              <input className="w-num" type="number" min={1} max={12} value={cols} onChange={(e) => setCols(Number(e.target.value))} />
            </label>
          </>
        ) : (
          choice !== 'empty' && (
            <label className="field">
              <span>자리 수</span>
              <input className="w-num" type="number" min={1} max={60} value={n} onChange={(e) => setN(Number(e.target.value))} />
            </label>
          )
        )}
        <label className="field">
          <span>교탁 위치</span>
          <select value={side} onChange={(e) => setSide(e.target.value as TeacherDeskSide)}>
            <option value="top">위쪽</option>
            <option value="bottom">아래쪽</option>
          </select>
        </label>
        <label className="field">
          <span>번호 매기기</span>
          <select value={order} onChange={(e) => setOrder(e.target.value as NumberingOrder)}>
            <option value="rows">번호순(교탁 가까운 줄부터)</option>
            <option value="zigzag">지그재그</option>
          </select>
        </label>
      </div>
      {hasOwners && <p className="notice error small">새 대형을 저장하면 지금 자리의 주인·세입자·가격 정보가 지워집니다.</p>}
      <div className="row end">
        <button className="btn" onClick={onClose}>
          닫기
        </button>
        <button className="btn primary" onClick={() => onApply(tpl(), n, side, order)}>
          이 대형으로 만들기
        </button>
      </div>
    </Modal>
  );
}

// ── 소유·임대·가격 ───────────────────────────────────────

function OwnershipPanel({ data, ctx }: { data: ClassData; ctx: ReturnType<typeof useSeatMap> }) {
  const cls = data.cls!;
  const { map } = ctx;
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div>
      <div className="no-print">
        <PricingPanel map={map} seats={ctx.seats} cls={cls} />
      </div>
      <PrintHeader cls={cls} title="자리 배치" />
      <div className="panel seat-print" style={{ padding: '0.6em' }}>
        <div className="row" style={{ marginBottom: '0.4em' }}>
          <SeatSummary map={map} data={data} />
          <span className="spacer" />
          <SeatLegend />
          <button className="btn sm no-print" onClick={() => printSeatMap()}>
            🖨️ 인쇄
          </button>
        </div>
        <SeatMapView map={map} slotMap={data.slotMap} cls={cls} onItemClick={(k) => k.startsWith('seat:') && setOpen(k.slice(5))} />
        <p className="muted small no-print" style={{ marginBottom: 0 }}>
          자리를 누르면 주인·세입자·가격을 정합니다. 학생끼리 내는 임대료(주인 학생 ← 세입자 학생)는 실물 모드에서 기록하지 않습니다.
        </p>
      </div>
      {open && map.seats[open] && <SeatModal seatId={open} data={data} ctx={ctx} onClose={() => setOpen(null)} />}
    </div>
  );
}

export function SeatLegend() {
  return (
    <div className="seat-legend">
      <span>
        <i /> 나라 자리
      </span>
      <span>
        <i className="owned" /> 학생 소유
      </span>
      <span>
        <i className="empty" /> 빈자리
      </span>
    </div>
  );
}

function PricingPanel({ map, seats, cls }: { map: SeatMapDoc; seats: SeatRepo; cls: ClassDoc }) {
  const toast = useToast();
  const { busy, run } = useAction();
  const pick = () => ({ priceMode: map.priceMode, baseRent: map.baseRent, perPref: map.perPref, perPoint: map.perPoint, saleMultiplier: map.saleMultiplier, showEmpty: map.showEmpty });
  const [f, setF] = useState(pick);
  useEffect(
    () => setF(pick()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [map.priceMode, map.baseRent, map.perPref, map.perPoint, map.saleMultiplier, map.showEmpty],
  );
  const sampleRent = f.priceMode === 'auto' ? roundRent(f.baseRent + 2 * f.perPoint, cls) : seatRent({ manualRent: null, prefCount: 3 }, f, cls.minUnit, cls.rounding);
  const autoSeats = Object.values(map.seats).map((s) => ({ s, score: seatScore(s, Object.values(map.landmarks), map.width, map.height) }));
  const prefLms = Object.values(map.landmarks).filter((l) => l.pref);
  const rents = autoSeats.map(({ s }) => seatRent(s, { ...map, ...f }, cls.minUnit, cls.rounding));
  return (
    <div className="panel">
      <h2>💲 자리 가격</h2>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <label className="field">
          <span>임대료 정하는 방법</span>
          <select value={f.priceMode} onChange={(e) => setF({ ...f, priceMode: e.target.value as PriceMode })}>
            <option value="survey">선호도 조사형</option>
            <option value="auto">자동 계산형(기준물 거리)</option>
            <option value="manual">자리마다 직접 입력</option>
          </select>
        </label>
        <label className="field">
          <span>기본 임대료</span>
          <input className="w-num" type="number" min={0} value={f.baseRent} onChange={(e) => setF({ ...f, baseRent: Number(e.target.value) })} />
        </label>
        {f.priceMode === 'survey' && (
          <label className="field">
            <span>선호 1명당</span>
            <input className="w-num" type="number" min={0} value={f.perPref} onChange={(e) => setF({ ...f, perPref: Number(e.target.value) })} />
          </label>
        )}
        {f.priceMode === 'auto' && (
          <label className="field">
            <span>점수 1점당</span>
            <input className="w-num" type="number" min={0} value={f.perPoint} onChange={(e) => setF({ ...f, perPoint: Number(e.target.value) })} />
          </label>
        )}
        <label className="field">
          <span>매매가 배수</span>
          <input className="w-num" type="number" min={0} step={0.5} value={f.saleMultiplier} onChange={(e) => setF({ ...f, saleMultiplier: Number(e.target.value) })} />
        </label>
        <label className="row" style={{ gap: '0.3em', alignSelf: 'center' }}>
          <input type="checkbox" checked={f.showEmpty} onChange={(e) => setF({ ...f, showEmpty: e.target.checked })} /> '빈자리' 글자 보이기
        </label>
      </div>
      <div className="notice info small">
        {f.priceMode === 'survey' && `예: 선호 3명 → 임대료 ${f.baseRent} + ${f.perPref} × 3 = ${sampleRent}`}
        {f.priceMode === 'manual' && `직접 입력하지 않은 자리는 기본 임대료 ${f.baseRent}`}
        {f.priceMode === 'auto' && `예: 점수 +2점 → 임대료 ${f.baseRent} + ${f.perPoint} × 2 = ${sampleRent}`}
        {cls.currency}, 매매가 {seatSalePrice(sampleRent, f.saleMultiplier, cls.minUnit, cls.rounding)}
        {cls.currency}(임대료 × {f.saleMultiplier}).
      </div>
      {f.priceMode === 'auto' && (
        <div className="notice small" style={{ marginTop: '0.5em' }}>
          <b>자동 계산형 쓰는 법</b>: [배치 편집]에서 TV·교탁·문·창문·냉난방기 같은 기준물을 놓고, 기준물을 눌러 <b>선호 강도</b>(−3 ~ +3)를 정합니다.
          자리 점수는 기준물마다 '선호 강도 × 가까운 정도(바로 옆이면 1, 멀수록 0)'를 더한 값이고, 임대료는 '기본 + 점수 × 1점당 금액'입니다.
          <br />
          {prefLms.length === 0
            ? '아직 선호 강도를 정한 기준물이 없어 모든 자리가 기본 임대료입니다.'
            : `선호 강도를 정한 기준물 ${prefLms.length}개 · 자리 임대료 ${Math.min(...rents)} ~ ${Math.max(...rents)}${cls.currency}`}
        </div>
      )}
      <div className="row end" style={{ marginTop: '0.6em' }}>
        <button
          className="btn primary"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await seats.savePricing(f);
              toast.done('자리 가격 설정을 저장했습니다.');
            })
          }
        >
          저장
        </button>
      </div>
    </div>
  );
}

function SeatModal({ seatId, data, ctx, onClose }: { seatId: string; data: ClassData; ctx: ReturnType<typeof useSeatMap>; onClose: () => void }) {
  const toast = useToast();
  const { busy, run } = useAction();
  const cls = data.cls!;
  const seat = ctx.map.seats[seatId];
  const [owner, setOwner] = useState<number | null>(seat.owner);
  const [tenant, setTenant] = useState<number | null>(seat.tenant);
  const [manualRent, setManualRent] = useState<number | null>(seat.manualRent);
  const [prefCount, setPrefCount] = useState(seat.prefCount);
  const [buyer, setBuyer] = useState<number | null>(null);
  const rent = seatRent({ manualRent, prefCount, x: seat.x, y: seat.y }, ctx.map, cls.minUnit, cls.rounding);
  const sale = seatSalePrice(rent, ctx.map.saleMultiplier, cls.minUnit, cls.rounding);
  const students = data.slots;
  const pick = (v: string) => (v === '' ? null : Number(v));
  return (
    <Modal title={`${seat.no}번 자리`} onClose={onClose}>
      <p style={{ marginTop: 0 }}>
        임대료 <b>{rent}</b>
        {cls.currency} · 매매가 <b>{sale}</b>
        {cls.currency}
      </p>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <label className="field">
          <span>주인</span>
          <select value={owner ?? ''} onChange={(e) => setOwner(pick(e.target.value))}>
            <option value="">나라</option>
            {students.map((s) => (
              <option key={s.no} value={s.no}>
                {slotLabel(s, s.no)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>세입자(빌려 앉는 학생)</span>
          <select value={tenant ?? ''} onChange={(e) => setTenant(pick(e.target.value))}>
            <option value="">없음</option>
            {students.map((s) => (
              <option key={s.no} value={s.no}>
                {slotLabel(s, s.no)}
              </option>
            ))}
          </select>
        </label>
        {ctx.map.priceMode === 'auto' ? (
          <p className="small muted" style={{ alignSelf: 'center' }}>
            자동 계산: 점수 {seatScore(seat, Object.values(ctx.map.landmarks), ctx.map.width, ctx.map.height)}점
          </p>
        ) : ctx.map.priceMode === 'manual' ? (
          <label className="field">
            <span>임대료 직접</span>
            <input className="w-num" type="number" min={0} value={manualRent ?? ''} placeholder={String(ctx.map.baseRent)} onChange={(e) => setManualRent(e.target.value === '' ? null : Number(e.target.value))} />
          </label>
        ) : (
          <label className="field">
            <span>이 자리를 원한 학생 수</span>
            <input className="w-num" type="number" min={0} value={prefCount} onChange={(e) => setPrefCount(Number(e.target.value))} />
          </label>
        )}
      </div>
      {owner !== null && tenant === owner && <p className="notice error small">주인과 세입자가 같습니다. 주인이 직접 앉으면 세입자는 '없음'으로 두세요.</p>}
      <div className="row end">
        <button
          className="btn primary"
          disabled={busy || (owner !== null && tenant === owner)}
          onClick={() =>
            run(async () => {
              await ctx.seats.updateSeat(seatId, { owner, tenant, manualRent, prefCount });
              toast.done(`${seat.no}번 자리를 저장했습니다.`);
              onClose();
            })
          }
        >
          저장
        </button>
      </div>
      {seat.owner === null && (
        <div className="panel" style={{ marginTop: '1em', background: 'var(--paper)' }}>
          <h3>🏷️ 나라 자리 팔기</h3>
          <p className="small muted" style={{ marginTop: 0 }}>
            학생이 실물로 매매가를 내면, 주인을 그 학생으로 바꾸고 나라 금고 수입으로 기록합니다(저장된 가격 기준).
          </p>
          <div className="row">
            <select value={buyer ?? ''} onChange={(e) => setBuyer(pick(e.target.value))} aria-label="사는 학생">
              <option value="">사는 학생 고르기</option>
              {students.map((s) => (
                <option key={s.no} value={s.no}>
                  {slotLabel(s, s.no)}
                </option>
              ))}
            </select>
            <button
              className="btn green"
              disabled={busy || buyer === null}
              onClick={() =>
                run(async () => {
                  const r = await ctx.seats.sellNationSeat(seatId, buyer!, 'teacher');
                  feedback('ok');
                  toast.done(`${seat.no}번 자리를 ${slotLabel(data.slotMap.get(buyer!), buyer!)}에게 ${r.price}${cls.currency}에 팔았습니다.`, () =>
                    ctx.seats.undoSeatSale(seatId, buyer!, r.ledgerId, r.price, 'teacher'),
                  );
                  onClose();
                })
              }
            >
              팔기
            </button>
          </div>
        </div>
      )}
      <p className="small muted">현재: {occupantOf(seat) === null ? '빈자리' : `${slotLabel(data.slotMap.get(occupantOf(seat)!), occupantOf(seat)!)} 앉음`}</p>
    </Modal>
  );
}

// ── 기준물 선호 강도 ─────────────────────────────────────

const PREF_CHOICES = [
  { v: 3, label: '+3 아주 좋아함' },
  { v: 2, label: '+2 좋아함' },
  { v: 1, label: '+1 조금 좋아함' },
  { v: 0, label: '0 상관없음' },
  { v: -1, label: '−1 조금 싫어함' },
  { v: -2, label: '−2 싫어함' },
  { v: -3, label: '−3 아주 싫어함' },
];

function roundRent(v: number, cls: ClassDoc) {
  return Math.max(0, roundToUnit(v, cls.minUnit, cls.rounding));
}

function printSeatMap() {
  printPage('landscape');
}

// ── 배치 저장·불러오기 ───────────────────────────────────

/** 저장한 배치를 편집 중인 판으로: 같은 자리(같은 ID)는 주인·세입자·가격을 그대로 둡니다. */
function layoutToDraft(l: SavedLayout, cur: LayoutDraft): LayoutDraft {
  const seats: Record<string, Seat> = {};
  for (const [id, s] of Object.entries(l.seats)) {
    const old = cur.seats[id];
    seats[id] = old ? { ...old, x: s.x, y: s.y, no: s.no } : { x: s.x, y: s.y, no: s.no, owner: null, tenant: null, manualRent: null, prefCount: 0 };
  }
  return { width: l.width, height: l.height, teacherDesk: l.teacherDesk, seats, landmarks: structuredClone(l.landmarks) };
}

/** 저장한 배치를 그림으로 보여 줄 때: 그때 앉은 학생을 세입자 자리에 넣습니다. */
function layoutForView(l: SavedLayout): LayoutDraft {
  const seats: Record<string, Seat> = {};
  for (const [id, s] of Object.entries(l.seats)) seats[id] = { x: s.x, y: s.y, no: s.no, owner: null, tenant: s.occupant, manualRent: null, prefCount: 0 };
  return { width: l.width, height: l.height, teacherDesk: l.teacherDesk, seats, landmarks: l.landmarks };
}

function SavedLayoutsModal({
  data,
  ctx,
  current,
  dirty,
  onLoad,
  onClose,
}: {
  data: ClassData;
  ctx: ReturnType<typeof useSeatMap>;
  current: SeatMapDoc;
  dirty: boolean;
  onLoad: (l: SavedLayout) => void;
  onClose: () => void;
}) {
  const toast = useToast();
  const { busy, run } = useAction();
  const [list, setList] = useState<Record<string, SavedLayout> | null>(null);
  const [name, setName] = useState('');
  const [view, setView] = useState<string | null>(null);
  const reload = () => ctx.seats.listSaved().then(setList).catch((e) => toast.fail(e));
  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const entries = Object.entries(list ?? {}).sort((a, b) => b[1].savedAt.localeCompare(a[1].savedAt));
  const shown = view && list?.[view];
  return (
    <Modal title="배치 저장·불러오기" onClose={onClose}>
      <p className="small muted" style={{ marginTop: 0 }}>
        지금 배치(자리 위치·번호·기준물·앉은 학생)를 이름 붙여 보관해 두고, 나중에 다시 불러오거나 인쇄할 수 있습니다.
      </p>
      <div className="row">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder={`예: ${koreanDate()} 배치`} aria-label="배치 이름" style={{ flex: 1, minWidth: 180 }} />
        <button
          className="btn primary"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await ctx.seats.saveAs(name || `${koreanDate()} 배치`, current);
              setName('');
              toast.done(dirty ? '편집 중인 배치를 보관했습니다. 학급에 적용하려면 [저장]도 눌러 주세요.' : '지금 배치를 보관했습니다.');
              await reload();
            })
          }
        >
          지금 배치 보관
        </button>
      </div>
      <h3 style={{ marginTop: '1em' }}>보관한 배치</h3>
      {list === null ? (
        <p className="muted">불러오는 중…</p>
      ) : entries.length === 0 ? (
        <p className="muted">아직 보관한 배치가 없습니다.</p>
      ) : (
        <table className="grid">
          <tbody>
            {entries.map(([id, l]) => (
              <tr key={id}>
                <td>
                  <b>{l.name}</b>
                  <div className="small muted">
                    {koreanDate(l.savedAt)} · 자리 {Object.keys(l.seats).length}개
                  </div>
                </td>
                <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                  <button className="btn sm" onClick={() => setView(view === id ? null : id)}>
                    {view === id ? '접기' : '보기'}
                  </button>{' '}
                  <button className="btn sm green" onClick={() => onLoad(l)}>
                    불러오기
                  </button>{' '}
                  <button
                    className="btn sm"
                    disabled={busy}
                    onClick={() =>
                      confirm(`'${l.name}' 배치를 지울까요?`) &&
                      run(async () => {
                        await ctx.seats.removeSaved(id);
                        if (view === id) setView(null);
                        await reload();
                      })
                    }
                  >
                    지우기
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {shown && (
        <div style={{ marginTop: '0.8em' }}>
          <div className="row">
            <b>{shown.name}</b>
            <span className="spacer" />
            <button className="btn sm" onClick={() => printSaved(shown, data)}>
              🖨️ 이 배치 인쇄
            </button>
          </div>
          <SeatMapView map={{ ...layoutForView(shown), showEmpty: current.showEmpty }} slotMap={data.slotMap} cls={data.cls!} showPrice={false} />
          <p className="small muted">불러오면 자리 위치·번호·기준물이 바뀝니다. 지금 있는 자리와 같은 자리는 주인·세입자를 그대로 둡니다. 그때 앉은 학생은 그림과 인쇄로 확인할 수 있습니다.</p>
        </div>
      )}
    </Modal>
  );
}

/** 보관한 배치 하나만 인쇄 */
function printSaved(l: SavedLayout, data: ClassData) {
  printElement(
    <div>
      <div className="print-header">
        <b>{data.cls!.name}</b> · 자리 배치: {l.name}
        <span style={{ float: 'right' }}>{koreanDate(l.savedAt)}</span>
      </div>
      <SeatMapView map={layoutForView(l)} slotMap={data.slotMap} cls={data.cls!} showPrice={false} />
    </div>,
    'landscape',
  );
}
