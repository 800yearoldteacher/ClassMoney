// 학급 설정: 나라·화폐·권종·최소 단위·반올림·모드·학생 수·잠금번호·쉬는 기간
import { useEffect, useState } from 'react';
import type { ClassData } from '../../app/classData';
import { useRepo } from '../../app/session';
import { formatKoreanDate, isISODate, todaySeoul } from '../../domain/dates';
import { parseDenominations, splitDenominations } from '../../domain/denominations';
import { percentOf, roundToUnit, ROUNDING_LABELS, type RoundingMode } from '../../domain/money';
import type { ClassDoc } from '../../data/types';
import { useAction, useToast } from '../../ui/components';
import { APP_ICON_CHOICES, appIconUrl, applyAppIcon, getAppIcon, type AppIconId } from '../../ui/icons';

export function ClassSettings({ data }: { data: ClassData }) {
  const cls = data.cls!;
  const repo = useRepo();
  const toast = useToast();
  const { busy, run } = useAction();
  const [form, setForm] = useState({
    name: cls.name,
    currency: cls.currency,
    currencyIcon: cls.currencyIcon,
    denominations: cls.denominations.join(', '),
    minUnit: cls.minUnit,
    rounding: cls.rounding,
  });
  useEffect(() => {
    setForm({
      name: cls.name,
      currency: cls.currency,
      currencyIcon: cls.currencyIcon,
      denominations: cls.denominations.join(', '),
      minUnit: cls.minUnit,
      rounding: cls.rounding,
    });
  }, [cls.name, cls.currency, cls.currencyIcon, cls.denominations, cls.minUnit, cls.rounding]);

  const denoms = parseDenominations(form.denominations);
  const denomProblem =
    denoms.length === 0
      ? '권종을 하나 이상 넣어 주세요.'
      : denoms.some((d) => d % form.minUnit !== 0)
        ? '모든 권종은 최소 금액 단위로 나누어떨어져야 합니다.'
        : !denoms.includes(form.minUnit) && !splitDenominations(form.minUnit, denoms).ok
          ? '최소 금액 단위를 권종으로 만들 수 없습니다.'
          : null;
  const valid = form.name.trim() && form.currency.trim() && form.minUnit >= 1 && Number.isInteger(form.minUnit) && !denomProblem;

  return (
    <div>
      <h1>⚙️ 학급 설정</h1>
      <div className="panel">
        <h2>나라와 화폐</h2>
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <label className="field">
            <span>나라 이름</span>
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>
          <label className="field">
            <span>화폐 단위</span>
            <input value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })} style={{ width: '8em' }} />
          </label>
          <label className="field">
            <span>화폐 그림</span>
            <input value={form.currencyIcon} onChange={(e) => setForm({ ...form, currencyIcon: e.target.value })} style={{ width: '4em' }} />
          </label>
        </div>
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <label className="field">
            <span>
              권종 <span className="hint">쉼표로 구분</span>
            </span>
            <input value={form.denominations} onChange={(e) => setForm({ ...form, denominations: e.target.value })} />
          </label>
          <label className="field">
            <span>최소 금액 단위</span>
            <input className="w-num" type="number" min={1} value={form.minUnit} onChange={(e) => setForm({ ...form, minUnit: Number(e.target.value) })} />
          </label>
          <label className="field">
            <span>반올림 방식</span>
            <select value={form.rounding} onChange={(e) => setForm({ ...form, rounding: e.target.value as RoundingMode })}>
              {(Object.keys(ROUNDING_LABELS) as RoundingMode[]).map((m) => (
                <option key={m} value={m}>
                  {ROUNDING_LABELS[m]}
                </option>
              ))}
            </select>
          </label>
        </div>
        {denomProblem && <div className="notice error">{denomProblem}</div>}
        {!denomProblem && form.minUnit >= 1 && <RoundingPreview minUnit={form.minUnit} rounding={form.rounding} unit={form.currency} />}
        <div className="row end" style={{ marginTop: '1em' }}>
          <button
            className="btn primary"
            disabled={!valid || busy}
            onClick={() =>
              run(async () => {
                await repo.updateClass({
                  name: form.name.trim(),
                  currency: form.currency.trim(),
                  currencyIcon: form.currencyIcon.trim() || '🌰',
                  denominations: denoms,
                  minUnit: form.minUnit,
                  rounding: form.rounding,
                });
                toast.done('저장했습니다.');
              })
            }
          >
            저장
          </button>
        </div>
      </div>

      <div className="panel">
        <h2>운영 모드</h2>
        <div className="row">
          <label className="row" style={{ gap: '0.4em' }}>
            <input type="radio" checked={cls.mode === 'physical'} onChange={() => run(() => repo.updateClass({ mode: 'physical' }))} />
            실물 모드 <span className="muted small">(모형화폐 사용, 앱은 결과만 기록)</span>
          </label>
          <label className="row" style={{ gap: '0.4em' }}>
            <input
              type="radio"
              checked={cls.mode === 'digital'}
              onChange={() =>
                confirm(
                  '디지털 모드로 바꿉니다.\n\n• 이제부터 장부에 학생이 들어가는 기록(월급·세금·예적금·간식·임대료)은 학생 통장 잔액에도 반영됩니다.\n• 지금까지의 실물 거래는 통장에 들어가지 않으므로, [학생 통장]에서 시작 금액을 넣어 주세요.\n\n계속할까요?',
                ) && run(() => repo.updateClass({ mode: 'digital' }))
              }
            />
            디지털 모드 <span className="muted small">(학생 개인 통장, 월급 입금·원천징수·자동이체)</span>
          </label>
        </div>
        {cls.mode === 'digital' && (
          <p className="notice info small" style={{ marginBottom: 0 }}>
            학생은 학생용 화면에서 학급 코드 <b>{cls.classCode}</b>로 가입하고, 교사용 → 학생·직업에서 승인합니다. 잔액은 교사용 → 학생 통장에서 봅니다.
          </p>
        )}
      </div>

      <AppIconPanel />
      <StudentCountPanel cls={cls} />
      <LockPanel />
      <PausesPanel cls={cls} />
    </div>
  );
}

function RoundingPreview({ minUnit, rounding, unit }: { minUnit: number; rounding: RoundingMode; unit: string }) {
  const examples = [
    { label: '월급 200의 25%', raw: percentOf(200, 25) },
    { label: '월급 130의 25%', raw: percentOf(130, 25) },
    { label: '50의 5%', raw: percentOf(50, 5) },
    { label: '100의 3%', raw: percentOf(100, 3) },
  ];
  return (
    <div className="notice info small">
      <b>미리보기</b>{' '}
      {examples.map((e) => (
        <span key={e.label} style={{ marginRight: '1.2em', whiteSpace: 'nowrap' }}>
          {e.label} = {e.raw} → <b>{roundToUnit(e.raw, minUnit, rounding)}{unit}</b>
        </span>
      ))}
    </div>
  );
}

function StudentCountPanel({ cls }: { cls: ClassDoc }) {
  const repo = useRepo();
  const toast = useToast();
  const { busy, run } = useAction();
  const [n, setN] = useState(cls.studentCount);
  useEffect(() => setN(cls.studentCount), [cls.studentCount]);
  return (
    <div className="panel">
      <h2>학생 수와 학급 코드</h2>
      <div className="row">
        <label className="field" style={{ margin: 0 }}>
          <span>학생 수(번호 칸)</span>
          <input className="w-num" type="number" min={1} max={60} value={n} onChange={(e) => setN(Number(e.target.value))} />
        </label>
        <button
          className="btn"
          style={{ alignSelf: 'flex-end' }}
          disabled={busy || n === cls.studentCount}
          onClick={() => {
            if (n < cls.studentCount && !confirm(`${n + 1}번부터 ${cls.studentCount}번 칸을 지웁니다. 그 학생들의 별명·직업도 지워집니다.`)) return;
            void run(async () => {
              await repo.setStudentCount(n);
              toast.done(`번호 칸을 1~${n}번으로 맞췄습니다.`);
            });
          }}
        >
          적용
        </button>
        <span className="spacer" />
        <div>
          <div className="small muted">학급 코드(학생용 입장, 3단계)</div>
          <div style={{ fontSize: '1.4rem', fontWeight: 800, letterSpacing: '0.12em' }}>{cls.classCode}</div>
        </div>
      </div>
    </div>
  );
}

function LockPanel() {
  const repo = useRepo();
  const toast = useToast();
  const { busy, run } = useAction();
  const [pin, setPin] = useState('');
  return (
    <div className="panel">
      <h2>교사 잠금번호</h2>
      <p className="muted small">학급 기기에서 '선생님'을 고르거나 교사용 화면으로 넘어갈 때 확인합니다.</p>
      <div className="row">
        <input className="w-num" inputMode="numeric" maxLength={4} placeholder="새 번호" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} />
        <button
          className="btn"
          disabled={busy || pin.length !== 4}
          onClick={() =>
            run(async () => {
              await repo.setLock(pin);
              setPin('');
              toast.done('잠금번호를 바꿨습니다.');
            })
          }
        >
          바꾸기
        </button>
      </div>
    </div>
  );
}

function PausesPanel({ cls }: { cls: ClassDoc }) {
  const repo = useRepo();
  const { busy, run } = useAction();
  const today = todaySeoul();
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [memo, setMemo] = useState('');
  const pauses = [...(cls.pauses ?? [])].sort((a, b) => a.start.localeCompare(b.start));
  const valid = isISODate(start) && isISODate(end) && start <= end;
  return (
    <div className="panel">
      <h2>쉬는 기간</h2>
      <p className="muted small">방학처럼 월급·세금 회차를 만들지 않을 기간입니다. 앱을 다시 열어도 이 기간의 회차와 체납은 생기지 않습니다.</p>
      {pauses.length === 0 && <p className="muted">아직 없습니다.</p>}
      {pauses.map((p, i) => (
        <div key={`${p.start}-${i}`} className="row" style={{ marginBottom: '0.4em' }}>
          <span className="badge wait">
            {formatKoreanDate(p.start)} ~ {formatKoreanDate(p.end)}
          </span>
          <span>{p.memo}</span>
          <button
            className="btn sm danger"
            disabled={busy}
            onClick={() => run(() => repo.updateClass({ pauses: pauses.filter((_, j) => j !== i) }))}
          >
            삭제
          </button>
        </div>
      ))}
      <div className="row" style={{ marginTop: '0.8em' }}>
        <input type="date" value={start} onChange={(e) => setStart(e.target.value)} aria-label="시작일" />
        <span>~</span>
        <input type="date" value={end} onChange={(e) => setEnd(e.target.value)} aria-label="끝날" />
        <input placeholder="메모(예: 겨울방학)" value={memo} onChange={(e) => setMemo(e.target.value)} />
        <button
          className="btn"
          disabled={!valid || busy}
          onClick={() =>
            run(async () => {
              await repo.updateClass({ pauses: [...pauses, { start, end, memo: memo.trim() }] });
              setMemo('');
            })
          }
        >
          추가
        </button>
      </div>
    </div>
  );
}

function AppIconPanel() {
  const [picked, setPicked] = useState<AppIconId>(getAppIcon());
  const [missing, setMissing] = useState<Record<number, boolean>>({});
  return (
    <div className="panel">
      <h2>앱 아이콘</h2>
      <p className="muted small">브라우저 탭과 바탕화면(홈 화면에 추가)에 보이는 그림입니다. 이 기기에 저장됩니다.</p>
      <div className="row">
        {APP_ICON_CHOICES.map((c) => (
          <button
            key={c.id}
            className={`s-card ${picked === c.id ? 'selected' : ''}`}
            style={{ width: 150, minHeight: 170 }}
            onClick={() => {
              setPicked(c.id);
              applyAppIcon(c.id);
            }}
          >
            {missing[c.id] ? (
              <span className="muted small" style={{ height: 96, display: 'grid', placeItems: 'center' }}>
                그림 파일 없음
              </span>
            ) : (
              <img src={appIconUrl(c.id)} alt="" width={96} height={96} style={{ borderRadius: 20 }} onError={() => setMissing((m) => ({ ...m, [c.id]: true }))} />
            )}
            <span className="small" style={{ fontWeight: 700 }}>
              {picked === c.id ? '✔ ' : ''}
              {c.label}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
