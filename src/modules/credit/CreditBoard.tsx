// 신용등급 판(학급용, 보기 전용)과 학생용 '내 신용등급' 카드
import { useMemo } from 'react';
import type { ClassData } from '../../app/classData';
import { useDoc, useRepo } from '../../app/session';
import { CREDIT_EVENT_LABELS, type CreditEvent } from '../../domain/credit';
import { formatKoreanDate } from '../../domain/dates';
import { CreditRepo, DEFAULT_CREDIT } from '../../data/creditRepo';
import type { CreditConfig, CreditSummary } from '../../data/types';

export function useCredit() {
  const repo = useRepo();
  const cr = useMemo(() => new CreditRepo(repo), [repo]);
  const cfgDoc = useDoc<CreditConfig>(cr.configPath).data;
  const summary = useDoc<CreditSummary>(cr.summaryPath).data;
  const cfg: CreditConfig = { ...DEFAULT_CREDIT, ...(cfgDoc ?? {}) };
  return { cr, cfg, summary };
}

/** 등급 순서(0 = 가장 높음)에 따라 색을 조금씩 다르게(글자와 함께 보임) */
export function gradeRank(cfg: CreditConfig, label: string) {
  const sorted = [...cfg.grades].sort((a, b) => b.min - a.min);
  return Math.max(0, sorted.findIndex((g) => g.label === label));
}

export function GradeBadge({ cfg, label }: { cfg: CreditConfig; label: string }) {
  const r = gradeRank(cfg, label);
  const n = cfg.grades.length;
  const cls = r === 0 ? 'paid' : r >= n - 1 ? 'arrears' : r >= n - 2 ? 'wait' : '';
  return <span className={`badge ${cls}`}>{'⭐'.repeat(Math.max(1, n - r))} {label}</span>;
}

export function CreditBoard({ data }: { data: ClassData }) {
  const { cfg, summary } = useCredit();
  if (!summary) return <div className="panel muted">아직 계산한 신용등급이 없습니다. 선생님이 교사용 → 신용등급에서 계산합니다.</div>;
  return (
    <div>
      <p className="muted">
        {formatKoreanDate(summary.from)} ~ {formatKoreanDate(summary.to)} 기록으로 매긴 등급입니다. 세금·임대료를 제때 내고 적금을 꾸준히 넣으면 올라가요.
      </p>
      <div className="card-grid">
        {data.slots
          .filter((s) => s.nickname)
          .map((s) => {
            const sc = summary.scores[String(s.no)];
            return (
              <div key={s.no} className="s-card">
                <span className="no">{s.no}번</span>
                <span className="nick">{s.nickname}</span>
                <span className="state">{sc ? <GradeBadge cfg={cfg} label={sc.grade} /> : '　'}</span>
              </div>
            );
          })}
      </div>
    </div>
  );
}

export function MyCredit({ slotNo, label }: { slotNo: number; label: string }) {
  const { cfg, summary } = useCredit();
  const sc = summary?.scores[String(slotNo)];
  if (!summary || !sc) return null;
  const evs = Object.entries(sc.counts).filter(([, n]) => n > 0) as [CreditEvent, number][];
  return (
    <div className="panel">
      <h2>⭐ 내 {label}</h2>
      <p style={{ marginTop: 0, fontSize: '1.3rem' }}>
        <GradeBadge cfg={cfg} label={sc.grade} /> <b>{sc.score}점</b>
      </p>
      {evs.length > 0 ? (
        <div className="row small" style={{ gap: '0.3em 1em' }}>
          {evs.map(([k, n]) => (
            <span key={k}>
              {CREDIT_EVENT_LABELS[k]} {n}번
            </span>
          ))}
        </div>
      ) : (
        <p className="small muted">최근 기록이 아직 없어요.</p>
      )}
      <p className="small muted" style={{ marginBottom: 0 }}>
        세금·임대료를 제때 내고 적금을 꾸준히 넣으면 등급이 올라가요.
      </p>
    </div>
  );
}
