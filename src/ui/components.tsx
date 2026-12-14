// 공통 화면 부품: 모달, 잠금번호 키패드, 되돌리기 알림, 금액 표시
import { createContext, useCallback, useContext, useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { feedback } from './feedback';

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ marginBottom: '0.8em' }}>
          <h2 style={{ margin: 0 }}>{title}</h2>
          <span className="spacer" />
          <button className="btn ghost sm" onClick={onClose} aria-label="닫기">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * 숫자 입력 칸. 일반 <input type="number">와 같게 쓰되,
 * 입력하는 동안에는 칸을 완전히 비울 수 있습니다(값이 0이 되어도 '0'이 다시 나타나지 않음).
 * 칸을 벗어나면 실제 저장된 값으로 다시 보여 줍니다.
 */
export function NumInput({
  value,
  onChange,
  onBlur,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value'> & { value: number | string | null | undefined }) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (value == null ? '' : String(value));
  return (
    <input
      {...rest}
      type="number"
      value={shown}
      onChange={(e) => {
        setDraft(e.target.value);
        onChange?.(e);
      }}
      onBlur={(e) => {
        setDraft(null);
        onBlur?.(e);
      }}
    />
  );
}

/** 4자리 잠금번호 입력 */
export function LockPad({
  onSubmit,
  title = '잠금번호 4자리',
  wrongText = '번호가 맞지 않습니다',
}: {
  onSubmit: (pin: string) => Promise<boolean>;
  title?: string;
  wrongText?: string;
}) {
  const [pin, setPin] = useState('');
  const [wrong, setWrong] = useState(false);
  const busy = useRef(false);
  const press = async (d: string) => {
    if (busy.current) return;
    const next = (pin + d).slice(0, 4);
    setPin(next);
    setWrong(false);
    if (next.length === 4) {
      busy.current = true;
      const ok = await onSubmit(next);
      busy.current = false;
      if (!ok) {
        feedback('error');
        setWrong(true);
        setPin('');
      }
    }
  };
  return (
    <div>
      <p style={{ textAlign: 'center', fontWeight: 700, margin: 0 }}>{title}</p>
      <div className="pin-dots" aria-label={`${pin.length}자리 입력함`}>
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={i < pin.length ? 'on' : ''} />
        ))}
      </div>
      {wrong && (
        <p style={{ textAlign: 'center', color: 'var(--arrears)', fontWeight: 700 }} role="alert">
          {wrongText}
        </p>
      )}
      <div className="keypad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button key={d} onClick={() => press(d)}>
            {d}
          </button>
        ))}
        <button onClick={() => setPin('')} aria-label="지우기" style={{ fontSize: '1rem' }}>
          지우기
        </button>
        <button onClick={() => press('0')}>0</button>
        <button onClick={() => setPin(pin.slice(0, -1))} aria-label="한 칸 지우기">
          ⌫
        </button>
      </div>
    </div>
  );
}

// ── 되돌리기 알림 ──────────────────────────────────────

interface ToastState {
  id: number;
  message: string;
  undo?: () => Promise<void> | void;
  error?: boolean;
}

interface ToastApi {
  /** 방금 한 일을 알리고, 되돌리기 버튼을 보여 줍니다. */
  done: (message: string, undo?: () => Promise<void> | void) => void;
  fail: (e: unknown) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const show = useCallback((t: Omit<ToastState, 'id'>, ms: number) => {
    window.clearTimeout(timer.current);
    const id = Date.now();
    setToast({ ...t, id });
    timer.current = window.setTimeout(() => setToast((cur) => (cur?.id === id ? null : cur)), ms);
  }, []);
  const api: ToastApi = {
    done: (message, undo) => show({ message, undo }, undo ? 8000 : 3000),
    fail: (e) => {
      feedback('error');
      const msg = e instanceof Error ? e.message : String(e);
      show({ message: msg || '문제가 생겼습니다.', error: true }, 6000);
    },
  };
  return (
    <ToastContext.Provider value={api}>
      {children}
      {toast && (
        <div className={`toast ${toast.error ? 'error' : ''}`} role="status" aria-live="polite">
          <span>{toast.message}</span>
          {toast.undo && (
            <button
              className="btn sm"
              onClick={async () => {
                const u = toast.undo!;
                setToast(null);
                try {
                  await u();
                  feedback('undo');
                } catch (e) {
                  api.fail(e);
                }
              }}
            >
              ↩ 되돌리기
            </button>
          )}
          {!toast.undo && (
            <button className="btn sm ghost" style={{ color: '#fff' }} onClick={() => setToast(null)} aria-label="닫기">
              ✕
            </button>
          )}
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const v = useContext(ToastContext);
  if (!v) throw new Error('ToastProvider가 없습니다.');
  return v;
}

/** 버튼을 누르는 동안 두 번 눌리지 않게 막고, 오류는 알림으로 보여 줍니다. */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async (fn: () => Promise<void>) => {
      if (busy) return;
      setBusy(true);
      try {
        await fn();
      } catch (e) {
        toast.fail(e);
      } finally {
        setBusy(false);
      }
    },
    [busy, toast],
  );
  return { busy, run };
}

export function Money({ value, unit }: { value: number; unit: string }) {
  return (
    <span className="num">
      {value.toLocaleString('ko-KR')}
      <span style={{ fontSize: '0.8em', marginLeft: '0.15em' }}>{unit}</span>
    </span>
  );
}

export function Loading({ text = '불러오는 중…' }: { text?: string }) {
  return (
    <div className="page muted" style={{ textAlign: 'center', paddingTop: '4em' }}>
      {text}
    </div>
  );
}
