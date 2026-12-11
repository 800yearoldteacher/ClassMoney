// 월급날 정산표 계산(화면과 지급 처리에서 함께 씁니다)
import type { ISODate } from '../../domain/dates';
import { splitDenominations, sumDenominationCounts, type DenominationSplit } from '../../domain/denominations';
import { chooseArrearsDeduction } from '../../domain/payroll';
import type { WithId } from '../../data/store';
import type { ArrearsDoc, ClassDoc, InterestPolicyDoc, Job, PayrollLine, RoundDoc, Slot } from '../../data/types';

export interface PayrollRow {
  slot: WithId<Slot>;
  job: WithId<Job> | null;
  line: PayrollLine;
  /** 참고: 이번 주 세금 */
  taxThisRound: number;
  split: DenominationSplit;
  carriedCount: number;
  /** 직업이 없어 실업급여를 받는 줄 */
  unemployment: boolean;
}

export interface PayrollSheet {
  rows: PayrollRow[];
  totals: { gross: number; deduction: number; net: number; tax: number };
  denominationTotals: Record<number, number>;
  lines: Record<string, PayrollLine>;
  hasSplitError: boolean;
}

export function buildPayrollSheet(
  cls: ClassDoc,
  round: WithId<RoundDoc>,
  slots: WithId<Slot>[],
  jobs: WithId<Job>[],
  openArrears: WithId<ArrearsDoc>[],
  policies: WithId<InterestPolicyDoc>[],
  taxByRound: Record<string, number>,
  asOf: ISODate,
): PayrollSheet {
  const jobMap = new Map(jobs.map((j) => [j.id, j]));
  const policyMap = new Map(policies.map((p) => [p.id, p]));
  const rows: PayrollRow[] = [];
  const sortedSlots = [...slots].sort((a, b) => a.no - b.no);
  for (const slot of sortedSlots) {
    const key = String(slot.no);
    // 이미 처리한 회차는 저장된 결과를 그대로 보여 줍니다.
    const saved = round.payout?.lines[key];
    let line: PayrollLine;
    let carried = 0;
    if (saved) {
      line = saved;
    } else {
      const gross = round.items[key]?.amount ?? 0;
      const mine = openArrears.filter((a) => a.slotNo === slot.no && a.since <= asOf);
      const policy = mine[0]?.policyId ? (policyMap.get(mine[0].policyId) ?? null) : null;
      const d = chooseArrearsDeduction(
        gross,
        mine.map((a) => ({ id: a.id, principal: a.principal, since: a.since })),
        policy,
        asOf,
        cls.minUnit,
        cls.rounding,
        cls.lateFeeScope ?? 'total',
      );
      line = { gross, arrearsIds: d.settledIds, principal: d.principal, lateFee: d.lateFee, net: gross - d.total };
      carried = d.carriedIds.length;
    }
    if (line.gross === 0 && line.principal === 0 && !slot.nickname) continue;
    rows.push({
      slot,
      job: slot.jobId ? (jobMap.get(slot.jobId) ?? null) : null,
      line,
      taxThisRound: taxByRound[key] ?? 0,
      split: splitDenominations(line.net, cls.denominations),
      carriedCount: carried,
      unemployment: round.items[key]?.kind === 'unemployment',
    });
  }
  const lines: Record<string, PayrollLine> = {};
  for (const r of rows) if (r.line.gross > 0 || r.line.principal > 0) lines[String(r.slot.no)] = r.line;
  return {
    rows,
    lines,
    totals: {
      gross: rows.reduce((s, r) => s + r.line.gross, 0),
      deduction: rows.reduce((s, r) => s + r.line.principal + r.line.lateFee, 0),
      net: rows.reduce((s, r) => s + r.line.net, 0),
      tax: rows.reduce((s, r) => s + r.taxThisRound, 0),
    },
    denominationTotals: sumDenominationCounts(rows.map((r) => r.split)),
    hasSplitError: rows.some((r) => !r.split.ok),
  };
}
