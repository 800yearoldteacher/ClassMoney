// 새 학급 만들기: 어느 선생님이든 가입한 뒤 자기 학급을 만듭니다.
// 이름·화폐는 직접 정하고, 시작 설정(전체/간단)과 화폐 방식(실물/디지털)을 고릅니다. 모두 나중에 바꿀 수 있습니다.
import { useState } from 'react';
import { useSession } from '../../app/session';
import { ClassRepo } from '../../data/repo';
import { STARTER_TEMPLATE, type ClassTemplate } from '../../data/template';
import { useAction } from '../../ui/components';

type Preset = 'full' | 'simple';
type Mode = 'physical' | 'digital';

function Choice<T extends string>({ value, options, onChange }: { value: T; options: { v: T; title: string; desc: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="row" style={{ alignItems: 'stretch' }}>
      {options.map((o) => (
        <button
          type="button"
          key={o.v}
          className={`choice-card${value === o.v ? ' on' : ''}`}
          onClick={() => onChange(o.v)}
          aria-pressed={value === o.v}
        >
          <b>{value === o.v ? '✔ ' : ''}{o.title}</b>
          <span>{o.desc}</span>
        </button>
      ))}
    </div>
  );
}

export function CreateClass() {
  const { backend, user, reloadAccount } = useSession();
  const { busy, run } = useAction();
  const [name, setName] = useState('');
  const [currency, setCurrency] = useState('');
  const [icon, setIcon] = useState('🪙');
  const [count, setCount] = useState(STARTER_TEMPLATE.studentCount);
  const [preset, setPreset] = useState<Preset>('full');
  const [mode, setMode] = useState<Mode>('physical');
  const [pin, setPin] = useState('');
  const valid = name.trim() && currency.trim() && /^\d{4}$/.test(pin) && count >= 1 && count <= 60;

  return (
    <div className="page" style={{ maxWidth: 680 }}>
      <div className="panel">
        <h1>🏫 새 학급 만들기</h1>
        <p className="muted">우리 반만의 나라와 화폐를 정합니다. 여기서 고른 것은 만든 뒤 교사 화면에서 모두 바꿀 수 있습니다.</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid || !backend || !user) return;
            const tpl: ClassTemplate = {
              ...STARTER_TEMPLATE,
              name: name.trim(),
              currency: currency.trim(),
              currencyIcon: icon.trim() || '🪙',
              studentCount: count,
              jobs: preset === 'full' ? STARTER_TEMPLATE.jobs : [],
              mode,
            };
            void run(async () => {
              await ClassRepo.createClass(backend.store, user.uid, tpl, pin);
              await reloadAccount();
            });
          }}
        >
          <label className="field">
            <span>나라 이름</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 햇살나라" />
          </label>
          <div className="row">
            <label className="field" style={{ flex: 1 }}>
              <span>화폐 단위</span>
              <input value={currency} onChange={(e) => setCurrency(e.target.value)} placeholder="예: 햇살, 미소, 별" />
            </label>
            <label className="field">
              <span>화폐 그림</span>
              <input className="w-num" value={icon} maxLength={4} onChange={(e) => setIcon(e.target.value)} />
            </label>
          </div>
          <label className="field">
            <span>학생 수</span>
            <input className="w-num" type="number" min={1} max={60} value={count} onChange={(e) => setCount(Number(e.target.value))} />
          </label>
          <div className="field">
            <span>시작 설정</span>
            <Choice
              value={preset}
              onChange={setPreset}
              options={[
                { v: 'full', title: '추천 설정으로 시작', desc: '직업 10개, 주급 200, 세금 25%, 연체료 월 5%, 매주 월요일 월급·세금을 미리 채워 둡니다.' },
                { v: 'simple', title: '간단하게 시작', desc: '직업 없이 세금·월급 규칙만 둡니다. 직업은 나중에 직접 만듭니다.' },
              ]}
            />
          </div>
          <div className="field">
            <span>화폐 방식</span>
            <Choice
              value={mode}
              onChange={setMode}
              options={[
                { v: 'physical', title: '실물 화폐', desc: '종이돈을 나눠 주고, 앱은 장부와 계산을 돕습니다(저학년 추천).' },
                { v: 'digital', title: '디지털 통장', desc: '돈이 앱 속 통장에만 있습니다. 잔액이 모자라면 거래가 막힙니다.' },
              ]}
            />
          </div>
          <label className="field">
            <span>
              교사 잠금번호(숫자 4자리) <span className="hint">학급 기기에서 선생님 기능을 열 때 씁니다.</span>
            </span>
            <input
              className="w-num"
              inputMode="numeric"
              maxLength={4}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="0000"
            />
          </label>
          <button className="btn primary big" disabled={!valid || busy}>
            학급 만들기
          </button>
        </form>
      </div>
    </div>
  );
}
