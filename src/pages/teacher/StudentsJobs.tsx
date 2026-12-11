// 학생(번호 칸)·직업 관리
import { useState } from 'react';
import type { ClassData } from '../../app/classData';
import { useRepo } from '../../app/session';
import type { WithId } from '../../data/store';
import type { Job, Slot } from '../../data/types';
import { Modal, useAction, useToast } from '../../ui/components';
import { Icon } from '../../ui/icons';
import { AccountCell, JoinRequestsPanel } from './StudentAccounts';

export function StudentsJobs({ data }: { data: ClassData }) {
  const counts = new Map<string, number>();
  for (const s of data.slots) if (s.jobId) counts.set(s.jobId, (counts.get(s.jobId) ?? 0) + 1);
  const noJob = data.slots.filter((s) => !s.jobId).length;
  return (
    <div>
      <h1>🧒 학생·직업</h1>
      <div className="notice small" style={{ marginBottom: '1em' }}>
        학생은 <b>번호와 별명</b>으로만 저장합니다. 실명은 넣지 마세요.
      </div>
      <JoinRequestsPanel data={data} />
      <div className="row" style={{ alignItems: 'flex-start', gap: '1.2em' }}>
        <div className="panel" style={{ flex: '1 1 420px', margin: 0 }}>
          <h2>학생 번호 칸</h2>
          <p className="muted small">
            별명을 고치면 칸에서 나갈 때 저장됩니다. 직업 없는 학생 {noJob}명
          </p>
          <div className="table-wrap">
            <table className="grid">
              <thead>
                <tr>
                  <th>번호</th>
                  <th>별명</th>
                  <th>직업</th>
                  <th>계정</th>
                </tr>
              </thead>
              <tbody>
                {data.slots.map((s) => (
                  <SlotRow key={s.no} slot={s} jobs={data.jobs} counts={counts} data={data} />
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <JobsPanel jobs={data.jobs} counts={counts} unit={data.cls!.currency} />
      </div>
    </div>
  );
}

function SlotRow({ slot, jobs, counts, data }: { slot: WithId<Slot>; jobs: WithId<Job>[]; counts: Map<string, number>; data: ClassData }) {
  const repo = useRepo();
  const { run } = useAction();
  const [nick, setNick] = useState(slot.nickname);
  const [lastSaved, setLastSaved] = useState(slot.nickname);
  if (slot.nickname !== lastSaved) {
    setLastSaved(slot.nickname);
    setNick(slot.nickname);
  }
  const save = () => {
    const v = nick.trim().slice(0, 12);
    if (v === slot.nickname) return;
    void run(() => repo.updateSlot(slot.no, { nickname: v, status: v ? 'active' : slot.uid ? slot.status : 'empty' }));
  };
  return (
    <tr>
      <td className="num" style={{ fontWeight: 800 }}>
        {slot.no}
      </td>
      <td>
        <input
          value={nick}
          maxLength={12}
          placeholder="별명"
          aria-label={`${slot.no}번 별명`}
          onChange={(e) => setNick(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          style={{ width: '9em' }}
        />
      </td>
      <td>
        <select
          value={slot.jobId ?? ''}
          aria-label={`${slot.no}번 직업`}
          onChange={(e) => run(() => repo.updateSlot(slot.no, { jobId: e.target.value || null }))}
        >
          <option value="">(직업 없음)</option>
          {jobs.map((j) => {
            const full = (counts.get(j.id) ?? 0) >= j.capacity && slot.jobId !== j.id;
            return (
              <option key={j.id} value={j.id}>
                {j.icon} {j.name} ({counts.get(j.id) ?? 0}/{j.capacity}){full ? ' 정원 참' : ''}
              </option>
            );
          })}
        </select>
      </td>
      <td>
        <AccountCell data={data} no={slot.no} />
      </td>
    </tr>
  );
}

const EMPTY_JOB: Job = { name: '', icon: '⭐', capacity: 1, duty: '', qualification: '', salary: 200, order: 0 };

function JobsPanel({ jobs, counts, unit }: { jobs: WithId<Job>[]; counts: Map<string, number>; unit: string }) {
  const [editing, setEditing] = useState<{ id: string | null; job: Job } | null>(null);
  const totalCap = jobs.reduce((s, j) => s + j.capacity, 0);
  return (
    <div className="panel" style={{ flex: '1 1 380px', margin: 0 }}>
      <div className="row">
        <h2 style={{ margin: 0 }}>직업</h2>
        <span className="spacer" />
        <button className="btn sm primary" onClick={() => setEditing({ id: null, job: { ...EMPTY_JOB, order: jobs.length } })}>
          + 직업 추가
        </button>
      </div>
      <p className="muted small">정원 합계 {totalCap}명 · 월급은 일을 했는지와 관계없이 주기마다 지급합니다.</p>
      <div className="table-wrap">
        <table className="grid">
          <thead>
            <tr>
              <th>직업</th>
              <th className="r">인원/정원</th>
              <th className="r">월급</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {jobs.map((j) => (
              <tr key={j.id}>
                <td>
                  <Icon value={j.icon} /> <b>{j.name}</b>
                  {j.qualification && <div className="small muted">자격: {j.qualification}</div>}
                </td>
                <td className="r num">
                  {counts.get(j.id) ?? 0}/{j.capacity}
                </td>
                <td className="r num">
                  {j.salary}
                  {unit}
                </td>
                <td className="r">
                  <button className="btn sm" onClick={() => setEditing({ id: j.id, job: { ...j } })}>
                    고치기
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && <JobEditor editing={editing} unit={unit} onClose={() => setEditing(null)} />}
    </div>
  );
}

function JobEditor({ editing, unit, onClose }: { editing: { id: string | null; job: Job }; unit: string; onClose: () => void }) {
  const repo = useRepo();
  const toast = useToast();
  const { busy, run } = useAction();
  const [job, setJob] = useState<Job>(editing.job);
  const valid = job.name.trim() && job.capacity >= 0 && Number.isInteger(job.salary) && job.salary >= 0;
  return (
    <Modal title={editing.id ? '직업 고치기' : '직업 추가'} onClose={onClose}>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <label className="field">
          <span>그림</span>
          <input value={job.icon} onChange={(e) => setJob({ ...job, icon: e.target.value })} style={{ width: '4em' }} />
        </label>
        <label className="field" style={{ flex: 1 }}>
          <span>직업 이름</span>
          <input value={job.name} onChange={(e) => setJob({ ...job, name: e.target.value })} />
        </label>
      </div>
      <div className="row">
        <label className="field">
          <span>정원</span>
          <input className="w-num" type="number" min={0} value={job.capacity} onChange={(e) => setJob({ ...job, capacity: Number(e.target.value) })} />
        </label>
        <label className="field">
          <span>월급({unit})</span>
          <input className="w-num" type="number" min={0} value={job.salary} onChange={(e) => setJob({ ...job, salary: Number(e.target.value) })} />
        </label>
      </div>
      <label className="field">
        <span>하는 일</span>
        <textarea rows={2} value={job.duty} onChange={(e) => setJob({ ...job, duty: e.target.value })} />
      </label>
      <label className="field">
        <span>자격 요건</span>
        <input value={job.qualification} onChange={(e) => setJob({ ...job, qualification: e.target.value })} />
      </label>
      <div className="row">
        {editing.id && (
          <button
            className="btn danger"
            disabled={busy}
            onClick={() => {
              if (!confirm(`'${job.name}' 직업을 지웁니다. 이 직업을 가진 학생은 '직업 없음'이 됩니다.`)) return;
              void run(async () => {
                await repo.deleteJob(editing.id!);
                onClose();
              });
            }}
          >
            지우기
          </button>
        )}
        <span className="spacer" />
        <button className="btn" onClick={onClose}>
          취소
        </button>
        <button
          className="btn primary"
          disabled={!valid || busy}
          onClick={() =>
            run(async () => {
              await repo.saveJob(editing.id, { ...job, name: job.name.trim() });
              toast.done('직업을 저장했습니다. 다음 회차부터 반영됩니다.');
              onClose();
            })
          }
        >
          저장
        </button>
      </div>
    </Modal>
  );
}
