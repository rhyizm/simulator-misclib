import { REFERENCE_RATE, TOTAL_MONTHS, type SimState } from "./model";

export interface RenderTheme {
  bg: string;
  fg: string;
  muted: string;
  border: string;
  grid: string;
  passed: string;
  retake: string;
  limited: string;
  crash: string;
}

export const CANVAS_W = 380;
export const CANVAS_H = 270;

const TOP = 40;
const BOTTOM = 226;
/** 受検前の人を置く列 */
const WAIT_L = 4;
const WAIT_R = 30;
/** 点数の軸 */
const PLOT_L = 64;
const PLOT_R = 372;
const SCORE_MIN = 20;
const SCORE_MAX = 100;
/** 事故の起こしやすさの軸 (1 年あたり、対数) */
const RISK_MIN = 0.0005;
const RISK_MAX = 0.06;

export function scoreX(score: number): number {
  const v = Math.max(SCORE_MIN - 4, Math.min(SCORE_MAX, score));
  return PLOT_L + ((v - SCORE_MIN) / (SCORE_MAX - SCORE_MIN)) * (PLOT_R - PLOT_L - 8) + 4;
}

export function riskY(risk: number): number {
  const v = Math.max(RISK_MIN, Math.min(RISK_MAX, risk));
  const f = Math.log(v / RISK_MIN) / Math.log(RISK_MAX / RISK_MIN);
  return BOTTOM - 3 - f * (BOTTOM - TOP - 6);
}

/** 人ごとに決まった小さなずれ (点数は 10 点刻みなので、重ならないように散らす) */
function jitter(id: number, k: number): number {
  const x = Math.sin(id * 12.9898 + k * 78.233) * 43758.5453;
  return x - Math.floor(x) - 0.5;
}

export function monthLabel(t: number): string {
  return `${Math.floor(t + 1e-9)} か月目`;
}

/**
 * 1 つの方針の世界を 1 枚のキャンバスに描く。
 * 横は直近の試験の点数、縦は本当の事故の起こしやすさ (試験からは見えない)。
 * 点 1 つが 1 人。合格線の右にいれば運転を続け、左に残れば免許を失う。
 */
export function renderSim(ctx: CanvasRenderingContext2D, s: SimState, theme: RenderTheme) {
  const W = CANVAS_W;
  const H = CANVAS_H;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, W, H);

  // 見出し
  let crashes = 0;
  let lost = 0;
  for (const st of s.st) {
    crashes += st.crashes;
    if (st.status === "lost" || st.status === "limited") lost++;
  }
  ctx.font = "bold 13px sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillStyle = theme.fg;
  ctx.fillText(monthLabel(Math.min(s.t, TOTAL_MONTHS - 0.01)), 8, 14);
  ctx.font = "11px sans-serif";
  ctx.fillStyle = theme.crash;
  ctx.fillText(`人身事故 ${crashes} 件`, 92, 14);
  ctx.fillStyle = theme.muted;
  ctx.textAlign = "right";
  ctx.fillText(`${s.policy.supportCar ? "限定になった" : "免許を失った"} ${lost} 人`, W - 8, 14);

  // 軸と目盛り
  ctx.font = "10px sans-serif";
  ctx.strokeStyle = theme.grid;
  ctx.lineWidth = 1;
  for (const r of [0.001, 0.003, 0.01, 0.03]) {
    const y = riskY(r);
    ctx.beginPath();
    ctx.moveTo(PLOT_L, y);
    ctx.lineTo(PLOT_R, y);
    ctx.stroke();
    ctx.fillStyle = theme.muted;
    ctx.textAlign = "right";
    ctx.fillText(`${(r * 100).toFixed(r < 0.01 ? 1 : 0)}%`, PLOT_L - 3, y);
  }
  ctx.textAlign = "center";
  for (const sc of [30, 50, 70, 90]) {
    ctx.fillText(`${sc}`, scoreX(sc), BOTTOM + 10);
  }
  ctx.fillText("直近の試験の点数 →", (PLOT_L + PLOT_R) / 2, BOTTOM + 26);
  ctx.fillText("受検前", (WAIT_L + WAIT_R) / 2 + 2, BOTTOM + 10);
  ctx.textAlign = "left";
  ctx.fillText("↑ 本当の事故の起こしやすさ (1 年あたり、試験からは見えない)", WAIT_L, TOP - 10);

  ctx.strokeStyle = theme.border;
  ctx.strokeRect(PLOT_L + 0.5, TOP + 0.5, PLOT_R - PLOT_L - 1, BOTTOM - TOP - 1);
  ctx.strokeRect(WAIT_L + 0.5, TOP + 0.5, WAIT_R - WAIT_L - 1, BOTTOM - TOP - 1);

  // 違反歴のない 75 歳以上の平均
  const yRef = riskY(REFERENCE_RATE);
  ctx.setLineDash([4, 3]);
  ctx.strokeStyle = theme.muted;
  ctx.beginPath();
  ctx.moveTo(PLOT_L, yRef);
  ctx.lineTo(PLOT_R, yRef);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = theme.muted;
  ctx.textAlign = "left";
  ctx.fillText("違反歴のない人の平均", PLOT_L + 4, yRef + 8);

  // 合格線
  const xPass = scoreX(s.params.passMark - 5);
  ctx.fillStyle = theme.grid;
  ctx.globalAlpha = 0.5;
  ctx.fillRect(PLOT_L + 1, TOP + 1, xPass - PLOT_L - 1, BOTTOM - TOP - 2);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = theme.fg;
  ctx.beginPath();
  ctx.moveTo(xPass, TOP);
  ctx.lineTo(xPass, BOTTOM);
  ctx.stroke();
  ctx.fillStyle = theme.fg;
  ctx.textAlign = "left";
  ctx.fillText(`合格 ${s.params.passMark} 点`, xPass + 3, TOP + 8);
  ctx.fillStyle = theme.muted;
  ctx.textAlign = "right";
  ctx.fillText("不合格", xPass - 3, TOP + 8);

  // 人
  const t = s.t;
  for (let i = 0; i < s.drivers.length; i++) {
    const d = s.drivers[i];
    const st = s.st[i];
    const y = riskY(d.risk) + jitter(d.id, 3) * 2;
    let x: number;
    if (st.score === null) x = (WAIT_L + WAIT_R) / 2 + jitter(d.id, 1) * (WAIT_R - WAIT_L - 8);
    else x = scoreX(st.score) + jitter(d.id, 2) * 16 * ((PLOT_R - PLOT_L) / (SCORE_MAX - SCORE_MIN) / 4);

    const crashed = st.crashes > 0;
    ctx.beginPath();
    switch (st.status) {
      case "waiting":
        ctx.fillStyle = theme.muted;
        ctx.globalAlpha = 0.55;
        ctx.arc(x, y, 1.6, 0, Math.PI * 2);
        ctx.fill();
        break;
      case "returned":
        ctx.strokeStyle = theme.muted;
        ctx.globalAlpha = 0.35;
        ctx.arc(x, y, 1.6, 0, Math.PI * 2);
        ctx.stroke();
        break;
      case "retake":
        ctx.fillStyle = theme.retake;
        ctx.arc(x, y, 2, 0, Math.PI * 2);
        ctx.fill();
        break;
      case "passed":
        ctx.fillStyle = theme.passed;
        ctx.globalAlpha = 0.75;
        ctx.arc(x, y, 1.8, 0, Math.PI * 2);
        ctx.fill();
        break;
      case "limited":
        ctx.strokeStyle = theme.limited;
        ctx.lineWidth = 1.2;
        ctx.arc(x, y, 2.2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.lineWidth = 1;
        break;
      case "lost": {
        ctx.strokeStyle = theme.muted;
        ctx.globalAlpha = 0.8;
        const r = 2;
        ctx.moveTo(x - r, y - r);
        ctx.lineTo(x + r, y + r);
        ctx.moveTo(x + r, y - r);
        ctx.lineTo(x - r, y + r);
        ctx.stroke();
        break;
      }
    }
    ctx.globalAlpha = 1;

    if (crashed) {
      ctx.fillStyle = theme.crash;
      ctx.beginPath();
      ctx.arc(x, y, 2.6, 0, Math.PI * 2);
      ctx.fill();
      // 起きた直後は広がる輪で知らせる
      if (st.lastCrash !== null && t - st.lastCrash < 1.2) {
        const k = (t - st.lastCrash) / 1.2;
        ctx.strokeStyle = theme.crash;
        ctx.globalAlpha = 1 - k;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x, y, 3 + k * 14, 0, Math.PI * 2);
        ctx.stroke();
        ctx.lineWidth = 1;
        ctx.globalAlpha = 1;
      }
    }
  }
}
