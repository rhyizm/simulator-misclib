"use client";

import { getPolicy, type PolicyCompareRow } from "./model";

/**
 * 5 つの方針を「整備した番線の数」と「防げた死亡」の 2 本の横棒で並べる。
 * 数で測ったときの順位と、命で測ったときの順位がずれることを見せる。
 */
export function PolicyChart({ rows, total }: { rows: PolicyCompareRow[]; total: number }) {
  const maxSaved = Math.max(0.1, ...rows.map((r) => r.saved));
  const bestDoors = Math.max(...rows.map((r) => r.doors));
  const bestSaved = Math.max(...rows.map((r) => r.saved));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: "var(--series-1)" }} aria-hidden />
          10 年後にホームドアのある番線 (全 {total} 番線のうち)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: "var(--series-3)" }} aria-hidden />
          何もしない場合より減った死亡 (10 年間の期待値)
        </span>
      </div>
      <ul className="space-y-3">
        {rows.map((r) => (
          <li key={r.id}>
            <div className="text-sm font-semibold">{getPolicy(r.id).label}</div>
            <div className="mt-1 grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-1">
              <div className="h-2.5 rounded-sm bg-[var(--grid)]">
                <div className="h-2.5 rounded-sm" style={{ width: `${(r.doors / total) * 100}%`, background: "var(--series-1)" }} />
              </div>
              <span className="w-28 text-right font-mono text-xs">
                {Math.round(r.doors)} 番線{r.doors === bestDoors ? " ★" : ""}
              </span>
              <div className="h-2.5 rounded-sm bg-[var(--grid)]">
                <div className="h-2.5 rounded-sm" style={{ width: `${(Math.max(0, r.saved) / maxSaved) * 100}%`, background: "var(--series-3)" }} />
              </div>
              <span className="w-28 text-right font-mono text-xs">
                {r.saved.toFixed(1)} 人{r.saved === bestSaved ? " ★" : ""}
              </span>
            </div>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted">★ = その物差しでいちばん。利用者のカバー率は下の表に。</p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="py-1 pr-3 font-semibold">方針</th>
              <th className="py-1 pr-3 font-semibold">番線</th>
              <th className="py-1 pr-3 font-semibold">利用者のカバー率</th>
              <th className="py-1 pr-3 font-semibold">減った死亡</th>
              <th className="py-1 font-semibold">100 億円あたり</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-border">
                <td className="py-1 pr-3">{getPolicy(r.id).short}</td>
                <td className="py-1 pr-3 font-mono">{Math.round(r.doors)}</td>
                <td className="py-1 pr-3 font-mono">{Math.round(r.coverage * 100)}%</td>
                <td className="py-1 pr-3 font-mono">{r.saved.toFixed(1)} 人</td>
                <td className="py-1 font-mono">{(r.savedPerOku * 100).toFixed(2)} 人</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
