import { NavLink, Navigate, Route, Routes, Link } from 'react-router-dom';
import { AuthGate, SignOutButton } from '../../app/AuthGate';
import { useClassData } from '../../app/classData';
import { useSession } from '../../app/session';
import { BankTeacher } from '../../modules/bank/BankTeacher';
import { PayrollPage } from '../../modules/payroll/PayrollPage';
import { TaxSettings } from '../../modules/tax/TaxSettings';
import { TreasuryTeacher } from '../../modules/treasury/TreasuryTeacher';
import { Loading } from '../../ui/components';
import { Icon, UiIcon, type UiIconName } from '../../ui/icons';
import { ClassSettings } from './ClassSettings';
import { DevicesPage } from './DevicesPage';
import { ModuleSettings } from './ModuleSettings';
import { StudentsJobs } from './StudentsJobs';

const NAV = [
  { to: 'payroll', icon: 'navPayroll' as UiIconName, label: '월급날 정산표' },
  { to: 'treasury', icon: 'navTreasury' as UiIconName, label: '나라 금고' },
  { to: 'bank', icon: 'navBank' as UiIconName, label: '은행' },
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
      <div className="teacher-layout">
        <nav className="side-nav" aria-label="교사 메뉴">
          {NAV.map((n) => (
            <NavLink key={n.to} to={`/teacher/${n.to}`} className={({ isActive }) => (isActive ? 'active' : '')}>
              <UiIcon name={n.icon} />
              {n.label}
            </NavLink>
          ))}
        </nav>
        <main className="teacher-main">
          <Routes>
            <Route index element={<Navigate to="/teacher/payroll" replace />} />
            <Route path="payroll" element={<PayrollPage data={data} />} />
            <Route path="treasury" element={<TreasuryTeacher data={data} />} />
            <Route path="bank" element={<BankTeacher data={data} />} />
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
