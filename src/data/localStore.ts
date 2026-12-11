// 브라우저 저장소(localStorage) 어댑터 — 시험판용. 같은 컴퓨터의 다른 탭과도 바로 맞춰집니다.
import {
  applyDottedUpdate,
  applyListOptions,
  timeOrderedId,
  type DocStore,
  type ListOptions,
  type Tx,
  type WithId,
} from './store';

type Docs = Record<string, Record<string, unknown>>;

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const LOCAL_DB_KEY = 'classmoney.db.v1';

function memoryStorage(): KeyValueStorage {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
}

function idOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

function isDirectChild(collectionPath: string, path: string): boolean {
  const prefix = `${collectionPath}/`;
  return path.startsWith(prefix) && !path.slice(prefix.length).includes('/');
}

export class LocalStore implements DocStore {
  readonly kind = 'local' as const;
  private docs: Docs;
  private listeners = new Set<() => void>();
  private queue: Promise<unknown> = Promise.resolve();
  private storage: KeyValueStorage;
  private key: string;

  constructor(storage?: KeyValueStorage, key = LOCAL_DB_KEY) {
    this.storage = storage ?? (typeof localStorage !== 'undefined' ? localStorage : memoryStorage());
    this.key = key;
    this.docs = this.load();
    if (typeof window !== 'undefined' && !storage) {
      window.addEventListener('storage', (e) => {
        if (e.key === this.key) {
          this.docs = this.load();
          this.emit();
        }
      });
    }
  }

  private load(): Docs {
    try {
      const raw = this.storage.getItem(this.key);
      return raw ? (JSON.parse(raw) as Docs) : {};
    } catch {
      return {};
    }
  }

  private save() {
    this.storage.setItem(this.key, JSON.stringify(this.docs));
    this.emit();
  }

  private emit() {
    for (const l of [...this.listeners]) l();
  }

  private read<T>(path: string): WithId<T> | null {
    const d = this.docs[path];
    return d ? ({ ...structuredClone(d), id: idOf(path) } as WithId<T>) : null;
  }

  private writeSet(path: string, data: object, merge = false) {
    const clean = JSON.parse(JSON.stringify(data)) as Record<string, unknown>;
    delete clean.id;
    this.docs[path] = merge && this.docs[path] ? { ...this.docs[path], ...clean } : clean;
  }

  private writeUpdate(path: string, data: Record<string, unknown>) {
    const cur = this.docs[path];
    if (!cur) throw new Error(`문서가 없습니다: ${path}`);
    this.docs[path] = applyDottedUpdate(cur, data);
  }

  /** 쓰기를 차례대로 실행합니다(트랜잭션끼리 섞이지 않게). */
  private serial<R>(fn: () => Promise<R> | R): Promise<R> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  async get<T>(path: string) {
    return this.read<T>(path);
  }

  set(path: string, data: object, opts?: { merge?: boolean }) {
    return this.serial(() => {
      this.writeSet(path, data, opts?.merge);
      this.save();
    });
  }

  update(path: string, data: Record<string, unknown>) {
    return this.serial(() => {
      this.writeUpdate(path, data);
      this.save();
    });
  }

  remove(path: string) {
    return this.serial(() => {
      delete this.docs[path];
      this.save();
    });
  }

  private listNow<T>(collectionPath: string, opts?: ListOptions): WithId<T>[] {
    const all = Object.keys(this.docs)
      .filter((p) => isDirectChild(collectionPath, p))
      .sort()
      .map((p) => this.read<T>(p)!);
    return applyListOptions(all, opts);
  }

  async list<T>(collectionPath: string, opts?: ListOptions) {
    return this.listNow<T>(collectionPath, opts);
  }

  watchDoc<T>(path: string, cb: (doc: WithId<T> | null) => void) {
    let last = '';
    const check = () => {
      const d = this.read<T>(path);
      const s = JSON.stringify(d);
      if (s !== last) {
        last = s;
        cb(d);
      }
    };
    this.listeners.add(check);
    queueMicrotask(check);
    return () => void this.listeners.delete(check);
  }

  watchList<T>(collectionPath: string, opts: ListOptions, cb: (docs: WithId<T>[]) => void) {
    let last = '';
    const check = () => {
      const d = this.listNow<T>(collectionPath, opts);
      const s = JSON.stringify(d);
      if (s !== last) {
        last = s;
        cb(d);
      }
    };
    this.listeners.add(check);
    queueMicrotask(check);
    return () => void this.listeners.delete(check);
  }

  transaction<R>(fn: (tx: Tx) => Promise<R>): Promise<R> {
    return this.serial(async () => {
      const writes: (() => void)[] = [];
      const tx: Tx = {
        get: async <T,>(path: string) => this.read<T>(path),
        set: (path, data) => void writes.push(() => this.writeSet(path, data)),
        update: (path, data) => void writes.push(() => this.writeUpdate(path, data)),
        addNumber: (path, field, delta, extra) =>
          void writes.push(() => {
            const cur = (this.read<Record<string, unknown>>(path) ?? {}) as Record<string, unknown>;
            const prev = typeof cur[field] === 'number' ? (cur[field] as number) : 0;
            this.writeSet(path, { ...(extra ?? {}), [field]: prev + delta }, true);
          }),
      };
      const result = await fn(tx);
      const backup = structuredClone(this.docs);
      try {
        for (const w of writes) w();
      } catch (e) {
        this.docs = backup;
        throw e;
      }
      this.save();
      return result;
    });
  }

  newId() {
    return timeOrderedId();
  }

  // ── 백업 ──
  exportJSON(): string {
    return JSON.stringify({ format: 'classmoney-backup', version: 1, exportedAt: new Date().toISOString(), docs: this.docs }, null, 1);
  }

  importJSON(text: string) {
    const parsed = JSON.parse(text) as { format?: string; docs?: Docs };
    if (parsed.format !== 'classmoney-backup' || !parsed.docs) throw new Error('ClassMoney 백업 파일이 아닙니다.');
    return this.serial(() => {
      this.docs = parsed.docs!;
      this.save();
    });
  }
}
