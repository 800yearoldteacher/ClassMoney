// 새 학급을 만들 때 미리 채워 두는 시작 설정. 모두 만든 뒤 교사 화면에서 바꿀 수 있는 '설정값'입니다.
// 지금 들어 있는 값은 첫 사용 학급(25나라)의 시작값입니다.
import type { InterestPolicy } from '../domain/interest';
import type { RoundingMode } from '../domain/money';
import type { ModuleType, Placement } from './types';

export interface ClassTemplate {
  name: string;
  currency: string;
  currencyIcon: string;
  denominations: number[];
  minUnit: number;
  rounding: RoundingMode;
  studentCount: number;
  salaryWeekday: number;
  taxWeekday: number;
  taxName: string;
  taxRatePercent: number;
  lateFee: InterestPolicy & { name: string };
  jobs: { name: string; icon: string; capacity: number; qualification?: string; duty?: string; salary: number; modules?: ModuleType[] }[];
  modules: { type: ModuleType; label: string; icon: string; placement: Placement }[];
  /** 실물 화폐(physical) 또는 디지털 통장(digital). 없으면 physical */
  mode?: 'physical' | 'digital';
}

export const STARTER_TEMPLATE: ClassTemplate = {
  name: '25나라',
  currency: '도토리',
  currencyIcon: '🌰',
  denominations: [5, 10, 50, 100],
  minUnit: 5,
  rounding: 'half_up',
  studentCount: 20,
  salaryWeekday: 1,
  taxWeekday: 1,
  taxName: '세금',
  taxRatePercent: 25,
  lateFee: { name: '세금 연체료', method: 'rate', ratePercent: 5, compounding: 'simple', periodUnit: 'month' },
  jobs: [
    { name: '청소기', icon: '🧹', capacity: 4, salary: 200 },
    { name: '경찰', icon: '👮', capacity: 2, salary: 200, modules: ['worklog'] },
    { name: '도우미', icon: '🙋', capacity: 4, qualification: '받아쓰기 70점·단원평가 70점', salary: 200 },
    { name: '문방구 사장님', icon: '✏️', capacity: 2, salary: 200 },
    { name: '국세청', icon: '🏛️', capacity: 1, salary: 200, modules: ['tax'] },
    { name: '의사', icon: '🩺', capacity: 2, salary: 200 },
    { name: '간식소', icon: '🍪', capacity: 1, salary: 200, modules: ['snack'] },
    { name: '기술자', icon: '🔧', capacity: 2, salary: 200 },
    { name: '개그맨', icon: '🤡', capacity: 2, salary: 200 },
    { name: '은행원', icon: '🏦', capacity: 1, salary: 200, modules: ['bank'] },
  ],
  modules: [
    { type: 'tax', label: '국세청', icon: '🏛️', placement: 'board' },
    { type: 'bank', label: '은행', icon: '🏦', placement: 'board' },
    { type: 'treasury', label: '나라 금고', icon: '💰', placement: 'board' },
    { type: 'payroll', label: '월급날 정산표', icon: '🧾', placement: 'off' },
    { type: 'snack', label: '간식소', icon: '🍪', placement: 'off' },
    { type: 'rent', label: '임대료', icon: '🏠', placement: 'off' },
    { type: 'worklog', label: '업무 체크', icon: '✅', placement: 'board' },
    { type: 'seats', label: '자리', icon: '🪑', placement: 'off' },
    { type: 'stock', label: '주식 시장', icon: '📈', placement: 'off' },
    { type: 'insurance', label: '보험', icon: '🛡️', placement: 'off' },
    { type: 'auction', label: '자리 경매', icon: '🔨', placement: 'off' },
    { type: 'credit', label: '신용등급', icon: '⭐', placement: 'off' },
  ],
};

/** 아직 만들지 않은 모듈 */
export const MODULES_NOT_READY: ModuleType[] = [];

/** 학급용 판이 보기 전용이라 담당 학생을 고르지 않는 모듈 */
export const VIEW_ONLY_MODULES: ModuleType[] = ['treasury', 'seats', 'credit'];

export const MODULE_TYPE_LABELS: Record<ModuleType, string> = {
  tax: '세금(국세청)',
  bank: '은행',
  treasury: '나라 금고',
  payroll: '월급날 정산표',
  snack: '간식소',
  rent: '임대료',
  worklog: '업무 체크',
  seats: '자리 부동산',
  stock: '주식',
  insurance: '보험',
  auction: '자리 경매',
  credit: '신용등급',
};
