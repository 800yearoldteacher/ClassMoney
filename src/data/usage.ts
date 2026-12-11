// 사용량 세기(비용 관리): 이 기기가 Firestore에서 읽고 쓴 횟수를 세고, 가끔 학급의 하루 사용량 문서에 더합니다.
// 학급 하루 사용량(usage/{날짜})이 학급 설정의 상한을 넘으면 교사·학급 화면에 알림을 띄웁니다(기능은 멈추지 않음).
import { todaySeoul, type ISODate } from '../domain/dates';

export interface UsageCount {
  reads: number;
  writes: number;
}

/** usage/{YYYY-MM-DD}: 학급 하루 사용량(기기들이 30분마다 조금씩 더함, 대략값) */
export interface UsageDay extends UsageCount {
  date: ISODate;
  updatedAt: string;
}

/** config/usage: 학급 하루 사용량 알림 기준 */
export interface UsageLimit extends UsageCount {
  on: boolean;
}

export const DEFAULT_USAGE_LIMIT: UsageLimit = { on: true, reads: 20000, writes: 4000 };
/** Firebase 무료 요금제의 하루 한도(프로젝트 전체) */
export const FREE_DAILY: UsageCount = { reads: 50000, writes: 20000 };

const KEY = 'classmoney.usage';

interface DeviceUsage extends UsageCount {
  date: ISODate;
  /** 아직 학급 문서에 더하지 않은 양 */
  pendingReads: number;
  pendingWrites: number;
}

function load(): DeviceUsage {
  const today = todaySeoul();
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    const u = raw ? (JSON.parse(raw) as DeviceUsage) : null;
    if (u && u.date === today) return u;
  } catch {
    /* 무시 */
  }
  return { date: today, reads: 0, writes: 0, pendingReads: 0, pendingWrites: 0 };
}

let cur: DeviceUsage | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function state(): DeviceUsage {
  const today = todaySeoul();
  if (!cur || cur.date !== today) cur = load();
  return cur;
}

function persist() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      localStorage.setItem(KEY, JSON.stringify(state()));
    } catch {
      /* 무시 */
    }
  }, 2000);
}

/** Firestore 어댑터가 부릅니다. */
export function countUsage(reads: number, writes: number) {
  if (!reads && !writes) return;
  const s = state();
  s.reads += reads;
  s.writes += writes;
  s.pendingReads += reads;
  s.pendingWrites += writes;
  persist();
}

/** 이 기기의 오늘 사용량 */
export function deviceUsage(): UsageCount & { date: ISODate } {
  const s = state();
  return { date: s.date, reads: s.reads, writes: s.writes };
}

/** 학급 문서에 더할 양을 꺼냅니다(꺼낸 뒤 0으로). 너무 적으면 다음에 함께 보냅니다. */
export function takePending(min = 20): UsageCount | null {
  const s = state();
  if (s.pendingReads + s.pendingWrites < min) return null;
  const out = { reads: s.pendingReads, writes: s.pendingWrites };
  s.pendingReads = 0;
  s.pendingWrites = 0;
  persist();
  return out;
}

/** 보내기에 실패하면 다시 넣어 둡니다. */
export function returnPending(u: UsageCount) {
  const s = state();
  s.pendingReads += u.reads;
  s.pendingWrites += u.writes;
  persist();
}

export function overLimit(day: UsageCount | null | undefined, limit: UsageLimit): 'reads' | 'writes' | null {
  if (!day || !limit.on) return null;
  if (limit.writes > 0 && day.writes >= limit.writes) return 'writes';
  if (limit.reads > 0 && day.reads >= limit.reads) return 'reads';
  return null;
}
