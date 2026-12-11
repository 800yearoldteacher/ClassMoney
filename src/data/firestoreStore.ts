// Firestore 어댑터 — 실제 운영용. 서울 리전(asia-northeast3) 데이터베이스와 오프라인 캐시를 씁니다.
import type { FirebaseApp } from 'firebase/app';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  documentId,
  getDoc,
  getDocs,
  getFirestore,
  increment,
  initializeFirestore,
  limit,
  limitToLast,
  onSnapshot,
  orderBy,
  persistentLocalCache,
  persistentMultipleTabManager,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  type DocumentSnapshot,
  type Firestore,
  type QueryConstraint,
} from 'firebase/firestore';
import { DELETE_FIELD, ID_FIELD, timeOrderedId, type DocStore, type ListOptions, type Tx, type WithId } from './store';
import { countUsage } from './usage';

function withId<T>(snap: DocumentSnapshot): WithId<T> | null {
  return snap.exists() ? ({ ...(snap.data() as T), id: snap.id } as WithId<T>) : null;
}

function clean(data: object): Record<string, unknown> {
  const out = { ...(data as Record<string, unknown>) };
  delete out.id;
  return out;
}

function mapUpdate(data: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) out[k] = v === DELETE_FIELD ? deleteField() : v;
  return out;
}

export class FirestoreStore implements DocStore {
  readonly kind = 'firestore' as const;
  readonly db: Firestore;

  constructor(app: FirebaseApp) {
    try {
      this.db = initializeFirestore(app, {
        ignoreUndefinedProperties: true,
        localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
      });
    } catch {
      // 개발 중 화면 새로 고침(HMR)으로 이미 만들어진 경우 그것을 다시 씁니다.
      this.db = getFirestore(app);
    }
  }

  private constraints(opts: ListOptions = {}): QueryConstraint[] {
    const c: QueryConstraint[] = [];
    for (const w of opts.where ?? []) c.push(where(w.field, w.op, w.value));
    if (opts.orderBy) c.push(orderBy(opts.orderBy.field === ID_FIELD ? documentId() : opts.orderBy.field, opts.orderBy.dir ?? 'asc'));
    if (opts.limit !== undefined) c.push(limit(opts.limit));
    if (opts.limitToLast !== undefined) c.push(limitToLast(opts.limitToLast));
    return c;
  }

  // 사용량 세기(대략): 서버에서 받은 문서 수만 읽기로 셉니다(오프라인 캐시에서 온 것은 요금이 없음).
  async get<T>(path: string) {
    const snap = await getDoc(doc(this.db, path));
    countUsage(snap.metadata.fromCache ? 0 : 1, 0);
    return withId<T>(snap);
  }

  set(path: string, data: object, opts?: { merge?: boolean }) {
    countUsage(0, 1);
    return setDoc(doc(this.db, path), clean(data), { merge: !!opts?.merge });
  }

  update(path: string, data: Record<string, unknown>) {
    countUsage(0, 1);
    return updateDoc(doc(this.db, path), mapUpdate(data));
  }

  remove(path: string) {
    countUsage(0, 1);
    return deleteDoc(doc(this.db, path));
  }

  async list<T>(collectionPath: string, opts?: ListOptions) {
    const snap = await getDocs(query(collection(this.db, collectionPath), ...this.constraints(opts)));
    countUsage(snap.metadata.fromCache ? 0 : Math.max(1, snap.size), 0);
    return snap.docs.map((d) => withId<T>(d)!);
  }

  watchDoc<T>(path: string, cb: (doc: WithId<T> | null) => void) {
    return onSnapshot(
      doc(this.db, path),
      (snap) => {
        if (!snap.metadata.fromCache) countUsage(1, 0);
        cb(withId<T>(snap));
      },
      (err) => console.error('watchDoc', path, err),
    );
  }

  watchList<T>(collectionPath: string, opts: ListOptions, cb: (docs: WithId<T>[]) => void) {
    return onSnapshot(
      query(collection(this.db, collectionPath), ...this.constraints(opts)),
      (snap) => {
        if (!snap.metadata.fromCache) countUsage(Math.max(1, snap.docChanges().length), 0);
        cb(snap.docs.map((d) => withId<T>(d)!));
      },
      (err) => console.error('watchList', collectionPath, err),
    );
  }

  transaction<R>(fn: (tx: Tx) => Promise<R>): Promise<R> {
    return runTransaction(this.db, async (t) => {
      const tx: Tx = {
        get: async <T,>(path: string) => {
          countUsage(1, 0);
          return withId<T>(await t.get(doc(this.db, path)));
        },
        set: (path, data) => (countUsage(0, 1), void t.set(doc(this.db, path), clean(data))),
        update: (path, data) => (countUsage(0, 1), void t.update(doc(this.db, path), mapUpdate(data))),
        addNumber: (path, field, delta, extra) => (
          countUsage(0, 1), void t.set(doc(this.db, path), { ...(extra ?? {}), [field]: increment(delta) }, { merge: true })
        ),
      };
      return fn(tx);
    });
  }

  newId() {
    return timeOrderedId();
  }
}
