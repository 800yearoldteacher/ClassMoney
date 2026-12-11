// 학생 화면의 4단계 카드: 내 주식(시세 포함), 내 보험, 내 신용등급
import type { ClassData } from '../../app/classData';
import { useDoc, useList, useRepo } from '../../app/session';
import { ChangeTag, portfolio, useMarket } from '../../modules/stock/StockBoard';
import { PolicyCard } from '../../modules/insurance/InsuranceBoard';
import { MyCredit } from '../../modules/credit/CreditBoard';
import { policyState } from '../../data/insuranceRepo';
import { todaySeoul } from '../../domain/dates';
import type { InsurancePolicy, StockHolding } from '../../data/types';
import { Icon } from '../../ui/icons';

function moduleOn(data: ClassData, type: string) {
  return data.modules.find((m) => m.type === type && m.placement !== 'off');
}

export function StudentExtras({ data, slotNo }: { data: ClassData; slotNo: number }) {
  return (
    <>
      {moduleOn(data, 'stock') && <MyStocks data={data} slotNo={slotNo} />}
      {moduleOn(data, 'insurance') && <MyInsurance data={data} slotNo={slotNo} />}
      {moduleOn(data, 'credit') && <MyCredit slotNo={slotNo} label={moduleOn(data, 'credit')!.label} />}
    </>
  );
}

function MyStocks({ data, slotNo }: { data: ClassData; slotNo: number }) {
  const repo = useRepo();
  const { stocks } = useMarket();
  const h = useDoc<StockHolding>(repo.path('stockHoldings', slotNo)).data ?? undefined;
  const mod = moduleOn(data, 'stock')!;
  const cls = data.cls!;
  const p = portfolio(h, stocks);
  const mine = stocks.filter((s) => (h?.positions[s.id]?.qty ?? 0) > 0);
  if (stocks.length === 0) return null;
  return (
    <div className="panel">
      <h2>
        <Icon value={mod.icon} /> 내 주식
      </h2>
      {mine.length === 0 ? (
        <p className="muted" style={{ marginTop: 0 }}>
          아직 가진 주식이 없어요.
        </p>
      ) : (
        <>
          <p style={{ marginTop: 0 }}>
            지금 값어치 <b style={{ fontSize: '1.4rem' }}>{p.value}</b>
            {cls.currency} ·{' '}
            <b style={{ color: p.profit > 0 ? 'var(--up)' : p.profit < 0 ? 'var(--down)' : undefined }}>
              {p.profit > 0 ? `${p.profit}${cls.currency} 벌었어요` : p.profit < 0 ? `${-p.profit}${cls.currency} 잃었어요` : '본전이에요'}
            </b>
          </p>
          <table className="grid">
            <tbody>
              {mine.map((s) => (
                <tr key={s.id}>
                  <td>
                    <Icon value={s.icon} /> {s.name}
                  </td>
                  <td className="r">{h!.positions[s.id].qty}주</td>
                  <td className="r">
                    {s.price}
                    {cls.currency}
                  </td>
                  <td>
                    <ChangeTag s={s} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <p className="small muted" style={{ marginBottom: 0 }}>
        주식을 사고팔려면 {mod.label} 담당 친구나 선생님께 말해요.
      </p>
    </div>
  );
}

function MyInsurance({ data, slotNo }: { data: ClassData; slotNo: number }) {
  const repo = useRepo();
  const mod = moduleOn(data, 'insurance')!;
  const list = useList<InsurancePolicy>(repo.path('insurancePolicies'), {
    where: [
      { field: 'slotNo', op: '==', value: slotNo },
      { field: 'status', op: '==', value: 'active' },
    ],
  });
  const today = todaySeoul();
  const live = list.data.filter((p) => policyState(p, today) === 'active');
  return (
    <div className="panel">
      <h2>
        <Icon value={mod.icon} /> 내 보험
      </h2>
      {live.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>
          가입한 보험이 없어요. 가입하려면 {mod.label} 담당 친구나 선생님께 말해요.
        </p>
      ) : (
        <div className="stack">
          {live.map((p) => (
            <PolicyCard key={p.id} p={p} data={data} />
          ))}
        </div>
      )}
    </div>
  );
}
