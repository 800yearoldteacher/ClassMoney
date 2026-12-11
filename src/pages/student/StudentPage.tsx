// 학생용 화면(#/student): 학생 가입·로그인, 내 통장, 내 예금·적금, 임대료 보내기, 담당 직업 판
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { slotLabel, useClassData, type ClassData } from '../../app/classData';
import { useDoc, useList, useRepo, useSession } from '../../app/session';
import { ClassRepo } from '../../data/repo';
import { classCodePath, StudentRepo, studentLoginName, studentPassword } from '../../data/studentRepo';
import type { BankAccount, ClassCodeDoc, JoinRequest, RentTransfer, SeatMapDoc, Wallet } from '../../data/types';
import { formatKoreanDate, todaySeoul } from '../../domain/dates';
import { installmentState } from '../../domain/savings';
import { seatRent } from '../../domain/seats';
import { DEFAULT_SEAT_MAP } from '../../data/moduleRepos';
import { ModuleBody } from '../board/BoardPage';
import { StudentExtras } from './StudentExtras';
import { Loading, LockPad, Modal, useAction, useToast } from '../../ui/components';
import { feedback } from '../../ui/feedback';
import { Icon } from '../../ui/icons';
import { LedgerList } from './LedgerList';

const CODE_KEY = 'classmoney.classCode';
const PENDING_KEY = 'classmoney.pendingJoin';
const PREVIEW_KEY = 'classmoney.studentPreview';

interface PendingJoin {
  classId: string;
  code: string;
  slotNo: number;
  uid: string;
}

export function StudentPage() {
  const { backend, user, account, loading, error } = useSession();
  if (error) return <Centered title="문제가 생겼습니다">{error}</Centered>;
  if (loading || !backend) return <Loading />;
  // 시험판이나 선생님 계정: 학생 화면 미리보기
  if (backend.auth.kind === 'local' || account?.role === 'teacher') {
    if (!account) return <Centered title="아직 학급이 없습니다">교사용 화면에서 먼저 학급을 만들어 주세요.</Centered>;
    return <PreviewGate />;
  }
  if (!user) return <StudentSignIn />;
  if (!account) return <JoinWaiting />;
  if (account.role !== 'student' || !account.slotNo) {
    return (
      <Centered title="학급 기기로 로그인되어 있습니다">
        <p className="muted">학생용 화면은 학생 번호와 PIN으로 들어옵니다.</p>
        <Link className="btn" to="/board">
          학급용으로 가기
        </Link>
      </Centered>
    );
  }
  return <StudentShell slotNo={account.slotNo} preview={false} />;
}

function Centered({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="page" style={{ maxWidth: 520, paddingTop: '2.5em' }}>
      <div className="panel" style={{ textAlign: 'center' }}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

// ── 미리보기(시험판·선생님) ───────────────────────────────

function PreviewGate() {
  const data = useClassData();
  const [no, setNo] = useState<number | null>(() => Number(sessionStorage.getItem(PREVIEW_KEY)) || null);
  if (data.loading || !data.cls) return <Loading />;
  if (no && data.slotMap.has(no)) {
    return (
      <>
        <div className="notice small" style={{ margin: 0, borderRadius: 0, textAlign: 'center' }}>
          👀 선생님 미리보기: {slotLabel(data.slotMap.get(no), no)} 화면입니다.{' '}
          <button
            className="btn sm"
            onClick={() => {
              sessionStorage.removeItem(PREVIEW_KEY);
              setNo(null);
            }}
          >
            다른 학생 보기
          </button>
        </div>
        <StudentShell slotNo={no} preview />
      </>
    );
  }
  return (
    <div className="page" style={{ maxWidth: 900 }}>
      <h1>👀 학생 화면 미리보기</h1>
      <p className="muted">
        어느 학생 화면을 볼까요? 학생은 자기 기기에서 학급 코드 <b>{data.cls.classCode}</b>로 가입해 들어옵니다.
      </p>
      <div className="card-grid">
        {data.slots.map((s) => (
          <button
            key={s.no}
            className="s-card"
            onClick={() => {
              sessionStorage.setItem(PREVIEW_KEY, String(s.no));
              setNo(s.no);
            }}
          >
            <span className="no">{s.no}번</span>
            <span className="nick">{s.nickname || '　'}</span>
          </button>
        ))}
      </div>
      <p>
        <Link to="/">← 처음으로</Link>
      </p>
    </div>
  );
}

// ── 로그인·가입 ──────────────────────────────────────────

function StudentSignIn() {
  const { backend } = useSession();
  const [code, setCode] = useState(() => localStorage.getItem(CODE_KEY) ?? '');
  const [info, setInfo] = useState<ClassCodeDoc | null>(null);
  const [checking, setChecking] = useState(false);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState<'login' | 'join'>('login');

  const lookup = async (c: string) => {
    const clean = c.trim().toUpperCase();
    if (clean.length < 4) return;
    setChecking(true);
    setErr('');
    try {
      const doc = await backend!.store.get<ClassCodeDoc>(classCodePath(clean));
      if (!doc) {
        setErr('그런 학급 코드가 없습니다. 칠판에 적힌 코드를 다시 확인해 주세요.');
        setInfo(null);
      } else {
        localStorage.setItem(CODE_KEY, clean);
        setCode(clean);
        setInfo(doc);
      }
    } catch (e) {
      setErr(String((e as Error).message ?? e));
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    if (code) void lookup(code);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!info) {
    return (
      <Centered title="🧒 학생 로그인">
        <p className="muted">선생님이 알려 준 학급 코드를 넣어 주세요.</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void lookup(code);
          }}
        >
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))}
            placeholder="학급 코드"
            autoCapitalize="characters"
            aria-label="학급 코드"
            style={{ fontSize: '1.8rem', textAlign: 'center', letterSpacing: '0.2em', width: '100%', maxWidth: 280 }}
          />
          {err && (
            <p role="alert" style={{ color: 'var(--arrears)', fontWeight: 700 }}>
              {err}
            </p>
          )}
          <div style={{ marginTop: '0.8em' }}>
            <button className="btn primary big" disabled={checking || code.length < 4}>
              다음
            </button>
          </div>
        </form>
        <p style={{ marginTop: '1.4em' }}>
          <Link to="/">처음으로</Link>
        </p>
      </Centered>
    );
  }

  return (
    <div className="page" style={{ maxWidth: 640, paddingTop: '1.5em' }}>
      <div className="row" style={{ marginBottom: '0.8em' }}>
        <h1 style={{ margin: 0 }}>🧒 {info.name}</h1>
        <span className="spacer" />
        <button
          className="btn sm"
          onClick={() => {
            localStorage.removeItem(CODE_KEY);
            setInfo(null);
            setCode('');
          }}
        >
          다른 학급
        </button>
      </div>
      <div className="row" style={{ marginBottom: '1em' }}>
        <button className={`btn ${tab === 'login' ? 'primary' : ''}`} onClick={() => setTab('login')}>
          로그인
        </button>
        <button className={`btn ${tab === 'join' ? 'primary' : ''}`} onClick={() => setTab('join')}>
          처음이에요(가입)
        </button>
      </div>
      {tab === 'login' ? <LoginForm code={code} info={info} /> : <JoinForm code={code} info={info} />}
    </div>
  );
}

function NumberPicker({ count, value, onPick, enabled }: { count: number; value: number | null; onPick: (n: number) => void; enabled: (n: number) => boolean }) {
  return (
    <div className="num-grid">
      {Array.from({ length: count }, (_, i) => i + 1).map((n) => (
        <button key={n} className={`btn ${value === n ? 'primary' : ''}`} disabled={!enabled(n)} onClick={() => onPick(n)}>
          {n}
        </button>
      ))}
    </div>
  );
}

function LoginForm({ code, info }: { code: string; info: ClassCodeDoc }) {
  const { backend } = useSession();
  const [no, setNo] = useState<number | null>(null);
  const [msg, setMsg] = useState('번호나 PIN이 맞지 않습니다');
  return (
    <div className="panel">
      {no === null ? (
        <>
          <h2>내 번호를 눌러요</h2>
          <NumberPicker count={info.studentCount} value={no} onPick={setNo} enabled={(n) => info.states?.[String(n)] === 'active'} />
          <p className="small muted">회색 번호는 아직 가입하지 않은 번호입니다. 처음이면 [처음이에요]를 눌러요.</p>
        </>
      ) : (
        <>
          <button className="btn sm" onClick={() => setNo(null)}>
            ← {no}번 다시 고르기
          </button>
          <LockPad
            title={`${no}번 PIN 4자리`}
            wrongText={msg}
            onSubmit={async (pin) => {
              try {
                await backend!.auth.signInStudent(studentLoginName(code, no, info.gens?.[String(no)] ?? 0), studentPassword(code, pin));
                feedback('ok');
                return true;
              } catch (e) {
                setMsg(String((e as Error).message ?? e));
                return false;
              }
            }}
          />
          <p className="small muted" style={{ textAlign: 'center' }}>
            PIN을 잊었으면 선생님께 'PIN 초기화'를 부탁해요.
          </p>
        </>
      )}
    </div>
  );
}

function JoinForm({ code, info }: { code: string; info: ClassCodeDoc }) {
  const { backend } = useSession();
  const [no, setNo] = useState<number | null>(null);
  const [nick, setNick] = useState('');
  const [first, setFirst] = useState<string | null>(null);
  const [step, setStep] = useState<'num' | 'nick' | 'pin1' | 'pin2'>('num');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (pin: string) => {
    setBusy(true);
    setErr('');
    try {
      const gen = info.gens?.[String(no)] ?? 0;
      const uid = await backend!.auth.registerStudent(studentLoginName(code, no!, gen), studentPassword(code, pin));
      const repo = new ClassRepo(backend!.store, info.classId);
      const req: JoinRequest = { slotNo: no!, nickname: nick.trim().slice(0, 12), gen, at: new Date().toISOString() };
      await StudentRepo.requestJoin(repo, uid, req);
      localStorage.setItem(PENDING_KEY, JSON.stringify({ classId: info.classId, code, slotNo: no, uid } as PendingJoin));
      feedback('ok');
    } catch (e) {
      setErr(String((e as Error).message ?? e));
      setStep('num');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel">
      {err && (
        <p role="alert" className="notice error">
          {err}
        </p>
      )}
      {step === 'num' && (
        <>
          <h2>① 내 번호를 눌러요</h2>
          <NumberPicker
            count={info.studentCount}
            value={no}
            onPick={(n) => {
              setNo(n);
              setStep('nick');
            }}
            enabled={(n) => info.states?.[String(n)] !== 'active'}
          />
          <p className="small muted">회색 번호는 이미 가입한 번호입니다.</p>
        </>
      )}
      {step === 'nick' && (
        <>
          <h2>② {no}번 별명을 정해요</h2>
          <p className="small muted" style={{ marginTop: 0 }}>
            진짜 이름은 쓰지 않아요. 친구들이 알아볼 수 있는 별명이면 됩니다.
          </p>
          <input value={nick} maxLength={12} onChange={(e) => setNick(e.target.value)} placeholder="별명(12자까지)" style={{ fontSize: '1.3rem', width: '100%' }} />
          <div className="row" style={{ marginTop: '0.8em' }}>
            <button className="btn" onClick={() => setStep('num')}>
              ← 번호 다시
            </button>
            <span className="spacer" />
            <button className="btn primary" disabled={!nick.trim()} onClick={() => setStep('pin1')}>
              다음
            </button>
          </div>
        </>
      )}
      {step === 'pin1' && (
        <>
          <h2>③ 나만 아는 PIN 4자리</h2>
          <LockPad
            title="PIN 4자리를 정해요"
            onSubmit={async (pin) => {
              setFirst(pin);
              setStep('pin2');
              return true;
            }}
          />
        </>
      )}
      {step === 'pin2' && (
        <>
          <h2>④ 한 번 더</h2>
          {busy ? (
            <p className="muted">가입하는 중…</p>
          ) : (
            <LockPad
              title="같은 PIN을 한 번 더"
              wrongText="처음 PIN과 다릅니다. 다시 넣어 주세요."
              onSubmit={async (pin) => {
                if (pin !== first) return false;
                await submit(pin);
                return true;
              }}
            />
          )}
        </>
      )}
    </div>
  );
}

/** 가입은 했지만 아직 선생님이 승인하지 않은 학생 */
function JoinWaiting() {
  const { backend, user, reloadAccount } = useSession();
  const pending = useMemo<PendingJoin | null>(() => {
    try {
      const p = JSON.parse(localStorage.getItem(PENDING_KEY) ?? 'null') as PendingJoin | null;
      return p && p.uid === user?.uid ? p : null;
    } catch {
      return null;
    }
  }, [user?.uid]);
  const join = useDoc<JoinRequest>(pending ? `classes/${pending.classId}/joins/${pending.uid}` : null);
  // 승인되면 accounts 문서가 생깁니다. 잠깐씩 확인합니다.
  useEffect(() => {
    const t = window.setInterval(() => void reloadAccount(), 5000);
    return () => window.clearInterval(t);
  }, [reloadAccount]);
  const signOut = () => {
    localStorage.removeItem(PENDING_KEY);
    void backend!.auth.signOut();
  };
  if (pending && (join.loading || join.data)) {
    return (
      <Centered title="⏳ 선생님 승인을 기다려요">
        <p>
          <b>{pending.slotNo}번</b>으로 가입했어요. 선생님이 승인하면 자동으로 들어가집니다.
        </p>
        <button className="btn" onClick={signOut}>
          처음부터 다시 하기
        </button>
      </Centered>
    );
  }
  return (
    <Centered title="연결되지 않았어요">
      <p className="muted">가입이 거절되었거나 선생님이 연결을 풀었습니다. 다시 가입하거나 선생님께 물어보세요.</p>
      <button className="btn primary" onClick={signOut}>
        처음으로
      </button>
    </Centered>
  );
}

// ── 학생 화면 ────────────────────────────────────────────

function StudentShell({ slotNo, preview }: { slotNo: number; preview: boolean }) {
  const data = useClassData();
  if (data.loading || !data.cls) return <Loading />;
  return (
    <Routes>
      <Route index element={<StudentHome data={data} slotNo={slotNo} preview={preview} />} />
      <Route path="m/:moduleId" element={<StudentModule data={data} slotNo={slotNo} />} />
      <Route path="*" element={<StudentHome data={data} slotNo={slotNo} preview={preview} />} />
    </Routes>
  );
}

/** 학생용 화면에 보일 담당 직업 모듈 */
function myModules(data: ClassData, slotNo: number) {
  const jobId = data.slotMap.get(slotNo)?.jobId;
  if (!jobId) return [];
  return data.modules.filter((m) => (m.placement === 'student' || m.placement === 'both') && m.jobIds.includes(jobId) && m.type !== 'payroll' && m.type !== 'credit');
}

function StudentHome({ data, slotNo, preview }: { data: ClassData; slotNo: number; preview: boolean }) {
  const repo = useRepo();
  const { backend } = useSession();
  const cls = data.cls!;
  const slot = data.slotMap.get(slotNo);
  const job = slot?.jobId ? data.jobMap.get(slot.jobId) : null;
  const digital = cls.mode === 'digital';
  const wallet = useDoc<Wallet>(digital ? repo.walletPath(slotNo) : null);
  const [refresh, setRefresh] = useState(0);
  const mods = myModules(data, slotNo);

  // 디지털 모드: 화면을 열 때 내 적금 자동이체를 챙깁니다(회차마다 한 번).
  useEffect(() => {
    if (!digital) return;
    new StudentRepo(repo)
      .runAutopay(todaySeoul(), slotNo)
      .then((r) => r.paid && setRefresh((x) => x + 1))
      .catch((e) => console.error('자동이체 실패', e));
  }, [repo, digital, slotNo]);

  return (
    <>
      <header className="topbar">
        <span className="title">
          <Icon value={cls.currencyIcon} /> {cls.name}
        </span>
        <span className="spacer" />
        <span style={{ fontWeight: 800 }}>
          {slotNo}번 {slot?.nickname}
        </span>
        {!preview && backend?.auth.kind === 'firebase' && (
          <button className="btn sm" onClick={() => backend.auth.signOut()}>
            로그아웃
          </button>
        )}
      </header>
      <div className="page" style={{ maxWidth: 760 }}>
        {job && (
          <p className="muted" style={{ marginTop: 0 }}>
            내 직업: <Icon value={job.icon} /> <b>{job.name}</b> · 월급 {job.salary}
            {cls.currency}
          </p>
        )}

        {mods.length > 0 && (
          <div className="panel">
            <h2>🧑‍💼 내가 맡은 일</h2>
            <div className="tile-grid">
              {mods.map((m) => (
                <Link key={m.id} className="tile" to={`/student/m/${m.id}`}>
                  <span className="icon">
                    <Icon value={m.icon} />
                  </span>
                  {m.label}
                </Link>
              ))}
            </div>
          </div>
        )}

        {digital ? (
          <>
            <div className="wallet-card">
              <div className="label">내 통장</div>
              <div className="balance">
                {wallet.data?.balance ?? 0}
                <span style={{ fontSize: '1.2rem' }}> {cls.currency}</span>
              </div>
            </div>
            <RentSend data={data} slotNo={slotNo} onDone={() => setRefresh((x) => x + 1)} />
            <MySavings data={data} slotNo={slotNo} onDone={() => setRefresh((x) => x + 1)} />
            <div className="panel">
              <h2>🧾 거래 내역</h2>
              <LedgerList slotNo={slotNo} unit={cls.currency} refreshKey={`${refresh}-${wallet.data?.updatedAt ?? ''}`} />
            </div>
          </>
        ) : (
          <div className="panel">
            <p style={{ margin: 0 }}>
              우리 반은 <b>실물 {cls.currency}</b>를 씁니다. 통장은 선생님이 디지털 모드로 바꾸면 열립니다.
            </p>
          </div>
        )}
        <StudentExtras data={data} slotNo={slotNo} />
      </div>
    </>
  );
}

/** 담당 직업 학생이 자기 기기에서 여는 판(담당 학생은 바로 '나') */
function StudentModule({ data, slotNo }: { data: ClassData; slotNo: number }) {
  const { moduleId } = useParams();
  const navigate = useNavigate();
  const mod = myModules(data, slotNo).find((m) => m.id === moduleId);
  if (!mod) {
    return (
      <div className="page">
        <button className="btn" onClick={() => navigate('/student')}>
          ← 내 화면으로
        </button>
      </div>
    );
  }
  return (
    <>
      <header className="topbar">
        <Link to="/student" className="btn">
          ← 내 화면
        </Link>
        <span className="title">
          <Icon value={mod.icon} /> {mod.label}
        </span>
      </header>
      <div className="page">
        <ModuleBody mod={mod} data={data} actor={`slot:${slotNo}`} />
      </div>
    </>
  );
}

// ── 임대료 보내기(허용된 목적의 송금) ─────────────────────

function RentSend({ data, slotNo, onDone }: { data: ClassData; slotNo: number; onDone: () => void }) {
  const repo = useRepo();
  const toast = useToast();
  const { busy, run } = useAction();
  const sr = useMemo(() => new StudentRepo(repo), [repo]);
  const cls = data.cls!;
  const mapDoc = useDoc<SeatMapDoc>(repo.path('seatMap', 'main'));
  const map: SeatMapDoc = { ...DEFAULT_SEAT_MAP, ...(mapDoc.data ?? {}) };
  const mine = Object.entries(map.seats).filter(([, s]) => s.tenant === slotNo && s.owner !== null);
  const [roundId, setRoundId] = useState<string | null>(null);
  const [sent, setSent] = useState<Record<string, RentTransfer | null>>({});
  const [confirmSeat, setConfirmSeat] = useState<string | null>(null);
  const seatKeys = mine.map(([id]) => id).join(',');

  useEffect(() => {
    if (!seatKeys) return;
    let alive = true;
    (async () => {
      const rid = await sr.currentRentRound();
      if (!alive) return;
      setRoundId(rid);
      if (!rid) return;
      const out: Record<string, RentTransfer | null> = {};
      for (const id of seatKeys.split(',')) out[id] = await repo.store.get<RentTransfer>(sr.transferPath(rid, id));
      if (alive) setSent(out);
    })().catch((e) => console.error(e));
    return () => {
      alive = false;
    };
  }, [sr, repo, seatKeys]);

  if (!mine.length) return null;
  return (
    <div className="panel">
      <h2>🏠 임대료 보내기</h2>
      {!roundId && <p className="muted small">아직 임대료 내는 날이 정해지지 않았어요.</p>}
      {mine.map(([id, s]) => {
        const rent = seatRent(s, map, cls.minUnit, cls.rounding);
        const done = sent[id];
        return (
          <div key={id} className="row" style={{ padding: '0.4em 0', borderBottom: '1px solid var(--line)' }}>
            <span>
              <b>{s.no}번 자리</b> → 집주인 {slotLabel(data.slotMap.get(s.owner!), s.owner!)}
            </span>
            <span className="spacer" />
            {done ? (
              <span className="badge paid">이번 회차 보냄 ✓</span>
            ) : (
              <button className="btn green" disabled={busy || !roundId} onClick={() => setConfirmSeat(id)}>
                {rent}
                {cls.currency} 보내기
              </button>
            )}
          </div>
        );
      })}
      {confirmSeat && (
        <Modal title="임대료를 보낼까요?" onClose={() => setConfirmSeat(null)}>
          <p>
            {map.seats[confirmSeat].no}번 자리 임대료 <b>{seatRent(map.seats[confirmSeat], map, cls.minUnit, cls.rounding)}</b>
            {cls.currency}를 집주인 {slotLabel(data.slotMap.get(map.seats[confirmSeat].owner!), map.seats[confirmSeat].owner!)}에게 보냅니다.
          </p>
          <div className="row end">
            <button className="btn" onClick={() => setConfirmSeat(null)}>
              아니요
            </button>
            <button
              className="btn primary"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const t = await sr.sendRent(confirmSeat, slotNo, `slot:${slotNo}`);
                  setSent((x) => ({ ...x, [confirmSeat]: t }));
                  setConfirmSeat(null);
                  feedback('ok');
                  toast.done(`임대료 ${t.amount}${cls.currency}를 보냈습니다.`);
                  onDone();
                })
              }
            >
              보내기
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ── 내 예금·적금 ─────────────────────────────────────────

function MySavings({ data, slotNo, onDone }: { data: ClassData; slotNo: number; onDone: () => void }) {
  const repo = useRepo();
  const toast = useToast();
  const { busy, run } = useAction();
  const sr = useMemo(() => new StudentRepo(repo), [repo]);
  const cls = data.cls!;
  const accounts = useList<BankAccount>(repo.path('bankAccounts'), { where: [{ field: 'slotNo', op: '==', value: slotNo }] });
  const open = accounts.data.filter((a) => a.status === 'open');
  const today = todaySeoul();
  const [pay, setPay] = useState<{ acc: (typeof open)[number]; n: number } | null>(null);
  const [amount, setAmount] = useState(0);
  if (!open.length) {
    return (
      <div className="panel">
        <h2>🏦 내 예금·적금</h2>
        <p className="muted small" style={{ margin: 0 }}>
          아직 가입한 상품이 없어요. 가입은 은행원 친구나 선생님이 도와줘요.
        </p>
      </div>
    );
  }
  return (
    <div className="panel">
      <h2>🏦 내 예금·적금</h2>
      {open.map((a) => {
        const pv = ClassRepo.payoutPreview(a, cls, a.maturityDate);
        const dates = a.installments.map((i) => i.dueDate);
        const now = a.installments.find((i) => installmentState(dates, i.n, a.maturityDate, i.paid, today) === 'open');
        return (
          <div key={a.id} style={{ padding: '0.6em 0', borderBottom: '1px solid var(--line)' }}>
            <div className="row">
              <b>
                <Icon value={a.product.icon} /> {a.product.name}
              </b>
              <span className="small muted">만기 {formatKoreanDate(a.maturityDate)}</span>
              <span className="spacer" />
              <span>
                지금까지 <b>{pv.principal}</b>
                {cls.currency} · 만기에 받을 돈 약 <b>{pv.total}</b>
                {cls.currency}
              </span>
            </div>
            {a.product.kind === 'savings' && (
              <div className="row" style={{ marginTop: '0.4em' }}>
                <span className="small">
                  {a.installments.map((i) => (
                    <span key={i.n} title={`${i.n}회차 ${i.dueDate}`} style={{ marginRight: 2 }}>
                      {i.paid ? '🟢' : i.dueDate < today && !(now && now.n === i.n) ? '⚪' : '◻️'}
                    </span>
                  ))}
                </span>
                <span className="spacer" />
                {now && (
                  <button
                    className="btn sm green"
                    disabled={busy}
                    onClick={() => {
                      setAmount(a.autopayAmount || a.installments.find((i) => i.paid)?.amount || cls.minUnit);
                      setPay({ acc: a, n: now.n });
                    }}
                  >
                    {now.n}회차 넣기
                  </button>
                )}
                <label className="row small" style={{ gap: '0.3em' }}>
                  <input
                    type="checkbox"
                    checked={!!a.autopay}
                    onChange={(e) =>
                      run(async () => {
                        const amt = a.autopayAmount || a.installments.find((i) => i.paid)?.amount || 0;
                        await sr.setAutopay(a.id, e.target.checked, amt);
                        toast.done(e.target.checked ? `자동이체를 켰어요(${amt}${cls.currency}).` : '자동이체를 껐어요.');
                      })
                    }
                  />
                  자동이체
                </label>
              </div>
            )}
          </div>
        );
      })}
      <p className="small muted" style={{ marginBottom: 0 }}>
        🟢 넣음 · ◻️ 넣을 차례·앞으로 · ⚪ 못 넣음(미납). 자동이체를 켜면 넣는 날에 통장에서 알아서 넣어요(잔액이 모자라면 못 넣어요).
      </p>
      {pay && (
        <Modal title={`${pay.acc.product.name} ${pay.n}회차`} onClose={() => setPay(null)}>
          <label className="field">
            <span>넣을 금액({cls.currency})</span>
            <input className="w-num" type="number" min={cls.minUnit} step={cls.minUnit} value={amount || ''} onChange={(e) => setAmount(Math.floor(Number(e.target.value)))} />
          </label>
          <div className="row end">
            <button
              className="btn primary"
              disabled={busy || amount <= 0}
              onClick={() =>
                run(async () => {
                  await repo.recordInstallment(pay.acc.id, pay.n, amount, `slot:${slotNo}`);
                  feedback('ok');
                  toast.done(`${amount}${cls.currency}를 넣었어요.`);
                  setPay(null);
                  onDone();
                })
              }
            >
              통장에서 넣기
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

