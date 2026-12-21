// 예·적금 날짜 계산
// 은행 공통 주기(매일·매주·격주·매월·N일마다) 하나를 예금과 적금이 함께 씁니다.
// 적금은 그 주기마다 돈을 넣고, 예금·적금 이자는 모두 '주기마다 n%'로 붙습니다.
import { addDays, addMonths, nextWeekday, weekdayOf, type ISODate, type PeriodUnit } from './dates';

/** (예전 상품 설정) 적금 2회차부터 넣는 날: 가입한 날과 같은 요일 / 교사가 정한 요일 */
export type InstallmentDayMode = 'sameWeekday' | 'fixedWeekday';

/** 은행 주기 종류 */
export type BankCycleKind = 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'everyNDays';

export const BANK_CYCLE_LABELS: Record<BankCycleKind, string> = {
  daily: '매일',
  weekly: '매주',
  biweekly: '격주',
  monthly: '매월',
  everyNDays: 'N일마다',
};

/** 은행 공통 주기. 1회차(예금은 가입)는 늘 가입한 날이고, 그다음 날짜를 이 규칙으로 정합니다. */
export interface BankCycle {
  kind: BankCycleKind;
  /** 매주·격주: 가입한 요일 / 정한 요일, 매월: 가입한 날짜 / 정한 날짜 */
  dayMode: 'joinDay' | 'fixed';
  /** 정한 요일(0=일 … 6=토). 매주·격주 + fixed */
  weekday: number;
  /** 정한 날짜(1~31, 없는 날은 그 달 마지막 날). 매월 + fixed */
  dayOfMonth: number;
  /** N일마다의 N */
  everyN: number;
  /** 매일: 토·일 건너뛰기 */
  weekdaysOnly: boolean;
}

export const DEFAULT_BANK_CYCLE: BankCycle = {
  kind: 'weekly',
  dayMode: 'joinDay',
  weekday: 1,
  dayOfMonth: 1,
  everyN: 3,
  weekdaysOnly: true,
};

/** 저장된 값이 빠져 있어도 쓸 수 있게 기본값으로 채웁니다. */
export function normalizeBankCycle(c: Partial<BankCycle> | null | undefined): BankCycle {
  const v = { ...DEFAULT_BANK_CYCLE, ...(c ?? {}) };
  return {
    kind: v.kind in BANK_CYCLE_LABELS ? v.kind : 'weekly',
    dayMode: v.dayMode === 'fixed' ? 'fixed' : 'joinDay',
    weekday: Number.isInteger(v.weekday) && v.weekday >= 0 && v.weekday <= 6 ? v.weekday : 1,
    dayOfMonth: Number.isInteger(v.dayOfMonth) && v.dayOfMonth >= 1 && v.dayOfMonth <= 31 ? v.dayOfMonth : 1,
    everyN: Number.isInteger(v.everyN) && v.everyN >= 1 ? v.everyN : 1,
    weekdaysOnly: v.weekdaysOnly !== false,
  };
}

/**
 * 은행 주기를 아직 저장하지 않은 학급: 예전 상품 설정 그대로 계산합니다.
 * (적금은 매주 + 가입 요일/정한 요일, 예금은 기간 단위 일·주·달)
 */
export function legacyBankCycle(p: {
  kind: 'deposit' | 'savings';
  periodUnit: PeriodUnit;
  installmentDayMode?: InstallmentDayMode;
  installmentWeekday?: number | null;
}): BankCycle {
  if (p.kind === 'savings') {
    return normalizeBankCycle({
      kind: 'weekly',
      dayMode: p.installmentDayMode === 'fixedWeekday' ? 'fixed' : 'joinDay',
      weekday: p.installmentWeekday ?? 1,
    });
  }
  if (p.periodUnit === 'day') return normalizeBankCycle({ kind: 'daily', weekdaysOnly: false });
  if (p.periodUnit === 'month') return normalizeBankCycle({ kind: 'monthly' });
  return normalizeBankCycle({ kind: 'weekly' });
}

/** 저장된 은행 주기가 있으면 그것을, 없으면 예전 상품 설정을 씁니다. */
export function effectiveBankCycle(
  saved: Partial<BankCycle> | null | undefined,
  product: Parameters<typeof legacyBankCycle>[0],
): BankCycle {
  return saved ? normalizeBankCycle(saved) : legacyBankCycle(product);
}

/** 이자가 붙는 한 주기의 이름: '주', '2주', '달', '하루', '3일' → "주마다 5%" */
export function cycleUnitLabel(c: BankCycle): string {
  switch (c.kind) {
    case 'daily':
      return c.weekdaysOnly ? '학교 가는 날' : '하루';
    case 'weekly':
      return '주';
    case 'biweekly':
      return '2주';
    case 'monthly':
      return '달';
    case 'everyNDays':
      return `${c.everyN}일`;
  }
}

/** 계좌에 적힌 이자 주기 이름(이 기능 전에 만든 계좌는 예전 기간 단위로) */
export function accountCycleUnitLabel(p: { cycle?: BankCycle; periodUnit: PeriodUnit }): string {
  if (p.cycle) return cycleUnitLabel(normalizeBankCycle(p.cycle));
  return p.periodUnit === 'week' ? '주' : p.periodUnit === 'day' ? '일' : '달';
}

/** 기간 n주기를 사람이 읽기 쉽게: 매주 4 → '4주', 격주 4 → '8주', 매일(평일) 5 → '학교 5일' */
export function cycleTermLabel(c: BankCycle, n: number): string {
  switch (c.kind) {
    case 'daily':
      return c.weekdaysOnly ? `학교 ${n}일` : `${n}일`;
    case 'weekly':
      return `${n}주`;
    case 'biweekly':
      return `${n * 2}주`;
    case 'monthly':
      return `${n}달`;
    case 'everyNDays':
      return `${n * c.everyN}일`;
  }
}

const WD = ['일', '월', '화', '수', '목', '금', '토'];

/** 넣는 날 설명: '가입한 날과 같은 요일', '월요일', '매월 15일' … */
export function cycleDayLabel(c: BankCycle): string {
  switch (c.kind) {
    case 'daily':
      return c.weekdaysOnly ? '토·일을 뺀 매일' : '매일';
    case 'weekly':
    case 'biweekly':
      return `${c.kind === 'biweekly' ? '2주마다 ' : '매주 '}${c.dayMode === 'fixed' ? `${WD[c.weekday]}요일` : '가입한 요일'}`;
    case 'monthly':
      return `매월 ${c.dayMode === 'fixed' ? `${c.dayOfMonth}일` : '가입한 날짜'}`;
    case 'everyNDays':
      return `가입한 날부터 ${c.everyN}일마다`;
  }
}

function withDay(d: ISODate, dayOfMonth: number): ISODate {
  const [y, m] = d.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(Math.min(dayOfMonth, last)).padStart(2, '0')}`;
}

function firstOfMonth(d: ISODate): ISODate {
  return `${d.slice(0, 8)}01`;
}

const MAX_DATES = 2000;

/** 주기 날짜 count개: 0번째는 가입일, 그다음부터 주기에 맞는 날 */
export function cycleDates(startDate: ISODate, count: number, cycle: BankCycle): ISODate[] {
  const c = normalizeBankCycle(cycle);
  const total = Math.min(Math.max(0, Math.floor(count)), MAX_DATES);
  if (total === 0) return [];
  const out: ISODate[] = [startDate];
  switch (c.kind) {
    case 'daily': {
      let d = startDate;
      while (out.length < total) {
        d = addDays(d, 1);
        const w = weekdayOf(d);
        if (c.weekdaysOnly && (w === 0 || w === 6)) continue;
        out.push(d);
      }
      break;
    }
    case 'weekly':
    case 'biweekly': {
      const step = c.kind === 'weekly' ? 7 : 14;
      // 정한 요일: 가입일 다음에 오는 그 요일(격주는 그다음 주)부터 시작합니다.
      const first =
        c.dayMode === 'fixed' ? addDays(nextWeekday(startDate, c.weekday, false), step - 7) : addDays(startDate, step);
      for (let j = 0; out.length < total; j++) out.push(addDays(first, step * j));
      break;
    }
    case 'monthly': {
      if (c.dayMode === 'fixed') {
        // 가입일 뒤에 처음 오는 '정한 날짜'부터 매달
        let base = firstOfMonth(startDate);
        if (withDay(base, c.dayOfMonth) <= startDate) base = addMonths(base, 1);
        for (let j = 0; out.length < total; j++) out.push(withDay(addMonths(base, j), c.dayOfMonth));
      } else {
        // 가입한 날짜 기준(31일 가입 → 다음 달이 짧으면 그 달 마지막 날, 그다음 달은 다시 31일)
        for (let j = 1; out.length < total; j++) out.push(addMonths(startDate, j));
      }
      break;
    }
    case 'everyNDays': {
      for (let j = 1; out.length < total; j++) out.push(addDays(startDate, c.everyN * j));
      break;
    }
  }
  return out;
}

/** 적금 회차 날짜(1회차는 가입일, 이후 은행 주기마다) */
export function installmentDates(startDate: ISODate, count: number, cycle: BankCycle): ISODate[] {
  return cycleDates(startDate, count, cycle);
}

/** 적금 만기일 = 마지막 회차 다음 주기 날 */
export function savingsMaturityDate(startDate: ISODate, count: number, cycle: BankCycle): ISODate {
  const d = cycleDates(startDate, count + 1, cycle);
  return d[d.length - 1];
}

/** 예금 만기일 = 가입일부터 termPeriods 주기 뒤 */
export function depositMaturityDate(startDate: ISODate, termPeriods: number, cycle: BankCycle): ISODate {
  const d = cycleDates(startDate, termPeriods + 1, cycle);
  return d[d.length - 1];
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
