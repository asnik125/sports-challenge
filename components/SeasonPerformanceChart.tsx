"use client";

import { useMemo, useState } from "react";
import {
  buildPlottedCoordinateGroups,
  coordinateKey,
  isPlottedSeasonPoint,
  plottedCorrectValue,
  resolveSeasonChartHover,
  type SeasonChartHover,
  type SeasonChartSeries,
} from "@/lib/seasonChartTooltip";

export type SeasonSeries = SeasonChartSeries & {
  id: string;
};

function hueFor(index: number) {
  return (index * 137.508) % 360;
}

function dashFor(index: number) {
  const values = ["", "8 4", "3 4", "10 3 2 3", "2 3"];
  return values[index % values.length];
}

function marker(index: number, x: number, y: number, color: string) {
  const kind = index % 4;
  if (kind === 1) {
    return <rect x={x-4.5} y={y-4.5} width="9" height="9" fill={color}/>;
  }
  if (kind === 2) {
    return <polygon points={`${x},${y-6} ${x+6},${y} ${x},${y+6} ${x-6},${y}`} fill={color}/>;
  }
  if (kind === 3) {
    return <polygon points={`${x},${y-6} ${x+5.5},${y+4.5} ${x-5.5},${y+4.5}`} fill={color}/>;
  }
  return <circle cx={x} cy={y} r="5" fill={color}/>;
}

export function SeasonPerformanceChart({
  series,
  totalWeeks = 18,
  maxCorrect = 16,
}: {
  series: SeasonSeries[];
  totalWeeks?: number;
  maxCorrect?: number;
}) {
  const [hover, setHover] = useState<SeasonChartHover | null>(null);
  const width = 1040;
  const height = 420;
  const left = 48;
  const right = 22;
  const top = 24;
  const bottom = 54;
  const innerW = width - left - right;
  const innerH = height - top - bottom;

  const x = (week: number) => left + ((week - 1) / Math.max(1, totalWeeks - 1)) * innerW;
  const y = (value: number) => top + innerH - (value / maxCorrect) * innerH;

  const coordinateGroups = useMemo(
    () => buildPlottedCoordinateGroups(series),
    [series]
  );

  const hoverTargets = useMemo(() => {
    const targets: Array<{ week: number; correct: number; cx: number; cy: number }> = [];
    for (const [key] of coordinateGroups) {
      const [weekText, correctText] = key.split(":");
      const week = Number(weekText);
      const correct = Number(correctText);
      targets.push({
        week,
        correct,
        cx: x(week),
        cy: y(correct),
      });
    }
    return targets.sort((a, b) => a.week - b.week || a.correct - b.correct);
  }, [coordinateGroups, totalWeeks, maxCorrect]);

  function showTooltip(
    event: React.MouseEvent<SVGElement>,
    week: number,
    correct: number
  ) {
    const svg = event.currentTarget.ownerSVGElement;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const relativeX = event.clientX - rect.left;
    const relativeY = event.clientY - rect.top;
    const leftPos = Math.min(Math.max(relativeX, 8), Math.max(8, rect.width - 205));
    const topPos = Math.min(Math.max(relativeY, 56), Math.max(56, rect.height - 56));
    const next = resolveSeasonChartHover(series, week, correct, {
      left: leftPos,
      top: topPos,
    });
    setHover(next);
  }

  return (
    <div className="season-chart-wrap">
      <div className="season-chart-legend-scroll" aria-label="Selected players">
        <div className="season-chart-legend">
          {series.map((player, seriesIndex) => (
            <div className="season-chart-legend-item" key={player.id}>
              <span className="season-chart-legend-dot" style={{background:`hsl(${hueFor(seriesIndex)} 68% 42%)`}} />
              <span>{player.name}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="season-chart-svg-area" onMouseLeave={()=>setHover(null)}>
        <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Season weekly correct picks chart">
          <line x1={left} y1={top + innerH} x2={width-right} y2={top + innerH} className="chart-axis"/>
          <line x1={left} y1={top} x2={left} y2={top + innerH} className="chart-axis"/>

          {[0,4,8,12,16].map(v=>(
            <g key={v}>
              <line x1={left} y1={y(v)} x2={width-right} y2={y(v)} className="chart-grid"/>
              <text x={left-10} y={y(v)+4} textAnchor="end" className="chart-label">{v}</text>
            </g>
          ))}

          {Array.from({length:totalWeeks},(_,i)=>i+1).map(week=>(
            <g key={week}>
              <line x1={x(week)} y1={top} x2={x(week)} y2={top+innerH} className="chart-week-grid"/>
              <text x={x(week)} y={height-20} textAnchor="middle" className="chart-label">{week}</text>
            </g>
          ))}

          <text x={12} y={top+innerH/2} transform={`rotate(-90 12 ${top+innerH/2})`} textAnchor="middle" className="chart-axis-title">
            Correct picks
          </text>
          <text x={left+innerW/2} y={height-2} textAnchor="middle" className="chart-axis-title">Week</text>

          <g className="chart-plot-layer" aria-hidden="true">
            {series.map((player, seriesIndex)=>{
              const color = `hsl(${hueFor(seriesIndex)} 68% 42%)`;
              const dash = dashFor(seriesIndex);
              const segments:string[] = [];
              let current:string[] = [];

              player.points.forEach(point=>{
                if(point.future || point.correct===null){
                  if(current.length>1) segments.push(current.join(" "));
                  current=[];
                  return;
                }
                const cmd = `${current.length ? "L":"M"} ${x(point.week).toFixed(1)} ${y(point.correct).toFixed(1)}`;
                current.push(cmd);
              });
              if(current.length>1) segments.push(current.join(" "));

              return <g key={player.id}>
                {segments.map((d,i)=><path key={i} d={d} fill="none" stroke={color} strokeWidth="2.5" strokeDasharray={dash}/>)}

                {player.points.map(point=>{
                  if(!isPlottedSeasonPoint(point)) return null;
                  const value = plottedCorrectValue(point);
                  return <g key={point.week}>
                    {point.missed
                      ? <circle cx={x(point.week)} cy={y(0)} r="6" fill="none" stroke={color} strokeWidth="2" strokeDasharray="2 2"/>
                      : marker(seriesIndex,x(point.week),y(value),color)}
                  </g>;
                })}
              </g>;
            })}
          </g>

          <g className="chart-hover-layer">
            {hoverTargets.map(target => (
              <circle
                key={coordinateKey(target.week, target.correct)}
                cx={target.cx}
                cy={target.cy}
                r="13"
                fill="transparent"
                className="chart-hover-target"
                onMouseEnter={event=>showTooltip(event,target.week,target.correct)}
                onMouseMove={event=>showTooltip(event,target.week,target.correct)}
              />
            ))}
          </g>
        </svg>

        {hover && <div
          className="season-chart-tooltip"
          style={{left:hover.left,top:hover.top}}
          role="status"
        >
          {hover.kind === "group" ? (
            <>
              <div className="season-chart-tooltip-title">
                Week {hover.week} · {hover.correct} Correct
              </div>
              <div className="season-chart-tooltip-names">
                {hover.names.map((name, i) => (
                  <div key={`${i}-${name}`}>{name}</div>
                ))}
              </div>
            </>
          ) : (
            <>
              <div className="season-chart-tooltip-title">{hover.player} · Week {hover.week}</div>
              <div className="season-chart-tooltip-grid">
                <span>Points</span><strong>{hover.points}</strong>
                <span>Correct</span><strong>{hover.correct}</strong>
                <span>Wrong</span><strong>{hover.wrong}</strong>
                <span>Missed</span><strong>{hover.missed}</strong>
                <span>Picks</span><strong>{hover.picksMade}</strong>
                <span>Accuracy</span><strong>{hover.accuracy===null?"—":`${hover.accuracy.toFixed(1)}%`}</strong>
                <span>Participation</span><strong>{hover.participation===null?"—":`${hover.participation.toFixed(1)}%`}</strong>
              </div>
            </>
          )}
        </div>}
      </div>
    </div>
  );
}
