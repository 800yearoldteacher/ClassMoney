import { NavLink, Navigate, Route, Routes, Link } from 'react-router-dom';
import { AuthGate, SignOutButton } from '../../app/AuthGate';
import { useClassData } from '../../app/classData';
import { useSession } from '../../app/session';
import { BankTeacher } from '../../modules/bank/BankTeacher';
import { PayrollPage } from '../../modules/payroll/PayrollPage';
import { PrintsPage } from './PrintsPage';
import { StudentSync } from './StudentAccounts';
import { UsageNotice } from '../../app/UsageKeeper';
import { WalletsPage } from './WalletsPage';
import { TaxSettings } from '../../modules/tax/TaxSettings';
import { TreasuryTeacher } from '../../modules/treasury/TreasuryTeacher';
import { Loading } from '../../ui/components';
import { Icon, UiIcon, type UiIconName } from '../../ui/icons';
import { RentTeacher } from '../../modules/rent/RentTeacher';
import { SeatsTeacher } from '../../modules/seats/SeatsTeacher';
import { SnackTeacher } from '../../modules/snack/SnackTeacher';
import { WorklogTeacher } from '../../modules/worklog/WorklogTeacher';
import { StockTeacher } from '../../modules/stock/StockTeacher';
import { InsuranceTeacher } from '../../modules/insurance/InsuranceTeacher';
import { AuctionTeacher } from '../../modules/auction/AuctionTeacher';
import { CreditTeacher } from '../../modules/credit/CreditTeacher';
import type { ModuleType } from '../../data/types';
import { ClassSettings } from './ClassSettings';
import { DevicesPage } from './DevicesPage';
import { ModuleSettings } from './ModuleSettings';
import { StudentsJobs } from './StudentsJobs';

interface NavItem {
  to: string;
  icon: UiIconName;
  label: string;
  /** 모듈 메뉴면 모듈 설정의 이름·그림을 씁니다(이름은 모두 설정값). */
  module?: ModuleType;
  /** 디지털 모드에서만 보이는 메뉴 */
  digitalOnly?: boolean;
}

const NAV: NavItem[] = [
  { to: 'payroll', icon: 'navPayroll', label: '월급날 정산표', module: 'payroll' },
  { to: 'treasury', icon: 'navTreasury', label: '나라 금고', module: 'treasury' },
  { to: 'bank', icon: 'navBank', label: '은행', module: 'bank' },
  { to: 'snack', icon: 'navSnack', label: '간식소', module: 'snack' },
  { to: 'seats', icon: 'navSeats', label: '자리', module: 'seats' },
  { to: 'rent', icon: 'navRent', label: '임대료', module: 'rent' },
  { to: 'worklog', icon: 'navWorklog', label: '업무 체크', module: 'worklog' },
  { to: 'stock', icon: 'navStock', label: '주식', module: 'stock' },
  { to: 'insurance', icon: 'navInsurance', label: '보험', module: 'insurance' },
  { to: 'auction', icon: 'navAuction', label: '자리 경매', module: 'auction' },
  { to: 'credit', icon: 'navCredit', label: '신용등급', module: 'credit' },
  { to: 'wallets', icon: 'navWallets' as UiIconName, label: '학생 통장', digitalOnly: true },
  { to: 'prints', icon: 'navPrints' as UiIconName, label: '인쇄물' },
  { to: 'students', icon: 'navStudents' as UiIconName, label: '학생·직업' },
  { to: 'tax', icon: 'navTax' as UiIconName, label: '세금·월급 주기' },
  { to: 'modules', icon: 'navModules' as UiIconName, label: '모듈' },
  { to: 'settings', icon: 'navSettings' as UiIconName, label: '학급 설정' },
  { to: 'devices', icon: 'navDevices' as UiIconName, label: '학급 기기·백업' },
];

export function TeacherPage() {
  return (
    <AuthGate mode="teacher">
      <TeacherShell />
    </AuthGate>
  );
}

function TeacherShell() {
  const data = useClassData();
  const { backend } = useSession();
  if (data.loading || !data.cls) return <Loading />;
  return (
    <>
      <header className="topbar">
        <Link to="/" className="title" style={{ textDecoration: 'none', color: 'inherit' }}>
          <Icon value={data.cls.currencyIcon} /> {data.cls.name}
        </Link>
        <span className="badge">교사용</span>
        {backend?.store.kind === 'local' && <span className="badge wait">시험판</span>}
        <span className="spacer" />
        <Link className="btn sm" to="/board">
          학급용 화면 열기
        </Link>
        <SignOutButton />
      </header>
      <StudentSync data={data} />
      <UsageNotice />
      <div className="teacher-layout">
        <nav className="side-nav" aria-label="교사 메뉴">
          {NAV.filter((n) => !n.digitalOnly || data.cls!.mode === 'digital').map((n) => {
            const mod = n.module ? data.modules.find((m) => m.type === n.module) : undefined;
            return (
              <NavLink key={n.to} to={`/teacher/${n.to}`} className={({ isActive }) => (isActive ? 'active' : '')}>
                {mod ? <Icon value={mod.icon} /> : <UiIcon name={n.icon} />}
                {mod?.label ?? n.label}
              </NavLink>
            );
          })}
        </nav>
        <main className="teacher-main">
          <Routes>
            <Route index element={<Navigate to="/teacher/payroll" replace />} />
            <Route path="payroll" element={<PayrollPage data={data} />} />
            <Route path="treasury" element={<TreasuryTeacher data={data} />} />
            <Route path="bank" element={<BankTeacher data={data} />} />
            <Route path="snack" element={<SnackTeacher data={data} />} />
            <Route path="seats" element={<SeatsTeacher data={data} />} />
            <Route path="rent" element={<RentTeacher data={data} />} />
            <Route path="worklog" element={<WorklogTeacher data={data} />} />
            <Route path="stock" element={<StockTeacher data={data} />} />
            <Route path="insurance" element={<InsuranceTeacher data={data} />} />
            <Route path="auction" element={<AuctionTeacher data={data} />} />
            <Route path="credit" element={<CreditTeacher data={data} />} />
            <Route path="wallets" element={<WalletsPage data={data} />} />
            <Route path="prints" element={<PrintsPage data={data} />} />
            <Route path="students" element={<StudentsJobs data={data} />} />
            <Route path="tax" element={<TaxSettings data={data} />} />
            <Route path="modules" element={<ModuleSettings data={data} />} />
            <Route path="settings" element={<ClassSettings data={data} />} />
            <Route path="devices" element={<DevicesPage data={data} />} />
            <Route path="*" element={<Navigate to="/teacher/payroll" replace />} />
          </Routes>
        </main>
      </div>
    </>
  );
}
