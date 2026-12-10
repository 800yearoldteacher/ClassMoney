// 인쇄물: 자리 계약서, 성실 납세 확인증(급여명세서는 월급날 정산표에서 인쇄)
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { slotLabel, type ClassData } from '../../app/classData';
import { useRepo } from '../../app/session';
import { todaySeoul, type ISODate } from '../../domain/dates';
import { seatRent, seatSalePrice } from '../../domain/seats';
import type { ArrearsDoc, ClassDoc, Seat, SeatMapDoc, Slot } from '../../data/types';
import { useSeatMap } from '../../modules/seats/SeatsTeacher';
import { useToast } from '../../ui/components';
import { koreanDate, printElement } from '../../ui/print';

export function PrintsPage({ data }: { data: ClassData }) {
  return (
    <div>
      <h1>🖨️ 인쇄물</h1>
      <div className="panel">
        <h2>🧾 급여명세서</h2>
        <p className="muted" style={{ margin: 0 }}>
          학생마다 월급·뗀 세금·받는 돈을 적은 작은 종이입니다(A4 한 장에 6명). <Link to="/teacher/payroll">월급날 정산표</Link>에서 회차를 고른 뒤 [급여명세서 인쇄]를 누릅니다.
        </p>
      </div>
      <SeatContracts data={data} />
      <TaxCertificates data={data} />
    </div>
  );
}

// ── 자리 계약서 ──────────────────────────────────────────

interface ContractRow {
  seatId: string;
  seat: Seat;
  kind: 'lease' | 'deed';
}

function SeatContracts({ data }: { data: ClassData }) {
  const cls = data.cls!;
  const { map, loading } = useSeatMap();
  const rows = useMemo<ContractRow[]>(() => {
    const out: ContractRow[] = [];
    for (const [seatId, seat] of Object.entries(map.seats)) {
      if (seat.tenant !== null) out.push({ seatId, seat, kind: 'lease' });
      if (seat.owner !== null) out.push({ seatId, seat, kind: 'deed' });
    }
    return out.sort((a, b) => a.seat.no - b.seat.no || (a.kind === 'deed' ? -1 : 1));
  }, [map.seats]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const key = (r: ContractRow) => `${r.kind}:${r.seatId}`;
  useEffect(() => setPicked(new Set(rows.map(key))), [rows]);
  if (loading) return null;
  const chosen = rows.filter((r) => picked.has(key(r)));
  return (
    <div className="panel">
      <h2>📜 자리 계약서</h2>
      <p className="muted small" style={{ marginTop: 0 }}>
        세입자가 있는 자리는 <b>임대 계약서</b>, 학생이 산 자리는 <b>자리 소유 증서</b>가 나옵니다(A4 한 장에 2장). 계약 기간은 임대료 주기와 같습니다.
      </p>
      {rows.length === 0 ? (
        <p className="muted">아직 세입자나 학생 주인이 있는 자리가 없습니다. 자리 메뉴에서 먼저 정해 주세요.</p>
      ) : (
        <>
          <div className="row" style={{ gap: '0.3em', flexWrap: 'wrap' }}>
            {rows.map((r) => (
              <label key={key(r)} className="chip-check">
                <input
                  type="checkbox"
                  checked={picked.has(key(r))}
                  onChange={(e) => {
                    const n = new Set(picked);
                    if (e.target.checked) n.add(key(r));
                    else n.delete(key(r));
                    setPicked(n);
                  }}
                />
                {r.seat.no}번 {r.kind === 'lease' ? `임대(${nick(data, r.seat.tenant)})` : `소유(${nick(data, r.seat.owner)})`}
              </label>
            ))}
          </div>
          <div className="row end" style={{ marginTop: '0.6em' }}>
            <button className="btn primary" disabled={!chosen.length} onClick={() => printElement(<ContractPages cls={cls} map={map} rows={chosen} slotMap={data.slotMap} />, 'portrait')}>
              🖨️ {chosen.length}장 인쇄
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function nick(data: ClassData, no: number | null) {
  return no === null ? '나라' : slotLabel(data.slotMap.get(no), no);
}

function pairs<T>(list: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += 2) out.push(list.slice(i, i + 2));
  return out;
}

function ContractPages({ cls, map, rows, slotMap }: { cls: ClassDoc; map: SeatMapDoc; rows: ContractRow[]; slotMap: Map<number, Slot> }) {
  const who = (no: number | null) => (no === null ? `${cls.name}(나라)` : slotLabel(slotMap.get(no), no));
  return (
    <div>
      {pairs(rows).map((page, i) => (
        <div key={i} className="print-page cert-pair">
          {page.map((r) => {
            const rent = seatRent(r.seat, map, cls.minUnit, cls.rounding);
            const sale = seatSalePrice(rent, map.saleMultiplier, cls.minUnit, cls.rounding);
            return r.kind === 'lease' ? (
              <div key={`l${r.seatId}`} className="cert">
                <h2>자리 임대 계약서</h2>
                <table className="cert-table">
                  <tbody>
                    <tr>
                      <th>자리</th>
                      <td>{r.seat.no}번 자리</td>
                    </tr>
                    <tr>
                      <th>빌려주는 사람(집주인)</th>
                      <td>{who(r.seat.owner)}</td>
                    </tr>
                    <tr>
                      <th>빌리는 사람(세입자)</th>
                      <td>{who(r.seat.tenant)}</td>
                    </tr>
                    <tr>
                      <th>임대료</th>
                      <td>
                        {rent} {cls.currency} (임대료 내는 날마다)
                      </td>
                    </tr>
                    <tr>
                      <th>계약 기간</th>
                      <td>다음 임대료 내는 날까지(다시 계약할 수 있습니다)</td>
                    </tr>
                  </tbody>
                </table>
                <ol className="cert-rules">
                  <li>세입자는 임대료를 날짜에 맞춰 냅니다.</li>
                  <li>세입자는 자리를 깨끗하게 씁니다.</li>
                  <li>약속을 지키지 않으면 선생님과 함께 이야기합니다.</li>
                </ol>
                <p className="cert-date">{koreanDate()}</p>
                <div className="cert-signs">
                  <span>집주인 ____________ (서명)</span>
                  <span>세입자 ____________ (서명)</span>
                </div>
              </div>
            ) : (
              <div key={`d${r.seatId}`} className="cert">
                <h2>자리 소유 증서</h2>
                <p className="cert-body">
                  <b>{who(r.seat.owner)}</b> 학생은 <b>{r.seat.no}번 자리</b>의 주인임을 증명합니다.
                </p>
                <table className="cert-table">
                  <tbody>
                    <tr>
                      <th>지금 자리 값(매매가)</th>
                      <td>
                        {sale} {cls.currency}
                      </td>
                    </tr>
                    <tr>
                      <th>빌려줄 때 임대료</th>
                      <td>
                        {rent} {cls.currency}
                      </td>
                    </tr>
                  </tbody>
                </table>
                <ol className="cert-rules">
                  <li>주인은 자리에 직접 앉거나 다른 친구에게 빌려줄 수 있습니다.</li>
                  <li>자리를 팔거나 빌려줄 때는 계약서를 씁니다.</li>
                </ol>
                <p className="cert-date">{koreanDate()}</p>
                <div className="cert-signs">
                  <span>{cls.name} 대표 ____________</span>
                  <span>주인 ____________ (서명)</span>
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

// ── 성실 납세 확인증 ─────────────────────────────────────

function TaxCertificates({ data }: { data: ClassData }) {
  const repo = useRepo();
  const toast = useToast();
  const cls = data.cls!;
  const [from, setFrom] = useState<ISODate>((cls.createdAt?.slice(0, 10) as ISODate) || todaySeoul());
  const [to, setTo] = useState<ISODate>(todaySeoul());
  const [late, setLate] = useState<Map<number, number> | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const students = data.slots;

  // 기간 안에 생긴 체납(늦게 낸 세금)을 한 번 읽어 학생별로 셉니다.
  const check = async () => {
    try {
      const list = await repo.store.list<ArrearsDoc>(repo.path('arrears'), {
        where: [
          { field: 'since', op: '>=', value: from },
          { field: 'since', op: '<=', value: to },
        ],
      });
      const m = new Map<number, number>();
      for (const a of list) if (!a.cancelledAt) m.set(a.slotNo, (m.get(a.slotNo) ?? 0) + 1);
      setLate(m);
      setPicked(new Set(students.filter((s) => !m.get(s.no)).map((s) => s.no)));
    } catch (e) {
      toast.fail(e);
    }
  };

  const chosen = students.filter((s) => picked.has(s.no));
  return (
    <div className="panel">
      <h2>🏅 성실 납세 확인증</h2>
      <p className="muted small" style={{ marginTop: 0 }}>
        기간 동안 세금을 밀리지 않은 학생에게 주는 확인증입니다(A4 한 장에 2장). [학생 찾기]를 누르면 밀린 적 없는 학생이 자동으로 골라집니다. 직접 더하거나 뺄 수도 있습니다.
      </p>
      <div className="row">
        <label className="field" style={{ margin: 0 }}>
          <span>시작일</span>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value as ISODate)} />
        </label>
        <label className="field" style={{ margin: 0 }}>
          <span>끝날</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value as ISODate)} />
        </label>
        <button className="btn" style={{ alignSelf: 'flex-end' }} onClick={check}>
          🔍 학생 찾기
        </button>
      </div>
      {late && (
        <>
          <div className="row" style={{ gap: '0.3em', flexWrap: 'wrap', marginTop: '0.6em' }}>
            {students.map((s) => (
              <label key={s.no} className="chip-check">
                <input
                  type="checkbox"
                  checked={picked.has(s.no)}
                  onChange={(e) => {
                    const n = new Set(picked);
                    if (e.target.checked) n.add(s.no);
                    else n.delete(s.no);
                    setPicked(n);
                  }}
                />
                {slotLabel(s, s.no)}
                {late.get(s.no) ? <span className="small" style={{ color: 'var(--arrears)' }}> (밀림 {late.get(s.no)}번)</span> : null}
              </label>
            ))}
          </div>
          <div className="row end" style={{ marginTop: '0.6em' }}>
            <button className="btn primary" disabled={!chosen.length} onClick={() => printElement(<TaxCertPages cls={cls} issuer={data.modules.find((m) => m.type === 'tax')?.label ?? ''} students={chosen} from={from} to={to} />, 'portrait')}>
              🖨️ {chosen.length}장 인쇄
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function TaxCertPages({ cls, issuer, students, from, to }: { cls: ClassDoc; issuer: string; students: Slot[]; from: ISODate; to: ISODate }) {
  return (
    <div>
      {pairs(students).map((page, i) => (
        <div key={i} className="print-page cert-pair">
          {page.map((s) => (
            <div key={s.no} className="cert award">
              <div className="award-badge">🏅</div>
              <h2>성실 납세 확인증</h2>
              <p className="award-name">
                {s.no}번 <b>{s.nickname || ''}</b>
              </p>
              <p className="cert-body">
                위 국민은 {koreanDate(from)}부터 {koreanDate(to)}까지 세금을 날짜에 맞춰 성실하게 내어, {cls.name}를 튼튼하게 만드는 데 힘썼으므로 이 확인증을 드립니다.
              </p>
              <p className="cert-date">{koreanDate()}</p>
              <p className="award-from">
                {cls.name} {issuer}
              </p>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
