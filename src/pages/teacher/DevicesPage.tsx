// 학급 기기 계정 만들기(온라인) / 백업 내보내기·가져오기(시험판)
import { useRef, useState } from 'react';
import type { ClassData } from '../../app/classData';
import { useList, useRepo, useSession } from '../../app/session';
import type { DeviceCredentials } from '../../data/auth';
import { todaySeoul } from '../../domain/dates';
import type { AccountIndex, MemberDoc } from '../../data/types';
import { Modal, useAction, useToast } from '../../ui/components';
import { useUsageToday } from '../../app/UsageKeeper';
import { deviceUsage, FREE_DAILY, type UsageLimit } from '../../data/usage';

export function DevicesPage({ data }: { data: ClassData }) {
  const { backend } = useSession();
  return (
    <div>
      <h1>💻 학급 기기·백업</h1>
      {backend?.store.kind === 'firestore' ? (
        <>
          <OnlineDevices />
          <UsagePanel />
        </>
      ) : (
        <LocalBackup className={data.cls?.name ?? 'class'} />
      )}
    </div>
  );
}

function OnlineDevices() {
  const { backend } = useSession();
  const repo = useRepo();
  const { busy, run } = useAction();
  const [label, setLabel] = useState('교실 PC');
  const [created, setCreated] = useState<(DeviceCredentials & { label: string }) | null>(null);
  const members = useList<MemberDoc>(repo.path('members'), { where: [{ field: 'role', op: '==', value: 'board' }] });
  return (
    <>
      <div className="panel">
        <h2>학급 기기 연결</h2>
        <p className="muted">
          교실 PC·학급 태블릿에서 쓸 <b>기기 계정</b>을 만듭니다. 만들어진 아이디와 비밀번호를 그 기기의 학급용 화면에 <b>한 번만</b> 입력해 두면 계속 로그인되어
          있습니다. 기기 계정은 국세청·은행 기록은 할 수 있지만 학급 설정은 바꿀 수 없습니다.
        </p>
        <div className="row">
          <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="기기 이름(예: 교실 PC)" />
          <button
            className="btn primary"
            disabled={busy || !label.trim()}
            onClick={() =>
              run(async () => {
                const cred = await backend!.auth.createDeviceAccount();
                const member: MemberDoc = { role: 'board', slotNo: null, moduleRoles: [], label: label.trim(), createdAt: new Date().toISOString() };
                await backend!.store.set(repo.path('members', cred.uid), member);
                const index: AccountIndex = { classId: repo.classId, role: 'board', label: label.trim() };
                await backend!.store.set(`accounts/${cred.uid}`, index);
                setCreated({ ...cred, label: label.trim() });
              })
            }
          >
            기기 계정 만들기
          </button>
        </div>
      </div>
      <div className="panel">
        <h2>연결된 기기</h2>
        {members.data.length === 0 && <p className="muted">아직 없습니다.</p>}
        {members.data.map((m) => (
          <div key={m.id} className="row" style={{ marginBottom: '0.4em' }}>
            <span className="badge paid">{m.label}</span>
            <span className="muted small">{m.createdAt.slice(0, 10)} 만듦</span>
            <span className="spacer" />
            <button
              className="btn sm danger"
              disabled={busy}
              onClick={() => {
                if (!confirm(`'${m.label}' 기기의 연결을 끊습니다. 그 기기는 더 이상 학급 데이터를 볼 수 없습니다.`)) return;
                void run(async () => {
                  await backend!.store.remove(repo.path('members', m.id));
                  await backend!.store.remove(`accounts/${m.id}`);
                });
              }}
            >
              연결 끊기
            </button>
          </div>
        ))}
      </div>
      {created && (
        <Modal title="기기 계정을 만들었습니다" onClose={() => setCreated(null)}>
          <p>
            <b>{created.label}</b>의 학급용 화면(주소 끝이 <code>#/board</code>)에서 아래 값을 입력하세요. 이 창을 닫으면 비밀번호를 다시 볼 수 없습니다.
          </p>
          <div className="panel" style={{ fontSize: '1.4rem', fontWeight: 800 }}>
            <div>
              <span className="muted small">기기 아이디 </span>
              {created.loginId}
            </div>
            <div>
              <span className="muted small">비밀번호 </span>
              {created.password}
            </div>
          </div>
          <div className="row end" style={{ marginTop: '1em' }}>
            <button className="btn primary" onClick={() => setCreated(null)}>
              입력했습니다
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}

function LocalBackup({ className }: { className: string }) {
  const { backend } = useSession();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const local = backend?.local;
  if (!local) return null;
  return (
    <>
      <div className="notice" style={{ marginBottom: '1em' }}>
        지금은 <b>시험판</b>입니다. 데이터가 이 기기의 이 브라우저에만 저장되므로, 브라우저 기록을 지우면 사라질 수 있습니다. 가끔 백업 파일을 내려받아 두세요.
        Firebase를 연결하면 여러 기기가 같은 데이터를 쓰고, 이 화면에서 학급 기기 계정을 만들 수 있습니다.
      </div>
      <div className="panel">
        <h2>백업</h2>
        <div className="row">
          <button
            className="btn primary"
            onClick={() => {
              const blob = new Blob([local.exportJSON()], { type: 'application/json' });
              const a = document.createElement('a');
              a.href = URL.createObjectURL(blob);
              a.download = `${todaySeoul()}-${className}-ClassMoney-백업.json`;
              a.click();
              URL.revokeObjectURL(a.href);
            }}
          >
            백업 파일 내려받기
          </button>
          <button className="btn" onClick={() => fileRef.current?.click()}>
            백업 파일에서 되살리기
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              if (!confirm('지금 데이터를 백업 파일의 데이터로 바꿉니다. 계속할까요?')) return;
              try {
                await local.importJSON(await f.text());
                toast.done('백업 파일에서 되살렸습니다.');
                setTimeout(() => location.reload(), 600);
              } catch (err) {
                toast.fail(err);
              }
            }}
          />
        </div>
      </div>
    </>
  );
}

/** 오늘 사용량과 알림 기준(비용 관리) */
function UsagePanel() {
  const repo = useRepo();
  const toast = useToast();
  const { busy, run } = useAction();
  const { day, limit } = useUsageToday();
  const mine = deviceUsage();
  const [edit, setEdit] = useState<UsageLimit | null>(null);
  const f = edit ?? limit;
  const pct = (v: number, max: number) => (max > 0 ? Math.round((v / max) * 100) : 0);
  return (
    <div className="panel">
      <h2>📊 오늘 데이터 사용량</h2>
      <p className="muted">
        Firebase 무료 요금제는 <b>프로젝트 전체</b>에서 하루 읽기 {FREE_DAILY.reads.toLocaleString()}회, 쓰기 {FREE_DAILY.writes.toLocaleString()}회까지
        무료입니다. 넘으면 그날은 무료 요금제에서 기능이 멈추고(돈은 나가지 않음), 다음 날 다시 풀립니다. 아래 숫자는 기기들이 30분마다 보내는 <b>대략값</b>입니다.
      </p>
      <table className="grid">
        <thead>
          <tr>
            <th></th>
            <th>읽기</th>
            <th>쓰기</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>이 기기(오늘)</td>
            <td>{mine.reads.toLocaleString()}</td>
            <td>{mine.writes.toLocaleString()}</td>
          </tr>
          <tr>
            <td>우리 학급 전체(오늘)</td>
            <td>
              {(day?.reads ?? 0).toLocaleString()} <span className="muted">(무료 한도의 {pct(day?.reads ?? 0, FREE_DAILY.reads)}%)</span>
            </td>
            <td>
              {(day?.writes ?? 0).toLocaleString()} <span className="muted">(무료 한도의 {pct(day?.writes ?? 0, FREE_DAILY.writes)}%)</span>
            </td>
          </tr>
        </tbody>
      </table>
      <h3>알림 기준</h3>
      <p className="muted">학급 하루 사용량이 기준을 넘으면 교사 화면 맨 위에 알림이 뜹니다. 여러 학급이 한 프로젝트를 함께 쓸 때 학급마다 나눠 쓸 몫으로 정해 두면 좋습니다.</p>
      <div className="row">
        <label className="row">
          <input type="checkbox" checked={f.on} onChange={(e) => setEdit({ ...f, on: e.target.checked })} /> 알림 켜기
        </label>
        <label className="field">
          <span>읽기 기준</span>
          <input className="w-num" type="number" min={0} value={f.reads} onChange={(e) => setEdit({ ...f, reads: Number(e.target.value) })} />
        </label>
        <label className="field">
          <span>쓰기 기준</span>
          <input className="w-num" type="number" min={0} value={f.writes} onChange={(e) => setEdit({ ...f, writes: Number(e.target.value) })} />
        </label>
        <button
          className="btn primary"
          disabled={busy || !edit}
          onClick={() =>
            void run(async () => {
              await repo.saveUsageLimit(f);
              setEdit(null);
              toast.done('알림 기준을 저장했습니다.');
            })
          }
        >
          저장
        </button>
      </div>
      <details>
        <summary>요금 알림(유료 요금제로 바꾼 경우에만)</summary>
        <p className="muted">
          무료 요금제(Spark)는 한도를 넘어도 돈이 나가지 않습니다. 사용자가 많아져 종량제(Blaze)로 바꾼 경우에는 Google Cloud 콘솔 → 결제(Billing) → 예산 및 알림에서
          월 예산(예: 1,000원)을 만들고 50%·90%·100% 알림을 켜 두세요. 예산 알림은 메일만 보내고 서비스를 멈추지는 않습니다.
        </p>
      </details>
    </div>
  );
}
