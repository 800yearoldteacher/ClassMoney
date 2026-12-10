// Firestore·브라우저 저장소에 저장하는 문서 모양. docs/DATA_MODEL.md와 맞춥니다.
import type { DateRange, ISODate, PeriodUnit } from '../domain/dates';
import type { Compounding, InterestPolicy, LateFeeRoundingScope } from '../domain/interest';
import type { RoundingMode } from '../domain/money';
import type { TaxMethod } from '../domain/payroll';
import type { InstallmentDayMode } from '../domain/savings';
import type { ScheduleRule } from '../domain/schedule';

export type ClassMode = 'physical' | 'digital';

/** 누가 했는지: 'teacher' 또는 'slot:3' */
export type Actor = string;

export interface ClassDoc {
  name: string;
  currency: string;
  currencyIcon: string;
  denominations: number[];
  minUnit: number;
  rounding: RoundingMode;
  mode: ClassMode;
  ownerUid: string;
  classCode: string;
  studentCount: number;
  teacherLockHash: string;
  lateFeeScope: LateFeeRoundingScope;
  /** 쉬는 기간(회차를 만들지 않음) */
  pauses: (DateRange & { memo?: string })[];
  createdAt: string;
}

export interface Slot {
  no: number;
  nickname: string;
  jobId: string | null;
  status: 'empty' | 'pending' | 'active';
  uid: string | null;
}

export interface Job {
  name: string;
  icon: string;
  capacity: number;
  duty: string;
  qualification: string;
  salary: number;
  order: number;
}

export type ModuleType = 'tax' | 'bank' | 'treasury' | 'payroll' | 'snack' | 'rent' | 'worklog' | 'seats' | 'stock';
export type Placement = 'board' | 'student' | 'both' | 'off';

export interface ModuleDoc {
  type: ModuleType;
  label: string;
  icon: string;
  placement: Placement;
  /** 조작 권한을 주는 담당 직업 */
  jobIds: string[];
  order: number;
}

export type SchedulePurpose = 'salary' | 'tax' | 'rent' | 'savings' | 'unemployment';

export interface ScheduleDoc extends ScheduleRule {
  purpose: SchedulePurpose;
}

export interface TaxDoc {
  name: string;
  base: 'salary' | 'seatOwned' | 'flat';
  method: TaxMethod;
  value: number;
  scheduleId: string;
  lateFeePolicyId: string | null;
  active: boolean;
}

export interface InterestPolicyDoc extends InterestPolicy {
  name: string;
}

export type RoundItemStatus = 'due' | 'paid' | 'arrears';

export interface RoundItem {
  amount: number;
  status: RoundItemStatus;
  at: string | null;
  by: Actor | null;
  /** 납부 때 만든 장부 기록 ID(되돌리기용) */
  ledgerId: string | null;
}

export interface PayrollLine {
  gross: number;
  arrearsIds: string[];
  principal: number;
  lateFee: number;
  net: number;
}

export interface RoundDoc {
  purpose: 'salary' | 'tax' | 'rent';
  scheduleId: string;
  taxId: string | null;
  dueDate: ISODate;
  createdAt: string;
  closedAt: string | null;
  /** 키: 학생 번호 */
  items: Record<string, RoundItem>;
  /** 월급 회차: 지급 완료 처리 결과 */
  payout: {
    processedAt: string;
    processedBy: Actor;
    asOf: ISODate;
    lines: Record<string, PayrollLine>;
    ledgerIds: string[];
    /** 지급 취소 때 취소 기록을 만들기 위한 원래 기록 요약 */
    entries: LedgerRef[];
  } | null;
}

/** 회차 색인 문서(meta/rounds): 회차 목록을 큰 조회 없이 찾기 위한 요약 */
export interface RoundsMeta {
  /** 주기별로 마지막으로 회차를 만든 날 */
  lastGenerated: Record<string, ISODate>;
  /** 세금별 지금 열려 있는 회차 */
  currentTax: Record<string, string>;
  /** 최근 월급 회차(오래된 것부터) */
  recentSalary: string[];
}

export interface ArrearsDoc {
  slotNo: number;
  sourceRoundId: string;
  taxId: string | null;
  principal: number;
  policyId: string | null;
  since: ISODate;
  createdBy: Actor;
  createdAt: string;
  settledAt: string | null;
  settledRoundId: string | null;
  cancelledAt: string | null;
}

export type LedgerType =
  | 'tax'
  | 'tax_arrears'
  | 'late_fee'
  | 'salary'
  | 'expense'
  | 'bank_deposit'
  | 'bank_payout'
  | 'bank_interest'
  | 'reversal';

export type LedgerBucket = 'treasury' | 'bank' | 'payroll';

export interface LedgerEntry {
  type: LedgerType;
  amount: number;
  /** 'treasury' | 'slot:3' | 'issue' | 'external' | 'bank' */
  from: string;
  to: string;
  bucket: LedgerBucket;
  refType: string | null;
  refId: string | null;
  memo: string;
  /** 장부상 날짜(지출일 등) */
  date: ISODate;
  createdBy: Actor;
  createdAt: string;
  /** 나라 금고 기록이면 createdAt과 같은 값, 아니면 null(금고 기록만 골라 읽기용) */
  treasuryAt: string | null;
  /** 취소 기록이면 취소한 원래 기록 ID */
  reversalOf: string | null;
}

export interface LedgerRef {
  id: string;
  amount: number;
  from: string;
  to: string;
  bucket: LedgerBucket;
}

export interface TreasurySummary {
  income: number;
  expense: number;
  balance: number;
  updatedAt: string;
}

export interface BankSummary {
  /** 지금까지 발행된 이자 합계 */
  issuedInterest: number;
  updatedAt: string;
}

export interface BankProduct {
  kind: 'deposit' | 'savings';
  name: string;
  icon: string;
  termPeriods: number;
  periodUnit: PeriodUnit;
  ratePercent: number;
  compounding: Compounding;
  /** 예금 최소·최대 금액 */
  minAmount: number | null;
  maxAmount: number | null;
  /** 적금 1회 금액: 고정이면 min=max */
  installmentMin: number | null;
  installmentMax: number | null;
  installmentDayMode: InstallmentDayMode;
  installmentWeekday: number | null;
  active: boolean;
  order: number;
}

export interface Installment {
  n: number;
  dueDate: ISODate;
  paid: boolean;
  amount: number;
  paidAt: string | null;
  by: Actor | null;
  ledgerId: string | null;
}

export type AccountStatus = 'open' | 'paidOut' | 'closedEarly' | 'cancelled';

export interface BankAccount {
  slotNo: number;
  productId: string;
  /** 가입 당시 상품 조건(상품을 나중에 바꿔도 계좌 조건은 그대로) */
  product: Pick<BankProduct, 'kind' | 'name' | 'icon' | 'termPeriods' | 'periodUnit' | 'ratePercent' | 'compounding'>;
  openedBy: Actor;
  openedAt: string;
  startDate: ISODate;
  maturityDate: ISODate;
  principal: number;
  installments: Installment[];
  depositLedgerId: string | null;
  status: AccountStatus;
  payout: { principal: number; interest: number; at: string; by: Actor; early: boolean; ledgerIds: string[] } | null;
}

/** accounts/{uid}: 로그인한 사람이 어느 학급의 누구인지 */
export interface AccountIndex {
  classId: string;
  role: 'teacher' | 'board' | 'student';
  label: string;
}

export interface MemberDoc {
  role: 'teacher' | 'board' | 'student';
  slotNo: number | null;
  moduleRoles: string[];
  label: string;
  createdAt: string;
}
