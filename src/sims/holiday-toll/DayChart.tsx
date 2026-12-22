import { DAY_LABELS, DAYS, type DayStats } from "./model";

export interface DaySeries {
  name: string;
  color: string;
  days: DayStats[];
}

const W = 640;
const H = 200;
const PAD = { top: 22, right: 12, bottom: 26, left: 12 };

function Panel({
  series,
  x0,
  width,
  value,
  fmt,
  title,
}: {
  series: DaySeries[];
  x0: number;
  width: number;
  value: (d: DayStats) => number;
  fmt: (v: number) => string;
  title: string;
}) {
  const plotH = H - PAD.top - PAD.bottom;
  let max = 0;
  for (const s of series) for (const d of s.days) max = Math.max(max, value(d));
  max = max > 0 ? max * 1.15 : 1;
  const groupW = width / DAYS;
  const barW = Math.min(26, (groupW - 10) / series.length);
  return (
    <g>
      <text x={x0} y={12} fontSize={12} fontWeight={600} fill="var(--foreground)">
        {title}
      </text>
      <line x1={x0} x2={x0 + width} y1={PAD.top + plotH + 0.5} y2={PAD.top + plotH + 0.5} stroke="var(--border)" />
      {Array.from({ length: DAYS }, (_, d) => {
        const gx = x0 + d * groupW + (groupW - barW * series.length) / 2;
        return (
          <g key={d}>
            {series.map((s, i) => {
              const v = value(s.days[d]);
              const h = (v / max) * plotH;
              const bx = gx + i * barW;
              return (
                <g key={s.name + i}>
                  <rect x={bx + 1} y={PAD.top + plotH - h} width={barW - 2} height={h} fill={s.color} rx={2} />
                  <text x={bx + barW / 2} y={PAD.top + plotH - h - 3} fontSize={9} textAnchor="middle" fill="var(--muted)">
                    {fmt(v)}
                  </text>
                </g>
              );
            })}
            <text x={x0 + d * groupW + groupW / 2} y={H - 8} fontSize={11} textAnchor="middle" fill="var(--muted)">
              {DAY_LABELS[d]}
            </text>
          </g>
        );
      })}
    </g>
  );
}

/** 日ごとの台数と待ちの合計を、2 つの世界で並べる */
export function DayChart({ series }: { series: DaySeries[] }) {
  const half = (W - PAD.left - PAD.right - 24) / 2;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="日ごとの台数と待ちの合計の比較">
      <Panel
        series={series}
        x0={PAD.left}
        width={half}
        value={(d) => d.cars}
        fmt={(v) => `${(v / 10000).toFixed(1)}万`}
        title="その日に帰った台数"
      />
      <Panel
        series={series}
        x0={PAD.left + half + 24}
        width={half}
        value={(d) => d.waitHours}
        fmt={(v) => `${(v / 10000).toFixed(1)}万`}
        title="渋滞で待った時間の合計 (台・時間)"
      />
    </svg>
  );
}
