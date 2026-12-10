// 업무 체크판(다했어요판 방식): 직업별로 묶은 학생 카드를 눌러 '했음' 표시
import { useMemo, useState } from 'react';
import { slotLabel, type ClassData } from '../../app/classData';
import { useDoc, useRepo } from '../../app/session';
import { addDays, formatKoreanDate, todaySeoul } from '../../domain/dates';
import { WorklogRepo } from '../../data/moduleRepos';
import type { Actor, WorklogDay } from '../../data/types';
import { useToast } from '../../ui/components';
import { feedback } from '../../ui/feedback';
import { Icon } from '../../ui/icons';

/** 지난 며칠까지 고칠 수 있는지(빠뜨린 날 바로잡기) */
const BACK_DAYS = 7;

export function WorklogBoard({ data, actor }: { data: ClassData; actor: Actor }) {
  const repo = useRepo();
  const toast = useToast();
  const wl = useMemo(() => new WorklogRepo(repo), [repo]);
  const today = todaySeoul();
  const [date, setDate] = useState(today);
  const { data: day } = useDoc<WorklogDay>(wl.dayPath(date));
  const [pending, setPending] = useState<number | null>(null);
  const checks = day?.checks ?? {};

  const groups = data.jobs
    .map((j) => ({ job: j, slots: data.slots.filter((s) => s.jobId === j.id) }))
    .filter((g) => g.slots.length > 0);
  const total = groups.reduce((n, g) => n + g.slots.length, 0);
  const doneCount = groups.reduce((n, g) => n + g.slots.filter((s) => checks[String(s.no)]).length, 0);

  const toggle = async (no: number) => {
    if (pending !== null) return;
    const done = !checks[String(no)];
    setPending(no);
    try {
      await wl.setDone(date, no, done, actor);
      feedback(done ? 'ok' : 'undo');
      const who = slotLabel(data.slotMap.get(no), no);
      toast.done(done ? `${who} 했음` : `${who} 표시 지움`, () => wl.setDone(date, no, !done, actor));
    } catch (e) {
      toast.fail(e);
    } finally {
      setPending(null);
    }
  };

  return (
    <div>
      <div className="row" style={{ marginBottom: '0.8em' }}>
        <button className="btn big" disabled={date <= addDays(today, -BACK_DAYS)} onClick={() => setDate(addDays(date, -1))} aria-label="하루 전">
          ◀
        </button>
        <h2 style={{ margin: 0 }}>{formatKoreanDate(date)}</h2>
        <button className="btn big" disabled={date >= today} onClick={() => setDate(addDays(date, 1))} aria-label="하루 뒤">
          ▶
        </button>
        {date !== today && (
          <button className="btn" onClick={() => setDate(today)}>
            오늘로
          </button>
        )}
        <span className="spacer" />
        <div className="stat paid" style={{ minWidth: 160 }}>
          <div className="label">했어요</div>
          <div className="value">
            {doneCount} / {total}명
          </div>
        </div>
      </div>
      {groups.length === 0 && <div className="panel muted">직업을 맡은 학생이 없습니다. 교사용 → 학생·직업에서 정해 주세요.</div>}
      {groups.map(({ job, slots }) => (
        <section key={job.id} style={{ marginBottom: '1.2em' }}>
          <h3 style={{ display: 'flex', gap: '0.4em', alignItems: 'center' }}>
            <Icon value={job.icon} size="1.5rem" /> {job.name}
            {job.duty && <span className="muted small" style={{ fontWeight: 500 }}>{job.duty}</span>}
          </h3>
          <div className="card-grid">
            {slots.map((s) => {
              const done = !!checks[String(s.no)];
              return (
                <button
                  key={s.no}
                  className={`s-card ${done ? 'paid' : ''}`}
                  style={{ opacity: pending === s.no ? 0.6 : 1, minHeight: 120 }}
                  aria-pressed={done}
                  aria-label={`${slotLabel(s, s.no)} ${done ? '했음' : '아직'}`}
                  onClick={() => void toggle(s.no)}
                >
                  <span className="no">{s.no}번</span>
                  <span className="nick">{s.nickname || '　'}</span>
                  <span className="state">{done ? '✔ 했어요' : '　'}</span>
                </button>
              );
            })}
          </div>
        </section>
      ))}
      <p className="muted small">카드를 누르면 '했어요', 한 번 더 누르면 지워집니다. 이 기록은 월급과 관계없고, 직업을 바꿀 때 성실성 기록으로 봅니다.</p>
    </div>
  );
}
