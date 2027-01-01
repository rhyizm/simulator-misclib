/**
 * 薬価の改定と後発医薬品の供給不足のシミュレーション: 純粋な計算モデル。
 *
 * 1 か月ずつ進める。12 種類の後発医薬品 (成分) を、8 つの製薬会社がそれぞれ何品目か作っている。
 *   - 薬局・病院は毎月、どの薬も同じ量 (100) を注文する。注文はふだんの取引先 (シェア) に振り分ける。
 *   - 各社の製品には月の生産能力と在庫がある。受けた注文より出せる量が少なければ「限定出荷」。
 *   - 出せなかった分はほかの会社に回る。ただし赤字の品目は、ほかの会社の客まで引き受けない。
 *   - 会社は、工場の不正や品質問題で業務停止になることがある。赤字の品目が多い会社ほど起きやすい。
 *   - 赤字が 1 年続いた品目は、いずれ販売をやめる (半年の経過措置のあと撤退)。
 *   - 黒字で、注文が能力を上回っている品目は、少しずつ増産の投資をする。
 *   - 毎年 4 月に、国が薬価を改定する。新しい薬価は「市場で実際に売れた値段 + 2%」。
 *     値引き競争が激しい (作る会社が多い) ほど、薬価は大きく下がる。品薄の薬は値引きが小さい。
 * 描画や React に依存しないので、ブラウザでも Node のテストでも同じコードが動く。
 */

export type PolicyId = "frozen" | "biennial" | "current" | "annual" | "floor" | "rescue" | "reserve";

export interface Policy {
  id: PolicyId;
  label: string;
  short: string;
  description: string;
}

export const POLICIES: Policy[] = [
  {
    id: "frozen",
    label: "薬価を下げない",
    short: "据え置き",
    description: "10 年間、薬価を一度も改定しない。比べるための基準。",
  },
  {
    id: "biennial",
    label: "2 年に 1 回",
    short: "2 年に 1 回",
    description: "2020 年度までのやり方。偶数年度 (2028, 2030, …) の 4 月だけ、すべての品目を改定する。",
  },
  {
    id: "current",
    label: "いまのルール",
    short: "いま",
    description:
      "毎年改定する。偶数年度はすべての品目、奇数年度 (中間年: 2027, 2029, …) は値引き (乖離) の大きい品目だけ。",
  },
  {
    id: "annual",
    label: "毎年すべて",
    short: "毎年すべて",
    description: "中間年も含めて、毎年すべての品目を改定する。",
  },
  {
    id: "floor",
    label: "いま + 最低薬価",
    short: "+ 最低薬価",
    description: "いまのルールに、これより下げない「最低薬価」を足す。2027 年の平均原価の 1.25 倍に決め、そのあとは据え置く。",
  },
  {
    id: "rescue",
    label: "いま + 不採算品再算定",
    short: "+ 再算定",
    description:
      "いまのルールに、改定のときに作る会社の多くが赤字になっている薬の値段を「原価 + 15%」まで引き上げる救済を足す。",
  },
  {
    id: "reserve",
    label: "いま + 在庫の義務",
    short: "+ 在庫義務",
    description:
      "いまのルールのまま、どの会社にも 2 か月分の在庫と 1 割の余力を義務づける。そのぶん原価は 4% 上がるが、薬価には上乗せしない。",
  },
];

export function getPolicy(id: PolicyId): Policy {
  return POLICIES.find((p) => p.id === id) ?? POLICIES[0];
}

export interface DrugDef {
  name: string;
  /** 2027 年 4 月の薬価 (円 / 錠・本) */
  price: number;
}

export const DRUGS: DrugDef[] = [
  { name: "降圧薬", price: 10.1 },
  { name: "抗菌薬", price: 21.3 },
  { name: "せき止め", price: 5.9 },
  { name: "たん切り", price: 6.1 },
  { name: "解熱鎮痛薬", price: 7.5 },
  { name: "胃薬", price: 10.4 },
  { name: "糖尿病薬", price: 14.0 },
  { name: "抗アレルギー", price: 12.2 },
  { name: "睡眠薬", price: 9.8 },
  { name: "抗てんかん薬", price: 17.6 },
  { name: "抗がん剤 (注)", price: 1380 },
  { name: "麻酔薬 (注)", price: 265 },
];

export const COMPANIES = ["A", "B", "C", "D", "E", "F", "G", "H"];

export interface SimParams {
  /** 最初の月 (ISO, 1 日) */
  startDate: string;
  months: number;
  seed: number;
  /** 薬ごとに作っている会社の数の範囲 */
  makersMin: number;
  makersMax: number;
  /** 2027 年時点の原価 / 市場での値段 の範囲 (1 に近いほど赤字すれすれ) */
  costRatioMin: number;
  costRatioMax: number;
  /** 原価の上がり方 (年率) */
  costInflation: number;
  /** 値引きの基本 (作る会社が 1 社でもこれだけ値引く) */
  discountBase: number;
  /** 作る会社が 1 社増えるごとに増える値引き */
  discountPerMaker: number;
  /** 会社の業務停止の起きやすさ (月あたり、全品目が黒字のとき) */
  companyHazard: number;
  /** 赤字の品目が多い会社ほど、業務停止が何倍まで起きやすくなるか */
  hazardLossMult: number;
  /** 品目ごとの小さなトラブル (原薬が届かない等) の起きやすさ (月あたり) */
  productHazard: number;
  /** 特定の月に、いちばん多くの品目を作っている会社を業務停止にする (シナリオ用) */
  forcedHalt: { month: number; months: number } | null;
}

export type ProductState = "normal" | "limited" | "halted" | "exiting" | "gone" | "entering";

export interface Product {
  drug: number;
  company: number;
  /** 注文の取り分 (その薬の中での割合) */
  share: number;
  /** 月の生産能力 (注文 100 に対して) */
  capacity: number;
  /** 在庫 */
  stock: number;
  /** 1 単位の原価 (円)。インフレで上がる */
  cost: number;
  state: ProductState;
  /** 品目単位のトラブルで止まっている残り月数 */
  troubleLeft: number;
  /** 赤字が続いている月数 */
  lossStreak: number;
  /** 撤退の経過措置の残り月数 / 新規参入の準備の残り月数 */
  countdown: number;
  /** 注文が能力を上回った月が続いた数 */
  tightStreak: number;
  /** 今月、受けた注文 (ふだんの客 + ほかから回ってきた分) */
  ordered: number;
  /** 今月、出せた量 */
  shipped: number;
}

export interface DrugState {
  price: number;
  /** 改定前の薬価 (最初の月) */
  price0: number;
  /** 2027 年の平均原価 (最低薬価の基準) */
  cost0: number;
  /** 今月、薬局に届いた量 (100 のうち) */
  supplied: number;
  /** 直近 3 か月に品薄があったか (値引きが小さくなる) */
  shortRecent: number;
  /** 今月の値引き率 */
  discount: number;
}

export interface SeriesPoint {
  month: number;
  /** 注文の 95% 未満しか届かなかった薬の数 */
  shortDrugs: number;
  /** 限定出荷・供給停止の品目の割合 (%) */
  limitedPct: number;
  /** 平均薬価 (最初 = 100) */
  priceIdx: number;
  /** 平均原価 (最初の薬価 = 100 に対して) */
  costIdx: number;
  /** 作っている品目の数 */
  products: number;
  /** 薬剤費の累計 (据え置きの 1 か月分 = 1) */
  spendCum: number;
}

export interface SimState {
  params: SimParams;
  policy: PolicyId;
  month: number;
  rand: () => number;
  drugs: DrugState[];
  products: Product[];
  /** 会社の業務停止の残り月数 */
  companyHalt: number[];
  /** 累計 */
  shortDrugMonths: number;
  unmet: number;
  substituted: number;
  demandTotal: number;
  spend: number;
  /** 1 か月あたりの基準の薬剤費 (最初の薬価 × 注文) */
  spendUnit: number;
  exits: number;
  entries: number;
  haltEvents: number;
  limitedProductMonths: number;
  productMonths: number;
  series: SeriesPoint[];
}

export const DT = 1;
export const DEMAND = 100;
/** 後発品が足りないとき、先発品に切り替えられる割合と、その値段 (後発品の最初の薬価の何倍か) */
export const SUBSTITUTABLE = 0.6;
export const BRAND_MULT = 2.5;
/** 調整幅 */
const ADJUST = 0.02;
/** 中間年に改定する品目の、値引き率のしきい値 */
const MID_YEAR_THRESHOLD = 0.03;
/** 在庫の義務 */
const RESERVE_MONTHS = 2;
const RESERVE_SLACK = 0.1;
const RESERVE_COST = 1.04;
/** 最低薬価 = 2027 年の平均原価のこの倍数 (そのあとは据え置き) */
const FLOOR_MULT = 1.25;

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

function monthDate(params: SimParams, month: number): { y: number; m: number } {
  const [y0, m0] = params.startDate.split("-").map(Number);
  const t = y0 * 12 + (m0 - 1) + month;
  return { y: Math.floor(t / 12), m: (t % 12) + 1 };
}

export function dateLabel(params: SimParams, month: number): string {
  const { y, m } = monthDate(params, month);
  return `${y} 年 ${m} 月`;
}

export function shortDate(params: SimParams, month: number): string {
  const { y, m } = monthDate(params, month);
  return `${y}/${String(m).padStart(2, "0")}`;
}

/** その月が 4 月なら、年度 (4 月の年) を返す */
function aprilYear(params: SimParams, month: number): number | null {
  const { y, m } = monthDate(params, month);
  return m === 4 ? y : null;
}

/** 品目の原価 (在庫の義務があれば、その費用を含む) */
export function effectiveCost(s: SimState, p: Product): number {
  return s.policy === "reserve" ? p.cost * RESERVE_COST : p.cost;
}

function active(p: Product): boolean {
  return p.state !== "gone" && p.state !== "entering";
}

export function createSim(params: SimParams, policy: PolicyId): SimState {
  const rand = mulberry32(params.seed);
  const drugs: DrugState[] = [];
  const products: Product[] = [];
  const reserve = policy === "reserve";
  DRUGS.forEach((def, d) => {
    const n = params.makersMin + Math.floor(rand() * (params.makersMax - params.makersMin + 1));
    // 会社をランダムに n 社選ぶ
    const order = COMPANIES.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const chosen = order.slice(0, n).sort((a, b) => a - b);
    const weights = chosen.map(() => 0.5 + rand());
    const wsum = weights.reduce((a, b) => a + b, 0);
    const discount = Math.min(0.15, params.discountBase + params.discountPerMaker * (n - 1));
    const market = def.price * (1 - discount);
    let costSum = 0;
    chosen.forEach((c, k) => {
      const share = weights[k] / wsum;
      const ratio = params.costRatioMin + rand() * (params.costRatioMax - params.costRatioMin);
      const cost = market * ratio;
      costSum += cost * share;
      const slack = reserve ? RESERVE_SLACK + 0.1 * rand() : 0.05 + 0.15 * rand();
      products.push({
        drug: d,
        company: c,
        share,
        capacity: share * DEMAND * (1 + slack),
        stock: share * DEMAND * (reserve ? RESERVE_MONTHS : 0.5),
        cost,
        state: "normal",
        troubleLeft: 0,
        lossStreak: 0,
        countdown: 0,
        tightStreak: 0,
        ordered: 0,
        shipped: 0,
      });
    });
    drugs.push({
      price: def.price,
      price0: def.price,
      cost0: costSum,
      supplied: DEMAND,
      shortRecent: 0,
      discount,
    });
  });
  const s: SimState = {
    params,
    policy,
    month: 0,
    rand,
    drugs,
    products,
    companyHalt: COMPANIES.map(() => 0),
    shortDrugMonths: 0,
    unmet: 0,
    substituted: 0,
    demandTotal: 0,
    spend: 0,
    spendUnit: DRUGS.reduce((a, d) => a + d.price * DEMAND, 0),
    exits: 0,
    entries: 0,
    haltEvents: 0,
    limitedProductMonths: 0,
    productMonths: 0,
    series: [],
  };
  s.series.push(point(s));
  return s;
}

function activeMakers(s: SimState, d: number): Product[] {
  return s.products.filter((p) => p.drug === d && active(p));
}

/** 値引き率: 作る会社が多いほど大きく、品薄なら小さい */
function discountOf(s: SimState, d: number): number {
  const n = activeMakers(s, d).length;
  const p = s.params;
  const full = Math.min(0.15, p.discountBase + p.discountPerMaker * Math.max(0, n - 1));
  return s.drugs[d].shortRecent > 0 ? Math.min(full, 0.01) : full;
}

function revise(s: SimState, year: number) {
  const pol = s.policy;
  if (pol === "frozen") return;
  const even = year % 2 === 0;
  if (pol === "biennial" && !even) return;
  s.drugs.forEach((dr, d) => {
    const disc = dr.discount;
    const midYear = !even && (pol === "current" || pol === "floor" || pol === "rescue" || pol === "reserve");
    if (!(midYear && disc <= MID_YEAR_THRESHOLD)) {
      // 市場での値段 + 調整幅。改定で薬価が上がることはない
      dr.price = Math.min(dr.price, dr.price * (1 - disc) + dr.price * ADJUST);
    }
    if (pol === "floor") dr.price = Math.max(dr.price, dr.cost0 * FLOOR_MULT);
    if (pol === "rescue") {
      const makers = activeMakers(s, d);
      if (makers.length > 0) {
        const market = dr.price * (1 - disc);
        let lossShare = 0;
        let costSum = 0;
        let shareSum = 0;
        for (const m of makers) {
          if (effectiveCost(s, m) > market) lossShare += m.share;
          costSum += effectiveCost(s, m) * m.share;
          shareSum += m.share;
        }
        if (shareSum > 0 && lossShare / shareSum >= 0.5) {
          dr.price = Math.max(dr.price, ((costSum / shareSum) * 1.15) / (1 - disc));
        }
      }
    }
  });
}

function redistributeShares(s: SimState, d: number) {
  const makers = activeMakers(s, d);
  const total = makers.reduce((a, m) => a + m.share, 0);
  if (total <= 0) {
    const capSum = makers.reduce((a, m) => a + m.capacity, 0);
    for (const m of makers) m.share = capSum > 0 ? m.capacity / capSum : 1 / makers.length;
    return;
  }
  for (const m of makers) m.share /= total;
}

export function step(s: SimState) {
  const P = s.params;
  if (s.month >= P.months) return;
  const rand = s.rand;
  const month = s.month;
  const inflM = Math.pow(1 + P.costInflation, 1 / 12);

  // 1. 4 月は薬価改定
  // (2027 年 4 月は中間年の改定から始まる)
  const ay = aprilYear(P, month);
  if (ay !== null) revise(s, ay);

  // 2. 会社の業務停止
  let forcedCompany = -1;
  if (P.forcedHalt && P.forcedHalt.month === month) {
    let best = -1;
    for (let c = 0; c < COMPANIES.length; c++) {
      const n = s.products.filter((p) => p.company === c && active(p)).length;
      if (n > best) {
        best = n;
        forcedCompany = c;
      }
    }
  }
  for (let c = 0; c < COMPANIES.length; c++) {
    if (s.companyHalt[c] > 0 && c !== forcedCompany) {
      s.companyHalt[c]--;
      continue;
    }
    const own = s.products.filter((p) => p.company === c && active(p));
    if (own.length === 0) continue;
    const losing = own.filter((p) => p.lossStreak >= 3).length / own.length;
    const h = P.companyHazard * (1 + (P.hazardLossMult - 1) * losing);
    const forced = c === forcedCompany;
    if (forced || rand() < h) {
      s.companyHalt[c] = forced ? P.forcedHalt!.months : 6 + Math.floor(rand() * 13);
      s.haltEvents++;
    }
  }

  // 3. 品目ごとの小さなトラブル、参入の準備、撤退の経過措置
  for (const p of s.products) {
    if (p.state === "gone") continue;
    if (p.state === "entering") {
      p.countdown--;
      if (p.countdown <= 0) {
        p.state = "normal";
        p.share = 0.25;
        redistributeShares(s, p.drug);
      }
      continue;
    }
    if (p.troubleLeft > 0) p.troubleLeft--;
    else if (rand() < P.productHazard) p.troubleLeft = 2 + Math.floor(rand() * 5);
    p.cost *= inflM;
  }

  // 4. 薬ごとに注文を配って出荷する
  let shortDrugs = 0;
  for (let d = 0; d < s.drugs.length; d++) {
    const dr = s.drugs[d];
    dr.discount = discountOf(s, d);
    const market = dr.price * (1 - dr.discount);
    const makers = activeMakers(s, d);
    const reserve = s.policy === "reserve";
    // 出せる量 = 今月の生産 + 在庫
    const avail = new Map<Product, number>();
    for (const m of makers) {
      const stopped = s.companyHalt[m.company] > 0 || m.troubleLeft > 0;
      const prod = stopped ? 0 : m.capacity;
      avail.set(m, prod + m.stock);
      m.ordered = m.share * DEMAND;
      m.shipped = 0;
    }
    // ふだんの客に出す
    let unfilled = 0;
    for (const m of makers) {
      const q = Math.min(m.ordered, avail.get(m)!);
      m.shipped = q;
      unfilled += m.ordered - q;
    }
    // 出せなかった分は、ほかの会社に回る。赤字の品目はほかの客を引き受けない
    if (unfilled > 1e-9) {
      const takers = makers.filter((m) => effectiveCost(s, m) < market && avail.get(m)! - m.shipped > 1e-9);
      let spare = takers.reduce((a, m) => a + (avail.get(m)! - m.shipped), 0);
      // 他社の分の注文は、引き受けてくれそうな会社に殺到する (受けた注文として数える)
      const others = makers.filter((m) => !takers.includes(m) && m.shipped >= m.ordered - 1e-9 && s.companyHalt[m.company] === 0 && m.troubleLeft === 0);
      const rush = takers.length + others.length;
      if (rush > 0) {
        const per = unfilled / rush;
        for (const m of [...takers, ...others]) m.ordered += per;
      }
      if (spare > 0) {
        const give = Math.min(unfilled, spare);
        for (const m of takers) {
          const sp = avail.get(m)! - m.shipped;
          m.shipped += give * (sp / spare);
        }
        unfilled -= give;
        spare -= give;
      }
    }
    // 在庫と状態を更新
    let supplied = 0;
    for (const m of makers) {
      const stopped = s.companyHalt[m.company] > 0 || m.troubleLeft > 0;
      // 余った分は在庫にする。ただし目標 (ふだんは半月分、義務があれば 2 か月分) までしか作らない
      const target = m.share * DEMAND * (reserve ? RESERVE_MONTHS : 0.5);
      m.stock = Math.max(0, Math.min(avail.get(m)! - m.shipped, target));
      supplied += m.shipped;
      const profitable = effectiveCost(s, m) < market;
      m.lossStreak = profitable ? 0 : m.lossStreak + 1;
      if (m.ordered > m.capacity * 1.001) m.tightStreak++;
      else m.tightStreak = 0;
      // 黒字で、注文が能力を上回り続けるなら増産する
      if (profitable && m.tightStreak >= 6) {
        const targetCap = m.ordered * (reserve ? 1 + RESERVE_SLACK : 1.05);
        if (m.capacity < targetCap) m.capacity = Math.min(targetCap, m.capacity + 0.02 * DEMAND);
      }
      // 赤字が 1 年続いたら、撤退を考える
      if (m.state !== "exiting" && m.lossStreak >= 12 && rand() < 1 / 12) {
        m.state = "exiting";
        m.countdown = 6;
      }
      if (m.state === "exiting") {
        m.countdown--;
        if (m.countdown <= 0) {
          m.state = "gone";
          m.share = 0;
          m.stock = 0;
          s.exits++;
          // 客は残った会社へ移る。残った会社は能力に合わせて取り分を増やす
          const rest = makers.filter((x) => x !== m && x.state !== "gone");
          const sum = rest.reduce((a, x) => a + x.share, 0);
          if (sum > 0) for (const x of rest) x.share /= sum;
          else for (const x of rest) x.share = 1 / rest.length;
        }
      } else if (stopped) {
        m.state = "halted";
      } else if (m.shipped < m.ordered - 1e-6) {
        m.state = "limited";
      } else {
        m.state = "normal";
      }
    }
    // 限定出荷の会社が増産できるよう、取り分は能力に少しずつ寄せる (注文の付け替え)
    const alive = makers.filter((m) => m.state !== "gone");
    if (alive.length > 0) {
      const capSum = alive.reduce((a, m) => a + m.capacity, 0);
      for (const m of alive) m.share = 0.97 * m.share + 0.03 * (m.capacity / capSum);
      redistributeShares(s, d);
    }

    // 新規参入: 作る会社が 3 社以下で、新しく作っても儲かる値段なら、いずれ参入がある
    const nAlive = alive.length + s.products.filter((p) => p.drug === d && p.state === "entering").length;
    const avgCost = dr.cost0 * Math.pow(1 + P.costInflation, month / 12) * (s.policy === "reserve" ? RESERVE_COST : 1);
    if (nAlive <= 3 && market > avgCost * 1.1 && rand() < 1 / 36) {
      const present = new Set(s.products.filter((p) => p.drug === d && p.state !== "gone").map((p) => p.company));
      const cand = COMPANIES.map((_, i) => i).filter((i) => !present.has(i));
      if (cand.length > 0) {
        const c = cand[Math.floor(rand() * cand.length)];
        const old = s.products.find((p) => p.drug === d && p.company === c);
        const np: Product = {
          drug: d,
          company: c,
          share: 0,
          capacity: 0.3 * DEMAND,
          stock: 0,
          cost: avgCost,
          state: "entering",
          troubleLeft: 0,
          lossStreak: 0,
          countdown: 18,
          tightStreak: 0,
          ordered: 0,
          shipped: 0,
        };
        if (old) Object.assign(old, np);
        else s.products.push(np);
        s.entries++;
      }
    }

    dr.supplied = supplied;
    const short = DEMAND - supplied;
    if (supplied < DEMAND * 0.95) {
      shortDrugs++;
      dr.shortRecent = 3;
    } else if (dr.shortRecent > 0) dr.shortRecent--;
    const sub = short * SUBSTITUTABLE;
    s.substituted += sub;
    s.unmet += short - sub;
    s.demandTotal += DEMAND;
    s.spend += supplied * dr.price + sub * dr.price0 * BRAND_MULT;
  }
  s.shortDrugMonths += shortDrugs;

  // 限定出荷・供給停止の品目を数える
  for (const p of s.products) {
    if (!active(p)) continue;
    s.productMonths++;
    if (p.state === "limited" || p.state === "halted") s.limitedProductMonths++;
  }

  s.month++;
  s.series.push(point(s, shortDrugs));
}

function point(s: SimState, shortDrugs = 0): SeriesPoint {
  let pSum = 0;
  let cSum = 0;
  s.drugs.forEach((dr, d) => {
    pSum += dr.price / dr.price0;
    const makers = activeMakers(s, d);
    const sh = makers.reduce((a, m) => a + m.share, 0);
    const c = sh > 0 ? makers.reduce((a, m) => a + effectiveCost(s, m) * m.share, 0) / sh : dr.cost0 * Math.pow(1 + s.params.costInflation, s.month / 12);
    cSum += c / dr.price0;
  });
  const act = s.products.filter(active);
  const lim = act.filter((p) => p.state === "limited" || p.state === "halted").length;
  return {
    month: s.month,
    shortDrugs,
    limitedPct: act.length > 0 ? Math.round((lim / act.length) * 1000) / 10 : 0,
    priceIdx: Math.round((pSum / s.drugs.length) * 1000) / 10,
    costIdx: Math.round((cSum / s.drugs.length) * 1000) / 10,
    products: act.length,
    spendCum: Math.round((s.spend / s.spendUnit) * 10) / 10,
  };
}

export function isFinished(s: SimState): boolean {
  return s.month >= s.params.months;
}

export function runToEnd(s: SimState): SimState {
  while (!isFinished(s)) step(s);
  return s;
}

export interface SimStats {
  month: number;
  /** 品薄だった薬 × 月 */
  shortDrugMonths: number;
  /** 届かなかった薬のうち、先発品にも切り替えられなかった割合 (%) */
  unmetPct: number;
  /** 限定出荷・供給停止の品目の割合 (期間平均、%) */
  limitedPct: number;
  /** 薬剤費 (据え置きの 1 か月分 = 1) */
  spend: number;
  /** 先発品への切り替えで増えた薬剤費 (同じ単位) */
  substituteSpend: number;
  exits: number;
  entries: number;
  haltEvents: number;
  /** いまの平均薬価 (最初 = 100) */
  priceIdx: number;
  /** いま作っている品目の数 */
  products: number;
}

export function getStats(s: SimState): SimStats {
  const last = s.series[s.series.length - 1];
  let subSpend = 0;
  // 先発品の値段は薬ごとに違うので、平均の最初の薬価で近似する
  const avgP0 = s.spendUnit / (DEMAND * s.drugs.length);
  subSpend = (s.substituted * avgP0 * BRAND_MULT) / s.spendUnit;
  return {
    month: s.month,
    shortDrugMonths: s.shortDrugMonths,
    unmetPct: s.demandTotal > 0 ? (s.unmet / s.demandTotal) * 100 : 0,
    limitedPct: s.productMonths > 0 ? (s.limitedProductMonths / s.productMonths) * 100 : 0,
    spend: s.spend / s.spendUnit,
    substituteSpend: subSpend,
    exits: s.exits,
    entries: s.entries,
    haltEvents: s.haltEvents,
    priceIdx: last.priceIdx,
    products: last.products,
  };
}

export interface AggregateStats {
  shortDrugMonths: number;
  unmetPct: number;
  limitedPct: number;
  spend: number;
  exits: number;
  entries: number;
  haltEvents: number;
  priceIdx: number;
  products: number;
  /** 品薄が 1 年以上続いたことのある薬の数 */
  longShortageDrugs: number;
}

export function aggregate(params: SimParams, policy: PolicyId, runs: number): AggregateStats {
  const acc: AggregateStats = {
    shortDrugMonths: 0,
    unmetPct: 0,
    limitedPct: 0,
    spend: 0,
    exits: 0,
    entries: 0,
    haltEvents: 0,
    priceIdx: 0,
    products: 0,
    longShortageDrugs: 0,
  };
  for (let r = 0; r < runs; r++) {
    const s = createSim({ ...params, seed: params.seed + r * 7919 }, policy);
    const streak = s.drugs.map(() => 0);
    const long = s.drugs.map(() => false);
    while (!isFinished(s)) {
      step(s);
      s.drugs.forEach((dr, d) => {
        streak[d] = dr.supplied < DEMAND * 0.95 ? streak[d] + 1 : 0;
        if (streak[d] >= 12) long[d] = true;
      });
    }
    const st = getStats(s);
    acc.shortDrugMonths += st.shortDrugMonths;
    acc.unmetPct += st.unmetPct;
    acc.limitedPct += st.limitedPct;
    acc.spend += st.spend;
    acc.exits += st.exits;
    acc.entries += st.entries;
    acc.haltEvents += st.haltEvents;
    acc.priceIdx += st.priceIdx;
    acc.products += st.products;
    acc.longShortageDrugs += long.filter(Boolean).length;
  }
  for (const k of Object.keys(acc) as (keyof AggregateStats)[]) acc[k] /= runs;
  return acc;
}

export interface PolicyPoint {
  policy: PolicyId;
  /** 薬剤費 (据え置き = 100) */
  spendIdx: number;
  shortDrugMonths: number;
}

/** すべての方針を同じ乱数で回し、薬剤費と品薄の関係を出す */
export function comparePolicies(params: SimParams, runs: number): PolicyPoint[] {
  const all = POLICIES.map((p) => ({ id: p.id, a: aggregate(params, p.id, runs) }));
  const base = all[0].a.spend;
  return all.map(({ id, a }) => ({
    policy: id,
    spendIdx: (a.spend / base) * 100,
    shortDrugMonths: a.shortDrugMonths,
  }));
}
