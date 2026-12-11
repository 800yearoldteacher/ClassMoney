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
  /** 학생 계정 만들기(가입). 만든 뒤 그 학생으로 로그인된 상태가 됩니다. uid를 돌려줍니다. */
  registerStudent(loginName: string, password: string): Promise<string>;
  signInStudent(loginName: string, password: string): Promise<void>;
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
  async registerStudent(): Promise<string> {
    throw new Error('시험판에서는 학생 가입 대신 [학생 화면 미리보기]를 씁니다.');
  }
  async signInStudent() {
    throw new Error('시험판에서는 학생 로그인 대신 [학생 화면 미리보기]를 씁니다.');
  }
}

const STUDENT_DOMAIN = 'students.classmoney.app';

/** Firebase 로그인 오류를 쉬운 말로 */
export function friendlyAuthError(e: unknown): string {
  const code = String((e as { code?: string })?.code ?? '');
  if (/invalid-credential|wrong-password|user-not-found|invalid-login/.test(code)) return '번호나 PIN이 맞지 않습니다. 다시 확인해 주세요.';
  if (/email-already-in-use/.test(code)) return '이 번호는 이미 가입되어 있습니다. [로그인]으로 들어가거나, PIN을 잊었으면 선생님께 PIN 초기화를 부탁해 주세요.';
  if (/too-many-requests/.test(code)) return '너무 여러 번 틀렸습니다. 잠시 뒤에 다시 해 주세요.';
  if (/network/.test(code)) return '인터넷 연결을 확인해 주세요.';
  return String((e as Error)?.message ?? e);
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

  async registerStudent(loginName: string, password: string): Promise<string> {
    try {
      const cred = await this.mod.createUserWithEmailAndPassword(this.auth, `${loginName}@${STUDENT_DOMAIN}`, password);
      return cred.user.uid;
    } catch (e) {
      throw new Error(friendlyAuthError(e));
    }
  }

  async signInStudent(loginName: string, password: string) {
    try {
      await this.mod.signInWithEmailAndPassword(this.auth, `${loginName}@${STUDENT_DOMAIN}`, password);
    } catch (e) {
      throw new Error(friendlyAuthError(e));
    }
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
