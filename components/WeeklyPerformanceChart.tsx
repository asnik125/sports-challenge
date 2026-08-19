"use client";

type Point = {
  week: number;
  label: string;
  correct: number | null;
  attempts: number;
  maxGames: number;
  missed: boolean;
};

export function WeeklyPerformanceChart({ points }: { points: Point[] }) {
  if (!points.length) {
    return <div className="muted">No completed weeks yet.</div>;
  }

  const width = 920;
  const height = 300;
  const left = 46;
  const right = 20;
  const top = 22;
  const bottom = 54;
  const innerW = width - left - right;
  const innerH = height - top - bottom;
  const yMax = Math.max(1, ...points.map(p => p.maxGames || 0), ...points.map(p => p.correct || 0));

  const x = (i: number) =>
    points.length === 1 ? left + innerW / 2 : left + (i / (points.length - 1)) * innerW;
  const y = (value: number) => top + innerH - (value / yMax) * innerH;

  const segments: string[] = [];
  let current: string[] = [];
  points.forEach((p, i) => {
    if (p.correct === null) {
      if (current.length > 1) segments.push(current.join(" "));
      current = [];
      return;
    }
    const cmd = `${current.length ? "L" : "M"} ${x(i).toFixed(1)} ${y(p.correct).toFixed(1)}`;
    current.push(cmd);
  });
  if (current.length > 1) segments.push(current.join(" "));

  return (
    <div className="chart-wrap">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Weekly correct picks chart">
        <line x1={left} y1={top + innerH} x2={width-right} y2={top + innerH} className="chart-axis" />
        <line x1={left} y1={top} x2={left} y2={top + innerH} className="chart-axis" />

        {[0, Math.ceil(yMax/2), yMax].filter((v,i,a)=>a.indexOf(v)===i).map(v => (
          <g key={v}>
            <line x1={left} y1={y(v)} x2={width-right} y2={y(v)} className="chart-grid" />
            <text x={left-10} y={y(v)+4} textAnchor="end" className="chart-label">{v}</text>
          </g>
        ))}

        {segments.map((d, i) => <path key={i} d={d} className="chart-line" />)}

        {points.map((p, i) => (
          <g key={p.week}>
            <text x={x(i)} y={height-20} textAnchor="middle" className="chart-label">
              W{p.week}
            </text>

            {p.correct !== null ? (
              <>
                <circle cx={x(i)} cy={y(p.correct)} r="5" className="chart-point" />
                <title>{`${p.label}: ${p.correct}/${p.maxGames} correct (${p.attempts} picks made)`}</title>
              </>
            ) : (
              <>
                <circle cx={x(i)} cy={top + innerH} r="7" className="chart-missed" />
                <text x={x(i)} y={top + innerH - 11} textAnchor="middle" className="chart-missed-label">Missed</text>
                <title>{`${p.label}: no picks submitted`}</title>
              </>
            )}
          </g>
        ))}
      </svg>

      <div className="muted">
        A missed week is shown as <strong>Missed</strong>, not as zero correct picks.
      </div>
    </div>
  );
}
