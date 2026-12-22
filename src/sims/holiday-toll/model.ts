/**
 * 年末年始の U ターンラッシュと高速道路の料金: 純粋な計算モデル。
 *
 * 帰省先から都市へ戻る上り線の 1 か所のボトルネック (サグやトンネルの入口) を「1 時間に何台通せるか」だけで表す。
 * 帰省した世帯はそれぞれ「この日のこの時刻に帰りたい」という希望を持ち、
 * 料金・渋滞の予測・予定をずらす負担を比べて、1/1〜1/4 のどの日のどの時間帯に出るかを選ぶ。
 * 渋滞予測は前の「年」の結果から作るので、何回か選び直すうちに道の混み方と人の選び方が落ち着いていく。
 *
 * 時刻はすべて「1/1 0:00 からの経過分」。描画や React に依存しない。
 */

/** 帰る日の候補 (1/1〜1/4) */
export const DAYS = 4;
export const DAY_LABELS = ["1/1 (金)", "1/2 (土)", "1/3 (日)", "1/4 (月)"] as const;
/** 出発できる時間帯 (5 時台〜23 時台) */
export const FIRST_HOUR = 5;
export const LAST_HOUR = 23;
export const HOURS_PER_DAY = LAST_HOUR - FIRST_HOUR + 1;
export const OPTIONS = DAYS * HOURS_PER_DAY;
/** シミュレーションの長さ: 1/1 0:00 から 1/5 6:00 まで (分) */
export const HORIZON_MIN = DAYS * 1440 + 6 * 60;
/** 1 台が行列で占める長さ (m) と車線数 */
export const CAR_SPACING_M = 8;
export const LANES = 2;
/** 「10 km 以上の渋滞」 (NEXCO の予測で数える単位) */
export const JAM_KM = 10;
/** 選び直す回数 (= 渋滞予測を見て動く年の数。30 回でおおむね落ち着く) */
export const ROUNDS = 30;
/** 選び直しの回ごとに、予測を見る人のうち実際に選び直す割合 (最初の回。回を追うごとに減る) */
export const RECHOOSE_PROB = 0.3;

export type PolicyId = "discount" | "flat" | "peak" | "offpeak";

export interface Policy {
  id: PolicyId;
  name: string;
  short: string;
  note: string;
}

export const POLICIES: Policy[] = [
  {
    id: "discount",
    name: "休日割引あり",
    short: "割引あり",
    note: "1/1〜1/3 は土日祝として 3 割引、平日の 1/4 は通常料金。除外しなかった場合の年末年始",
  },
  {
    id: "flat",
    name: "休日割引なし",
    short: "割引なし",
    note: "今年の運用。1/1〜1/3 も休日割引の適用外で、4 日間とも同じ料金",
  },
  {
    id: "peak",
    name: "混む時間だけ割増",
    short: "混雑時割増",
    note: "1/2・1/3 の 12〜18 時台は 3 割増し、毎日 5〜6 時台と 21 時以降は 3 割引 (仮想の料金)",
  },
  {
    id: "offpeak",
    name: "空く日と時間を割引",
    short: "空き時割引",
    note: "1/1 と 1/4 は終日、ほかの日も 5〜7 時台と 21 時以降は 3 割引 (仮想の料金)",
  },
];

export function getPolicy(id: PolicyId): Policy {
  return POLICIES.find((p) => p.id === id) ?? POLICIES[0];
}

export interface Incident {
  /** 起きる時刻 (1/1 0:00 からの分) */
  fromMin: number;
  toMin: number;
  /** その間の通せる台数の倍率 */
  factor: number;
}

export interface SimParams {
  /** 1 人 (1 台) の通常料金 (円) */
  baseToll: number;
  /** 4 日間に上りのボトルネックを通る U ターンの車の台数 */
  totalCars: number;
  /** モデルの中の 1 世帯が何台ぶんを代表するか (計算を軽くするため) */
  carsPerAgent: number;
  /** 帰りたい日の割合 (1/1〜1/4) */
  dayShare: [number, number, number, number];
  /** 帰りたい時刻 (時) の平均と広がり */
  prefHourMean: number;
  prefHourSd: number;
  /** 帰る日を 1 日ずらす負担 (円、世帯の中央値) */
  dayCost: number;
  /** 出る時刻を 1 時間早める / 遅らせる負担 (円、中央値) */
  earlyCostPerHour: number;
  lateCostPerHour: number;
  /** 渋滞で 1 時間余計にかかる負担 (円、中央値) */
  valueOfTime: number;
  /** 1/4 を希望していない人のうち、1/4 にも帰れる人 (休みを延ばせる人) の割合 */
  jan4Flex: number;
  /** 渋滞予測を見て日や時刻を選び直す人の割合 (残りは料金と予定だけで決める) */
  responsiveShare: number;
  /** その人だけの好み (ばらつき) の大きさ (円) */
  tasteScale: number;
  /** ボトルネックが 1 時間に通せる台数 */
  capacityPerHour: number;
  /** 渋滞が始まると通せる台数が落ちる割合 (容量低下) */
  capacityDrop: number;
  incident: Incident | null;
  seed: number;
}

export type AgentKind = "kept" | "time" | "day";

export interface Agent {
  id: number;
  prefDay: number;
  prefHour: number;
  dayCost: number;
  earlyCost: number;
  lateCost: number;
  vot: number;
  canJan4: boolean;
  responsive: boolean;
  /** 1 時間の中で出る分 (0〜59) */
  minuteOffset: number;
  /** 選んだ選択肢 (day * HOURS_PER_DAY + hourIndex) */
  choice: number;
  /** 行列に着く時刻 (分) */
  tArrive: number;
  /** 希望どおり / 時刻を 2 時間以上ずらした / 日をずらした */
  kind: AgentKind;
}

export interface SeriesPoint {
  /** 1/1 0:00 からの分 */
  t: number;
  queueKm: number;
  /** いま最後尾に着いたら何分待つか */
  waitMin: number;
}

export interface SimState {
  params: SimParams;
  policy: Policy;
  agents: Agent[];
  /** 1 分ごとの到着台数 */
  arrivals: Float64Array;
  /** 1 分ごとの行列の台数 (その分の終わり) */
  queue: Float64Array;
  /** 1 分ごとの通過台数 */
  passed: Float64Array;
  /** 1 分ごとに着いた車の待ち (分) */
  delay: Float64Array;
  /** 最後の回で使った渋滞予測 (選択肢ごとの待ち、分) */
  forecast: Float64Array;
  /** 回ごとの合計の待ち (台・時間)。予測を見て選び直すと落ち着いていく様子 */
  roundWaitHours: number[];
  /** 表示している時刻 (分) */
  t: number;
  series: SeriesPoint[];
}

export interface DayStats {
  cars: number;
  /** 待ちの合計 (台・時間) */
  waitHours: number;
  maxQueueKm: number;
}

export interface SimStats {
  t: number;
  queueKm: number;
  waitNowMin: number;
  /** ここまでに通った台数 */
  passed: number;
  maxQueueKm: number;
  /** ここまでの 10 km 以上の渋滞の回数 */
  jams10: number;
  /** 10 km 以上の渋滞が続いた時間の合計 (時間) */
  jam10Hours: number;
  /** ここまでに通った車の平均の待ち (分) */
  avgWaitMin: number;
  maxWaitMin: number;
  /** 待ちの合計 (台・時間) */
  waitHours: number;
  /** 料金収入 (ここまで、億円ではなく百万円) */
  revenueM: number;
  /** 4 日間の計画 (時刻によらず決まっている) */
  dayCars: number[];
  /** 希望の日から動いた車の割合 */
  dayShiftShare: number;
  /** 日は同じで、時刻だけ 2 時間以上動かした車の割合 */
  timeShiftShare: number;
  /** 1 台が払った平均の料金 (円) */
  avgToll: number;
  /** 予定をずらした負担の平均 (円 / 台) */
  avgScheduleCost: number;
}

/** 乱数 (mulberry32): seed が同じなら同じ結果になる */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normal(rng: () => number): number {
  const u = Math.max(1e-12, rng());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

/** (世帯, 選択肢) ごとに決まった 0〜1 の値。同じ世帯の好みは何回選び直しても変わらない */
function hash01(a: number, b: number, seed: number): number {
  let h = (Math.imul(a, 0x9e3779b1) ^ Math.imul(b + 0x7f4a7c15, 0x85ebca77) ^ seed) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return (h + 0.5) / 4294967296;
}

/** 選択肢の番号 → (日, 時) */
export function optionDay(o: number): number {
  return Math.floor(o / HOURS_PER_DAY);
}
export function optionHour(o: number): number {
  return FIRST_HOUR + (o % HOURS_PER_DAY);
}
export function optionStartMin(o: number): number {
  return optionDay(o) * 1440 + optionHour(o) * 60;
}

/** 料金の倍率 */
export function tollFactor(policy: PolicyId, day: number, hour: number): number {
  switch (policy) {
    case "discount":
      return day <= 2 ? 0.7 : 1;
    case "flat":
      return 1;
    case "peak":
      if ((day === 1 || day === 2) && hour >= 12 && hour <= 18) return 1.3;
      if (hour <= 6 || hour >= 21) return 0.7;
      return 1;
    case "offpeak":
      if (day === 0 || day === 3) return 0.7;
      if (hour <= 7 || hour >= 21) return 0.7;
      return 1;
  }
}

export function tollAt(params: SimParams, policy: PolicyId, tMin: number): number {
  const day = Math.min(DAYS - 1, Math.floor(tMin / 1440));
  const hour = Math.floor((tMin % 1440) / 60);
  return params.baseToll * tollFactor(policy, day, hour);
}

export function queueKm(cars: number): number {
  return (cars * CAR_SPACING_M) / LANES / 1000;
}

/** 予定をずらす負担 (円)。選べない選択肢は Infinity */
function scheduleCost(a: Agent, o: number): number {
  const d = optionDay(o);
  if (d === 3 && !a.canJan4) return Infinity;
  const h = optionHour(o) + 0.5;
  let c = Math.abs(d - a.prefDay) * a.dayCost;
  const dh = h - a.prefHour;
  c += dh < 0 ? -dh * a.earlyCost : dh * a.lateCost;
  // 夜遅く・朝早くの運転はつらい
  if (h < 7) c += (7 - h) * 900;
  if (h > 21) c += (h - 21) * 900;
  return c;
}

function createAgents(p: SimParams): Agent[] {
  const rng = mulberry32(p.seed);
  const n = Math.max(1, Math.round(p.totalCars / p.carsPerAgent));
  const cum: number[] = [];
  let acc = 0;
  const sum = p.dayShare.reduce((x, y) => x + y, 0);
  for (const s of p.dayShare) cum.push((acc += s / sum));
  const agents: Agent[] = [];
  for (let i = 0; i < n; i++) {
    const r = rng();
    let prefDay = 0;
    while (prefDay < DAYS - 1 && r >= cum[prefDay]) prefDay++;
    let prefHour = p.prefHourMean + p.prefHourSd * normal(rng);
    prefHour = Math.max(FIRST_HOUR + 1, Math.min(LAST_HOUR, prefHour));
    const flexRoll = rng();
    const respRoll = rng();
    agents.push({
      id: i,
      prefDay,
      prefHour,
      dayCost: p.dayCost * Math.exp(0.6 * normal(rng)),
      earlyCost: p.earlyCostPerHour * Math.exp(0.4 * normal(rng)),
      lateCost: p.lateCostPerHour * Math.exp(0.4 * normal(rng)),
      vot: p.valueOfTime * Math.exp(0.3 * normal(rng)),
      canJan4: prefDay === 3 || flexRoll < p.jan4Flex,
      responsive: respRoll < p.responsiveShare,
      minuteOffset: Math.floor(rng() * 60),
      choice: 0,
      tArrive: 0,
      kind: "kept",
    });
  }
  return agents;
}

/**
 * 世帯ごとの「予定をずらす負担 − 好み」を選択肢ぶん前もって計算しておく (選び直しのたびに使う)。
 * 好みはガンベル分布のばらつきで、ロジットモデルと同じ選ばれ方になる。
 */
function baseCosts(agents: Agent[], p: SimParams, seed: number): Float64Array {
  const out = new Float64Array(agents.length * OPTIONS);
  for (let i = 0; i < agents.length; i++) {
    const a = agents[i];
    for (let o = 0; o < OPTIONS; o++) {
      const taste = -p.tasteScale * Math.log(-Math.log(hash01(a.id, o, seed)));
      out[i * OPTIONS + o] = scheduleCost(a, o) - taste;
    }
  }
  return out;
}

/** その世帯にとっていちばん負担の小さい選択肢 */
function choose(i: number, base: Float64Array, toll: Float64Array, vot: number, forecast: Float64Array | null): number {
  let best = 0;
  let bestCost = Infinity;
  const off = i * OPTIONS;
  for (let o = 0; o < OPTIONS; o++) {
    const c = base[off + o] + toll[o] + (forecast ? (forecast[o] / 60) * vot : 0);
    if (c < bestCost) {
      bestCost = c;
      best = o;
    }
  }
  return best;
}

export interface QueueResult {
  arrivals: Float64Array;
  queue: Float64Array;
  passed: Float64Array;
  delay: Float64Array;
}

export function capacityPerMinAt(p: SimParams, t: number): number {
  let c = p.capacityPerHour / 60;
  const inc = p.incident;
  if (inc && t >= inc.fromMin && t < inc.toMin) c *= inc.factor;
  return c;
}

/** 到着の並びから、1 分刻みの行列 (先着順の点待ち行列) を計算する */
export function runQueue(p: SimParams, agents: Agent[]): QueueResult {
  const T = HORIZON_MIN;
  const arrivals = new Float64Array(T);
  for (const a of agents) {
    const t = Math.min(T - 1, Math.floor(a.tArrive));
    arrivals[t] += p.carsPerAgent;
  }
  const queue = new Float64Array(T);
  const passed = new Float64Array(T);
  const cumA = new Float64Array(T + 1);
  const cumD = new Float64Array(T + 1);
  let q = 0;
  for (let t = 0; t < T; t++) {
    const c = capacityPerMinAt(p, t);
    const out = q > 0 ? Math.min(q + arrivals[t], c * (1 - p.capacityDrop)) : Math.min(arrivals[t], c);
    q = q + arrivals[t] - out;
    if (q < 1e-9) q = 0;
    queue[t] = q;
    passed[t] = out;
    cumA[t + 1] = cumA[t] + arrivals[t];
    cumD[t + 1] = cumD[t] + out;
  }
  // 先着順なので、t 分に着いた車 (その分の真ん中) が抜けるのは累積の通過台数が追いついた時刻
  const delay = new Float64Array(T);
  let j = 0;
  for (let t = 0; t < T; t++) {
    if (queue[t] <= 0 && arrivals[t] <= capacityPerMinAt(p, t)) {
      delay[t] = 0;
      continue;
    }
    const target = cumA[t] + arrivals[t] / 2;
    if (j < t) j = t;
    while (j < T && cumD[j + 1] < target) j++;
    if (j >= T) {
      delay[t] = T - t;
      continue;
    }
    const need = target - cumD[j];
    const frac = passed[j] > 0 ? need / passed[j] : 0;
    delay[t] = Math.max(0, j + frac - (t + 0.5));
  }
  return { arrivals, queue, passed, delay };
}

/** 選択肢ごとの平均の待ち (分) */
function measureForecast(r: QueueResult): Float64Array {
  const f = new Float64Array(OPTIONS);
  for (let o = 0; o < OPTIONS; o++) {
    const t0 = optionStartMin(o);
    let w = 0;
    let n = 0;
    let s = 0;
    for (let t = t0; t < t0 + 60; t++) {
      // 誰も来ない分も「そこで着いたら」の待ちとして数える
      const d = r.delay[t] > 0 ? r.delay[t] : r.queue[t] > 0 ? r.queue[t] / 40 : 0;
      w += d * (r.arrivals[t] + 1);
      n += r.arrivals[t] + 1;
      s += d;
    }
    f[o] = n > 0 ? w / n : s / 60;
  }
  return f;
}

function agentKind(a: Agent): AgentKind {
  if (optionDay(a.choice) !== a.prefDay) return "day";
  if (Math.abs(optionHour(a.choice) + 0.5 - a.prefHour) >= 2) return "time";
  return "kept";
}

function placeAgents(agents: Agent[]) {
  for (const a of agents) a.tArrive = optionStartMin(a.choice) + a.minuteOffset;
}

function totalWaitHours(r: QueueResult): number {
  let s = 0;
  for (let t = 0; t < r.arrivals.length; t++) s += r.arrivals[t] * r.delay[t];
  return s / 60;
}

/**
 * U ターンの 4 日間を作る。
 * 1. 世帯ごとに希望の日・時刻と、ずらす負担を決める
 * 2. まず料金と予定だけで選ぶ (渋滞予測なし)
 * 3. 渋滞予測を見る世帯は、前の回の混み方をもとに少しずつ選び直す (ROUNDS 回)
 * 同じ seed なら左右の世界で同じ世帯・同じ好みになるので、料金だけが違う 2 つの世界を公平に比べられる。
 */
export function createSim(params: SimParams, policy: Policy): SimState {
  const agents = createAgents(params);
  const tasteSeed = (params.seed * 2654435761) >>> 0;
  const base = baseCosts(agents, params, tasteSeed);
  const toll = new Float64Array(OPTIONS);
  for (let o = 0; o < OPTIONS; o++) toll[o] = params.baseToll * tollFactor(policy.id, optionDay(o), optionHour(o));
  for (let i = 0; i < agents.length; i++) agents[i].choice = choose(i, base, toll, agents[i].vot, null);
  placeAgents(agents);
  // 事故は予測できないので、選ぶときの渋滞予測には入れない
  const planParams: SimParams = { ...params, incident: null };
  let r = runQueue(planParams, agents);
  const forecast = measureForecast(r);
  const roundWaitHours = [totalWaitHours(r)];
  const rng = mulberry32(params.seed ^ 0x3c6ef372);
  for (let k = 0; k < ROUNDS; k++) {
    // 慣れてくると選び直す人は減っていく (同じ穴へ全員が殺到して揺れ続けるのを防ぐ)
    const rechoose = RECHOOSE_PROB / (1 + k / 5);
    for (let i = 0; i < agents.length; i++) {
      const a = agents[i];
      const roll = rng();
      if (!a.responsive || roll >= rechoose) continue;
      a.choice = choose(i, base, toll, a.vot, forecast);
    }
    placeAgents(agents);
    r = runQueue(planParams, agents);
    // 次の年の予測は、いまの年の混み方そのもの
    forecast.set(measureForecast(r));
    roundWaitHours.push(totalWaitHours(r));
  }
  for (const a of agents) a.kind = agentKind(a);
  // 本番の 4 日間 (事故があればここで起きる)
  if (params.incident) r = runQueue(params, agents);
  agents.sort((a, b) => a.tArrive - b.tArrive || a.id - b.id);
  return {
    params,
    policy,
    agents,
    arrivals: r.arrivals,
    queue: r.queue,
    passed: r.passed,
    delay: r.delay,
    forecast,
    roundWaitHours,
    t: 0,
    series: [{ t: 0, queueKm: 0, waitMin: 0 }],
  };
}

/** グラフ用の記録間隔 (分) */
export const SERIES_EVERY = 20;

export function isFinished(s: SimState): boolean {
  return s.t >= HORIZON_MIN;
}

/** 表示の時刻を進める (計算は createSim で済んでいる) */
export function step(s: SimState, dtMin: number) {
  if (isFinished(s)) return;
  const t0 = s.t;
  const t1 = Math.min(HORIZON_MIN, s.t + dtMin);
  for (let k = Math.floor(t0 / SERIES_EVERY) + 1; k * SERIES_EVERY <= t1; k++) {
    const t = k * SERIES_EVERY;
    const i = Math.min(HORIZON_MIN - 1, t - 1);
    s.series.push({ t, queueKm: Math.round(queueKm(s.queue[i]) * 10) / 10, waitMin: Math.round(s.delay[i]) });
  }
  s.t = t1;
}

export function runToEnd(s: SimState): SimState {
  step(s, HORIZON_MIN);
  return s;
}

/** いまの行列の台数 */
export function queueNow(s: SimState): number {
  if (s.t <= 0) return 0;
  return s.queue[Math.min(HORIZON_MIN - 1, Math.floor(s.t) - 1)];
}

export function getStats(s: SimState): SimStats {
  const p = s.params;
  const T = Math.min(HORIZON_MIN, Math.floor(s.t));
  let passed = 0;
  let maxQ = 0;
  let waitSum = 0;
  let maxWait = 0;
  let arrivedCars = 0;
  let jams = 0;
  let jamMin = 0;
  let inJam = false;
  for (let t = 0; t < T; t++) {
    passed += s.passed[t];
    if (s.queue[t] > maxQ) maxQ = s.queue[t];
    waitSum += s.arrivals[t] * s.delay[t];
    arrivedCars += s.arrivals[t];
    if (s.arrivals[t] > 0 && s.delay[t] > maxWait) maxWait = s.delay[t];
    const km = queueKm(s.queue[t]);
    if (km >= JAM_KM) {
      jamMin++;
      if (!inJam) jams++;
      inJam = true;
    } else if (km < JAM_KM * 0.5) {
      inJam = false;
    }
  }
  let revenue = 0;
  const dayCars = [0, 0, 0, 0];
  let dayShift = 0;
  let timeShift = 0;
  let sched = 0;
  for (const a of s.agents) {
    dayCars[optionDay(a.choice)] += p.carsPerAgent;
    if (a.kind === "day") dayShift++;
    else if (a.kind === "time") timeShift++;
    sched += scheduleCost(a, a.choice);
    if (a.tArrive < T) revenue += tollAt(p, s.policy.id, a.tArrive) * p.carsPerAgent;
  }
  const n = s.agents.length;
  let tollSum = 0;
  for (const a of s.agents) tollSum += p.baseToll * tollFactor(s.policy.id, optionDay(a.choice), optionHour(a.choice));
  const qNow = queueNow(s);
  return {
    t: s.t,
    queueKm: queueKm(qNow),
    waitNowMin: T > 0 ? s.delay[T - 1] : 0,
    passed,
    maxQueueKm: queueKm(maxQ),
    jams10: jams,
    jam10Hours: jamMin / 60,
    avgWaitMin: arrivedCars > 0 ? waitSum / arrivedCars : 0,
    maxWaitMin: maxWait,
    waitHours: waitSum / 60,
    revenueM: revenue / 1e6,
    dayCars,
    dayShiftShare: n > 0 ? dayShift / n : 0,
    timeShiftShare: n > 0 ? timeShift / n : 0,
    avgToll: n > 0 ? tollSum / n : 0,
    avgScheduleCost: n > 0 ? sched / n : 0,
  };
}

/** 日ごとの台数・待ち・最長の行列 */
export function dayStats(s: SimState): DayStats[] {
  const out: DayStats[] = Array.from({ length: DAYS }, () => ({ cars: 0, waitHours: 0, maxQueueKm: 0 }));
  for (let t = 0; t < HORIZON_MIN; t++) {
    const d = Math.min(DAYS - 1, Math.floor(t / 1440));
    out[d].cars += s.arrivals[t];
    out[d].waitHours += (s.arrivals[t] * s.delay[t]) / 60;
    out[d].maxQueueKm = Math.max(out[d].maxQueueKm, queueKm(s.queue[t]));
  }
  return out;
}

export type AggregateStats = Omit<SimStats, "t" | "queueKm" | "waitNowMin"> & {
  days: DayStats[];
};

/** 世帯を作り直して runs 回まわした平均 */
export function aggregate(params: SimParams, policy: Policy, runs: number): AggregateStats {
  const keys = [
    "passed",
    "maxQueueKm",
    "jams10",
    "jam10Hours",
    "avgWaitMin",
    "maxWaitMin",
    "waitHours",
    "revenueM",
    "dayShiftShare",
    "timeShiftShare",
    "avgToll",
    "avgScheduleCost",
  ] as const;
  const acc: Record<(typeof keys)[number], number> = Object.fromEntries(keys.map((k) => [k, 0])) as never;
  const dayCars = [0, 0, 0, 0];
  const days: DayStats[] = Array.from({ length: DAYS }, () => ({ cars: 0, waitHours: 0, maxQueueKm: 0 }));
  for (let r = 0; r < runs; r++) {
    const s = runToEnd(createSim({ ...params, seed: params.seed + r * 7919 }, policy));
    const st = getStats(s);
    for (const k of keys) acc[k] += st[k];
    for (let d = 0; d < DAYS; d++) dayCars[d] += st.dayCars[d];
    const ds = dayStats(s);
    for (let d = 0; d < DAYS; d++) {
      days[d].cars += ds[d].cars / runs;
      days[d].waitHours += ds[d].waitHours / runs;
      days[d].maxQueueKm += ds[d].maxQueueKm / runs;
    }
  }
  const out = {} as Record<(typeof keys)[number], number>;
  for (const k of keys) out[k] = acc[k] / runs;
  return { ...out, dayCars: dayCars.map((v) => v / runs), days };
}

/** 1/1 0:00 からの分 → "1/2 14:05" */
export function fmtDateTime(tMin: number): string {
  const d = Math.min(DAYS, Math.floor(tMin / 1440));
  const m = Math.floor(tMin - d * 1440);
  const h = Math.floor(m / 60);
  return `1/${d + 1} ${h}:${String(m % 60).padStart(2, "0")}`;
}
