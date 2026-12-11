// 로그인·학급 확인 관문. 통과하면 화면을 보여 주고, 앱이 열려 있는 동안 회차를 챙깁니다.
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { todaySeoul } from '../domain/dates';
import { Loading, useAction } from '../ui/components';
import { CreateClass } from '../pages/teacher/CreateClass';
import { useSession } from './session';
import { StudentRepo } from '../data/studentRepo';
import { UsageKeeper } from './UsageKeeper';

export function AuthGate({ mode, children }: { mode: 'teacher' | 'board'; children: ReactNode }) {
  const { backend, user, account, loading, error } = useSession();
  if (error) {
    const permission = /permission/i.test(error);
    return (
      <Centered>
        <h2>문제가 생겼습니다</h2>
        {permission ? (
          <div className="notice" style={{ textAlign: 'left' }}>
            데이터베이스가 읽기를 막았습니다. 대부분 <b>Firebase 보안 규칙이 아직 게시되지 않은 경우</b>입니다. Firebase 콘솔 → Firestore Database → <b>규칙</b> 탭에
            <code> firestore.rules </code>내용을 붙여 넣고 <b>게시</b>한 뒤, 1분쯤 지나 '다시 시도'를 눌러 주세요.
          </div>
        ) : null}
        <p className="small muted">{error}</p>
        <div className="row" style={{ justifyContent: 'center' }}>
          <button className="btn primary" onClick={() => location.reload()}>
            다시 시도
          </button>
          <SignOutButton />
        </div>
      </Centered>
    );
  }
  if (loading || !backend) return <Loading />;
  if (!user) return mode === 'teacher' ? <TeacherSignIn /> : <BoardSignIn />;
  if (!account) {
    if (mode === 'teacher') return <CreateClass />;
    return (
      <Centered>
        <h2>아직 학급이 없습니다</h2>
        <p className="muted">교사용 화면에서 먼저 학급을 만들어 주세요.</p>
        <div className="row" style={{ justifyContent: 'center' }}>
          <Link className="btn primary" to="/teacher">
            교사용으로 가기
          </Link>
          <SignOutButton />
        </div>
      </Centered>
    );
  }
  if (mode === 'teacher' && account.role !== 'teacher') {
    return (
      <Centered>
        <h2>학급 기기로 로그인되어 있습니다</h2>
        <p className="muted">교사용 화면은 선생님 Google 계정으로 로그인해야 합니다.</p>
        <div className="row" style={{ justifyContent: 'center' }}>
          <Link className="btn primary" to="/board">
            학급용으로 가기
          </Link>
          <SignOutButton />
        </div>
      </Centered>
    );
  }
  return (
    <>
      <RoundKeeper />
      <UsageKeeper />
      {children}
    </>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return (
    <div className="page" style={{ maxWidth: 520, paddingTop: '3em' }}>
      <div className="panel" style={{ textAlign: 'center' }}>
        {children}
      </div>
    </div>
  );
}

export function SignOutButton() {
  const { backend } = useSession();
  if (!backend || backend.auth.kind === 'local') return null;
  return (
    <button className="btn" onClick={() => backend.auth.signOut()}>
      로그아웃
    </button>
  );
}

function TeacherSignIn() {
  const { backend } = useSession();
  const { busy, run } = useAction();
  return (
    <Centered>
      <div style={{ fontSize: '3rem' }}>🧑‍🏫</div>
      <h2>교사 로그인</h2>
      <p className="muted">선생님 Google 계정으로 로그인합니다.</p>
      <button className="btn primary big" disabled={busy} onClick={() => run(() => backend!.auth.signInTeacher())}>
        Google 계정으로 로그인
      </button>
      <p style={{ marginTop: '1.4em' }}>
        <Link to="/">처음으로</Link>
      </p>
    </Centered>
  );
}

function BoardSignIn() {
  const { backend } = useSession();
  const { busy, run } = useAction();
  const [id, setId] = useState('');
  const [pw, setPw] = useState('');
  return (
    <Centered>
      <div style={{ fontSize: '3rem' }}>🏫</div>
      <h2>학급 기기 로그인</h2>
      <p className="muted small">교사용 화면 → '학급 기기'에서 만든 기기 아이디와 비밀번호를 한 번만 넣어 두면 됩니다.</p>
      <form
        style={{ textAlign: 'left' }}
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => backend!.auth.signInDevice(id, pw));
        }}
      >
        <label className="field">
          <span>기기 아이디</span>
          <input value={id} onChange={(e) => setId(e.target.value)} autoCapitalize="none" autoComplete="username" placeholder="b-xxxxxx" />
        </label>
        <label className="field">
          <span>비밀번호</span>
          <input value={pw} onChange={(e) => setPw(e.target.value)} type="password" autoComplete="current-password" />
        </label>
        <button className="btn primary big" style={{ width: '100%' }} disabled={busy || !id || !pw}>
          로그인
        </button>
      </form>
      <p className="muted small" style={{ marginTop: '1.2em' }}>
        선생님 기기라면 Google 계정으로도 들어갈 수 있습니다.
      </p>
      <button className="btn" disabled={busy} onClick={() => run(() => backend!.auth.signInTeacher())}>
        Google 계정으로 로그인
      </button>
    </Centered>
  );
}

/** 앱이 열릴 때와 다시 볼 때(탭 전환·날짜 바뀜) 오늘까지의 회차를 한 번씩 만듭니다. */
export function RoundKeeper() {
  const { repo } = useSession();
  useEffect(() => {
    if (!repo) return;
    let lastDay = '';
    const check = () => {
      const today = todaySeoul();
      if (today === lastDay || document.visibilityState === 'hidden') return;
      lastDay = today;
      (async () => {
        const cls = await repo.getClass();
        if (cls) repo.setMode(cls.mode);
        await repo.ensureRounds(today);
        // 디지털 모드: 납입일이 된 적금 자동이체(회차마다 한 번)
        if (repo.digital) await new StudentRepo(repo).runAutopay(today);
      })().catch((e) => {
        lastDay = '';
        console.error('회차 만들기 실패', e);
      });
    };
    check();
    const timer = window.setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [repo]);
  return null;
}
