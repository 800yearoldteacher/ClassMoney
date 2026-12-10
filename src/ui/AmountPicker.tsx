// 금액 넣기: 받은 실물 돈을 권종 버튼으로 더해 가며 맞춥니다(저학년용).
export function AmountPicker({
  value,
  onChange,
  denominations,
  unit,
  min,
  max,
}: {
  value: number;
  onChange: (v: number) => void;
  denominations: number[];
  unit: string;
  min?: number | null;
  max?: number | null;
}) {
  const sorted = [...denominations].sort((a, b) => a - b);
  const tooSmall = !!min && value > 0 && value < min;
  const tooBig = !!max && value > max;
  return (
    <div>
      <div style={{ textAlign: 'center', fontSize: '3rem', fontWeight: 900, color: tooSmall || tooBig ? 'var(--arrears)' : 'var(--ink)' }} className="num">
        {value}
        <span style={{ fontSize: '1.4rem', marginLeft: '0.2em' }}>{unit}</span>
      </div>
      {(min || max) && (
        <p className="small muted" style={{ textAlign: 'center', marginTop: 0 }}>
          {min ? `${min}${unit} 이상` : ''} {max ? `${max}${unit}까지` : ''}
        </p>
      )}
      <div className="row" style={{ justifyContent: 'center' }}>
        {sorted.map((d) => (
          <button key={d} type="button" className="btn big" onClick={() => onChange(value + d)}>
            +{d}
          </button>
        ))}
        <button type="button" className="btn big ghost" onClick={() => onChange(0)}>
          지우기
        </button>
      </div>
    </div>
  );
}
