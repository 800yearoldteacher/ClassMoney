// 학급용 화면(교실 PC·학급 태블릿·전자칠판)
import { createContext, useContext, useEffect, useState } from 'react';
import { Link, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { AuthGate, SignOutButton } from '../../app/AuthGate';
import { useClassData, type ClassData } from '../../app/classData';
import { useRepo, useSession } from '../../app/session';
import { formatKoreanDate, todaySeoul } from '../../domain/dates';
import { MODULES_NOT_READY, VIEW_ONLY_MODULES } from '../../data/template';
import type { Actor, ModuleDoc } from '../../data/types';
import type { WithId } from '../../data/store';
import { BankBoard } from '../../modules/bank/BankBoard';
import { RentBoard } from '../../modules/rent/RentBoard';
import { SeatsBoard } from '../../modules/seats/SeatsBoard';
import { SnackBoard } from '../../modules/snack/SnackBoard';
import { WorklogBoard } from '../../modules/worklog/WorklogBoard';
import { TaxBoard } from '../../modules/tax/TaxBoard';
import { TreasuryBoard } from '../../modules/treasury/TreasuryBoard';
import { StockBoard } from '../../modules/stock/StockBoard';
import { InsuranceBoard } from '../../modules/insurance/InsuranceBoard';
import { AuctionBoard } from '../../modules/auction/AuctionBoard';
import { CreditBoard } from '../../modules/credit/CreditBoard';
import { Loading, LockPad, Modal } from '../../ui/components';
import { feedback } from '../../ui/feedback';
import { Icon, UiIcon } from '../../ui/icons';
import { getBoardZoom, isSoundOn, nextZoom, setBoardZoom, setSoundOn } from '../../ui/devicePrefs';

export function BoardPage() {
  return (
    <AuthGate mode="board">
      <BoardShell />
    </AuthGate>
  );
}

function BoardShell() {
  const data = useClassData();
  const zoom = useBoardZoom();
  if (data.loading || !data.cls) return <Loading />;
  return (
    <BoardZoomContext.Provider value={zoom}>
      <Routes>
        <Route index element={<BoardHome data={data} />} />
        <Route path="m/:moduleId" element={<ModuleScreen data={data} />} />
        <Route path="*" element={<BoardHome data={data} />} />
      </Routes>
    </BoardZoomContext.Provider>
  );
}

// ── 이 기기 화면 설정: 크기·소리·전체 화면 ───────────────

type ZoomCtl = { zoom: number; setZoom: (v: number) => void };
const BoardZoomContext = createContext<ZoomCtl>({
  zoom: 100,
  setZoom: () => {},
});

/** 학급용 화면에서만 화면 전체를 키웁니다(교사용 화면에는 영향 없음). */
function useBoardZoom(): ZoomCtl {
  const [zoom, setZoomState] = useState(getBoardZoom);
  useEffect(() => {
    const root = document.getElementById('root');
    if (!root) return;
    root.style.zoom = zoom === 100 ? '' : String(zoom / 100);
    return () => {
      root.style.zoom = '';
    };
  }, [zoom]);
  return {
    zoom,
    setZoom: (v) => {
      setBoardZoom(v);
      setZoomState(v);
    },
  };
}

/** 위 막대의 작은 버튼들: 화면 크기, 소리, 전체 화면 */
function DeviceTools() {
  const { zoom, setZoom } = useContext(BoardZoomContext);
  const [sound, setSound] = useState(isSoundOn);
  const [full, setFull] = useState(!!document.fullscreenElement);
  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  return (
    <>
      <button className="btn sm" title="화면 크기 바꾸기(전자칠판은 크게)" onClick={() => setZoom(nextZoom(zoom))}>
        🔍 {zoom}%
      </button>
      <button
        className="btn sm"
        title={sound ? '소리 끄기' : '소리 켜기'}
        aria-label={sound ? '소리 끄기' : '소리 켜기'}
        onClick={() => {
          setSoundOn(!sound);
          setSound(!sound);
          if (!sound) setTimeout(() => feedback('ok'), 0);
        }}
      >
        {sound ? '🔊' : '🔇'}
      </button>
      {document.fullscreenEnabled && (
        <button
          className="btn sm"
          title={full ? '전체 화면 끝내기' : '전체 화면'}
          onClick={() => (full ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})}
        >
          {full ? '↙ 작게' : '⛶ 전체 화면'}
        </button>
      )}
    </>
  );
}

function visibleModules(data: ClassData) {
  return data.modules.filter((m) => (m.placement === 'board' || m.placement === 'both') && !MODULES_NOT_READY.includes(m.type) && m.type !== 'payroll');
}

function BoardHome({ data }: { data: ClassData }) {
  const repo = useRepo();
  const navigate = useNavigate();
  const { backend, account } = useSession();
  const [lock, setLock] = useState(false);
  const cls = data.cls!;
  const mods = visibleModules(data);
  return (
    <>
      <header className="topbar">
        <span className="title">
          <Icon value={cls.currencyIcon} /> {cls.name}
        </span>
        <span className="muted">{formatKoreanDate(todaySeoul())}</span>
        {backend?.store.kind === 'local' && <span className="badge wait">시험판</span>}
        <span className="spacer" />
        <DeviceTools />
        {account?.role === 'teacher' && (
          <button className="btn sm" onClick={() => setLock(true)}>
            ⚙ 선생님
          </button>
        )}
        {account?.role === 'board' && <SignOutButton />}
      </header>
      <div className="page">
        <div className="tile-grid">
          {mods.map((m) => (
            <Link key={m.id} className="tile" to={`/board/m/${m.id}`}>
              <span className="icon">
                <Icon value={m.icon} />
              </span>
              {m.label}
            </Link>
          ))}
        </div>
        {mods.length === 0 && <div className="panel muted">학급용에 보일 모듈이 없습니다. 교사용 → 모듈에서 켜 주세요.</div>}
      </div>
      {lock && (
        <Modal title="선생님 확인" onClose={() => setLock(false)}>
          <LockPad
            onSubmit={async (pin) => {
              const ok = await repo.checkLock(pin);
              if (ok) {
                feedback('ok');
                navigate('/teacher');
              }
              return ok;
            }}
          />
        </Modal>
      )}
    </>
  );
}

function ModuleScreen({ data }: { data: ClassData }) {
  const { moduleId } = useParams();
  const mod = data.modules.find((m) => m.id === moduleId);
  const [actor, setActor] = useState<Actor | null>(null);
  // 다른 판으로 옮기면 담당 학생을 다시 고릅니다.
  useEffect(() => setActor(null), [moduleId]);
  if (!mod || !visibleModules(data).some((m) => m.id === mod.id)) {
    return (
      <div className="page">
        <Link to="/board" className="btn">
          ← 처음으로
        </Link>
      </div>
    );
  }
  // 나라 금고·자리·신용등급 판은 보기 전용이라 담당 학생을 고르지 않습니다.
  const needsOperator = !VIEW_ONLY_MODULES.includes(mod.type);
  const operatorName =
    actor === 'teacher' ? '선생님' : actor?.startsWith('slot:') ? `${actor.slice(5)}번 ${data.slotMap.get(Number(actor.slice(5)))?.nickname ?? ''}` : '';
  return (
    <>
      <header className="topbar">
        <Link to="/board" className="btn">
          ← 처음으로
        </Link>
        <span className="title">
          <Icon value={mod.icon} /> {mod.label}
        </span>
        <span className="spacer" />
        <DeviceTools />
        {needsOperator && actor && (
          <button className="btn sm" onClick={() => setActor(null)}>
            담당: <b>{operatorName}</b> · 바꾸기
          </button>
        )}
      </header>
      <div className="page">
        {needsOperator && !actor ? (
          <OperatorPicker mod={mod} data={data} onPick={setActor} />
        ) : (
          <ModuleBody mod={mod} data={data} actor={actor!} />
        )}
      </div>
    </>
  );
}

/** 모듈 판 본문(학급용과 담당 직업 학생의 학생용 화면이 함께 씁니다) */
export function ModuleBody({ mod, data, actor }: { mod: WithId<ModuleDoc>; data: ClassData; actor: Actor }) {
  switch (mod.type) {
    case 'tax':
      return <TaxBoard data={data} actor={actor} />;
    case 'bank':
      return <BankBoard data={data} actor={actor} />;
    case 'treasury':
      return <TreasuryBoard data={data} />;
    case 'snack':
      return <SnackBoard data={data} actor={actor} />;
    case 'worklog':
      return <WorklogBoard data={data} actor={actor} />;
    case 'rent':
      return <RentBoard data={data} actor={actor} />;
    case 'seats':
      return <SeatsBoard data={data} />;
    case 'stock':
      return <StockBoard data={data} actor={actor} />;
    case 'insurance':
      return <InsuranceBoard data={data} actor={actor} />;
    case 'auction':
      return <AuctionBoard data={data} actor={actor} />;
    case 'credit':
      return <CreditBoard data={data} />;
    default:
      return null;
  }
}

/** 판에 들어갈 때 한 번만 "누가 하나요?" — 담당 직업 학생 또는 선생님(잠금번호) */
function OperatorPicker({ mod, data, onPick }: { mod: WithId<ModuleDoc>; data: ClassData; onPick: (a: Actor) => void }) {
  const repo = useRepo();
  const [lock, setLock] = useState(false);
  const holders = data.slots.filter((s) => s.jobId && mod.jobIds.includes(s.jobId));
  return (
    <div style={{ maxWidth: 900, margin: '0 auto', textAlign: 'center' }}>
      <h1>누가 하나요?</h1>
      <p className="muted">
        {mod.jobIds.length
          ? mod.jobIds
              .map((id) => data.jobMap.get(id)?.name)
              .filter(Boolean)
              .join(', ')
          : '담당 직업이 정해지지 않았습니다'}{' '}
        담당 친구를 눌러 주세요.
      </p>
      <div className="card-grid" style={{ marginTop: '1em' }}>
        {holders.map((s) => (
          <button
            key={s.no}
            className="s-card"
            onClick={() => {
              feedback('ok');
              onPick(`slot:${s.no}`);
            }}
          >
            <span className="no">{s.no}번</span>
            <span className="nick">{s.nickname || '　'}</span>
            <span className="state">
              <Icon value={data.jobMap.get(s.jobId!)?.icon ?? ''} />
            </span>
          </button>
        ))}
        <button className="s-card" onClick={() => setLock(true)}>
          <UiIcon name="teacher" size="2.4rem" />
          <span className="nick">선생님</span>
        </button>
      </div>
      {holders.length === 0 && (
        <p className="notice" style={{ marginTop: '1em' }}>
          아직 이 직업을 맡은 친구가 없습니다. 교사용 → 학생·직업에서 정해 주세요.
        </p>
      )}
      {lock && (
        <Modal title="선생님 확인" onClose={() => setLock(false)}>
          <LockPad
            onSubmit={async (pin) => {
              const ok = await repo.checkLock(pin);
              if (ok) {
                feedback('ok');
                setLock(false);
                onPick('teacher');
              }
              return ok;
            }}
          />
        </Modal>
      )}
    </div>
  );
}
