// 사이트와 디스코드 봇이 같이 쓰는 순수 로직 (레이팅 계산, 팀 밸런싱)
export const POS = ['TOP', 'JGL', 'MID', 'ADC', 'SUP'];
export const POS_KO = { TOP: '탑', JGL: '정글', MID: '미드', ADC: '원딜', SUP: '서폿' };
export const TIER_SEED = { 아이언: 800, 브론즈: 950, 실버: 1100, 골드: 1250, 플래티넘: 1400, 에메랄드: 1550, 다이아: 1700, 마스터: 1900 };

const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

/* ---------- 레이팅 · 통계 ---------- */
// Elo 방식: 팀 평균 레이팅으로 기대 승률을 구하고, 처음 10판은 변동 폭을 키워요.
// R = 룰 id → 룰. 각 경기 객체에는 선수별 레이팅 변동 m._d 를 붙여요.
export function computeStats(players, matches, R) {
  const st = {};
  for (const p of players) {
    st[p.id] = { g: 0, w: 0, k: 0, d: 0, a: 0, kg: 0, pos: {}, champ: {}, duo: {}, form: [],
      rating: { sr: p.seed, aram: p.seed }, pg: { sr: { g: 0, w: 0 }, aram: { g: 0, w: 0 } }, hist: { sr: [p.seed], aram: [p.seed] } };
  }
  const bump = (o, key, win) => { const x = (o[key] ??= { g: 0, w: 0 }); x.g++; if (win) x.w++; };
  for (const m of [...matches].sort((a, b) => Date.parse(a.date) - Date.parse(b.date))) {
    const pool = R[m.ruleset]?.pool ?? null;
    const sides = ['blue', 'red'].map((side) => ({ side, win: m.winner === side, team: m.teams[side].filter((e) => st[e.player]) }));
    m._d = {};
    if (pool && sides.every((s) => s.team.length)) {
      const avg = sides.map((s) => s.team.reduce((a, e) => a + st[e.player].rating[pool], 0) / s.team.length);
      sides.forEach((s, i) => {
        const exp = 1 / (1 + 10 ** ((avg[1 - i] - avg[i]) / 400));
        for (const e of s.team) m._d[e.player] = (st[e.player].pg[pool].g < 10 ? 40 : 28) * ((s.win ? 1 : 0) - exp);
      });
      for (const s of sides) for (const e of s.team) {
        const x = st[e.player];
        x.rating[pool] += m._d[e.player]; x.hist[pool].push(x.rating[pool]);
        x.pg[pool].g++; if (s.win) x.pg[pool].w++;
      }
    }
    for (const s of sides) for (const e of s.team) {
      const x = st[e.player];
      x.g++; if (s.win) x.w++;
      x.form.push(s.win);
      if (e.k != null) { x.k += e.k; x.d += e.d; x.a += e.a; x.kg++; }
      if (e.pos) bump(x.pos, e.pos, s.win);
      if (e.champion) bump(x.champ, e.champion, s.win);
      for (const t of s.team) if (t.player !== e.player) bump(x.duo, t.player, s.win);
    }
  }
  return st;
}

/* ---------- 팀 밸런싱 ---------- */
const PERMS = (function perms(a) { return a.length <= 1 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p])); })(POS);
const prefCost = (p, pos) => (p.main === pos ? 0 : p.sub === pos ? 30 : 80);
const offCost = (p, pos) => (p.main === pos ? 1000 : p.sub === pos ? 60 : 0);

// 팀 하나에 포지션을 배정하고, 포지션 불일치만큼 깎은 "실효 레이팅 합"을 돌려줘요.
function assignTeam(team, mode, rate) {
  const raw = team.reduce((a, p) => a + rate(p), 0);
  if (mode === 'none' || team.length !== 5) return { pos: team.map(() => null), pen: 0, eff: raw };
  if (mode === 'random') { const pos = shuffle(POS); return { pos, pen: 0, eff: raw - team.reduce((a, p, i) => a + prefCost(p, pos[i]), 0) }; }
  const cost = mode === 'offrole' ? offCost : prefCost;
  let best = null;
  for (const perm of PERMS) {
    const c = team.reduce((a, p, i) => a + cost(p, perm[i]), 0);
    if (!best || c < best.c) best = { c, pos: perm };
  }
  return mode === 'offrole' ? { pos: best.pos, pen: best.c, eff: raw } : { pos: best.pos, pen: best.c, eff: raw - best.c };
}

// players: 참가자 객체 배열, st: computeStats 결과
export function balance(players, rule, st) {
  const pool = rule.pool ?? 'sr';
  const rate = (p) => st[p.id].rating[pool];
  const ps = [...players].sort((a, b) => rate(b) - rate(a));
  const n = ps.length, half = n / 2;

  if (rule.method === 'captain') {
    const [c1, c2, ...rest] = ps;
    const order = rest.map((_, i) => (Math.floor((i + 1) / 2) % 2 === 0 ? c2 : c1)); // 낮은 팀장부터 1-2-2-2-1
    return { kind: 'captain', captains: [c1, c2], rest, order, pool };
  }

  // 모든 반반 조합을 다 따져봐요 (10명이면 126가지).
  const scoreMode = rule.positions === 'random' ? 'none' : rule.positions;
  const out = [];
  for (let mask = 1; mask < 1 << n; mask += 2) {
    let bits = 0; for (let v = mask; v; v &= v - 1) bits++;
    if (bits !== half) continue;
    const A = ps.filter((_, i) => mask & (1 << i)), B = ps.filter((_, i) => !(mask & (1 << i)));
    const a = assignTeam(A, scoreMode, rate), b = assignTeam(B, scoreMode, rate);
    out.push({ A, B, a, b, score: Math.abs(a.eff - b.eff) / half + (0.25 * (a.pen + b.pen)) / half });
  }
  out.sort((x, y) => x.score - y.score);
  const options = out.slice(0, 3).map((o) => {
    const flip = Math.random() < 0.5; // 진영은 무작위로
    let [T1, t1, T2, t2] = flip ? [o.B, o.b, o.A, o.a] : [o.A, o.a, o.B, o.b];
    if (rule.positions === 'random') { t1 = assignTeam(T1, 'random', rate); t2 = assignTeam(T2, 'random', rate); }
    const side = (T, t) => ({
      avg: t.eff / half,
      members: T.map((p, i) => ({ p, pos: t.pos[i], rating: Math.round(rate(p)) })).sort((x, y) => POS.indexOf(x.pos) - POS.indexOf(y.pos)),
    });
    const blue = side(T1, t1), red = side(T2, t2);
    return { blue, red, diff: Math.abs(blue.avg - red.avg), pBlue: 1 / (1 + 10 ** ((red.avg - blue.avg) / 400)) };
  });
  return { kind: 'teams', options, pool };
}
