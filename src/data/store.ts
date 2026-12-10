// 저장소 인터페이스: 모든 읽기·쓰기는 이 인터페이스를 거칩니다.
// 브라우저 저장소 어댑터(local)와 Firestore 어댑터(firestore)가 같은 모양을 구현하므로 서로 바꿔 끼울 수 있습니다.

export type WhereOp = '==' | '!=' | '<' | '<=' | '>' | '>=' | 'in' | 'array-contains';

export interface Where {
  field: string;
  op: WhereOp;
  value: unknown;
}

export interface ListOptions {
  where?: Where[];
  orderBy?: { field: string; dir?: 'asc' | 'desc' };
  limit?: number;
}

/** 문서 데이터에는 항상 id가 붙어 나옵니다. */
export type WithId<T> = T & { id: string };

export interface Tx {
  get<T>(path: string): Promise<WithId<T> | null>;
  set(path: string, data: object): void;
  /** 점(.)으로 이어진 키는 안쪽 값만 바꿉니다. 예: { 'items.3.status': 'paid' } */
  update(path: string, data: Record<string, unknown>): void;
}

export interface DocStore {
  readonly kind: 'local' | 'firestore';
  get<T>(path: string): Promise<WithId<T> | null>;
  set(path: string, data: object, opts?: { merge?: boolean }): Promise<void>;
  update(path: string, data: Record<string, unknown>): Promise<void>;
  remove(path: string): Promise<void>;
  list<T>(collectionPath: string, opts?: ListOptions): Promise<WithId<T>[]>;
  /** 문서 하나를 실시간으로 받습니다(요약 문서·설정 문서용). */
  watchDoc<T>(path: string, cb: (doc: WithId<T> | null) => void): () => void;
  /** 작은 컬렉션만 실시간으로 받습니다(학생 칸, 직업, 모듈 등). 거래 기록처럼 큰 컬렉션에는 쓰지 않습니다. */
  watchList<T>(collectionPath: string, opts: ListOptions, cb: (docs: WithId<T>[]) => void): () => void;
  /** 읽기를 모두 먼저 하고 쓰기를 나중에 하는 트랜잭션 */
  transaction<R>(fn: (tx: Tx) => Promise<R>): Promise<R>;
  newId(): string;
}

/** 시간 순서로 정렬되는 문서 ID */
export function timeOrderedId(): string {
  const t = Date.now().toString(36).padStart(9, '0');
  const r = Math.random().toString(36).slice(2, 8).padEnd(6, '0');
  return `${t}${r}`;
}

// ── 어댑터가 함께 쓰는 도우미 ──────────────────────────────

export function getField(obj: unknown, field: string): unknown {
  let cur: unknown = obj;
  for (const key of field.split('.')) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[key];
  }
  return cur;
}

export function matchesWhere(data: unknown, w: Where): boolean {
  const v = getField(data, w.field);
  switch (w.op) {
    case '==':
      return v === w.value || (v === undefined && w.value === null);
    case '!=':
      return v !== w.value && v !== undefined;
    case '<':
      return (v as number) < (w.value as number);
    case '<=':
      return (v as number) <= (w.value as number);
    case '>':
      return (v as number) > (w.value as number);
    case '>=':
      return (v as number) >= (w.value as number);
    case 'in':
      return Array.isArray(w.value) && w.value.includes(v);
    case 'array-contains':
      return Array.isArray(v) && v.includes(w.value);
  }
}

export function applyListOptions<T>(docs: T[], opts: ListOptions = {}): T[] {
  let out = docs.filter((d) => (opts.where ?? []).every((w) => matchesWhere(d, w)));
  if (opts.orderBy) {
    const { field, dir = 'asc' } = opts.orderBy;
    out = [...out].sort((a, b) => {
      const av = getField(a, field) as string | number;
      const bv = getField(b, field) as string | number;
      const c = av < bv ? -1 : av > bv ? 1 : 0;
      return dir === 'asc' ? c : -c;
    });
  }
  if (opts.limit !== undefined) out = out.slice(0, opts.limit);
  return out;
}

/** 점(.) 키를 안쪽까지 적용한 새 객체 */
export function applyDottedUpdate(target: Record<string, unknown>, data: Record<string, unknown>): Record<string, unknown> {
  const out = structuredClone(target);
  for (const [key, value] of Object.entries(data)) {
    const parts = key.split('.');
    let cur: Record<string, unknown> = out;
    for (let i = 0; i < parts.length - 1; i++) {
      const next = cur[parts[i]];
      if (next === null || typeof next !== 'object' || Array.isArray(next)) cur[parts[i]] = {};
      cur = cur[parts[i]] as Record<string, unknown>;
    }
    const last = parts[parts.length - 1];
    if (value === DELETE_FIELD) delete cur[last];
    else cur[last] = value === undefined ? null : structuredClone(value);
  }
  return out;
}

/** update()에서 필드를 지울 때 쓰는 표시 */
export const DELETE_FIELD = '__classmoney_delete__';
