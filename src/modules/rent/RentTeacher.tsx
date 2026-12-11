// 임대료(교사용): 주기, 나라 금고 포함, 연체료, 판 보기
import { useEffect, useState } from 'react';
import type { ClassData } from '../../app/classData';
import { useDoc, useRepo } from '../../app/session';
import type { PeriodUnit } from '../../domain/dates';
import type { InterestMethod } from '../../domain/interest';
import { RENT_SCHEDULE_ID, RentRepo } from '../../data/moduleRepos';
import type { InterestPolicyDoc, RentConfig, RentSummary, ScheduleDoc } from '../../data/types';
import { useAction, useToast } from '../../ui/components';
import { Icon } from '../../ui/icons';
import { PERIOD_LABELS, SchedulePanel } from '../tax/TaxSettings';
import { RentBoard, useRent } from './RentBoard';

const RENT_POLICY_ID = 'late-rent';

export function RentTeacher({ data }: { data: ClassData }) {
  const repo = useRepo();
  const mod = data.modules.find((m) => m.type === 'rent');
  const ctx = useRent();
  const schedule = useDoc<ScheduleDoc>(repo.path('schedules', RENT_SCHEDULE_ID));
  const summary = useDoc<RentSummary>(repo.path('summaries', 'rent'));
  const { busy, run } = useAction();
  const cls = data.cls!;
  return (
    <div>
      <h1>
        <Icon value={mod?.icon ?? '🏠'} /> {mod?.label ?? '임대료'}
      </h1>
      <p className="muted">
        세금과 따로 걷습니다. 나라 소유 자리를 빌린 학생만 임대료 판에 나옵니다(자리 → 소유·임대에서 세입자를 정합니다). 학생끼리 내는 임대료는 실물 모드에서 기록하지
        않고, 디지털 모드에서는 학생이 직접 보냅니다(계약 현황에서 확인).
      </p>
      {!schedule.loading && !schedule.data ? (
        <div className="panel">
          <h2>🗓️ 임대료 주기</h2>
          <p>아직 임대료 주기가 없습니다. 만들면 매주 월요일로 시작하고, 아래에서 바꿀 수 있습니다.</p>
          <button className="btn primary" disabled={busy} onClick={() => run(() => ctx.rent.ensureSchedule())}>
            임대료 주기 만들기
          </button>
        </div>
      ) : (
        schedule.data && <SchedulePanel title="🗓️ 임대료 걷는 주기(= 임대 계약 기간)" schedule={schedule.data} cls={cls} />
      )}
      {!ctx.loading && <RentSettings cfg={ctx.cfg} unit={cls.currency} />}
      {!ctx.cfg.includeTreasury && (
        <div className="panel">
          <b>따로 모은 임대료 합계:</b> {summary.data?.collected ?? 0}
          {cls.currency}
        </div>
      )}
      <div className="panel">
        <h2>임대료 판</h2>
        <RentBoard data={data} actor="teacher" />
      </div>
    </div>
  );
}

function RentSettings({ cfg, unit }: { cfg: RentConfig; unit: string }) {
  const repo = useRepo();
  const toast = useToast();
  const { busy, run } = useAction();
  const policyDoc = useDoc<InterestPolicyDoc>(repo.path('interestPolicies', cfg.lateFeePolicyId ?? RENT_POLICY_ID));
  const [f, setF] = useState<RentConfig>(cfg);
  const [p, setP] = useState<InterestPolicyDoc>({ name: '임대료 연체료', method: 'flatPerPeriod', amount: 5, ratePercent: 5, compounding: 'simple', periodUnit: 'week' });
  useEffect(() => setF(cfg), [cfg.includeTreasury, cfg.lateFeeOn, cfg.lateFeePolicyId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (policyDoc.data) setP(policyDoc.data);
  }, [policyDoc.data]);
  return (
    <div className="panel">
      <h2>⚙️ 임대료 설정</h2>
      <label className="row" style={{ gap: '0.4em' }}>
        <input type="checkbox" checked={f.includeTreasury} onChange={(e) => setF({ ...f, includeTreasury: e.target.checked })} />
        <b>임대료를 나라 금고(세금)에 포함</b>
        <span className="muted small">끄면 임대료는 따로 모은 돈으로만 기록합니다. 바꾸면 그다음 납부부터 적용됩니다.</span>
      </label>
      <label className="row" style={{ gap: '0.4em', marginTop: '0.5em' }}>
        <input type="checkbox" checked={f.lateFeeOn} onChange={(e) => setF({ ...f, lateFeeOn: e.target.checked })} />
        <b>임대료 연체료 켜기</b>
        <span className="muted small">못 낸 임대료를 나중에 받을 때 연체료를 붙입니다.</span>
      </label>
      {f.lateFeeOn && (
        <div className="row" style={{ alignItems: 'flex-start', marginTop: '0.5em' }}>
          <label className="field">
            <span>방식</span>
            <select value={p.method} onChange={(e) => setP({ ...p, method: e.target.value as InterestMethod })}>
              <option value="flatPerPeriod">기간마다 정액</option>
              <option value="rate">비율(%)</option>
              <option value="flatOnce">한 번만 정액</option>
            </select>
          </label>
          {p.method === 'rate' ? (
            <label className="field">
              <span>{PERIOD_LABELS[p.periodUnit]}마다 몇 %</span>
              <input className="w-num" type="number" min={0} step={0.1} value={p.ratePercent ?? 0} onChange={(e) => setP({ ...p, ratePercent: Number(e.target.value) })} />
            </label>
          ) : (
            <label className="field">
              <span>금액({unit})</span>
              <input className="w-num" type="number" min={0} value={p.amount ?? 0} onChange={(e) => setP({ ...p, amount: Number(e.target.value) })} />
            </label>
          )}
          <label className="field">
            <span>기간 단위</span>
            <select value={p.periodUnit} onChange={(e) => setP({ ...p, periodUnit: e.target.value as PeriodUnit })}>
              <option value="day">일</option>
              <option value="week">주</option>
              <option value="month">월</option>
            </select>
          </label>
        </div>
      )}
      <div className="row end" style={{ marginTop: '0.8em' }}>
        <button
          className="btn primary"
          disabled={busy}
          onClick={() =>
            run(async () => {
              const policyId = cfg.lateFeePolicyId ?? RENT_POLICY_ID;
              if (f.lateFeeOn) await repo.saveInterestPolicy(policyId, p);
              await new RentRepo(repo).saveConfig({ ...f, lateFeePolicyId: policyId });
              toast.done('임대료 설정을 저장했습니다.');
            })
          }
        >
          저장
        </button>
      </div>
    </div>
  );
}
