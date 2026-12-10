// 업무 체크(교사용): 체크하기 + 성실성 기록 조회
import { useEffect, useMemo, useState } from 'react';
import { slotLabel, type ClassData } from '../../app/classData';
import { useRepo } from '../../app/session';
import { addDays, formatKoreanDate, isISODate, todaySeoul } from '../../domain/dates';
import { WorklogRepo } from '../../data/moduleRepos';
import type { WorklogDay } from '../../data/types';
import { useToast } from '../../ui/components';
import { Icon } from '../../ui/icons';
import { WorklogBoard } from './WorklogBoard';

export function WorklogTeacher({ data }: { data: ClassData }) {
  const mod = data.modules.find((m) => m.type === 'worklog');
  const [tab, setTab] = useState<'check' | 'record'>('record');
  return (
    <div>
      <h1>
        <Icon value={mod?.icon ?? '✅'} /> {mod?.label ?? '업무 체크'}
      </h1>
      <div className="row" style={{ marginBottom: '1em' }}>
        <button className={`btn ${tab === 'record' ? 'primary' : ''}`} onClick={() => setTab('record')}>
          성실성 기록
        </button>
        <button className={`btn ${tab === 'check' ? 'primary' : ''}`} onClick={() => setTab('check')}>
          체크하기
        </button>
      </div>
      {tab === 'check' ? <WorklogBoard data={data} actor="teacher" /> : <RecordView data={data} />}
    </div>
  );
}

function RecordView({ data }: { data: ClassData }) {
  const repo = useRepo();
  const toast = useToast();
  const wl = useMemo(() => new WorklogRepo(repo), [repo]);
  const today = todaySeoul();
  const [from, setFrom] = useState(addDays(today, -27));
  const [to, setTo] = useState(today);
  const [days, setDays] = useState<WorklogDay[] | null>(null);

  useEffect(() => {
    if (!isISODate(from) || !isISODate(to) || from > to) return;
    let alive = true;
    setDays(null);
    wl.listRange(from, to)
      .then((d) => alive && setDays(d))
      .catch((e) => toast.fail(e));
    return () => {
      alive = false;
    };
    // toast는 매번 새로 만들어지므로 의존성에서 뺍니다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wl, from, to]);

  // 체크가 하나라도 있는 날을 '업무한 날'로 셉니다.
  const workDays = (days ?? []).filter((d) => Object.keys(d.checks ?? {}).length > 0).sort((a, b) => a.date.localeCompare(b.date));
  const rows = data.slots
    .map((s) => {
      const done = workDays.filter((d) => d.checks[String(s.no)]).length;
      return { slot: s, job: s.jobId ? data.jobMap.get(s.jobId) : undefined, done };
    });

  return (
    <div className="panel">
      <h2>성실성 기록</h2>
      <div className="row">
        <label className="field">
          <span>시작</span>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="field">
          <span>끝</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <span className="muted small">체크가 있던 날 {workDays.length}일 기준</span>
      </div>
      {days === null ? (
        <p className="muted">불러오는 중…</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>학생</th>
                <th>직업</th>
                <th>했음</th>
                <th>비율</th>
                {workDays.slice(-10).map((d) => (
                  <th key={d.date} className="small">
                    {formatKoreanDate(d.date, false)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ slot, job, done }) => (
                <tr key={slot.no}>
                  <td>{slotLabel(slot, slot.no)}</td>
                  <td>{job ? <><Icon value={job.icon} /> {job.name}</> : <span className="muted">없음</span>}</td>
                  <td className="num">
                    {done} / {workDays.length}
                  </td>
                  <td className="num">{workDays.length ? Math.round((done / workDays.length) * 100) : 0}%</td>
                  {workDays.slice(-10).map((d) => (
                    <td key={d.date} style={{ textAlign: 'center' }}>
                      {d.checks[String(slot.no)] ? '✔' : ''}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted small">표에는 최근 10일만 칸으로 보입니다. 직업을 바꾼 학생은 그 기간 동안 맡았던 직업의 체크가 함께 셈해집니다.</p>
    </div>
  );
}
