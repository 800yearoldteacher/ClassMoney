// 학생 계정(가입 요청 승인·PIN 초기화)과 교사 화면이 열려 있는 동안의 자동 맞추기
import { useEffect, useMemo } from 'react';
import { slotLabel, type ClassData } from '../../app/classData';
import { useList, useRepo } from '../../app/session';
import { StudentRepo } from '../../data/studentRepo';
import { STARTER_TEMPLATE } from '../../data/template';
import { CreditRepo } from '../../data/creditRepo';
import { todaySeoul } from '../../domain/dates';
import type { CreditSummary } from '../../data/types';
import type { JoinRequest, MemberDoc } from '../../data/types';
import { useAction, useToast } from '../../ui/components';
import { feedback } from '../../ui/feedback';

/**
 * 교사 화면이 열려 있는 동안: 학급 코드 공개 문서와 학생 계정의 모듈 권한을 지금 설정에 맞춥니다.
 * (서버 예약 실행이 없으므로 교사 화면이 맞추는 역할을 합니다. 바뀐 것이 있을 때만 씁니다.)
 */
export function StudentSync({ data }: { data: ClassData }) {
  const repo = useRepo();
  const sr = useMemo(() => new StudentRepo(repo), [repo]);
  const members = useList<MemberDoc>(repo.path('members'));
  const cls = data.cls;
  const slotKey = JSON.stringify(data.slots.map((s) => [s.no, s.uid, s.status, s.jobId]));
  const modKey = JSON.stringify(data.modules.map((m) => [m.type, m.placement, m.jobIds]));
  useEffect(() => {
    if (!cls) return;
    sr.syncClassCode(cls, data.slots).catch((e) => console.error('학급 코드 맞추기 실패', e));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sr, cls?.classCode, cls?.name, cls?.studentCount, slotKey]);
  // 새 버전에서 생긴 모듈(주식·보험·경매·신용등급 등)이 학급에 없으면 꺼진 상태로 만들어 둡니다.
  const modTypes = data.modules.map((m) => m.type).join(',');
  useEffect(() => {
    if (!cls || data.loading) return;
    repo.ensureModules(data.modules, STARTER_TEMPLATE.modules).catch((e) => console.error('모듈 추가 실패', e));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repo, !!cls, data.loading, modTypes]);
  // 신용등급: 모듈이 켜져 있으면 하루 한 번 다시 계산합니다(학급·학생 화면은 결과 문서만 읽음).
  const creditOn = data.modules.some((m) => m.type === 'credit' && m.placement !== 'off');
  useEffect(() => {
    if (!creditOn) return;
    const cr = new CreditRepo(repo);
    repo.store
      .get<CreditSummary>(cr.summaryPath)
      .then((s) => (!s || s.to < todaySeoul() ? cr.compute() : null))
      .catch((e) => console.error('신용등급 계산 실패', e));
  }, [repo, creditOn]);
  useEffect(() => {
    if (members.loading) return;
    sr.syncModuleRoles(members.data, data.slots, data.modules).catch((e) => console.error('모듈 권한 맞추기 실패', e));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sr, members.data, members.loading, slotKey, modKey]);
  return null;
}

/** 학생·직업 화면 위쪽: 학생 가입 요청 */
export function JoinRequestsPanel({ data }: { data: ClassData }) {
  const repo = useRepo();
  const toast = useToast();
  const { busy, run } = useAction();
  const sr = useMemo(() => new StudentRepo(repo), [repo]);
  const joins = useList<JoinRequest>(repo.path('joins'));
  const cls = data.cls!;
  const linked = data.slots.filter((s) => s.uid).length;
  const base = `${location.origin}${location.pathname}#/student`;
  return (
    <div className="panel">
      <h2>📱 학생 계정</h2>
      <p className="small muted" style={{ marginTop: 0 }}>
        학생은 자기 기기에서 <b>{base}</b> 에 들어가 학급 코드 <b style={{ fontSize: '1.2em', letterSpacing: '0.1em' }}>{cls.classCode}</b>를 넣고, 자기 번호·별명·PIN
        4자리를 정해 가입합니다. 선생님이 여기서 승인하면 연결됩니다. 연결된 학생 {linked}명.
        {cls.mode !== 'digital' && ' (지금은 실물 모드라 통장 잔액은 쓰지 않고, 담당 직업 판만 학생 기기에서 열 수 있습니다.)'}
      </p>
      {joins.data.length === 0 ? (
        <p className="muted small" style={{ margin: 0 }}>
          기다리는 가입 요청이 없습니다.
        </p>
      ) : (
        <table className="grid">
          <tbody>
            {joins.data
              .sort((a, b) => a.slotNo - b.slotNo)
              .map((j) => {
                const slot = data.slotMap.get(j.slotNo);
                return (
                  <tr key={j.id}>
                    <td>
                      <b>{j.slotNo}번</b> {j.nickname}
                      {slot?.uid && <div className="small" style={{ color: 'var(--arrears)' }}>이 번호에는 이미 연결된 계정이 있습니다. 승인하면 바뀝니다.</div>}
                      {slot?.nickname && slot.nickname !== j.nickname && <div className="small muted">지금 별명: {slot.nickname} → {j.nickname || '(그대로)'}</div>}
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button
                        className="btn sm green"
                        disabled={busy}
                        onClick={() =>
                          run(async () => {
                            await sr.approve(j.id, j, cls, data.modules);
                            feedback('ok');
                            toast.done(`${j.slotNo}번을 연결했습니다.`);
                          })
                        }
                      >
                        승인
                      </button>{' '}
                      <button className="btn sm" disabled={busy} onClick={() => confirm(`${j.slotNo}번 가입 요청을 거절할까요?`) && run(() => sr.reject(j.id))}>
                        거절
                      </button>
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      )}
    </div>
  );
}

/** 번호 칸 표의 '계정' 칸: 연결 표시와 PIN 초기화 */
export function AccountCell({ data, no }: { data: ClassData; no: number }) {
  const repo = useRepo();
  const toast = useToast();
  const { busy, run } = useAction();
  const slot = data.slotMap.get(no);
  if (!slot?.uid) return <span className="muted small">없음</span>;
  return (
    <span className="row" style={{ gap: '0.3em', flexWrap: 'nowrap' }}>
      <span className="badge paid">연결</span>
      <button
        className="btn sm"
        disabled={busy}
        title="PIN을 잊었을 때: 연결을 풀고, 학생이 새 PIN으로 다시 가입합니다(통장·직업은 그대로)."
        onClick={() =>
          confirm(`${slotLabel(slot, no)}의 PIN을 초기화할까요?\n\n연결이 풀리고, 학생이 같은 번호로 새 PIN을 정해 다시 가입하면 승인해 주면 됩니다. 통장·직업·별명은 그대로입니다.`) &&
          run(async () => {
            await new StudentRepo(repo).disconnect(no, data.cls!);
            toast.done(`${no}번 연결을 풀었습니다. 학생에게 다시 가입하라고 알려 주세요.`);
          })
        }
      >
        PIN 초기화
      </button>
    </span>
  );
}
