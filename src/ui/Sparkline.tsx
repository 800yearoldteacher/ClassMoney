// 작은 추세선(시세판용): 선 하나, 마지막 점 표시, 점마다 날짜·값 안내(마우스를 올리거나 길게 누르면 보임)
import { formatKoreanDate, type ISODate } from '../domain/dates';

export function Sparkline({
  points,
  unit,
  width = 160,
  height = 44,
  label,
}: {
  points: { d: ISODate; p: number }[];
  unit: string;
  width?: number;
  height?: number;
  label: string;
}) {
  if (points.length < 2) return <div style={{ width, height }} aria-hidden />;
  const pad = 5;
  const ps = points.map((x) => x.p);
  const min = Math.min(...ps);
  const max = Math.max(...ps);
  const span = max - min || 1;
  const xy = points.map((pt, i) => {
    const x = pad + (i / (points.length - 1)) * (width - pad * 2);
    const y = max === min ? height / 2 : pad + (1 - (pt.p - min) / span) * (height - pad * 2);
    return { ...pt, x, y };
  });
  const last = xy[xy.length - 1];
  const hitW = (width - pad * 2) / Math.max(1, points.length - 1);
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${label} 최근 ${points.length}번의 값: ${min}~${max}${unit}`}>
      <polyline points={xy.map((q) => `${q.x},${q.y}`).join(' ')} fill="none" stroke="var(--ink-soft)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={last.x} cy={last.y} r={4} fill="var(--ink)" stroke="var(--card)" strokeWidth={2} />
      {xy.map((q) => (
        <rect key={q.d} x={q.x - hitW / 2} y={0} width={hitW} height={height} fill="transparent">
          <title>
            {formatKoreanDate(q.d)} {q.p}
            {unit}
          </title>
        </rect>
      ))}
    </svg>
  );
}
