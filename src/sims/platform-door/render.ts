import { fmtYM, type SimState } from "./model";

export interface RenderTheme {
  bg: string;
  fg: string;
  muted: string;
  border: string;
  grid: string;
  door: string;
  fresh: string;
  danger: string;
  blocked: string;
}

export const CANVAS_W = 340;
export const CANVAS_H = 380;

const MAP_TOP = 34;
const MAP_SIZE = 280;
const MAP_LEFT = (CANVAS_W - MAP_SIZE) / 2;

/** 何か月前までの出来事を地図に残すか */
const FLASH_MONTHS = 6;

function px(v: number): number {
  return MAP_LEFT + v * MAP_SIZE;
}
function py(v: number): number {
  return MAP_TOP + v * MAP_SIZE;
}

function withAlpha(color: string, alpha: number): string {
  if (/^#[0-9a-f]{6}$/i.test(color)) {
    return `${color}${Math.round(alpha * 255)
      .toString(16)
      .padStart(2, "0")}`;
  }
  return color;
}

/**
 * 1 つの方針の世界を 1 枚のキャンバスに描く。
 * 放射状の路線と駅。駅の丸の大きさは乗降人員、塗りはホームドアの付いた番線の割合。
 * 最近 6 か月の事故・突き落としを赤で、ドアが防いだものを緑の輪で出す。
 */
export function renderSim(ctx: CanvasRenderingContext2D, s: SimState, th: RenderTheme) {
  const w = s.world;
  ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.fillStyle = th.bg;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.textBaseline = "alphabetic";

  // 見出し
  const shown = Math.max(0, s.month - 1);
  ctx.fillStyle = th.fg;
  ctx.font = "600 13px system-ui, sans-serif";
  ctx.fillText(fmtYM(s.params, shown), 12, 18);
  const last = s.series[s.series.length - 1];
  ctx.textAlign = "right";
  ctx.font = "11px system-ui, sans-serif";
  ctx.fillStyle = th.muted;
  ctx.fillText(
    `整備率 ${last.coverTracks.toFixed(0)}%・使う人の ${last.coverPax.toFixed(0)}%`,
    CANVAS_W - 10,
    18,
  );
  ctx.textAlign = "left";

  // 路線
  for (const line of w.lines) {
    ctx.strokeStyle = th.border;
    ctx.lineWidth = line.kind === "long" ? 3 : line.kind === "subway" ? 1.5 : 2;
    if (line.kind === "subway") ctx.setLineDash([4, 3]);
    ctx.beginPath();
    line.stations.forEach((sid, i) => {
      const st = w.stations[sid];
      if (i === 0) ctx.moveTo(px(st.x), py(st.y));
      else ctx.lineTo(px(st.x), py(st.y));
    });
    ctx.stroke();
    ctx.setLineDash([]);
    const end = w.stations[line.stations[line.stations.length - 1]];
    ctx.fillStyle = th.muted;
    ctx.font = "9px system-ui, sans-serif";
    const label = line.kind === "subway" ? "地下鉄" : line.kind === "long" ? "中距離" : "通勤";
    const dx = end.x - 0.5;
    const dy = end.y - 0.5;
    const len = Math.hypot(dx, dy) || 1;
    ctx.textAlign = "center";
    ctx.fillText(label, px(end.x + (dx / len) * 0.045), py(end.y + (dy / len) * 0.045) + 3);
    ctx.textAlign = "left";
  }

  // 駅ごとの、ドアの付いた番線の数
  const doors = new Array(w.stations.length).fill(0);
  const fresh = new Array(w.stations.length).fill(false);
  for (let u = 0; u < w.units.length; u++) {
    if (!s.installed[u]) continue;
    const sid = w.units[u].station;
    doors[sid]++;
    if (s.installedAt[u] >= 0 && s.month - s.installedAt[u] <= 6) fresh[sid] = true;
  }

  // 小さい駅から描く (大きな駅が上に来る)
  const order = w.stations.map((st) => st.id).sort((a, b) => w.stations[a].pax - w.stations[b].pax);
  for (const sid of order) {
    const st = w.stations[sid];
    const x = px(st.x);
    const y = py(st.y);
    const r = 1.2 + Math.sqrt(st.pax) * 0.7;
    const frac = doors[sid] / st.tracks;
    ctx.fillStyle = th.bg;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    if (frac > 0) {
      ctx.fillStyle = fresh[sid] ? th.fresh : th.door;
      ctx.beginPath();
      if (frac >= 1) ctx.arc(x, y, r, 0, Math.PI * 2);
      else {
        ctx.moveTo(x, y);
        ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
        ctx.closePath();
      }
      ctx.fill();
    }
    ctx.strokeStyle = frac > 0 ? (fresh[sid] ? th.fresh : th.door) : th.muted;
    ctx.lineWidth = st.passing ? 1.6 : 1;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 最近の出来事
  for (const f of s.flashes) {
    const age = s.month - 1 - f.month;
    if (age < 0 || age >= FLASH_MONTHS) continue;
    const st = w.stations[f.station];
    const x = px(st.x);
    const y = py(st.y);
    const r = 1.2 + Math.sqrt(st.pax) * 0.7;
    const alpha = 1 - age / FLASH_MONTHS;
    if (f.kind === "blocked") {
      ctx.strokeStyle = withAlpha(th.blocked, alpha);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, r + 4, 0, Math.PI * 2);
      ctx.stroke();
      continue;
    }
    ctx.strokeStyle = withAlpha(th.danger, alpha);
    ctx.lineWidth = f.kind === "contact" ? 1.5 : 2.5;
    if (f.kind === "death" || f.kind === "attack") {
      const k = r + 5;
      ctx.beginPath();
      ctx.moveTo(x - k, y - k);
      ctx.lineTo(x + k, y + k);
      ctx.moveTo(x + k, y - k);
      ctx.lineTo(x - k, y + k);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(x, y, r + 4, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 予算の残りと、次に付ける駅
  const baseY = MAP_TOP + MAP_SIZE + 16;
  ctx.font = "11px system-ui, sans-serif";
  ctx.fillStyle = th.muted;
  const remain = s.queue.length - s.queuePos;
  const next = remain > 0 ? w.stations[w.units[s.queue[s.queuePos]].station] : null;
  const nextText = next
    ? `次: ${w.lines[next.line].kind === "subway" ? "地下鉄" : w.lines[next.line].kind === "long" ? "中距離線" : "通勤線"}の ${next.pax} 万人の駅 (1 番線 ${(next.costPerTrack * s.policy.costScale).toFixed(1)} 億円)`
    : s.policy.order === "none"
      ? "これ以上は付けない"
      : "すべての番線に付け終わった";
  ctx.fillText(`残り ${remain} 番線　${nextText}`, 12, baseY);

  const recent = s.log.filter((e) => e.kind !== "install" && e.month >= s.month - 12).slice(-2);
  recent.forEach((e, i) => {
    ctx.fillStyle = e.kind === "averted" ? th.blocked : th.danger;
    ctx.fillText(`${fmtYM(s.params, e.month)} ${e.text}`, 12, baseY + 16 + i * 14);
  });
}
