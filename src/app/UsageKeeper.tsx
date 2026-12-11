// 사용량: 이 기기가 센 읽기·쓰기 횟수를 30분마다(그리고 화면을 닫을 때) 학급 하루 사용량 문서에 더합니다.
// 학급 하루 사용량이 알림 기준을 넘으면 교사 화면 위에 알림을 보여 줍니다(기능은 멈추지 않음).
import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { todaySeoul } from '../domain/dates';
import { DEFAULT_USAGE_LIMIT, overLimit, returnPending, takePending, type UsageDay, type UsageLimit } from '../data/usage';
import { useDoc, useRepo, useSession } from './session';

const FLUSH_MS = 30 * 60_000;

export function UsageKeeper() {
  const repo = useRepo();
  const { backend } = useSession();
  const online = backend?.store.kind === 'firestore';
  useEffect(() => {
    if (!online) return;
    const flush = (min: number) => {
      const u = takePending(min);
      if (!u) return;
      const date = todaySeoul();
      repo.store
        .transaction(async (tx) => {
          tx.addNumber(repo.path('usage', date), 'reads', u.reads, { date, updatedAt: new Date().toISOString() });
          tx.addNumber(repo.path('usage', date), 'writes', u.writes);
        })
        .catch(() => returnPending(u));
    };
    const timer = window.setInterval(() => flush(20), FLUSH_MS);
    const onHide = () => document.visibilityState === 'hidden' && flush(50);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [repo, online]);
  return null;
}

export function useUsageToday() {
  const repo = useRepo();
  const day = useDoc<UsageDay>(repo.path('usage', todaySeoul())).data;
  const cfg = useDoc<UsageLimit>(repo.path('config', 'usage')).data;
  const limit: UsageLimit = { ...DEFAULT_USAGE_LIMIT, ...(cfg ?? {}) };
  return { day, limit, over: overLimit(day, limit) };
}

/** 교사 화면 위: 오늘 학급 사용량이 알림 기준을 넘었을 때만 보임 */
export function UsageNotice() {
  const { backend } = useSession();
  const { over } = useUsageToday();
  if (backend?.store.kind !== 'firestore' || !over) return null;
  return (
    <div className="notice" style={{ margin: 0, borderRadius: 0 }}>
      ⚠️ 오늘 우리 학급의 데이터베이스 {over === 'writes' ? '쓰기' : '읽기'} 횟수가 알림 기준을 넘었습니다. 기능은 그대로 쓸 수 있습니다.{' '}
      <Link to="/teacher/devices">사용량 보기</Link>
    </div>
  );
}
