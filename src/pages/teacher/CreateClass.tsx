// 새 학급 만들기: 시작 설정을 미리 채워 두고, 이름과 잠금번호만 확인합니다.
import { useState } from 'react';
import { useSession } from '../../app/session';
import { ClassRepo } from '../../data/repo';
import { STARTER_TEMPLATE } from '../../data/template';
import { useAction } from '../../ui/components';

export function CreateClass() {
  const { backend, user, reloadAccount } = useSession();
  const { busy, run } = useAction();
  const [name, setName] = useState(STARTER_TEMPLATE.name);
  const [currency, setCurrency] = useState(STARTER_TEMPLATE.currency);
  const [count, setCount] = useState(STARTER_TEMPLATE.studentCount);
  const [pin, setPin] = useState('');
  const valid = name.trim() && currency.trim() && /^\d{4}$/.test(pin) && count >= 1 && count <= 60;

  return (
    <div className="page" style={{ maxWidth: 640 }}>
      <div className="panel">
        <h1>🌰 새 학급 만들기</h1>
        <p className="muted">
          처음 쓰는 학급의 시작 설정(직업 10개, 주급 200, 세금 25%, 연체료 월 5%, 매주 월요일 월급·세금)을 미리 채워 둡니다. 만든 뒤 교사 화면에서 모두 바꿀 수
          있습니다.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid || !backend || !user) return;
            void run(async () => {
              await ClassRepo.createClass(backend.store, user.uid, { ...STARTER_TEMPLATE, name: name.trim(), currency: currency.trim(), studentCount: count }, pin);
              await reloadAccount();
            });
          }}
        >
          <label className="field">
            <span>나라 이름</span>
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="field">
            <span>화폐 단위</span>
            <input value={currency} onChange={(e) => setCurrency(e.target.value)} />
          </label>
          <label className="field">
            <span>학생 수</span>
            <input className="w-num" type="number" min={1} max={60} value={count} onChange={(e) => setCount(Number(e.target.value))} />
          </label>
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
