// 세금·월급 주기·연체료 설정(교사용)
import { useEffect, useState } from 'react';
import type { ClassData } from '../../app/classData';
import { useList, useRepo } from '../../app/session';
import { addDays, addMonths, formatKoreanDate, isISODate, todaySeoul, type PeriodUnit } from '../../domain/dates';
import {
  LATE_FEE_SCOPE_LABELS,
  lateFeeTotal,
  type Compounding,
  type InterestMethod,
  type LateFeeRoundingScope,
} from '../../domain/interest';
import { computeTax, type TaxMethod } from '../../domain/payroll';
import { describeSchedule, occurrences, SCHEDULE_KIND_LABELS, type ScheduleKind } from '../../domain/schedule';
import type { WithId } from '../../data/store';
import type { ClassDoc, InterestPolicyDoc, ScheduleDoc, TaxDoc } from '../../data/types';
import { useAction, useToast } from '../../ui/components';

export const PERIOD_LABELS: Record<PeriodUnit, string> = { day: '일', week: '주', month: '월' };

export function TaxSettings({ data }: { data: ClassData }) {
  const repo = useRepo();
  const schedules = useList<ScheduleDoc>(repo.path('schedules'));
  const taxes = useList<TaxDoc>(repo.path('taxes'));
  const policies = useList<InterestPolicyDoc>(repo.path('interestPolicies'));
  const cls = data.cls!;
  const salary = schedules.data.find((s) => s.purpose === 'salary');
  return (
    <div>
      <h1>🏛️ 세금·월급 주기</h1>
      {salary && <SchedulePanel title="💵 월급 주기" schedule={salary} cls={cls} />}
      {taxes.data.map((t) => {
        const sch = schedules.data.find((s) => s.id === t.scheduleId);
        const policy = policies.data.find((p) => p.id === t.lateFeePolicyId) ?? null;
        return (
          <div key={t.id}>
            <TaxPanel tax={t} cls={cls} />
            {sch && <SchedulePanel title={`🗓️ ${t.name} 걷는 주기`} schedule={sch} cls={cls} taxId={t.id} />}
            <LateFeePanel tax={t} policy={policy} cls={cls} />
          </div>
        );
      })}
    </div>
  );
}

function TaxPanel({ tax, cls }: { tax: WithId<TaxDoc>; cls: ClassDoc }) {
  const repo = useRepo();
  const toast = useToast();
  const { busy, run } = useAction();
  const [form, setForm] = useState({ name: tax.name, method: tax.method, value: tax.value });
  useEffect(() => setForm({ name: tax.name, method: tax.method, value: tax.value }), [tax.name, tax.method, tax.value]);
  return (
    <div className="panel">
      <h2>🏛️ 세금</h2>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <label className="field">
          <span>세금 이름</span>
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </label>
        <label className="field">
          <span>걷는 방식</span>
          <select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value as TaxMethod })}>
            <option value="rate">월급에 비례(%)</option>
            <option value="flat">모두 같은 금액</option>
          </select>
        </label>
        <label className="field">
          <span>{form.method === 'rate' ? '세율(%)' : `금액(${cls.currency})`}</span>
          <input className="w-num" type="number" min={0} value={form.value} onChange={(e) => setForm({ ...form, value: Number(e.target.value) })} />
        </label>
      </div>
      <div className="notice info small">
        미리보기: 월급 200 → 세금 <b>{computeTax(200, form.method, form.value, cls.minUnit, cls.rounding)}</b>
        {cls.currency}, 월급 130 → <b>{computeTax(130, form.method, form.value, cls.minUnit, cls.rounding)}</b>
        {cls.currency} (최소 단위 {cls.minUnit}, 학급 설정의 반올림 방식)
      </div>
      <div className="row end" style={{ marginTop: '0.8em' }}>
        <button
          className="btn primary"
          disabled={busy || !form.name.trim() || form.value < 0}
          onClick={() =>
            run(async () => {
              await repo.saveTax(tax.id, {
                name: form.name.trim(),
                method: form.method,
                value: form.value,
                base: form.method === 'rate' ? 'salary' : 'flat',
              });
              toast.done('저장했습니다. 다음 회차부터 반영됩니다.');
            })
          }
        >
          저장
        </button>
      </div>
    </div>
  );
}

export function SchedulePanel({ title, schedule, cls, taxId }: { title: string; schedule: WithId<ScheduleDoc>; cls: ClassDoc; taxId?: string }) {
  const repo = useRepo();
  const toast = useToast();
  const { busy, run } = useAction();
  const [form, setForm] = useState<ScheduleDoc>(schedule);
  useEffect(() => setForm(schedule), [schedule]);
  const today = todaySeoul();
  const upcoming = occurrences(form, today, addMonths(today, 12), cls.pauses ?? []).slice(0, 4);
  const valid = isISODate(form.startDate);
  return (
    <div className="panel">
      <h2>{title}</h2>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <label className="field">
          <span>주기</span>
          <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as ScheduleKind })}>
            {(Object.keys(SCHEDULE_KIND_LABELS) as ScheduleKind[]).map((k) => (
              <option key={k} value={k}>
                {SCHEDULE_KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </label>
        {(form.kind === 'weekly' || form.kind === 'biweekly') && (
          <label className="field">
            <span>요일</span>
            <select value={form.weekday ?? 1} onChange={(e) => setForm({ ...form, weekday: Number(e.target.value) })}>
              {['일', '월', '화', '수', '목', '금', '토'].map((w, i) => (
                <option key={w} value={i}>
                  {w}요일
                </option>
              ))}
            </select>
          </label>
        )}
        {form.kind === 'monthly' && (
          <label className="field">
            <span>날짜</span>
            <input className="w-num" type="number" min={1} max={31} value={form.dayOfMonth ?? 1} onChange={(e) => setForm({ ...form, dayOfMonth: Number(e.target.value) })} />
          </label>
        )}
        {form.kind === 'everyNDays' && (
          <label className="field">
            <span>며칠마다</span>
            <input className="w-num" type="number" min={1} value={form.n ?? 7} onChange={(e) => setForm({ ...form, n: Number(e.target.value) })} />
          </label>
        )}
        {form.kind === 'daily' && (
          <label className="row" style={{ gap: '0.3em', alignSelf: 'center' }}>
            <input type="checkbox" checked={form.weekdaysOnly ?? true} onChange={(e) => setForm({ ...form, weekdaysOnly: e.target.checked })} />
            주말 빼기
          </label>
        )}
        {form.kind !== 'manual' && (
          <label className="field">
            <span>시작 날짜</span>
            <input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
          </label>
        )}
      </div>
      <p className="small muted" style={{ marginTop: 0 }}>
        {describeSchedule(form)}
        {upcoming.length > 0 && ` · 다음 회차: ${upcoming.map((d) => formatKoreanDate(d)).join(', ')}`}
      </p>
      <div className="row">
        <button
          className="btn"
          disabled={busy}
          onClick={() => {
            if (!confirm(`오늘(${formatKoreanDate(today)}) 회차를 직접 만듭니다. 이미 있으면 그대로 둡니다.`)) return;
            void run(async () => {
              const made = await repo.createRound(schedule.purpose === 'salary' || schedule.purpose === 'rent' ? schedule.purpose : 'tax', schedule.id, taxId ?? null, today);
              toast.done(made ? '오늘 회차를 만들었습니다.' : '오늘 회차가 이미 있습니다.');
            });
          }}
        >
          오늘 회차 직접 만들기
        </button>
        <span className="spacer" />
        <button
          className="btn primary"
          disabled={busy || !valid}
          onClick={() =>
            run(async () => {
              await repo.saveSchedule(schedule.id, form);
              toast.done('주기를 저장했습니다.');
            })
          }
        >
          저장
        </button>
      </div>
    </div>
  );
}

function LateFeePanel({ tax, policy, cls }: { tax: WithId<TaxDoc>; policy: WithId<InterestPolicyDoc> | null; cls: ClassDoc }) {
  const repo = useRepo();
  const toast = useToast();
  const { busy, run } = useAction();
  const enabled = !!tax.lateFeePolicyId;
  const base: InterestPolicyDoc = policy ?? { name: `${tax.name} 연체료`, method: 'rate', ratePercent: 5, compounding: 'simple', periodUnit: 'month' };
  const [form, setForm] = useState<InterestPolicyDoc>(base);
  const [scope, setScope] = useState<LateFeeRoundingScope>(cls.lateFeeScope ?? 'total');
  useEffect(() => {
    if (policy) setForm(policy);
  }, [policy]);
  useEffect(() => setScope(cls.lateFeeScope ?? 'total'), [cls.lateFeeScope]);

  const today = todaySeoul();
  const unitLabel = PERIOD_LABELS[form.periodUnit];
  const sample = (periods: number, count: number) => {
    const since = form.periodUnit === 'day' ? addDays(today, -periods) : form.periodUnit === 'week' ? addDays(today, -7 * periods) : addMonths(today, -periods);
    return lateFeeTotal(
      Array.from({ length: count }, () => ({ principal: 50, since })),
      form,
      today,
      cls.minUnit,
      cls.rounding,
      scope,
    );
  };

  return (
    <div className="panel">
      <h2>⏰ {tax.name} 연체료</h2>
      <label className="row" style={{ gap: '0.4em', marginBottom: '0.8em' }}>
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) =>
            run(async () => {
              if (e.target.checked) {
                const id = policy?.id ?? `late-${tax.id}`;
                await repo.saveInterestPolicy(id, form);
                await repo.saveTax(tax.id, { lateFeePolicyId: id });
              } else {
                await repo.saveTax(tax.id, { lateFeePolicyId: null });
              }
            })
          }
        />
        <b>연체료 켜기</b>
        <span className="muted small">못 낸 세금은 월급날에 '밀린 세금 + 연체료'로 월급에서 뗍니다.</span>
      </label>
      {enabled && (
        <>
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <label className="field">
              <span>방식</span>
              <select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value as InterestMethod })}>
                <option value="rate">비율(%)</option>
                <option value="flatPerPeriod">기간마다 정액</option>
                <option value="flatOnce">한 번만 정액</option>
              </select>
            </label>
            {form.method === 'rate' ? (
              <label className="field">
                <span>{unitLabel}마다 몇 %</span>
                <input className="w-num" type="number" min={0} step="0.1" value={form.ratePercent ?? 0} onChange={(e) => setForm({ ...form, ratePercent: Number(e.target.value) })} />
              </label>
            ) : (
              <label className="field">
                <span>금액({cls.currency})</span>
                <input className="w-num" type="number" min={0} value={form.amount ?? 0} onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })} />
              </label>
            )}
            <label className="field">
              <span>기간 단위</span>
              <select value={form.periodUnit} onChange={(e) => setForm({ ...form, periodUnit: e.target.value as PeriodUnit })}>
                <option value="day">일</option>
                <option value="week">주</option>
                <option value="month">월(달력 기준)</option>
              </select>
            </label>
            {form.method === 'rate' && (
              <label className="field">
                <span>계산</span>
                <select value={form.compounding} onChange={(e) => setForm({ ...form, compounding: e.target.value as Compounding })}>
                  <option value="simple">단리</option>
                  <option value="compound">복리</option>
                </select>
              </label>
            )}
          </div>
          <label className="field">
            <span>체납이 여러 건 쌓였을 때 반올림</span>
            <select value={scope} onChange={(e) => setScope(e.target.value as LateFeeRoundingScope)}>
              {(Object.keys(LATE_FEE_SCOPE_LABELS) as LateFeeRoundingScope[]).map((s) => (
                <option key={s} value={s}>
                  {LATE_FEE_SCOPE_LABELS[s]}
                </option>
              ))}
            </select>
          </label>
          <div className="notice info small">
            미리보기(체납 50{cls.currency}): 1{unitLabel} 지남 → 연체료 <b>{sample(1, 1)}</b>, 2{unitLabel} 지남 → <b>{sample(2, 1)}</b> · 50{cls.currency} 체납 4건이 1
            {unitLabel} 지남 → <b>{sample(1, 4)}</b>
            {cls.currency}
          </div>
          <div className="row end" style={{ marginTop: '0.8em' }}>
            <button
              className="btn primary"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await repo.saveInterestPolicy(tax.lateFeePolicyId!, form);
                  await repo.updateClass({ lateFeeScope: scope });
                  toast.done('연체료 설정을 저장했습니다.');
                })
              }
            >
              저장
            </button>
          </div>
        </>
      )}
    </div>
  );
}

