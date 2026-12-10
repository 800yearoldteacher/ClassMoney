// 자리 판(학급용): 누가 어디에 앉는지, 나라 자리·학생 소유·빈자리를 보여 줍니다(보기 전용).
import type { ClassData } from '../../app/classData';
import { SeatMapView } from './SeatMapView';
import { SeatLegend, SeatSummary, useSeatMap } from './SeatsTeacher';

export function SeatsBoard({ data }: { data: ClassData }) {
  const { map, loading } = useSeatMap();
  if (loading) return <p className="muted">불러오는 중…</p>;
  if (Object.keys(map.seats).length === 0) {
    return (
      <div className="panel" style={{ textAlign: 'center' }}>
        <h2>아직 자리 배치가 없습니다</h2>
        <p className="muted">교사용 → 자리에서 대형을 골라 주세요.</p>
      </div>
    );
  }
  return (
    <div>
      <div className="row" style={{ marginBottom: '0.6em' }}>
        <SeatSummary map={map} data={data} />
        <span className="spacer" />
        <SeatLegend />
      </div>
      <div className="panel" style={{ padding: '0.6em' }}>
        <SeatMapView map={map} slotMap={data.slotMap} cls={data.cls!} />
      </div>
    </div>
  );
}
