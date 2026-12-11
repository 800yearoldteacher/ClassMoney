// 임대료 판(다했어요판 방식) + 임대료 관리(밀린 임대료, 계약 현황)
import { useEffect, useMemo, useState } from 'react';
import { actorLabel, slotLabel, type ClassData } from '../../app/classData';
import { useDoc, useList, useRepo } from '../../app/session';
import { formatKoreanDate, todaySeoul } from '../../domain/dates';
import { seatRent } from '../../domain/seats';
import { DEFAULT_RENT_CONFIG, RENT_SCHEDULE_ID, RentRepo } from '../../data/moduleRepos';
import type { WithId } from '../../data/store';
import type { Actor, InterestPolicyDoc, RentConfig, RentTransfer, RoundDoc, RoundItemStatus, RoundsMeta } from '../../data/types';
import { useAction, useToast } from '../../ui/components';
import { feedback } from '../../ui/feedback';
import { useSeatMap } from '../seats/SeatsTeacher';

export function useRent() {
  const repo = useRepo();
  const rent = useMemo(() => new RentRepo(repo), [repo]);
  const cfgDoc = useDoc<RentConfig>(rent.configPath);
  const cfg: RentConfig = { ...DEFAULT_RENT_CONFIG, ...(cfgDoc.data ?? {}) };
  const policy = useDoc<InterestPolicyDoc>(cfg.lateFeeOn && cfg.lateFeePolicyId ? repo.path('interestPolicies', cfg.lateFeePolicyId) : null);
  return { rent, cfg, policy: cfg.lateFeeOn ? policy.data : null, loading: cfgDoc.loading };
}

type Tab = 'round' | 'arrears' | 'contracts';

export function RentBoard({ data, actor }: { data: ClassData; actor: Actor }) {
  const repo = useRepo();
  const meta = useDoc<RoundsMeta>(repo.path('meta', 'rounds'));
  const ctx = useRent();
  const [tab, setTab] = useState<Tab>('round');
  const rid = meta.data?.currentRent?.[RENT_SCHEDULE_ID];
  const recent = meta.data?.recentRent ?? [];
  return (
    <div>
      <div className="row" style={{ marginBottom: '1em' }}>
        <button className={`btn big ${tab === 'round' ? 'primary' : ''}`} onClick={() => setTab('round')}>
          🏠 이번 임대료
        </button>
        <button className={`btn big ${tab === 'arrears' ? 'primary' : ''}`} onClick={() => setTab('arrears')}>
          ⏰ 밀린 임대료
        </button>
        <button className={`btn big ${tab === 'contracts' ? 'primary' : ''}`} onClick={() => setTab('contracts')}>
          📄 계약 현황
        </button>
      </div>
      {tab === 'round' &&
        (rid ? (
          <RoundBoard rid={rid} data={data} actor={actor} ctx={ctx} />
        ) : (
          !meta.loading && (
            <div className="panel" style={{ textAlign: 'center' }}>
              <h2>아직 걷을 임대료가 없습니다</h2>
              <p className="muted">임대료 걷는 날이 되면 나라 자리를 빌린 학생 카드가 나타납니다.</p>
            </div>
          )
        ))}
      {tab === 'arrears' && <ArrearsList rids={recent.filter((r) => r !== rid).slice(-12)} data={data} actor={actor} ctx={ctx} />}
      {tab === 'contracts' && <Contracts data={data} />}
    </div>
  );
}

function RoundBoard({ rid, data, actor, ctx }: { rid: string; data: ClassData; actor: Actor; ctx: ReturnType<typeof useRent> }) {
  const repo = useRepo();
  const toast = useToast();
  const { data: round } = useDoc<RoundDoc>(repo.path('rounds', rid));
  const [pending, setPending] = useState<number | null>(null);
  const cls = data.cls!;
  if (!round) return null;
  const items = Object.entries(round.items)
    .map(([k, v]) => ({ no: Number(k), ...v }))
    .sort((a, b) => a.no - b.no);
  const expected = items.reduce((s, i) => s + i.amount, 0);
  const collected = items.filter((i) => i.status === 'paid').reduce((s, i) => s + i.amount, 0);
  const notYet = items.filter((i) => i.status === 'due').length;
  const arrears = items.filter((i) => i.status === 'arrears').length;

  const mark = async (no: number, status: RoundItemStatus, prev: RoundItemStatus) => {
    if (pending !== null) return;
    setPending(no);
    try {
      await ctx.rent.mark(rid, no, status, actor);
      feedback(status === 'paid' ? 'ok' : status === 'arrears' ? 'warn' : 'undo');
      const who = slotLabel(data.slotMap.get(no), no);
      toast.done(status === 'paid' ? `${who} 임대료 냄` : status === 'arrears' ? `${who} 못 냄` : `${who} 처음으로 되돌림`, status === 'due' ? undefined : () => ctx.rent.mark(rid, no, prev, actor));
    } catch (e) {
      toast.fail(e);
    } finally {
      setPending(null);
    }
  };

  return (
    <div>
      <div className="row" style={{ marginBottom: '0.8em' }}>
        <h2 style={{ margin: 0 }}>{formatKoreanDate(round.dueDate)} 임대료</h2>
        <span className="badge">{ctx.cfg.includeTreasury ? '나라 금고에 들어감' : '따로 모음'}</span>
      </div>
      <div className="stats" style={{ marginBottom: '1em' }}>
        <div className="stat">
          <div className="label">걷을 돈</div>
          <div className="value">{expected}</div>
        </div>
        <div className="stat paid">
          <div className="label">걷은 돈</div>
          <div className="value">{collected}</div>
        </div>
        <div className="stat wait">
          <div className="label">아직 안 냄</div>
          <div className="value">{notYet}명</div>
        </div>
        <div className="stat arrears">
          <div className="label">못 냄</div>
          <div className="value">{arrears}명</div>
        </div>
      </div>
      {items.length === 0 && <div className="panel muted">이번 회차에 나라 자리를 빌린 학생이 없습니다.</div>}
      <div className="card-grid">
        {items.map((i) => {
          const slot = data.slotMap.get(i.no);
          const stateText = i.status === 'paid' ? '✔ 냈어요' : i.status === 'arrears' ? '✖ 못 냄' : '';
          return (
            <div
              key={i.no}
              role="button"
              tabIndex={0}
              aria-label={`${slotLabel(slot, i.no)} ${i.amount}${cls.currency} ${stateText || '안 냄'}`}
              className={`s-card ${i.status === 'paid' ? 'paid' : i.status === 'arrears' ? 'arrears' : ''}`}
              style={{ opacity: pending === i.no ? 0.6 : 1 }}
              onClick={() => i.status === 'due' && void mark(i.no, 'paid', 'due')}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && i.status === 'due' && void mark(i.no, 'paid', 'due')}
            >
              <span className="no">{i.no}번</span>
              <span className="nick">{slot?.nickname || '　'}</span>
              <span className="amt">
                {i.amount}
                <span style={{ fontSize: '0.75em' }}>{cls.currency}</span>
              </span>
              <span className="state">{stateText || '　'}</span>
              <div className="row" style={{ gap: '0.3em', marginTop: '0.3em' }} onClick={(e) => e.stopPropagation()}>
                {i.status === 'due' ? (
                  <button className="btn sm danger" onClick={() => void mark(i.no, 'arrears', 'due')}>
                    못 냄
                  </button>
                ) : (
                  <button className="btn sm" onClick={() => void mark(i.no, 'due', i.status)} aria-label="처음으로 되돌리기">
                    ↩
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <p className="muted small" style={{ marginTop: '1em' }}>
        카드를 누르면 <b>냈어요</b>입니다. 다음 회차가 시작될 때까지 표시하지 않은 친구는 자동으로 '못 냄'이 되고, '⏰ 밀린 임대료'에서 나중에 받을 수 있습니다.
      </p>
    </div>
  );
}

function ArrearsList({ rids, data, actor, ctx }: { rids: string[]; data: ClassData; actor: Actor; ctx: ReturnType<typeof useRent> }) {
  const repo = useRepo();
  const toast = useToast();
  const { busy, run } = useAction();
  const [rounds, setRounds] = useState<WithId<RoundDoc>[] | null>(null);
  const [tick, setTick] = useState(0);
  const key = rids.join(',');
  useEffect(() => {
    let alive = true;
    Promise.all(rids.map((r) => repo.store.get<RoundDoc>(repo.path('rounds', r))))
      .then((list) => alive && setRounds(list.filter((x): x is WithId<RoundDoc> => !!x)))
      .catch((e) => toast.fail(e));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repo, key, tick]);
  const cls = data.cls!;
  const today = todaySeoul();
  if (!rounds) return <p className="muted">불러오는 중…</p>;
  const rows = rounds
    .flatMap((r) =>
      Object.entries(r.items)
        .filter(([, it]) => it.status === 'arrears' || (it.status === 'paid' && (it.lateFee ?? 0) > 0))
        .map(([k, it]) => ({ round: r, no: Number(k), item: it })),
    )
    .sort((a, b) => a.round.dueDate.localeCompare(b.round.dueDate) || a.no - b.no);
  const open = rows.filter((r) => r.item.status === 'arrears');
  return (
    <div className="panel">
      <h2>밀린 임대료 ({open.length}건)</h2>
      {ctx.cfg.lateFeeOn && ctx.policy && <p className="small muted">연체료를 켰습니다. 늦게 받으면 연체료가 함께 붙습니다.</p>}
      {rows.length === 0 && <p className="muted">밀린 임대료가 없습니다.</p>}
      {rows.map(({ round, no, item }) => {
        const fee = RentRepo.previewLateFee(item, round.dueDate, ctx.policy, cls.minUnit, cls.rounding, today);
        return (
          <div key={`${round.id}-${no}`} className="row" style={{ padding: '0.5em 0', borderBottom: '1px solid var(--line)' }}>
            <b>{slotLabel(data.slotMap.get(no), no)}</b>
            <span>{formatKoreanDate(round.dueDate)} 회차</span>
            <span className="num">
              {item.amount}
              {cls.currency}
            </span>
            {item.status === 'arrears' && fee > 0 && <span className="badge arrears">+ 연체료 {fee}</span>}
            {item.status === 'paid' && (
              <span className="badge paid">
                늦게 냄 (연체료 {item.lateFee}) · {actorLabel(item.by, data.slotMap)}
              </span>
            )}
            <span className="spacer" />
            {item.status === 'arrears' ? (
              <button
                className="btn green"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await ctx.rent.mark(round.id, no, 'paid', actor);
                    feedback('ok');
                    toast.done(`${slotLabel(data.slotMap.get(no), no)} 밀린 임대료 ${item.amount + fee}${cls.currency} 받음`);
                    setTick((t) => t + 1);
                  })
                }
              >
                지금 받기 {item.amount + fee}
              </button>
            ) : (
              <button
                className="btn sm"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await ctx.rent.mark(round.id, no, 'arrears', actor);
                    setTick((t) => t + 1);
                  })
                }
              >
                ↩ 되돌리기
              </button>
            )}
          </div>
        );
      })}
      <p className="muted small">최근 12회차까지 보여 줍니다.</p>
    </div>
  );
}

function Contracts({ data }: { data: ClassData }) {
  const { map, loading } = useSeatMap();
  const repo = useRepo();
  const cls = data.cls!;
  const digital = cls.mode === 'digital';
  const meta = useDoc<RoundsMeta>(repo.path('meta', 'rounds'));
  const rid = meta.data?.currentRent?.[RENT_SCHEDULE_ID] ?? null;
  // 디지털 모드: 이번 회차에 학생끼리 보낸 임대료(작은 목록)
  const transfers = useList<RentTransfer>(digital && rid ? repo.path('rentP2P') : null, { where: [{ field: 'roundId', op: '==', value: rid }] });
  const sentSeats = new Set(transfers.data.map((t) => t.seatId));
  if (loading) return <p className="muted">불러오는 중…</p>;
  const seats = Object.values(map.seats).sort((a, b) => a.no - b.no);
  const nation = seats.filter((s) => s.owner === null && s.tenant !== null);
  const between = seats.filter((s) => s.owner !== null && s.tenant !== null);
  const label = (no: number | null) => (no === null ? '' : slotLabel(data.slotMap.get(no), no));
  return (
    <div>
      <div className="panel">
        <h2>나라 자리 임대 ({nation.length})</h2>
        <p className="muted small">계약 기간은 임대료 주기와 같습니다. 이 학생들이 임대료 판에 나옵니다.</p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>자리</th>
                <th>세입자</th>
                <th>임대료</th>
              </tr>
            </thead>
            <tbody>
              {nation.map((s) => (
                <tr key={s.no}>
                  <td>{s.no}번</td>
                  <td>{label(s.tenant)}</td>
                  <td className="num">
                    {seatRent(s, map, cls.minUnit, cls.rounding)}
                    {cls.currency}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="panel">
        <h2>학생끼리 임대 ({between.length})</h2>
        <p className="muted small">
          {digital
            ? '세입자 학생이 학생용 화면의 [임대료 보내기]로 집주인 학생 통장에 보냅니다. 이번 회차에 보냈는지 여기서 확인합니다.'
            : '주인 학생에게 실물로 냅니다. 실물 모드에서는 앱에 납부를 기록하지 않습니다.'}
        </p>
        {Object.entries(map.seats)
          .filter(([, s]) => s.owner !== null && s.tenant !== null)
          .sort((a, b) => a[1].no - b[1].no)
          .map(([id, s]) => (
            <p key={id} className="small">
              {s.no}번 자리: {label(s.owner)} ← {label(s.tenant)} · {seatRent(s, map, cls.minUnit, cls.rounding)}
              {cls.currency}
              {digital && rid && (sentSeats.has(id) ? <span className="badge paid" style={{ marginLeft: 6 }}>이번 회차 보냄</span> : <span className="badge wait" style={{ marginLeft: 6 }}>아직</span>)}
            </p>
          ))}
      </div>
    </div>
  );
}
