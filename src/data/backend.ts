// 어떤 저장소를 쓸지 고릅니다: firebaseConfig가 있으면 Firestore(온라인), 없으면 브라우저 저장소(시험판).
import { FirebaseAuthService, LocalAuth, type AuthService } from './auth';
import { firebaseConfig } from './firebaseConfig';
import { LocalStore } from './localStore';
import type { DocStore } from './store';

export interface Backend {
  store: DocStore;
  auth: AuthService;
  /** 시험판에서만: 백업 내보내기·가져오기 */
  local: LocalStore | null;
}

const FORCE_LOCAL_KEY = 'classmoney.forceLocal';

export function isOnlineAvailable(): boolean {
  return !!firebaseConfig?.apiKey;
}

export function isForcedLocal(): boolean {
  try {
    return localStorage.getItem(FORCE_LOCAL_KEY) === '1';
  } catch {
    return false;
  }
}

export function setForcedLocal(on: boolean) {
  if (on) localStorage.setItem(FORCE_LOCAL_KEY, '1');
  else localStorage.removeItem(FORCE_LOCAL_KEY);
}

let backendPromise: Promise<Backend> | null = null;

/** 앱 전체에서 한 번만 만듭니다(Firebase는 두 번 초기화하면 오류가 납니다). */
export function createBackend(): Promise<Backend> {
  backendPromise ??= buildBackend().catch((e) => {
    backendPromise = null;
    throw e;
  });
  return backendPromise;
}

async function buildBackend(): Promise<Backend> {
  if (firebaseConfig?.apiKey && !isForcedLocal()) {
    const [{ initializeApp }, authMod, { FirestoreStore }] = await Promise.all([
      import('firebase/app'),
      import('firebase/auth'),
      import('./firestoreStore'),
    ]);
    const app = initializeApp(firebaseConfig);
    return {
      store: new FirestoreStore(app),
      auth: new FirebaseAuthService(app, firebaseConfig, authMod),
      local: null,
    };
  }
  const local = new LocalStore();
  return { store: local, auth: new LocalAuth(), local };
}
