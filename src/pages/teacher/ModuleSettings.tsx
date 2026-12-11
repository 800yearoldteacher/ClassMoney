// 모듈 설정: 표시 이름·그림·표시 위치·담당 직업
import { useState } from 'react';
import type { ClassData } from '../../app/classData';
import { useRepo } from '../../app/session';
import type { WithId } from '../../data/store';
import { MODULE_TYPE_LABELS, MODULES_NOT_READY, VIEW_ONLY_MODULES } from '../../data/template';
import type { Job, ModuleDoc, Placement } from '../../data/types';
import { useAction } from '../../ui/components';

const PLACEMENTS: { value: Placement; label: string }[] = [
  { value: 'board', label: '학급용' },
  { value: 'student', label: '담당 학생의 학생용' },
  { value: 'both', label: '둘 다' },
  { value: 'off', label: '끄기' },
];

export function ModuleSettings({ data }: { data: ClassData }) {
  return (
    <div>
      <h1>🧩 모듈</h1>
      <p className="muted">
        학급용 화면에 보일 기능 판입니다. 이름과 그림을 바꿀 수 있고, <b>담당 직업</b> 학생만 그 판에서 기록할 수 있습니다(학급 기기에서는 판에 들어갈 때 담당
        학생 카드를 한 번 고릅니다).
      </p>
      {data.modules.map((m) => (
        <ModuleRow key={m.id} mod={m} jobs={data.jobs} />
      ))}
    </div>
  );
}

function ModuleRow({ mod, jobs }: { mod: WithId<ModuleDoc>; jobs: WithId<Job>[] }) {
  const repo = useRepo();
  const { run } = useAction();
  const [label, setLabel] = useState(mod.label);
  const [icon, setIcon] = useState(mod.icon);
  const notReady = MODULES_NOT_READY.includes(mod.type);
  const teacherOnly = mod.type === 'payroll';
  return (
    <div className="panel">
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <label className="field" style={{ margin: 0 }}>
          <span>그림</span>
          <input value={icon} style={{ width: '4em' }} onChange={(e) => setIcon(e.target.value)} onBlur={() => icon !== mod.icon && run(() => repo.saveModule(mod.id, { icon }))} />
        </label>
        <label className="field" style={{ margin: 0 }}>
          <span>표시 이름</span>
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            onBlur={() => label.trim() && label !== mod.label && run(() => repo.saveModule(mod.id, { label: label.trim() }))}
          />
        </label>
        <span className="badge">{MODULE_TYPE_LABELS[mod.type]}</span>
        {notReady && <span className="badge wait">준비 중</span>}
        <span className="spacer" />
        {teacherOnly ? (
          <span className="muted small">교사용 화면 전용</span>
        ) : (
          <label className="field" style={{ margin: 0 }}>
            <span>표시 위치</span>
            <select value={mod.placement} disabled={notReady} onChange={(e) => run(() => repo.saveModule(mod.id, { placement: e.target.value as Placement }))}>
              {PLACEMENTS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {!teacherOnly && !VIEW_ONLY_MODULES.includes(mod.type) && (
        <div style={{ marginTop: '0.8em' }}>
          <div className="small" style={{ fontWeight: 700, marginBottom: '0.3em' }}>
            담당 직업
          </div>
          <div className="row" style={{ gap: '0.4em 1em' }}>
            {jobs.map((j) => (
              <label key={j.id} className="row" style={{ gap: '0.3em' }}>
                <input
                  type="checkbox"
                  checked={mod.jobIds.includes(j.id)}
                  onChange={(e) =>
                    run(() =>
                      repo.saveModule(mod.id, {
                        jobIds: e.target.checked ? [...mod.jobIds, j.id] : mod.jobIds.filter((x) => x !== j.id),
                      }),
                    )
                  }
                />
                {j.icon} {j.name}
              </label>
            ))}
          </div>
        </div>
      )}
      {mod.type === 'treasury' && <p className="muted small" style={{ marginBottom: 0 }}>나라 금고 판은 보기 전용입니다. 지출은 교사용 화면에서 입력합니다.</p>}
      {mod.type === 'credit' && <p className="muted small" style={{ marginBottom: 0 }}>신용등급 판은 보기 전용입니다. 계산 기준과 가감점은 교사용 → 신용등급에서 정합니다.</p>}
      {mod.type === 'seats' && <p className="muted small" style={{ marginBottom: 0 }}>자리 판은 보기 전용입니다. 배치·주인·세입자는 교사용 → 자리에서 정합니다.</p>}
    </div>
  );
}
