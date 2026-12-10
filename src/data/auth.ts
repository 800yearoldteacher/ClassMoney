// 로그인 서비스. 시험판은 로그인 없이 '선생님'으로 동작하고, 운영판은 Firebase Authentication을 씁니다.
import type { FirebaseApp, FirebaseOptions } from 'firebase/app';

export interface SessionUser {
  uid: string;
  email: string | null;
  displayName: string | null;
}

export interface DeviceCredentials {
  uid: string;
  loginId: string;
  password: string;
}

export interface AuthService {
  readonly kind: 'local' | 'firebase';
  onChange(cb: (u: SessionUser | null) => void): () => void;
  signInTeacher(): Promise<void>;
  signInDevice(loginId: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  /** 학급 기기용 계정 만들기(교사만). 교사 로그인은 그대로 유지됩니다. */
  createDeviceAccount(): Promise<DeviceCredentials>;
}

export const LOCAL_TEACHER: SessionUser = { uid: 'local-teacher', email: null, displayName: '선생님(시험판)' };

export class LocalAuth implements AuthService {
  readonly kind = 'local' as const;
  onChange(cb: (u: SessionUser | null) => void) {
    queueMicrotask(() => cb(LOCAL_TEACHER));
    return () => {};
  }
  async signInTeacher() {}
  async signInDevice() {}
  async signOut() {}
  async createDeviceAccount(): Promise<DeviceCredentials> {
    throw new Error('시험판에서는 학급 기기 계정이 필요 없습니다.');
  }
}

const DEVICE_DOMAIN = 'devices.classmoney.app';

function randomString(len: number, chars: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return [...bytes].map((b) => chars[b % chars.length]).join('');
}

export class FirebaseAuthService implements AuthService {
  readonly kind = 'firebase' as const;
  private app: FirebaseApp;
  private config: FirebaseOptions;
  private mod: typeof import('firebase/auth');

  constructor(app: FirebaseApp, config: FirebaseOptions, mod: typeof import('firebase/auth')) {
    this.app = app;
    this.config = config;
    this.mod = mod;
  }

  private get auth() {
    return this.mod.getAuth(this.app);
  }

  onChange(cb: (u: SessionUser | null) => void) {
    return this.mod.onAuthStateChanged(this.auth, (u) =>
      cb(u ? { uid: u.uid, email: u.email, displayName: u.displayName } : null),
    );
  }

  async signInTeacher() {
    const provider = new this.mod.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    await this.mod.signInWithPopup(this.auth, provider);
  }

  async signInDevice(loginId: string, password: string) {
    const id = loginId.trim().toLowerCase();
    const email = id.includes('@') ? id : `${id}@${DEVICE_DOMAIN}`;
    await this.mod.signInWithEmailAndPassword(this.auth, email, password.trim());
  }

  async signOut() {
    await this.mod.signOut(this.auth);
  }

  async createDeviceAccount(): Promise<DeviceCredentials> {
    const { initializeApp, deleteApp } = await import('firebase/app');
    // 두 번째 앱 인스턴스로 계정을 만들어야 지금 로그인한 교사 계정이 바뀌지 않습니다.
    const secondary = initializeApp(this.config, `device-${Date.now()}`);
    try {
      const auth2 = this.mod.getAuth(secondary);
      const loginId = `b-${randomString(6, 'abcdefghjkmnpqrstuvwxyz23456789')}`;
      const password = randomString(10, 'abcdefghjkmnpqrstuvwxyz23456789');
      const cred = await this.mod.createUserWithEmailAndPassword(auth2, `${loginId}@${DEVICE_DOMAIN}`, password);
      await this.mod.signOut(auth2);
      return { uid: cred.user.uid, loginId, password };
    } finally {
      await deleteApp(secondary);
    }
  }
}
