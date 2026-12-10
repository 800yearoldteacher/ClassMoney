import { Link } from 'react-router-dom';
import { useSession } from '../app/session';
import { isForcedLocal, isOnlineAvailable, setForcedLocal } from '../data/backend';
import { UiIcon } from '../ui/icons';

export function HomePage() {
  const { backend } = useSession();
  const online = backend?.store.kind === 'firestore';
  return (
    <div className="page" style={{ maxWidth: 860 }}>
      <div style={{ textAlign: 'center', margin: '2.5em 0 1.8em' }}>
        <UiIcon name="logo" size="4rem" />
        <h1 style={{ fontSize: '2.2rem', marginTop: '0.3em' }}>ClassMoney</h1>
        <p className="muted">학급 화폐 경제교육</p>
      </div>
      <div className="tile-grid">
        <Link className="tile" to="/teacher">
          <span className="icon"><UiIcon name="teacher" /></span>
          교사용
          <span className="sub">설정·관리·정산표</span>
        </Link>
        <Link className="tile" to="/board">
          <span className="icon"><UiIcon name="board" /></span>
          학급용
          <span className="sub">국세청·은행·나라 금고</span>
        </Link>
        <Link className="tile" to="/student">
          <span className="icon"><UiIcon name="student" /></span>
          학생용
          <span className="sub">디지털 통장(준비 중)</span>
        </Link>
      </div>
      <div style={{ textAlign: 'center', marginTop: '2em' }} className="small muted">
        {backend && (online ? '온라인으로 연결되어 있습니다. 여러 기기가 같은 데이터를 씁니다.' : '시험판입니다. 데이터는 이 기기의 이 브라우저에만 저장됩니다.')}
        {isOnlineAvailable() && (
          <div style={{ marginTop: '0.6em' }}>
            <button
              className="btn sm"
              onClick={() => {
                setForcedLocal(!isForcedLocal());
                location.reload();
              }}
            >
              {isForcedLocal() ? '온라인으로 돌아가기' : '시험판(이 기기에만 저장)으로 써 보기'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
