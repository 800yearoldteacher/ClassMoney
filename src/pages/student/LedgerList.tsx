// 학생 한 명의 거래 내역(최근 것부터, 필요할 때만 페이지 단위로 읽음)
import { useEffect, useMemo, useState } from 'react';
import { useRepo } from '../../app/session';
import { StudentRepo } from '../../data/studentRepo';
import type { WithId } from '../../data/store';
import type { LedgerEntry, LedgerType } from '../../data/types';
import { formatKoreanDate } from '../../domain/dates';
import { useToast } from '../../ui/components';

const TYPE_LABEL: Partial<Record<LedgerType, string>> = {
  salary: '월급',
  tax: '세금',
  tax_arrears: '밀린 세금',
  late_fee: '연체료',
  bank_deposit: '저축',
  bank_payout: '저축 찾음',
  bank_interest: '이자',
  snack_sale: '간식',
  snack_vat: '간식소 부가세',
  seat_sale: '자리 삼',
  rent: '임대료',
  rent_late_fee: '임대료 연체료',
  rent_p2p: '임대료',
  adjust: '선생님',
  stock_buy: '주식 삼',
  stock_sell: '주식 팖',
  stock_fee: '주식 수수료',
  unemployment: '실업급여',
  insurance_premium: '보험료',
  insurance_payout: '보험금',
  auction: '자리 경매',
  reversal: '취소',
};

export function LedgerList({ slotNo, unit, refreshKey }: { slotNo: number; unit: string; refreshKey?: unknown }) {
  const repo = useRepo();
  const toast = useToast();
  const sr = useMemo(() => new StudentRepo(repo), [repo]);
  const [n, setN] = useState(20);
  const [list, setList] = useState<WithId<LedgerEntry>[] | null>(null);
  useEffect(() => {
    let alive = true;
    sr.recentLedger(slotNo, n)
      .then((l) => alive && setList(l))
      .catch((e) => toast.fail(e));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sr, slotNo, n, refreshKey]);
  if (!list) return <p className="muted">불러오는 중…</p>;
  if (!list.length) return <p className="muted">아직 거래가 없습니다.</p>;
  const me = `slot:${slotNo}`;
  return (
    <div>
      <ul className="ledger-list">
        {list.map((e) => {
          const plus = e.to === me;
          return (
            <li key={e.id}>
              <span className="ledger-date">{formatKoreanDate(e.date, false)}</span>
              <span className="ledger-memo">
                <b>{TYPE_LABEL[e.type] ?? e.type}</b> {e.memo}
              </span>
              <span className={`ledger-amt ${plus ? 'plus' : 'minus'}`}>
                {plus ? '+' : '−'}
                {e.amount}
                <small> {unit}</small>
              </span>
            </li>
          );
        })}
      </ul>
      {list.length >= n && (
        <button className="btn sm" onClick={() => setN(n + 20)}>
          더 보기
        </button>
      )}
    </div>
  );
}
