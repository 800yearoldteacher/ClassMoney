// 자리 배치 그림(SVG): 학급용 보기, 교사용 편집·소유 설정에서 함께 씁니다.
import { useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { DESK_H, DESK_W, occupantOf, seatRent } from '../../domain/seats';
import type { ClassDoc, Landmark, LandmarkType, SeatMapDoc, Slot } from '../../data/types';

export const LANDMARK_INFO: Record<LandmarkType, { icon: string; label: string; w: number; h: number }> = {
  teacherDesk: { icon: '🧑‍🏫', label: '교탁', w: 4, h: 1.5 },
  tv: { icon: '📺', label: 'TV', w: 3, h: 0.8 },
  frontDoor: { icon: '🚪', label: '앞문', w: 0.8, h: 2 },
  backDoor: { icon: '🚪', label: '뒷문', w: 0.8, h: 2 },
  window: { icon: '🪟', label: '창문', w: 0.6, h: 4 },
  aircon: { icon: '❄️', label: '냉난방기', w: 1.6, h: 1 },
  other: { icon: '⭐', label: '기타', w: 1.6, h: 1 },
};

export type LayoutDraft = Pick<SeatMapDoc, 'width' | 'height' | 'teacherDesk' | 'seats' | 'landmarks'>;

interface Props {
  map: LayoutDraft & Partial<Pick<SeatMapDoc, 'priceMode' | 'baseRent' | 'perPref' | 'perPoint' | 'saleMultiplier' | 'showEmpty'>>;
  slotMap: Map<number, Slot>;
  cls: ClassDoc;
  selected?: Set<string>;
  /** 편집 모드: 끌어다 놓기 */
  editable?: boolean;
  showPrice?: boolean;
  onItemDown?: (key: string, e: ReactPointerEvent<SVGGElement>) => void;
  onItemClick?: (key: string) => void;
  onDrag?: (dx: number, dy: number, phase: 'move' | 'end') => void;
  onBackground?: () => void;
}

/** 'seat:ID' 또는 'lm:ID' */
export const seatKey = (id: string) => `seat:${id}`;
export const landmarkKey = (id: string) => `lm:${id}`;

export function SeatMapView({ map, slotMap, cls, selected, editable, showPrice = true, onItemDown, onItemClick, onDrag, onBackground }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  /** 방금 끌어서 옮겼으면 그 뒤 따라오는 클릭은 무시합니다. */
  const justDragged = useRef(false);

  const toSvg = (e: { clientX: number; clientY: number }) => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    return { x: p.x, y: p.y };
  };

  const startDrag = (key: string, e: ReactPointerEvent<SVGGElement>) => {
    onItemDown?.(key, e);
    if (!editable) return;
    e.stopPropagation();
    const p = toSvg(e);
    drag.current = { x: p.x, y: p.y, moved: false };
    svgRef.current?.setPointerCapture(e.pointerId);
  };

  const pricing = {
    priceMode: map.priceMode ?? 'survey',
    baseRent: map.baseRent ?? 0,
    perPref: map.perPref ?? 0,
    perPoint: map.perPoint ?? 0,
    saleMultiplier: map.saleMultiplier ?? 1,
    landmarks: map.landmarks,
    width: map.width,
    height: map.height,
  };
  const nick = (no: number | null) => (no === null ? '' : slotMap.get(no)?.nickname || `${no}번`);

  return (
    <svg
      ref={svgRef}
      className="seat-map"
      viewBox={`0 0 ${map.width} ${map.height}`}
      style={{ touchAction: editable ? 'none' : 'auto' }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        const p = toSvg(e);
        const dx = p.x - drag.current.x;
        const dy = p.y - drag.current.y;
        if (Math.abs(dx) + Math.abs(dy) > 0.15) drag.current.moved = true;
        if (drag.current.moved) onDrag?.(dx, dy, 'move');
      }}
      onPointerUp={(e) => {
        if (!drag.current) return;
        const p = toSvg(e);
        if (drag.current.moved) onDrag?.(p.x - drag.current.x, p.y - drag.current.y, 'end');
        justDragged.current = drag.current.moved;
        drag.current = null;
      }}
      onPointerDown={() => onBackground?.()}
    >
      <rect x={0} y={0} width={map.width} height={map.height} className="seat-floor" />
      {editable &&
        Array.from({ length: Math.floor(map.width) }, (_, i) => <line key={`v${i}`} x1={i} y1={0} x2={i} y2={map.height} className="seat-grid" />)}
      {editable &&
        Array.from({ length: Math.floor(map.height) }, (_, i) => <line key={`h${i}`} x1={0} y1={i} x2={map.width} y2={i} className="seat-grid" />)}
      {Object.entries(map.landmarks).map(([id, l]) => (
        <LandmarkShape key={id} l={l} showPref={pricing.priceMode === 'auto'} selected={selected?.has(landmarkKey(id))} onDown={(e) => startDrag(landmarkKey(id), e)} onClick={() => onItemClick?.(landmarkKey(id))} />
      ))}
      {Object.entries(map.seats).map(([id, s]) => {
        const occ = occupantOf(s);
        const empty = occ === null;
        const studentOwned = s.owner !== null;
        const rent = seatRent(s, pricing, cls.minUnit, cls.rounding);
        let foot = '';
        if (studentOwned) foot = s.tenant !== null ? `🏠 ${nick(s.owner)} 자리` : '🏠 내 자리';
        else foot = showPrice ? `나라 · ${rent}` : '나라';
        const sel = selected?.has(seatKey(id));
        return (
          <g
            key={id}
            transform={`translate(${s.x} ${s.y})`}
            className={`seat ${studentOwned ? 'owned' : ''} ${empty ? 'empty' : ''} ${sel ? 'selected' : ''}`}
            onPointerDown={(e) => startDrag(seatKey(id), e)}
            onClick={(e) => {
              e.stopPropagation();
              if (justDragged.current) {
                justDragged.current = false;
                return;
              }
              onItemClick?.(seatKey(id));
            }}
          >
            <rect x={0.06} y={0.06} width={DESK_W - 0.12} height={DESK_H - 0.12} rx={0.22} />
            <text x={0.18} y={0.42} className="seat-no">
              {s.no}
            </text>
            <text x={DESK_W / 2} y={0.88} className="seat-nick" textAnchor="middle">
              {empty ? (map.showEmpty === false ? '' : '빈자리') : nick(occ)}
            </text>
            <text x={DESK_W / 2} y={1.27} className="seat-foot" textAnchor="middle">
              {foot}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function LandmarkShape({ l, selected, showPref, onDown, onClick }: { l: Landmark; selected?: boolean; showPref?: boolean; onDown: (e: ReactPointerEvent<SVGGElement>) => void; onClick: () => void }) {
  const info = LANDMARK_INFO[l.type];
  const vertical = l.h > l.w * 1.5;
  return (
    <g
      transform={`translate(${l.x} ${l.y})`}
      className={`landmark ${selected ? 'selected' : ''}`}
      onPointerDown={onDown}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      <rect x={0} y={0} width={l.w} height={l.h} rx={0.15} />
      <text
        x={l.w / 2}
        y={l.h / 2}
        textAnchor="middle"
        dominantBaseline="central"
        className="landmark-text"
        transform={vertical ? `rotate(90 ${l.w / 2} ${l.h / 2})` : undefined}
      >
        {info.icon} {l.label}
        {showPref && l.pref ? ` ${l.pref > 0 ? '+' : ''}${l.pref}` : ''}
      </text>
    </g>
  );
}
