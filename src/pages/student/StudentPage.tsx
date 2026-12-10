import { Link } from 'react-router-dom';

export function StudentPage() {
  return (
    <div className="page" style={{ maxWidth: 640, textAlign: 'center', paddingTop: '4em' }}>
      <div style={{ fontSize: '3.5rem' }}>🧒</div>
      <h1>학생용 화면</h1>
      <p className="muted">개인 디지털 통장은 3단계(3월 전)에 만듭니다.</p>
      <Link className="btn" to="/">
        처음으로
      </Link>
    </div>
  );
}
