// 나라 금고(학급용, 보기 전용): 수입·지출·잔액 막대
import type { ClassData } from '../../app/classData';
import { useDoc, useRepo } from '../../app/session';
import type { TreasurySummary } from '../../data/types';
import { Money } from '../../ui/components';

export function TreasuryBoard({ data }: { data: ClassData }) {
  const repo = useRepo();
  const cls = data.cls!;
  const { data: s } = useDoc<TreasurySummary>(repo.path('treasury', 'summary'));
  const income = s?.income ?? 0;
  const expense = s?.expense ?? 0;
  const balance = s?.balance ?? 0;
  const max = Math.max(income, expense, 1);
  const bar = (v: number, color: string, label: string) => (
    <div style={{ marginBottom: '1.2em' }}>
      <div className="row" style={{ fontWeight: 800, fontSize: '1.3rem' }}>
        {label}
        <span className="spacer" />
        <Money value={v} unit={cls.currency} />
      </div>
      <div style={{ height: 34, background: 'var(--paper-2)', borderRadius: 12, overflow: 'hidden' }}>
        <div style={{ width: `${(v / max) * 100}%`, height: '100%', background: color, borderRadius: 12, transition: 'width 0.4s ease' }} />
      </div>
    </div>
  );
  return (
    <div style={{ maxWidth: 820, margin: '0 auto' }}>
      <div className="panel" style={{ textAlign: 'center' }}>
        <div className="muted" style={{ fontWeight: 700, fontSize: '1.2rem' }}>
          나라 금고에 있는 돈
        </div>
        <div style={{ fontSize: '4.2rem', fontWeight: 900, color: balance < 0 ? 'var(--arrears)' : 'var(--forest)' }}>
          <Money value={balance} unit={cls.currency} />
        </div>
      </div>
      <div className="panel">
        {bar(income, 'var(--paid)', '들어온 돈')}
        {bar(expense, 'var(--arrears)', '나간 돈')}
      </div>
    </div>
  );
}
