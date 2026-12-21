// Firestore·브라우저 저장소에 저장하는 문서 모양. docs/DATA_MODEL.md와 맞춥니다.
import type { DateRange, ISODate, PeriodUnit } from '../domain/dates';
import type { Compounding, InterestPolicy, LateFeeRoundingScope } from '../domain/interest';
import type { RoundingMode } from '../domain/money';
import type { TaxMethod } from '../domain/payroll';
import type { BankCycle, InstallmentDayMode } from '../domain/savings';
import type { PriceMode, TeacherDeskSide } from '../domain/seats';
import type { PurchaseLimit, RevenueTo, SaleWindow } from '../domain/snack';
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

export type ModuleType = 'tax' | 'bank' | 'treasury' | 'payroll' | 'snack' | 'rent' | 'worklog' | 'seats' | 'stock' | 'insurance' | 'auction' | 'credit';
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
  /** 월급 회차: 직업이 없어 실업급여로 받는 항목 */
  kind?: 'unemployment';
  status: RoundItemStatus;
  at: string | null;
  by: Actor | null;
  /** 납부 때 만든 장부 기록 ID(되돌리기용) */
  ledgerId: string | null;
  /** 임대료: 늦게 낼 때 붙은 연체료와 그 장부 기록 */
  lateFee?: number;
  lateFeeLedgerId?: string | null;
  /** 임대료: 납부 기록이 들어간 장부 칸(나라 금고 포함 설정에 따라 다름) */
  bucket?: LedgerBucket;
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
    /** 디지털 모드: 월급에서 원천징수한 세금 회차 항목(지급 취소 때 '낼 차례'로 되돌림) */
    withheld?: { rid: string; key: string; amount: number }[];
    /** 실업급여 횟수 변화(지급 취소 때 되돌림): 받은 번호, 직업이 생겨 0으로 돌린 번호의 이전 횟수 */
    unemp?: { paid: string[]; reset: Record<string, number> };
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
  /** 임대료 주기별 지금 열려 있는 회차 */
  currentRent?: Record<string, string>;
  /** 최근 임대료 회차(오래된 것부터) */
  recentRent?: string[];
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
  | 'snack_sale'
  /** 간식소 부가가치세(간식소 → 나라 금고) */
  | 'snack_vat'
  | 'seat_sale'
  | 'rent'
  | 'rent_late_fee'
  /** 학생끼리 임대료(디지털 모드: 세입자 → 집주인 학생) */
  | 'rent_p2p'
  /** 교사가 통장에 넣거나 뺌(시작 자금, 상·벌 등) */
  | 'adjust'
  /** 주식 사기·팔기·수수료 */
  | 'stock_buy'
  | 'stock_sell'
  | 'stock_fee'
  /** 실업급여(새로 생기는 돈) */
  | 'unemployment'
  /** 보험료·보험금 */
  | 'insurance_premium'
  | 'insurance_payout'
  /** 자리 경매 낙찰(빌리기 경매는 임대료로 기록) */
  | 'auction'
  | 'reversal';

export type LedgerBucket = 'treasury' | 'bank' | 'payroll' | 'rent' | 'stock' | 'insurance';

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

/** config/bank: 은행 공통 주기(예금·적금 모든 상품이 함께 씀). 없으면 상품마다 예전 설정(periodUnit, installmentDayMode)으로 계산 */
export type BankConfig = BankCycle;

export interface BankProduct {
  kind: 'deposit' | 'savings';
  name: string;
  icon: string;
  /** 기간 = 은행 주기 몇 번(적금은 회차 수) */
  termPeriods: number;
  /** (예전 설정) 은행 주기를 저장하기 전에만 씀 */
  periodUnit: PeriodUnit;
  ratePercent: number;
  compounding: Compounding;
  /** 예금 최소·최대 금액 */
  minAmount: number | null;
  maxAmount: number | null;
  /** 적금 1회 금액: 고정이면 min=max */
  installmentMin: number | null;
  installmentMax: number | null;
  /** (예전 설정) 은행 주기를 저장하기 전에만 씀 */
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
  product: Pick<BankProduct, 'kind' | 'name' | 'icon' | 'termPeriods' | 'periodUnit' | 'ratePercent' | 'compounding'> & {
    /** 가입 당시 은행 주기(이 기능 전에 만든 계좌에는 없음 → periodUnit으로 표시) */
    cycle?: BankCycle;
  };
  openedBy: Actor;
  openedAt: string;
  startDate: ISODate;
  maturityDate: ISODate;
  principal: number;
  installments: Installment[];
  depositLedgerId: string | null;
  status: AccountStatus;
  payout: { principal: number; interest: number; at: string; by: Actor; early: boolean; ledgerIds: string[] } | null;
  /** 디지털 모드 적금 자동이체: 켜면 납입일에 통장에서 autopayAmount를 넣습니다(잔액이 모자라면 넣지 않음). */
  autopay?: boolean;
  autopayAmount?: number;
}

// ── 디지털 모드: 학생 통장·학생 가입 ─────────────────────

/** wallets/{번호}: 학생 통장 잔액(장부 기록과 함께 자동으로 바뀜) */
export interface Wallet {
  balance: number;
  updatedAt: string;
}

/** classCodes/{학급코드}: 로그인 전 학생이 읽는 공개 문서(별명·잔액 같은 정보는 넣지 않음) */
export interface ClassCodeDoc {
  classId: string;
  name: string;
  studentCount: number;
  /** 번호별 계정 세대(PIN 초기화마다 1씩 늘어 새 계정을 만듭니다) */
  gens: Record<string, number>;
  /** 번호별 가입 상태 */
  states: Record<string, 'none' | 'active'>;
  updatedAt: string;
}

/** joins/{uid}: 학생 가입 요청(교사 승인 대기) */
export interface JoinRequest {
  slotNo: number;
  nickname: string;
  gen: number;
  at: string;
}

/** rentP2P/{임대료 회차 ID}_{자리 ID}: 학생끼리 임대료를 보낸 기록(한 회차에 한 번) */
export interface RentTransfer {
  roundId: string;
  seatId: string;
  seatNo: number;
  from: number;
  to: number;
  amount: number;
  ledgerId: string;
  at: string;
}

/** accounts/{uid}: 로그인한 사람이 어느 학급의 누구인지 */
export interface AccountIndex {
  classId: string;
  role: 'teacher' | 'board' | 'student';
  label: string;
  /** 학생이면 번호 */
  slotNo?: number;
}

export interface MemberDoc {
  role: 'teacher' | 'board' | 'student';
  slotNo: number | null;
  moduleRoles: string[];
  label: string;
  createdAt: string;
}

// ── 업무 체크판 ──────────────────────────────────────────

/** worklog/{날짜}: 하루에 문서 하나 */
export interface WorklogDay {
  date: ISODate;
  /** 키: 학생 번호 */
  checks: Record<string, { by: Actor; at: string }>;
}

// ── 간식소 ──────────────────────────────────────────────

/** config/snack */
export interface SnackConfig {
  windows: SaleWindow[];
  limits: PurchaseLimit[];
  revenueTo: RevenueTo;
  /** 비율로 나눌 때 나라 금고 몫(%) */
  treasuryPercent: number;
  /** 이 개수 이하이면 재고 부족 알림 */
  lowStock: number;
  /** 부가가치세 보이기·나라 금고에 넣기 */
  vatOn: boolean;
  /** 부가가치세율(%): 매출의 몇 %인지 */
  vatPercent: number;
}

export interface SnackItem {
  name: string;
  icon: string;
  price: number;
  stock: number;
  active: boolean;
  order: number;
  createdBy: Actor;
  createdAt: string;
  updatedAt: string;
}

export interface SnackSale {
  itemId: string;
  itemName: string;
  icon: string;
  price: number;
  buyer: number;
  date: ISODate;
  windowIndex: number | null;
  by: Actor;
  at: string;
  treasuryAmount: number;
  ledgerId: string | null;
  cancelledAt: string | null;
  cancelledBy: Actor | null;
}

/** snackDays/{날짜}: 그날 판매 요약(구매 제한 확인과 판매 판 숫자용) */
export interface SnackDay {
  date: ISODate;
  count: number;
  revenue: number;
  /** 학생 번호 → 품목 → 개수 */
  buys: Record<string, Record<string, number>>;
  /** 판매 시간 구간 번호 → 학생 번호 → 품목 → 개수 */
  wbuys: Record<string, Record<string, Record<string, number>>>;
  /** 이날 매출에서 나라 금고에 넣은 부가가치세(장부 기록 ID와 금액). 없으면 아직 안 넣음 */
  vat?: { paid: number; entries: { id: string; amount: number }[] };
}

export type SnackItemFields = Pick<SnackItem, 'name' | 'icon' | 'price' | 'stock'>;

/** 간식소 학생이 이미 등록한 물건을 바꾸려 할 때 쌓이는 승인 대기함 */
export interface SnackChange {
  itemId: string;
  itemName: string;
  before: SnackItemFields;
  after: SnackItemFields;
  by: Actor;
  at: string;
  status: 'pending' | 'approved' | 'rejected';
  decidedAt: string | null;
}

export type SnackOrderStatus = 'requested' | 'planned' | 'bought' | 'held';

/** 간식 요청: 간식소 학생 → 교사 */
export interface SnackOrder {
  name: string;
  qty: number;
  memo: string;
  by: Actor;
  at: string;
  status: SnackOrderStatus;
  itemId: string | null;
  updatedAt: string;
}

// ── 자리·임대료 ──────────────────────────────────────────

export interface Seat {
  x: number;
  y: number;
  no: number;
  /** null이면 나라 소유 */
  owner: number | null;
  tenant: number | null;
  manualRent: number | null;
  prefCount: number;
  /** 빌리기 경매 낙찰 임대료(가격 방식과 상관없이 이 값). 세입자가 바뀌면 지움 */
  auctionRent?: number | null;
}

export type LandmarkType = 'teacherDesk' | 'tv' | 'frontDoor' | 'backDoor' | 'window' | 'aircon' | 'other';

export interface Landmark {
  type: LandmarkType;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** 선호 강도 −3 ~ +3(자동 계산형 가격에 씀) */
  pref: number;
}

/** seatMap/main: 자리 배치와 소유·임대·가격을 한 문서에(구독 1개) */
export interface SeatMapDoc {
  width: number;
  height: number;
  teacherDesk: TeacherDeskSide;
  seats: Record<string, Seat>;
  landmarks: Record<string, Landmark>;
  priceMode: PriceMode;
  baseRent: number;
  perPref: number;
  /** 자동 계산형: 점수 1점당 금액 */
  perPoint: number;
  saleMultiplier: number;
  showEmpty: boolean;
  updatedAt: string;
}

/** 저장해 둔 배치 하나(자리 위치·번호·기준물, 그때 앉은 학생) */
export interface SavedLayout {
  name: string;
  savedAt: string;
  width: number;
  height: number;
  teacherDesk: TeacherDeskSide;
  seats: Record<string, Pick<Seat, 'x' | 'y' | 'no'> & { occupant: number | null }>;
  landmarks: Record<string, Landmark>;
}

/** seatMap/saved: 저장한 배치 목록(편집 화면에서만 한 번 읽음) */
export interface SavedLayoutsDoc {
  layouts: Record<string, SavedLayout>;
}

/** config/rent */
export interface RentConfig {
  /** 임대료를 나라 금고(세금)에 포함 */
  includeTreasury: boolean;
  lateFeeOn: boolean;
  lateFeePolicyId: string | null;
}

export interface RentSummary {
  /** 나라 금고에 넣지 않을 때 따로 모은 임대료 합계 */
  collected: number;
  updatedAt: string;
}

// ── 4단계: 학급 주식 ────────────────────────────────────

export interface StockPricePoint {
  d: ISODate;
  p: number;
  memo?: string;
}

export interface StockItem {
  name: string;
  icon: string;
  price: number;
  active: boolean;
  order: number;
  /** 최근 시세(오래된 것부터, 최대 40개) */
  history: StockPricePoint[];
}

/** stockMarket/main: 종목·시세·뉴스를 한 문서에(시세판 구독 1개) */
export interface StockMarketDoc {
  stocks: Record<string, StockItem>;
  /** 매매 수수료(%). 0이면 없음. 수수료는 나라 금고 수입 */
  feePercent: number;
  /** 거래 열림(닫혀 있으면 선생님만 기록) */
  open: boolean;
  /** 최근 소식(시세가 바뀐 까닭), 최신 것부터 최대 10개 */
  news: { d: ISODate; text: string }[];
  updatedAt: string;
}

/** stockHoldings/{번호}: 학생 한 명의 보유 주식 */
export interface StockHolding {
  positions: Record<string, { qty: number; cost: number }>;
  updatedAt: string;
}

/** stockTrades/{id}: 매매 기록(취소는 cancelledAt 표시 + 장부 취소 기록) */
export interface StockTrade {
  slotNo: number;
  stockId: string;
  stockName: string;
  side: 'buy' | 'sell';
  qty: number;
  price: number;
  gross: number;
  fee: number;
  total: number;
  /** 팔 때 줄어든 매입 금액(취소 때 되돌림) */
  costRemoved: number;
  ledgerIds: string[];
  entries: LedgerRef[];
  by: Actor;
  at: string;
  cancelledAt: string | null;
}

/** summaries/stock: 증권사가 가진 돈(산 돈 − 판 돈)과 수수료 합계 */
export interface StockSummary {
  cash: number;
  fees: number;
  updatedAt: string;
}

// ── 4단계: 실업급여 ──────────────────────────────────────

/** config/unemployment */
export interface UnemploymentConfig {
  on: boolean;
  /** 월급날 한 번에 받는 금액 */
  amount: number;
  /** 직업 없이 받을 수 있는 최대 횟수(0이면 제한 없음). 직업을 얻으면 다시 0부터 */
  maxCount: number;
}

/** summaries/unemployment: 번호별 받은 횟수 */
export interface UnemploymentSummary {
  counts: Record<string, number>;
  updatedAt: string;
}

// ── 4단계: 신용등급 ──────────────────────────────────────

/** config/credit */
export interface CreditConfig {
  /** 최근 며칠 동안의 기록으로 계산 */
  windowDays: number;
  base: number;
  taxPaid: number;
  taxLate: number;
  rentPaid: number;
  rentLate: number;
  insPaid: number;
  insMissed: number;
  /** 등급 이름(높은 등급부터)과 그 등급의 최소 점수 */
  grades: { label: string; min: number }[];
  /** 선생님 가감점(번호 → 점수) */
  adjust: Record<string, number>;
}

/** summaries/credit: 계산 결과(학급·학생 화면은 이 문서 하나만 읽음) */
export interface CreditSummary {
  computedAt: string;
  from: ISODate;
  to: ISODate;
  scores: Record<string, { score: number; grade: string; counts: Record<string, number> }>;
}

// ── 4단계: 보험 ──────────────────────────────────────────

export interface InsuranceProduct {
  name: string;
  icon: string;
  /** 가입할 때 한 번 내는 보험료 */
  premium: number;
  /** 한 번 청구할 때 받는 보험금 */
  payout: number;
  /** 보장 기간(주) */
  termWeeks: number;
  /** 기간 안에 청구할 수 있는 횟수 */
  maxClaims: number;
  /** 어떤 일이 생기면 받는지(학생에게 보여 줄 설명) */
  covers: string;
  active: boolean;
  order: number;
}

export interface InsuranceClaim {
  id: string;
  reason: string;
  by: Actor;
  at: string;
  status: 'pending' | 'approved' | 'rejected';
  amount: number;
  decidedAt: string | null;
  ledgerId: string | null;
}

/** insurancePolicies/{id}: 학생의 보험 가입 */
export interface InsurancePolicy {
  slotNo: number;
  productId: string;
  product: Pick<InsuranceProduct, 'name' | 'icon' | 'premium' | 'payout' | 'termWeeks' | 'maxClaims' | 'covers'>;
  startDate: ISODate;
  endDate: ISODate;
  premiumLedgerId: string;
  openedBy: Actor;
  openedAt: string;
  status: 'active' | 'cancelled';
  claims: InsuranceClaim[];
  /** 승인 대기 청구가 있으면 true(대기함 조회용) */
  hasPending: boolean;
}

/** summaries/insurance: 보험사가 가진 돈(받은 보험료 − 내준 보험금) */
export interface InsuranceSummary {
  premiums: number;
  payouts: number;
  updatedAt: string;
}

// ── 4단계: 자리 경매 ────────────────────────────────────

export interface AuctionBid {
  slotNo: number;
  amount: number;
  by: Actor;
  at: string;
}

/** auctions/{id}: 자리 하나의 경매. 사기(주인) 또는 빌리기(다음 계약 세입자·임대료) */
export interface AuctionDoc {
  seatId: string;
  seatNo: number;
  kind: 'buy' | 'lease';
  startPrice: number;
  step: number;
  bids: AuctionBid[];
  status: 'open' | 'closed' | 'cancelled';
  winner: number | null;
  price: number | null;
  ledgerId: string | null;
  /** 낙찰 전 자리 상태(낙찰 취소 때 되돌림) */
  before: { owner: number | null; tenant: number | null; auctionRent: number | null } | null;
  createdBy: Actor;
  createdAt: string;
  closedAt: string | null;
}
