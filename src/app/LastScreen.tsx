// 홈 화면에 설치한 앱은 늘 첫 화면으로 열립니다.
// 그래서 이 기기에서 마지막으로 쓴 화면(교사용·학급용·학생용)을 기억했다가, 설치 앱으로 열면 그 화면으로 바로 갑니다.
import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

const KEY = 'classmoney.lastScreen';
const SCREENS = ['teacher', 'board', 'student'];

function isInstalledApp() {
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
}

export function LastScreen() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const first = useRef(true);

  useEffect(() => {
    const top = pathname.split('/')[1] ?? '';
    if (first.current) {
      first.current = false;
      const saved = localStorage.getItem(KEY);
      if (pathname === '/' && saved && SCREENS.includes(saved) && isInstalledApp()) {
        navigate(`/${saved}`, { replace: true });
        return;
      }
    }
    if (SCREENS.includes(top)) localStorage.setItem(KEY, top);
  }, [pathname, navigate]);

  return null;
}
