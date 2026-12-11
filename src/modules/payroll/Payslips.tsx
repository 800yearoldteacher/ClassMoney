// 급여명세서(학생에게 나눠 주는 작은 종이): A4 세로 한 장에 6명, 잘라서 씁니다.
import type { ClassDoc } from '../../data/types';
import { formatKoreanDate, type ISODate } from '../../domain/dates';
import type { PayrollRow } from './compute';

export function Payslips({ cls, dueDate, rows }: { cls: ClassDoc; dueDate: ISODate; rows: PayrollRow[] }) {
  const pages: PayrollRow[][] = [];
  for (let i = 0; i < rows.length; i += 6) pages.push(rows.slice(i, i + 6));
  const unit = cls.currency;
  return (
    <div>
      {pages.map((page, pi) => (
        <div key={pi} className="print-page slip-grid">
          {page.map((r) => {
            const deduct = r.line.principal + r.line.lateFee;
            return (
              <div key={r.slot.no} className="slip">
                <div className="slip-head">
                  <b>{cls.name} 급여명세서</b>
                  <span>{formatKoreanDate(dueDate)}</span>
                </div>
                <div className="slip-who">
                  <b>{r.slot.no}번</b> {r.slot.nickname}
                  <span className="slip-job">{r.job ? `${r.job.icon} ${r.job.name}` : r.unemployment ? '직업 없음 · 실업급여' : '직업 없음'}</span>
                </div>
                <table>
                  <tbody>
                    <tr>
                      <th>{r.unemployment ? '실업급여' : '월급'}</th>
                      <td>
                        {r.line.gross} {unit}
                      </td>
                    </tr>
                    {deduct > 0 && (
                      <tr>
                        <th>밀린 세금 떼기</th>
                        <td>
                          − {r.line.principal} {unit}
                          {r.line.lateFee > 0 && (
                            <div className="small">
                              (연체료 − {r.line.lateFee} {unit})
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                    <tr className="slip-net">
                      <th>받는 돈</th>
                      <td>
                        {r.line.net} {unit}
                      </td>
                    </tr>
                    {r.taxThisRound > 0 && (
                      <tr>
                        <th>이번에 낼 세금</th>
                        <td>
                          {r.taxThisRound} {unit}
                        </td>
                      </tr>
                    )}
                    {r.taxThisRound > 0 && (
                      <tr>
                        <th>세금 내고 남는 돈</th>
                        <td>
                          {r.line.net - r.taxThisRound} {unit}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
                <div className="slip-sign">받은 사람 확인 ( &nbsp; &nbsp; &nbsp; &nbsp; )</div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
