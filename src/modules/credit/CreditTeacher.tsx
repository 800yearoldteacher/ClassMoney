// 신용등급(교사용): 계산 기준·등급 이름, 학생별 점수와 가감점, 지금 다시 계산
import { useEffect, useState } from 'react';
import { slotLabel, type ClassData } from '../../app/classData';
import { CREDIT_EVENT_LABELS, type CreditEvent } from '../../domain/credit';
import { formatKoreanDate } from '../../domain/dates';
import type { CreditConfig } from '../../data/types';
import { useAction, useToast } from '../../ui/components';
import { Icon } from '../../ui/icons';
import { GradeBadge, useCredit } from './CreditBoard';

const EVENTS = Object.keys(CREDIT_EVENT_LABELS) as CreditEvent[];

export function CreditTeacher({ data }: { data: ClassData }) {
  const { cr, cfg, summary } = useCredit();
  const toast = useToast();
  const { busy, run } = useAction();
  const mod = data.modules.find((m) => m.type === 'credit');
  const [f, setF] = useState<CreditConfig>(cfg);
  const cfgKey = JSON.stringify(cfg);
  useEffect(() => setF(cfg), [cfgKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const recompute = () =>
    run(async () => {
      await cr.compute();
      toast.done('신용등급을 다시 계산했습니다.');
    });
  return (
    <div>
      <h1>
        <Icon value={mod?.icon ?? '⭐'} /> {mod?.label ?? '신용등급'}
      </h1>
      <p className="muted">
        최근 기간의 <b>세금·임대료를 제때 냈는지</b>, <b>적금을 꾸준히 넣었는지</b>로 점수(0~1000)를 매기고 등급을 정합니다. 교사 화면이 열릴 때 하루 한 번 저절로 다시
        계산하며, 학급용(보기 전용)과 학생 화면은 계산 결과만 봅니다.
      </p>
      {mod?.placement === 'off' && <div className="notice">지금은 모듈이 꺼져 있어 학급용·학생용에 보이지 않습니다. 교사용 → 모듈에서 표시 위치를 정해 주세요.</div>}
      <div className="panel">
        <div className="row">
          <h2 style={{ margin: 0 }}>📊 학생별 점수</h2>
          <span className="spacer" />
          {summary && (
            <span className="small muted">
              {formatKoreanDate(summary.from)}~{formatKoreanDate(summary.to)} 기록 · {new Date(summary.computedAt).toLocaleString('ko-KR')} 계산
            </span>
          )}
          <button className="btn primary" disabled={busy} onClick={recompute}>
            지금 다시 계산
          </button>
        </div>
        {summary && (
          <div className="table-wrap" style={{ marginTop: '0.6em' }}>
            <table className="grid">
              <thead>
                <tr>
                  <th>학생</th>
                  <th>등급</th>
                  <th className="r">점수</th>
                  {EVENTS.map((e) => (
                    <th key={e} className="r small">
                      {CREDIT_EVENT_LABELS[e]}
                    </th>
                  ))}
                  <th className="r">가감점</th>
                </tr>
              </thead>
              <tbody>
                {data.slots
                  .filter((s) => s.nickname)
                  .map((s) => {
                    const sc = summary.scores[String(s.no)];
                    return (
                      <tr key={s.no}>
                        <td>{slotLabel(s)}</td>
                        <td>{sc && <GradeBadge cfg={cfg} label={sc.grade} />}</td>
                        <td className="r num">{sc?.score ?? ''}</td>
                        {EVENTS.map((e) => (
                          <td key={e} className="r num">
                            {sc?.counts[e] || ''}
                          </td>
                        ))}
                        <td className="r">
                          <AdjustInput
                            value={cfg.adjust[String(s.no)] ?? 0}
                            onSave={(v) =>
                              run(async () => {
                                await cr.setAdjust(s.no, v);
                                await cr.compute();
                              })
                            }
                          />
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}
        <p className="small muted" style={{ marginBottom: 0 }}>
          가감점: 기록에 잡히지 않는 일(예: 약속 잘 지킴 +20, 빌린 돈 안 갚음 −50)을 선생님이 더하거나 뺍니다.
        </p>
      </div>

      <div className="panel">
        <h2 style={{ marginTop: 0 }}>⚙️ 계산 기준</h2>
        <div className="row">
          <label className="field">
            <span>최근 며칠 기록으로</span>
            <input className="w-num" type="number" min={7} max={365} value={f.windowDays} onChange={(e) => setF({ ...f, windowDays: Number(e.target.value) })} />
          </label>
          <label className="field">
            <span>기본 점수</span>
            <input className="w-num" type="number" value={f.base} onChange={(e) => setF({ ...f, base: Number(e.target.value) })} />
          </label>
          {EVENTS.map((e) => (
            <label key={e} className="field">
              <span>{CREDIT_EVENT_LABELS[e]}(1번에)</span>
              <input className="w-num" type="number" value={f[e]} onChange={(ev) => setF({ ...f, [e]: Number(ev.target.value) })} />
            </label>
          ))}
        </div>
        <div className="small" style={{ fontWeight: 700, margin: '0.6em 0 0.3em' }}>
          등급 이름과 최소 점수(가장 낮은 등급은 0)
        </div>
        <div className="row">
          {f.grades.map((g, i) => (
            <span key={i} className="row" style={{ gap: '0.3em' }}>
              <input value={g.label} style={{ width: '6em' }} onChange={(e) => setF({ ...f, grades: f.grades.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
              <input
                className="w-num"
                type="number"
                min={0}
                max={1000}
                value={g.min}
                onChange={(e) => setF({ ...f, grades: f.grades.map((x, j) => (j === i ? { ...x, min: Number(e.target.value) } : x)) })}
              />
              점
            </span>
          ))}
        </div>
        <div className="row end" style={{ marginTop: '0.6em' }}>
          <button
            className="btn primary"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await cr.saveConfig(f);
                await cr.compute();
                toast.done('기준을 저장하고 다시 계산했습니다.');
              })
            }
          >
            저장하고 다시 계산
          </button>
        </div>
      </div>
    </div>
  );
}

function AdjustInput({ value, onSave }: { value: number; onSave: (v: number) => void }) {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  return (
    <input
      className="w-num"
      type="number"
      step={10}
      value={v}
      style={{ width: '5em' }}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => Number(v) !== value && onSave(Number(v) || 0)}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}
