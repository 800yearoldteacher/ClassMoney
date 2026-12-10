// 예·적금 날짜 계산
import { addDays, addPeriods, nextWeekday, type ISODate, type PeriodUnit } from './dates';

/** 적금 2회차부터 넣는 날: 가입한 날과 같은 요일 / 교사가 정한 요일 */
export type InstallmentDayMode = 'sameWeekday' | 'fixedWeekday';

/** 적금 회차 날짜(1회차는 가입일 고정, 이후 매주) */
export function installmentDates(
  startDate: ISODate,
  count: number,
  mode: InstallmentDayMode,
  weekday?: number,
): ISODate[] {
  if (count <= 0) return [];
  const dates: ISODate[] = [startDate];
  let next =
    mode === 'fixedWeekday' && weekday !== undefined
      ? nextWeekday(startDate, weekday, false)
      : addDays(startDate, 7);
  for (let k = 2; k <= count; k++) {
    dates.push(next);
    next = addDays(next, 7);
  }
  return dates;
}

/** 적금 만기일 = 마지막 회차 날 + 1주 */
export function savingsMaturityDate(dates: readonly ISODate[]): ISODate {
  return addDays(dates[dates.length - 1], 7);
}

/** 예금 만기일 = 가입일 + 기간 */
export function depositMaturityDate(startDate: ISODate, termPeriods: number, unit: PeriodUnit): ISODate {
  return addPeriods(startDate, termPeriods, unit);
}

/** k번째 회차(1부터)를 기록할 수 있는 기간: [그 회차 날, 다음 회차 날) — 마지막 회차는 만기일 전까지 */
export function installmentWindow(dates: readonly ISODate[], k: number, maturity: ISODate): { open: ISODate; closeBefore: ISODate } {
  return { open: dates[k - 1], closeBefore: dates[k] ?? maturity };
}

export type InstallmentState = 'paid' | 'open' | 'upcoming' | 'missed';

export function installmentState(
  dates: readonly ISODate[],
  k: number,
  maturity: ISODate,
  paid: boolean,
  today: ISODate,
): InstallmentState {
  if (paid) return 'paid';
  const w = installmentWindow(dates, k, maturity);
  if (today < w.open) return 'upcoming';
  if (today >= w.closeBefore) return 'missed';
  return 'open';
}
