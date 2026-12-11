// 월급날 정산표(교사용, 실물 모드 핵심): 월급 − 체납 차감 = 지급액, 권종별 장 수, 인쇄, 지급 완료 처리
import { useMemo, useState } from 'react';
import type { ClassData } from '../../app/classData';
import { useDoc, useList, useRepo } from '../../app/session';
import { formatKoreanDate, todaySeoul } from '../../domain/dates';
import { computeTax } from '../../domain/payroll';
import type { ArrearsDoc, InterestPolicyDoc, RoundDoc, RoundsMeta, TaxDoc } from '../../data/types';
import { Money, useAction, useToast } from '../../ui/components';
import { buildPayrollSheet } from './compute';
import { Icon } from '../../ui/icons';
import { printElement } from '../../ui/print';
import { Payslips } from './Payslips';

export function PayrollPage({ data }: { data: ClassData }) {
  const repo = useRepo();
  const cls = data.cls!;
  const meta = useDoc<RoundsMeta>(repo.path('meta', 'rounds'));
  const recent = [...(meta.data?.recentSalary ?? [])].reverse();
  const [picked, setPicked] = useState<string | null>(null);
  const rid = picked ?? recent[0] ?? null;
  const round = useDoc<RoundDoc>(rid ? repo.path('rounds', rid) : null);
  const arrears = useList<ArrearsDoc>(repo.path('arrears'), {
    where: [
      { field: 'settledAt', op: '==', value: null },
      { field: 'cancelledAt', op: '==', value: null },
    ],
  });
  const policies = useList<InterestPolicyDoc>(repo.path('interestPolicies'));
  const taxes = useList<TaxDoc>(repo.path('taxes'));
  const { busy, run } = useAction();
  const toast = useToast();

  const sheet = useMemo(() => {
    if (!round.data) return null;
    const taxByRound: Record<string, number> = {};
    for (const s of data.slots) {
      const salary = s.jobId ? (data.jobMap.get(s.jobId)?.salary ?? 0) : 0;
      taxByRound[String(s.no)] = taxes.data
        .filter((t) => t.active)
        .reduce((sum, t) => sum + (t.base === 'salary' ? computeTax(salary, t.method, t.value, cls.minUnit, cls.rounding) : t.base === 'flat' && s.nickname ? t.value : 0), 0);
    }
    return buildPayrollSheet(cls, round.data, data.slots, data.jobs, arrears.data, policies.data, taxByRound, round.data.dueDate);
  }, [round.data, data.slots, data.jobs, data.jobMap, arrears.data, policies.data, taxes.data, cls]);

  const denoms = [...cls.denominations].sort((a, b) => b - a);
  const processed = !!round.data?.payout;

  return (
    <div>
      <div className="row no-print">
        <h1 style={{ margin: 0 }}>🧾 월급날 정산표</h1>
        <span className="spacer" />
        {recent.length > 0 && (
          <select value={rid ?? ''} onChange={(e) => setPicked(e.target.value)} aria-label="월급 회차 고르기">
            {recent.map((r) => (
              <option key={r} value={r}>
                {formatKoreanDate(r.slice(-10))} 월급
              </option>
            ))}
          </select>
        )}
      </div>
      {cls.mode === 'digital' ? (
        <p className="muted small no-print">
          디지털 모드: [통장으로 월급 넣기]를 누르면 학생 통장에 <b>월급</b>이 들어가고, <b>밀린 세금·연체료</b>와 지금 열린 회차의 <b>이번 세금</b>(원천징수)이 함께
          빠집니다. 표의 '세금 낸 뒤'가 통장에 남는 돈입니다.
        </p>
      ) : (
        <p className="muted small no-print">
        실물 모드: 선생님은 <b>월급 전액</b>을 주고, 세금은 국세청이 따로 걷습니다. 다만 <b>밀린 세금과 연체료</b>는 월급에서 떼고 줍니다(오래된 체납부터 한 건씩
        통째로). 권종은 지급액 기준입니다.
      </p>
      )}

      {recent.length === 0 && <NoRoundYet />}

      {sheet && round.data && (
        <div className="panel">
          <div className="print-only">
            <h2>
              {cls.name} 월급날 정산표 — {formatKoreanDate(round.data.dueDate)}
            </h2>
          </div>
          <div className="row no-print" style={{ marginBottom: '0.8em' }}>
            <h2 style={{ margin: 0 }}>{formatKoreanDate(round.data.dueDate)} 월급</h2>
            {processed ? <span className="badge paid">지급 완료</span> : <span className="badge wait">지급 전</span>}
            <span className="spacer" />
            <button className="btn" onClick={() => window.print()}>
              🖨️ 정산표 인쇄
            </button>
            <button
              className="btn"
              disabled={sheet.rows.length === 0}
              onClick={() => printElement(<Payslips cls={cls} dueDate={round.data!.dueDate} rows={sheet.rows.filter((r) => r.line.gross > 0 || r.line.principal > 0)} />, 'portrait')}
            >
              🧾 급여명세서 인쇄
            </button>
            {processed ? (
              <button
                className="btn danger"
                disabled={busy}
                onClick={() => {
                  if (!confirm('지급 완료 처리를 취소합니다. 장부에 취소 기록이 남고, 뗐던 체납은 다시 밀린 세금이 됩니다.')) return;
                  void run(async () => {
                    await repo.cancelPayroll(round.data!.id, 'teacher');
                    toast.done('지급을 취소했습니다.');
                  });
                }}
              >
                지급 취소
              </button>
            ) : (
              <button
                className="btn green"
                disabled={busy || sheet.hasSplitError || Object.keys(sheet.lines).length === 0}
                onClick={() => {
                  const ask =
                    cls.mode === 'digital'
                      ? `학생 통장에 월급을 넣을까요?\n월급 ${sheet.totals.gross}${cls.currency}를 넣고, 밀린 세금 ${sheet.totals.deduction}${cls.currency}와 이번 세금(원천징수)을 뺍니다.`
                      : `학생들에게 월급을 나눠 주었나요?\n지급액 합계 ${sheet.totals.net}${cls.currency}, 뗀 체납 ${sheet.totals.deduction}${cls.currency}를 장부와 나라 금고에 기록합니다.`;
                  if (!confirm(ask)) return;
                  void run(async () => {
                    await repo.processPayroll(round.data!.id, sheet.lines, round.data!.dueDate, 'teacher');
                    toast.done('지급 완료로 기록했습니다.');
                  });
                }}
              >
                {cls.mode === 'digital' ? '통장으로 월급 넣기' : '지급 완료 처리'}
              </button>
            )}
          </div>
          {sheet.hasSplitError && <div className="notice error no-print">최소 단위로 나누어떨어지지 않는 금액이 있습니다. 직업 월급을 확인해 주세요.</div>}

          <div className="table-wrap">
            <table className="grid">
              <thead>
                <tr>
                  <th>번호</th>
                  <th>별명</th>
                  <th>직업</th>
                  <th className="r">월급</th>
                  <th className="r">밀린 세금</th>
                  <th className="r">연체료</th>
                  <th className="r" style={{ background: 'var(--acorn-soft)' }}>
                    지급액
                  </th>
                  {denoms.map((d) => (
                    <th key={d} className="r">
                      {d}
                    </th>
                  ))}
                  <th className="r">이번 세금(참고)</th>
                  <th className="r">세금 낸 뒤</th>
                </tr>
              </thead>
              <tbody>
                {sheet.rows.map((r) => (
                  <tr key={r.slot.no}>
                    <td className="num" style={{ fontWeight: 800 }}>
                      {r.slot.no}
                    </td>
                    <td>{r.slot.nickname}</td>
                    <td>
                      {r.job ? (
                        <>
                          <Icon value={r.job.icon} /> {r.job.name}
                        </>
                      ) : r.unemployment ? (
                        <span className="badge wait">실업급여</span>
                      ) : (
                        <span className="muted">없음</span>
                      )}
                    </td>
                    <td className="r num">{r.line.gross}</td>
                    <td className="r num" style={{ color: r.line.principal ? 'var(--arrears)' : undefined }}>
                      {r.line.principal ? `−${r.line.principal}` : ''}
                      {r.carriedCount > 0 && (
                        <div className="small" title="월급이 모자라 다음 월급날로 넘어가는 체납">
                          +{r.carriedCount}건 넘어감
                        </div>
                      )}
                    </td>
                    <td className="r num" style={{ color: r.line.lateFee ? 'var(--arrears)' : undefined }}>
                      {r.line.lateFee ? `−${r.line.lateFee}` : ''}
                    </td>
                    <td className="r num" style={{ fontWeight: 800, background: 'var(--acorn-soft)' }}>
                      {r.line.net}
                    </td>
                    {denoms.map((d) => (
                      <td key={d} className="r num">
                        {r.split.counts[d] || ''}
                      </td>
                    ))}
                    <td className="r num muted">{r.taxThisRound || ''}</td>
                    <td className="r num muted">{r.line.net - r.taxThisRound}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={3}>합계</td>
                  <td className="r num">{sheet.totals.gross}</td>
                  <td className="r num" colSpan={2}>
                    {sheet.totals.deduction ? `−${sheet.totals.deduction}` : ''}
                  </td>
                  <td className="r num">{sheet.totals.net}</td>
                  {denoms.map((d) => (
                    <td key={d} className="r num">
                      {sheet.denominationTotals[d] || 0}장
                    </td>
                  ))}
                  <td className="r num">{sheet.totals.tax}</td>
                  <td className="r num">{sheet.totals.net - sheet.totals.tax}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <div className="stats" style={{ marginTop: '1em' }}>
            <div className="stat">
              <div className="label">나눠 줄 돈</div>
              <div className="value">
                <Money value={sheet.totals.net} unit={cls.currency} />
              </div>
            </div>
            {denoms.map((d) => (
              <div className="stat" key={d}>
                <div className="label">
                  {d}
                  {cls.currency} 권
                </div>
                <div className="value">{sheet.denominationTotals[d] || 0}장</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function NoRoundYet() {
  const repo = useRepo();
  const schedules = useList<import('../../data/types').ScheduleDoc>(repo.path('schedules'), { where: [{ field: 'purpose', op: '==', value: 'salary' }] });
  const { busy, run } = useAction();
  const s = schedules.data[0];
  return (
    <div className="panel">
      <h2>아직 월급 회차가 없습니다</h2>
      <p className="muted">
        월급 회차는 '세금·월급 주기'에서 정한 날에 앱을 열면 자동으로 생깁니다. 오늘 바로 정산표가 필요하면 아래 버튼으로 오늘 회차를 만들 수 있습니다.
      </p>
      {s && (
        <button className="btn" disabled={busy} onClick={() => run(async () => void (await repo.createRound('salary', s.id, null, todaySeoul())))}>
          오늘({formatKoreanDate(todaySeoul())}) 월급 회차 만들기
        </button>
      )}
    </div>
  );
}
