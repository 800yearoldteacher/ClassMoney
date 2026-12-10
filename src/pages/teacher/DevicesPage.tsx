// 학급 기기 계정 만들기(온라인) / 백업 내보내기·가져오기(시험판)
import { useRef, useState } from 'react';
import type { ClassData } from '../../app/classData';
import { useList, useRepo, useSession } from '../../app/session';
import type { DeviceCredentials } from '../../data/auth';
import { todaySeoul } from '../../domain/dates';
import type { AccountIndex, MemberDoc } from '../../data/types';
import { Modal, useAction, useToast } from '../../ui/components';

export function DevicesPage({ data }: { data: ClassData }) {
  const { backend } = useSession();
  return (
    <div>
      <h1>💻 학급 기기·백업</h1>
      {backend?.store.kind === 'firestore' ? <OnlineDevices /> : <LocalBackup className={data.cls?.name ?? 'class'} />}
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
