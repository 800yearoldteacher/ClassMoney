// 날짜 계산. 모든 날짜는 한국 시간(Asia/Seoul) 기준 'YYYY-MM-DD' 문자열로 다룹니다.

export type ISODate = string;
export type PeriodUnit = 'day' | 'week' | 'month';

export interface DateRange {
  start: ISODate;
  end: ISODate;
}

const seoulFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** 지금 한국 날짜 */
export function todaySeoul(now: Date = new Date()): ISODate {
  return seoulFormatter.format(now);
}

function toUTC(d: ISODate): Date {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day));
}

function fromUTC(dt: Date): ISODate {
  return dt.toISOString().slice(0, 10);
}

export function isISODate(d: unknown): d is ISODate {
  return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && fromUTC(toUTC(d)) === d;
}

export function addDays(d: ISODate, n: number): ISODate {
  const dt = toUTC(d);
  dt.setUTCDate(dt.getUTCDate() + n);
  return fromUTC(dt);
}

function daysInMonth(y: number, monthIndex: number): number {
  return new Date(Date.UTC(y, monthIndex + 1, 0)).getUTCDate();
}

/** 달 더하기. 없는 날짜는 그 달 마지막 날로 맞춥니다(1월 31일 + 1달 = 2월 28일). */
export function addMonths(d: ISODate, n: number): ISODate {
  const [y, m, day] = d.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = total - ny * 12;
  const nd = Math.min(day, daysInMonth(ny, nm));
  return fromUTC(new Date(Date.UTC(ny, nm, nd)));
}

/** 요일: 0=일, 1=월, … 6=토 */
export function weekdayOf(d: ISODate): number {
  return toUTC(d).getUTCDay();
}

/** b − a (일) */
export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((toUTC(b).getTime() - toUTC(a).getTime()) / 86_400_000);
}

export function compareDate(a: ISODate, b: ISODate): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function maxDate(a: ISODate, b: ISODate): ISODate {
  return a > b ? a : b;
}

/** a부터 b까지 꽉 찬 달 수(달력 기준) */
export function fullMonthsBetween(a: ISODate, b: ISODate): number {
  if (b <= a) return 0;
  const [ay, am] = a.split('-').map(Number);
  const [by, bm] = b.split('-').map(Number);
  let m = (by - ay) * 12 + (bm - am);
  while (m > 0 && addMonths(a, m) > b) m--;
  return m;
}

/** since부터 asOf까지 지난 기간 수(내림). 거꾸로면 0 */
export function periodsElapsed(since: ISODate, asOf: ISODate, unit: PeriodUnit): number {
  const days = diffDays(since, asOf);
  if (days <= 0) return 0;
  switch (unit) {
    case 'day':
      return days;
    case 'week':
      return Math.floor(days / 7);
    case 'month':
      return fullMonthsBetween(since, asOf);
  }
}

export function addPeriods(d: ISODate, n: number, unit: PeriodUnit): ISODate {
  switch (unit) {
    case 'day':
      return addDays(d, n);
    case 'week':
      return addDays(d, n * 7);
    case 'month':
      return addMonths(d, n);
  }
}

export function isInRanges(d: ISODate, ranges: readonly DateRange[]): boolean {
  return ranges.some((r) => r.start <= d && d <= r.end);
}

/** d 이후(d 포함 여부 선택) 처음 오는 해당 요일 */
export function nextWeekday(d: ISODate, weekday: number, inclusive: boolean): ISODate {
  const w = weekdayOf(d);
  let diff = (weekday - w + 7) % 7;
  if (diff === 0 && !inclusive) diff = 7;
  return addDays(d, diff);
}

/** 그 날짜가 속한 주(월요일 시작)의 월요일과 일요일 */
export function weekRange(d: ISODate): DateRange {
  const w = weekdayOf(d);
  const start = addDays(d, -((w + 6) % 7));
  return { start, end: addDays(start, 6) };
}

const WEEKDAY_KO = ['일', '월', '화', '수', '목', '금', '토'];

export function weekdayName(w: number): string {
  return WEEKDAY_KO[w] ?? '';
}

/** 12월 14일(월) */
export function formatKoreanDate(d: ISODate, withWeekday = true): string {
  const [, m, day] = d.split('-').map(Number);
  return `${m}월 ${day}일${withWeekday ? `(${weekdayName(weekdayOf(d))})` : ''}`;
}

const seoulTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Seoul',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** 지금 한국 시각 'HH:MM' */
export function nowSeoulTime(now: Date = new Date()): string {
  return seoulTimeFormatter.format(now);
}

/** from부터 to까지(둘 다 포함) 날짜 목록 */
export function datesBetween(from: ISODate, to: ISODate): ISODate[] {
  const out: ISODate[] = [];
  for (let d = from; d <= to && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
}
