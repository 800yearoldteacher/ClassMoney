// 자리 배치와 가격. 좌표 단위는 '칸'(책상 하나 = 가로 2칸 × 세로 1.5칸)입니다.
import { roundToUnit, type RoundingMode } from './money';

export const DESK_W = 2;
export const DESK_H = 1.5;

export interface SeatPos {
  x: number;
  y: number;
  no: number;
}

export type TeacherDeskSide = 'top' | 'bottom';
export type NumberingOrder = 'rows' | 'zigzag';

export type LayoutTemplate =
  | { kind: 'columns'; groups: number[] }
  | { kind: 'grid'; rows: number; cols: number }
  | { kind: 'pods'; size: 4 | 6 }
  | { kind: 'u' }
  | { kind: 'empty' };

export const COLUMN_PRESETS: { label: string; groups: number[] }[] = [
  { label: '2-2-2', groups: [2, 2, 2] },
  { label: '2-3-2', groups: [2, 3, 2] },
  { label: '2-2-2-2', groups: [2, 2, 2, 2] },
  { label: '1-1-1', groups: [1, 1, 1] },
];

export interface GeneratedLayout {
  seats: SeatPos[];
  width: number;
  height: number;
  /** 교탁 위치(왼쪽 위 좌표) */
  desk: { x: number; y: number; w: number; h: number };
}

const MARGIN = 1;
const AISLE = 1;
const ROW_GAP = 0.8;
const TEACHER_ZONE = 3.5;

function placeRows(rowsOfX: number[][], startY: number): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  rowsOfX.forEach((xs, r) => xs.forEach((x) => out.push({ x, y: startY + r * (DESK_H + ROW_GAP) })));
  return out;
}

/** 대형 틀로 자리 n개를 만듭니다. */
export function generateLayout(tpl: LayoutTemplate, n: number, side: TeacherDeskSide, order: NumberingOrder): GeneratedLayout {
  const count = Math.max(0, Math.floor(n));
  let pts: { x: number; y: number }[] = [];
  const top = side === 'top' ? MARGIN + TEACHER_ZONE : MARGIN;

  if (tpl.kind === 'columns' || tpl.kind === 'grid') {
    const groups = tpl.kind === 'grid' ? Array.from({ length: Math.max(1, tpl.cols) }, () => 1) : tpl.groups.filter((g) => g > 0);
    const perRow = groups.reduce((s, g) => s + g, 0) || 1;
    const rows = tpl.kind === 'grid' ? Math.max(1, tpl.rows) : Math.ceil(count / perRow);
    const xs: number[] = [];
    let x = MARGIN;
    groups.forEach((g, gi) => {
      for (let i = 0; i < g; i++) xs.push(x + i * DESK_W);
      x += g * DESK_W + (tpl.kind === 'grid' ? 0.5 : AISLE);
      if (gi === groups.length - 1) x -= tpl.kind === 'grid' ? 0.5 : AISLE;
    });
    const rowsOfX: number[][] = [];
    let left = tpl.kind === 'grid' ? rows * perRow : count;
    for (let r = 0; r < rows && left > 0; r++) {
      const take = Math.min(perRow, left);
      rowsOfX.push(xs.slice(0, take));
      left -= take;
    }
    pts = placeRows(rowsOfX, top);
  } else if (tpl.kind === 'pods') {
    const cols = tpl.size === 4 ? 2 : 3;
    const pods = Math.ceil(count / tpl.size);
    const perLine = 3;
    let left = count;
    for (let p = 0; p < pods; p++) {
      const px = MARGIN + (p % perLine) * (cols * DESK_W + 1.5);
      const py = top + Math.floor(p / perLine) * (2 * DESK_H + 1.5);
      for (let i = 0; i < tpl.size && left > 0; i++, left--) {
        pts.push({ x: px + (i % cols) * DESK_W, y: py + Math.floor(i / cols) * DESK_H });
      }
    }
  } else if (tpl.kind === 'u') {
    // ㄷ자: 교탁 쪽이 열려 있고, 양옆과 뒤쪽에 책상을 둡니다.
    const back = Math.max(2, Math.min(count, Math.round(count / 3)));
    const sides = count - back;
    const leftN = Math.ceil(sides / 2);
    const rightN = sides - leftN;
    const sideLen = Math.max(leftN, rightN);
    const innerW = back * DESK_W;
    const leftX = MARGIN;
    const backX = MARGIN + DESK_W + 0.5;
    const rightX = backX + innerW + 0.5;
    const sideTop = top;
    const backY = side === 'top' ? sideTop + sideLen * DESK_H + 0.5 : sideTop;
    const sideStart = side === 'top' ? sideTop : sideTop + DESK_H + 0.5;
    for (let i = 0; i < leftN; i++) pts.push({ x: leftX, y: sideStart + i * DESK_H });
    for (let i = 0; i < back; i++) pts.push({ x: backX + i * DESK_W, y: backY });
    for (let i = 0; i < rightN; i++) pts.push({ x: rightX, y: sideStart + i * DESK_H });
  }

  const maxX = pts.reduce((m, p) => Math.max(m, p.x + DESK_W), MARGIN + 10);
  const maxY = pts.reduce((m, p) => Math.max(m, p.y + DESK_H), top + 6);
  const width = Math.max(16, maxX + MARGIN);
  const height = (side === 'bottom' ? maxY + TEACHER_ZONE : maxY) + MARGIN;
  const deskW = 4;
  const desk = { x: (width - deskW) / 2, y: side === 'top' ? MARGIN : height - MARGIN - 1.5, w: deskW, h: 1.5 };
  const numbered = numberSeats(pts, side, order);
  return { seats: numbered, width, height, desk };
}

/** 교탁에 가까운 줄부터, 왼쪽에서 오른쪽으로(지그재그면 줄마다 방향을 바꿔) 번호를 매깁니다. */
export function numberSeats<T extends { x: number; y: number }>(pts: readonly T[], side: TeacherDeskSide, order: NumberingOrder): (T & { no: number })[] {
  const rows = new Map<number, T[]>();
  for (const p of pts) {
    const key = Math.round(p.y * 2) / 2;
    const near = [...rows.keys()].find((k) => Math.abs(k - key) < DESK_H / 2);
    const k = near ?? key;
    rows.set(k, [...(rows.get(k) ?? []), p]);
  }
  const keys = [...rows.keys()].sort((a, b) => (side === 'top' ? a - b : b - a));
  const out: (T & { no: number })[] = [];
  let no = 1;
  keys.forEach((k, i) => {
    const row = [...rows.get(k)!].sort((a, b) => a.x - b.x);
    if (order === 'zigzag' && i % 2 === 1) row.reverse();
    for (const p of row) out.push({ ...p, no: no++ });
  });
  return out;
}

/** 격자에 맞추기(0.5칸 단위) */
export function snap(v: number, step = 0.5): number {
  return Math.round(v / step) * step;
}

export type PriceMode = 'manual' | 'survey';

export interface PriceSettings {
  priceMode: PriceMode;
  baseRent: number;
  perPref: number;
  saleMultiplier: number;
}

/** 자리 임대료: 직접 입력 또는 선호도 조사형(기본 + 선호 1명당 금액 × 인원) */
export function seatRent(
  seat: { manualRent: number | null; prefCount: number },
  s: PriceSettings,
  minUnit: number,
  rounding: RoundingMode,
): number {
  const raw = s.priceMode === 'manual' ? (seat.manualRent ?? s.baseRent) : s.baseRent + s.perPref * Math.max(0, seat.prefCount || 0);
  return Math.max(0, roundToUnit(raw, minUnit, rounding));
}

/** 매매가 = 임대료 × 배수 */
export function seatSalePrice(rent: number, multiplier: number, minUnit: number, rounding: RoundingMode): number {
  return Math.max(0, roundToUnit(rent * multiplier, minUnit, rounding));
}

/** 그 자리에 앉는 학생: 세입자가 있으면 세입자, 없으면 학생 주인 */
export function occupantOf(seat: { owner: number | null; tenant: number | null }): number | null {
  return seat.tenant ?? seat.owner ?? null;
}
