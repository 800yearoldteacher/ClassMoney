// 공통 주기 계산(월급·세금·임대료·적금·실업급여). 서버 예약 실행 없이, 앱이 열릴 때 '오늘까지 생겨야 하는 회차'를 계산합니다.
import {
  addDays,
  addMonths,
  isInRanges,
  maxDate,
  nextWeekday,
  weekdayOf,
  type DateRange,
  type ISODate,
} from './dates';

export type ScheduleKind = 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'everyNDays' | 'manual';

export const SCHEDULE_KIND_LABELS: Record<ScheduleKind, string> = {
  daily: '매일',
  weekly: '매주',
  biweekly: '격주',
  monthly: '매월',
  everyNDays: 'N일마다',
  manual: '교사가 직접 실행',
};

export interface ScheduleRule {
  kind: ScheduleKind;
  /** 0=일 … 6=토 (weekly, biweekly) */
  weekday?: number;
  /** 1~31 (monthly). 없는 날은 그 달 마지막 날 */
  dayOfMonth?: number;
  /** everyNDays */
  n?: number;
  startDate: ISODate;
  /** daily에서 주말(토·일) 건너뛰기. 기본 true */
  weekdaysOnly?: boolean;
}

const MAX_OCCURRENCES = 2000;

/** from~to(둘 다 포함) 사이의 회차 날짜. 시작일 이전과 쉬는 기간은 빠집니다. */
export function occurrences(
  rule: ScheduleRule,
  from: ISODate,
  to: ISODate,
  pauses: readonly DateRange[] = [],
): ISODate[] {
  if (rule.kind === 'manual' || from > to) return [];
  const lower = maxDate(from, rule.startDate);
  if (lower > to) return [];
  const out: ISODate[] = [];
  const push = (d: ISODate) => {
    if (d >= lower && d <= to && !isInRanges(d, pauses)) out.push(d);
  };

  switch (rule.kind) {
    case 'daily': {
      const skipWeekend = rule.weekdaysOnly ?? true;
      for (let d = lower, i = 0; d <= to && i < MAX_OCCURRENCES * 2; d = addDays(d, 1), i++) {
        const w = weekdayOf(d);
        if (skipWeekend && (w === 0 || w === 6)) continue;
        push(d);
      }
      break;
    }
    case 'weekly':
    case 'biweekly': {
      const step = rule.kind === 'weekly' ? 7 : 14;
      const anchor = nextWeekday(rule.startDate, rule.weekday ?? 1, true);
      let d = anchor;
      if (d < lower) {
        const k = Math.ceil((dayNumber(lower) - dayNumber(anchor)) / step);
        d = addDays(anchor, k * step);
      }
      for (let i = 0; d <= to && i < MAX_OCCURRENCES; d = addDays(d, step), i++) push(d);
      break;
    }
    case 'monthly': {
      const dom = Math.min(Math.max(rule.dayOfMonth ?? 1, 1), 31);
      const [sy, sm] = rule.startDate.split('-').map(Number);
      const base = `${sy}-${String(sm).padStart(2, '0')}-01`;
      for (let k = 0; k < MAX_OCCURRENCES; k++) {
        const first = addMonths(base, k);
        if (first > to) break;
        const [y, m] = first.split('-').map(Number);
        const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
        push(`${y}-${String(m).padStart(2, '0')}-${String(Math.min(dom, last)).padStart(2, '0')}`);
      }
      break;
    }
    case 'everyNDays': {
      const n = Math.max(1, Math.floor(rule.n ?? 1));
      let d = rule.startDate;
      if (d < lower) {
        const k = Math.ceil((dayNumber(lower) - dayNumber(d)) / n);
        d = addDays(d, k * n);
      }
      for (let i = 0; d <= to && i < MAX_OCCURRENCES; d = addDays(d, n), i++) push(d);
      break;
    }
  }
  return out;
}

function dayNumber(d: ISODate): number {
  const [y, m, day] = d.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, day) / 86_400_000);
}

/** 회차 ID — 같은 목적·주기·날짜면 항상 같은 ID라서, 두 번 만들어지지 않습니다. */
export function roundId(purpose: string, scheduleId: string, date: ISODate): string {
  return `${purpose}-${scheduleId}-${date}`;
}

/** "매주 월요일" 같은 설명 */
export function describeSchedule(rule: ScheduleRule): string {
  const wd = ['일', '월', '화', '수', '목', '금', '토'][rule.weekday ?? 1];
  switch (rule.kind) {
    case 'daily':
      return rule.weekdaysOnly ?? true ? '매일(주말 빼고)' : '매일';
    case 'weekly':
      return `매주 ${wd}요일`;
    case 'biweekly':
      return `격주 ${wd}요일`;
    case 'monthly':
      return `매월 ${rule.dayOfMonth ?? 1}일`;
    case 'everyNDays':
      return `${rule.n ?? 1}일마다`;
    case 'manual':
      return '교사가 직접 실행';
  }
}
