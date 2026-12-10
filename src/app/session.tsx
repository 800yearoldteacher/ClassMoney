// 로그인 상태와 학급 저장소를 화면 전체에 나눠 줍니다.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { SessionUser } from '../data/auth';
import { createBackend, type Backend } from '../data/backend';
import { ClassRepo } from '../data/repo';
import type { ListOptions, WithId } from '../data/store';
import type { AccountIndex } from '../data/types';

interface SessionValue {
  backend: Backend | null;
  user: SessionUser | null;
  account: AccountIndex | null;
  repo: ClassRepo | null;
  /** 백엔드·로그인·학급 정보를 읽는 중 */
  loading: boolean;
  error: string | null;
  reloadAccount: () => Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [backend, setBackend] = useState<Backend | null>(null);
  const [user, setUser] = useState<SessionUser | null | undefined>(undefined);
  const [account, setAccount] = useState<AccountIndex | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    createBackend()
      .then(setBackend)
      .catch((e) => setError(String(e?.message ?? e)));
  }, []);

  useEffect(() => {
    if (!backend) return;
    return backend.auth.onChange((u) => {
      setError(null);
      setUser(u);
      setAccount(undefined);
    });
  }, [backend]);

  const reloadAccount = useCallback(async () => {
    if (!backend || !user) {
      setAccount(null);
      return;
    }
    try {
      setAccount((await backend.store.get<AccountIndex>(`accounts/${user.uid}`)) ?? null);
    } catch (e) {
      setError(String((e as Error)?.message ?? e));
      setAccount(null);
    }
  }, [backend, user]);

  useEffect(() => {
    if (user === undefined) return;
    void reloadAccount();
  }, [user, reloadAccount]);

  const repo = useMemo(
    () => (backend && account ? new ClassRepo(backend.store, account.classId) : null),
    [backend, account],
  );

  const value: SessionValue = {
    backend,
    user: user ?? null,
    account: account ?? null,
    repo,
    loading: !error && (!backend || user === undefined || (user !== null && account === undefined)),
    error,
    reloadAccount,
  };
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const v = useContext(SessionContext);
  if (!v) throw new Error('SessionProvider가 없습니다.');
  return v;
}

/** 로그인과 학급이 준비된 화면에서만 씁니다. */
export function useRepo(): ClassRepo {
  const { repo } = useSession();
  if (!repo) throw new Error('학급 정보가 없습니다.');
  return repo;
}

/** 문서 하나 실시간 구독. path가 null이면 구독하지 않습니다. */
export function useDoc<T>(path: string | null): { data: WithId<T> | null; loading: boolean } {
  const { backend } = useSession();
  const [state, setState] = useState<{ path: string | null; data: WithId<T> | null }>({ path: null, data: null });
  useEffect(() => {
    if (!backend || !path) return;
    return backend.store.watchDoc<T>(path, (d) => setState({ path, data: d }));
  }, [backend, path]);
  return { data: state.path === path ? state.data : null, loading: !!path && state.path !== path };
}

/** 작은 컬렉션 실시간 구독 */
export function useList<T>(path: string | null, opts: ListOptions = {}): { data: WithId<T>[]; loading: boolean } {
  const { backend } = useSession();
  const key = JSON.stringify(opts);
  const [state, setState] = useState<{ k: string | null; data: WithId<T>[] }>({ k: null, data: [] });
  useEffect(() => {
    if (!backend || !path) return;
    const k = `${path}|${key}`;
    return backend.store.watchList<T>(path, JSON.parse(key) as ListOptions, (d) => setState({ k, data: d }));
  }, [backend, path, key]);
  const k = path ? `${path}|${key}` : null;
  return { data: state.k === k ? state.data : [], loading: !!path && state.k !== k };
}
