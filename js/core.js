// 사이트와 디스코드 봇이 같이 쓰는 순수 로직 (전적 통계, 티어 기준 팀 밸런싱)
export const POS = ['TOP', 'JGL', 'MID', 'ADC', 'SUP'];
export const POS_KO = { TOP: '탑', JGL: '정글', MID: '미드', ADC: '원딜', SUP: '서폿' };
export const TIER_SEED = { 아이언: 800, 브론즈: 950, 실버: 1100, 골드: 1250, 플래티넘: 1400, 에메랄드: 1550, 다이아: 1700, 마스터: 1900, 그랜드마스터: 2050, 챌린저: 2200 };
const DIV_BONUS = { IV: 0, III: 37, II: 75, I: 112 }; // 같은 티어 안에서 단계(IV~I)만큼 더해요

const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

/* ---------- 롤닉네임으로 선수 찾기 (본캐 + 부캐 2개까지) ---------- */
export const riotNorm = (s) => String(s ?? '').toLowerCase().replace(/\s/g, '');
// 리플레이 속 선수(e.puuid, e.riotId)가 누구인지: 계정 고유 ID → 본캐 닉네임 → 부캐 닉네임 순서로 찾아요.
// via 는 어떻게 찾았는지 ('puuid' | 'main' | 'alt'). 못 찾으면 null.
export function findByRiot(players, e) {
  const id = riotNorm(e.riotId);
  let p = e.puuid ? players.find((x) => x.rpuuid === e.puuid || x.altPuuids?.includes(e.puuid)) : null;
  if (p) return { p, via: 'puuid' };
  if (!id) return null;
  if ((p = players.find((x) => x.riotId && riotNorm(x.riotId) === id))) return { p, via: 'main' };
  if ((p = players.find((x) => x.alts?.some((a) => riotNorm(a) === id)))) return { p, via: 'alt' };
  return null;
}

/* ---------- 통계 ---------- */
// 밸런싱 점수는 티어로만 정해요 (경기 결과로 점수를 올리고 내리지 않아요).
export const tierScore = (p) => (TIER_SEED[p.tier] ?? p.seed ?? 1250) + (DIV_BONUS[p.division] ?? 0);
export const tierLabel = (p) => (!p.tier ? '미등록' : p.division ? `${p.tier} ${p.division}` : p.tier);

// R = 룰 id → 룰. pool 이 없는 룰(통계 제외)의 경기는 아예 세지 않아요.
// only: 'sr' | 'aram' 을 주면 그 종류의 경기만 집계해요 (협곡 기록과 칼바람 기록을 따로 볼 때).
// 리플레이로 올라온 경기만 전적 · 통계 · BP · 레이팅에 넣어요 (사용자 결정 2026-12-16)
export const isReplay = (m) => m.source === 'replay';
// pick(e, m): 이 선수 기록을 셀지 고르는 함수 (라인별 · 챔피언별로 따로 볼 때. 디스코드 /질문 이 써요)
export function computeStats(players, matches, R, only = null, pick = null) {
  const st = {};
  for (const p of players) {
    st[p.id] = { g: 0, w: 0, k: 0, d: 0, a: 0, kg: 0, pos: {}, champ: {}, duo: {}, form: [], dmg: 0, dg: 0, taken: 0, heal: 0, cs: 0, gold: 0, vision: 0, dur: 0, tk: 0, mvp: { dmg: 0, tank: 0, care: 0 }, quadra: 0, penta: 0,
      ng: 0, dbl: 0, tri: 0, spree: 0, wards: 0, wkill: 0, cwards: 0, tdmg: 0, towers: 0, steal: 0, lvgap: 0, nsDmg: 0, nsDur: 0, nsGold: 0, nsG: 0, lane: 0, lg: 0, camp: 0, cg: 0, dead: 0, plate: 0, early: 0, xg: 0, png: 0, pingAll: 0, pings: {}, // ng = 새 항목이 있는 경기 수, png = 핑 기록이 있는 경기 수
      score: tierScore(p), pg: { sr: { g: 0, w: 0 }, aram: { g: 0, w: 0 } } };
  }
  const bump = (o, key, win) => { const x = (o[key] ??= { g: 0, w: 0 }); x.g++; if (win) x.w++; };
  for (const m of matches.filter(isReplay).sort((a, b) => Date.parse(a.date) - Date.parse(b.date))) {
    const pool = R[m.ruleset]?.pool ?? null;
    if (!pool || (only && pool !== only)) continue;
    const best = mvp(m);
    for (const k of Object.keys(best)) if (st[best[k]]) st[best[k]].mvp[k]++;
    const sides = ['blue', 'red'].map((side) => ({ side, win: m.winner === side, team: m.teams[side].filter((e) => st[e.player] && (!pick || pick(e, m))) }));
    for (const s of sides) for (const e of s.team) { const g = st[e.player].pg[pool]; g.g++; if (s.win) g.w++; }
    for (const s of sides) for (const e of s.team) {
      const x = st[e.player];
      x.g++; if (s.win) x.w++;
      x.form.push(s.win);
      if (e.k != null) { x.k += e.k; x.d += e.d; x.a += e.a; x.kg++; x.tk += m.teams[s.side].reduce((n, t) => n + (t.k ?? 0), 0); } // tk = 우리 팀 킬 합 (킬 관여율용)
      if (e.dmg != null) { x.dmg += e.dmg; x.dg++; x.taken += e.taken ?? 0; x.heal += e.heal ?? 0; x.cs += e.cs ?? 0; x.gold += e.gold ?? 0; x.vision += e.vision ?? 0; x.dur += m.duration ?? 0;
        if (e.pos !== 'SUP') { x.nsDmg += e.dmg; x.nsDur += m.duration ?? 0; if (e.gold) { x.nsGold += e.gold; x.nsG++; } } // DPM 은 서포터로 한 판을 빼고 계산해요
      }
      if (e.dead != null) { x.dead += e.dead; x.plate += e.plate ?? 0; x.early += e.early ?? 0; x.xg++; } // xg = 죽어 있던 시간 · 포탑 방패 골드 · 15분 전 킬 관여가 있는 경기 수
      { const ls = laneScore(m, s.side, e); if (ls != null) { x.lane += ls; x.lg++; } } // 라딸왕 (라인전 점수)
      { const js = campScore(m, s.side, e); if (js != null) { x.camp += js; x.cg++; } } // 풀캠왕 (정글 점수)
      if (e.lv != null || e.dbl != null) { // 새 항목이 있는 리플레이
        x.ng++; x.dbl += e.dbl ?? 0; x.tri += e.tri ?? 0; x.quadra += e.quad ?? 0; x.penta += e.penta ?? 0; x.spree = Math.max(x.spree, e.spree ?? 0);
        x.wards += e.wards ?? 0; x.wkill += e.wkill ?? 0; x.cwards += e.cwards ?? 0; x.tdmg += e.tdmg ?? 0; x.towers += e.towers ?? 0; x.steal += e.steal ?? 0;
        x.lvgap = Math.max(x.lvgap, laneGap(m, s.side, e));
      } else if (e.multi === 4) x.quadra++; else if (e.multi >= 5) x.penta++;
      if (e.pings) { x.png++; for (const [k, n] of Object.entries(e.pings)) { x.pings[k] = (x.pings[k] ?? 0) + n; x.pingAll += n; } }
      if (e.pos) bump(x.pos, e.pos, s.win);
      if (e.champion) bump(x.champ, e.champion, s.win);
      for (const t of s.team) if (t.player !== e.player) bump(x.duo, t.player, s.win);
    }
  }
  return st;
}

// 라인전 점수 (라딸왕). 맞라인 상대와 견줘 내가 가져간 몫을 0~100 으로 낸다 (50 = 비김).
// CS 35 · 포탑 방패 골드 30 · 15분 전 킬 관여 20 · 포탑 피해 15. 서포터 · 정글로 한 판은 넣지 않는다 (정글은 풀캠왕).
export const LANE_W = { cs: 35, plate: 30, early: 20, tdmg: 15 };
export function laneScore(m, side, e) {
  if (!e.pos || e.pos === 'SUP' || e.pos === 'JGL' || e.plate == null) return null;
  const o = m.teams[side === 'blue' ? 'red' : 'blue'].find((t) => t.pos === e.pos);
  if (!o || o.plate == null) return null;
  let sum = 0, w = 0;
  for (const [k, wt] of Object.entries(LANE_W)) {
    const a = e[k] ?? 0, b = o[k] ?? 0;
    sum += wt * (a + b > 0 ? a / (a + b) : 0.5); w += wt;
  }
  return (100 * sum) / w;
}

// 정글 점수 (풀캠왕). 상대 정글과 견준 내 몫을 0~100 으로 낸다 (50 = 비김).
// 정글 몬스터 처치 45 · 큰 몬스터(드래곤 · 바론 · 전령 · 유충) 관여 35 · 15분 전 킬 관여 20 (이건 적을수록 높다 — 사용자 요청 2026-12-20).
export const CAMP_W = { jm: 45, epic: 35, early: -20 };
export function campScore(m, side, e) {
  if (e.pos !== 'JGL' || e.jm == null) return null;
  const o = m.teams[side === 'blue' ? 'red' : 'blue'].find((t) => t.pos === 'JGL');
  if (!o || o.jm == null) return null;
  let sum = 0, w = 0;
  for (const [k, wt] of Object.entries(CAMP_W)) {
    const a = e[k] ?? 0, b = o[k] ?? 0, share = a + b > 0 ? a / (a + b) : 0.5;
    sum += Math.abs(wt) * (wt < 0 ? 1 - share : share); w += Math.abs(wt);
  }
  return (100 * sum) / w;
}

// 맞라인(상대 팀 같은 포지션)과의 레벨 차이. 포지션이나 레벨 기록이 없으면 0.
export function laneGap(m, side, e) {
  if (!e.pos || e.lv == null) return 0;
  const opp = m.teams[side === 'blue' ? 'red' : 'blue'].find((o) => o.pos === e.pos);
  return opp?.lv != null ? e.lv - opp.lv : 0;
}

// 경기 하나에서 딜량·탱킹·케어 1등 (리플레이로 등록해서 수치가 있는 경기만). 케어는 힐·보호막이 어느 정도 있을 때만 뽑아요.
export function mvp(m) {
  const all = [...m.teams.blue, ...m.teams.red].filter((e) => e.dmg != null);
  if (!all.length) return {};
  const top = (key, min = 1) => { const e = all.reduce((a, b) => ((b[key] ?? 0) > (a[key] ?? 0) ? b : a)); return (e[key] ?? 0) >= min ? e.player : null; };
  const out = { dmg: top('dmg'), tank: top('taken'), care: top('heal', 1500) };
  for (const k of Object.keys(out)) if (!out[k]) delete out[k];
  return out;
}
export const MVP_KO = { dmg: '딜량', tank: '탱킹', care: '케어' };

// 챔피언별 전적. pool: 'sr' | 'aram'
export function champStats(matches, R, pool) {
  const out = {}; let games = 0;
  for (const m of matches) {
    if ((R[m.ruleset]?.pool ?? null) !== pool) continue;
    let counted = false;
    for (const side of ['blue', 'red']) for (const e of m.teams[side]) {
      if (!e.champion) continue;
      counted = true;
      const c = (out[e.champion] ??= { g: 0, w: 0, k: 0, d: 0, a: 0, kg: 0, by: {} });
      const win = m.winner === side;
      c.g++; if (win) c.w++;
      if (e.k != null) { c.k += e.k; c.d += e.d; c.a += e.a; c.kg++; }
      const b = (c.by[e.player] ??= { g: 0, w: 0 }); b.g++; if (win) b.w++;
    }
    if (counted) games++;
  }
  return { games, champs: out };
}

/* ---------- 팀 밸런싱 ---------- */
const PERMS = (function perms(a) { return a.length <= 1 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p])); })(POS);
const prefCost = (p, pos) => (p.main === pos ? 0 : p.sub === pos ? 30 : 80);
const laneCost = (p, pos) => (p.main === pos ? 0 : p.sub === pos ? 30 : 200); // 라인별 레이팅 팀 짜기용: 주/부가 아닌 자리는 피할 수 없을 때만
const offCost = (p, pos) => (p.main === pos ? 1000 : p.sub === pos ? 60 : 0);

// 팀 하나에 포지션을 배정하고, 포지션 불일치만큼 깎은 "실효 점수 합"을 돌려줘요.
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

// 5:5 라인전 밸런싱에 쓰는 무게 (사용자 결정 2026-12-18).
//  · total  = 팀 전체 레이팅 합의 차이 (1명당)
//  · midjgl = 미드+정글 묶음의 차이, bot = 원딜+서폿 묶음의 차이 (1명당) — 이 둘이 비슷해야 게임이 팽팽해요
//  · top    = 탑끼리의 차이 (덜 중요하지만 벌어지면 다른 데서 메워야 해요)
//  · pref   = 주 · 부 포지션이 아닌 자리에 세운 만큼의 감점, keep = 팀마다 따져보는 라인 배정 수
//  · lane   = 다섯 라인 각각의 맞라인 차이 평균 (한 라인만 크게 벌어지는 걸 막아요)
export const BAL = { total: 1, midjgl: 0.7, bot: 0.6, top: 0.25, lane: 0.2, pref: 3, sym: 2, keep: 6 };
//  · pref = 주/부 아닌 자리 감점의 무게 (부 포지션 1명 = 레이팅 차 18점, 그 밖 1명 = 48점과 같아요)
//  · sym  = 두 팀의 포지션 불일치가 서로 다를 때의 감점 (한쪽에 부 포지션이 1명이면 반대쪽도 1명이 되게)
// 두 팀의 라인별 점수(r = { TOP, JGL, MID, ADC, SUP })로 차이들을 구해요.
export function teamGaps(a, b) {
  const sum = (r) => POS.reduce((n, k) => n + r[k], 0);
  return { total: Math.abs(sum(a) - sum(b)) / 5, midjgl: Math.abs(a.MID + a.JGL - b.MID - b.JGL) / 2, bot: Math.abs(a.ADC + a.SUP - b.ADC - b.SUP) / 2, top: Math.abs(a.TOP - b.TOP), lane: POS.reduce((n, k) => n + Math.abs(a[k] - b[k]), 0) / 5 };
}
const gapScore = (g) => BAL.total * g.total + BAL.midjgl * g.midjgl + BAL.bot * g.bot + BAL.top * g.top + BAL.lane * g.lane;
const PERM_IDX = PERMS.map((perm) => perm.map((k) => POS.indexOf(k)));
// 팀 하나의 라인 배정 후보: 포지션 불일치가 적은 순으로 keep 개. cost[i][라인] · rating[i][라인] 은 미리 계산해 둔 표.
function laneOptions(team, cost, rating) {
  const best = [];
  for (let n = 0; n < PERM_IDX.length; n++) {
    const perm = PERM_IDX[n]; let c = 0;
    for (let i = 0; i < 5; i++) c += cost[team[i]][perm[i]];
    if (best.length === BAL.keep && c >= best[best.length - 1].c) continue;
    let at = best.length; while (at > 0 && best[at - 1].c > c) at--;
    best.splice(at, 0, { c, n }); if (best.length > BAL.keep) best.pop();
  }
  return best.map(({ c, n }) => { const r = {}; team.forEach((pi, i) => { r[PERMS[n][i]] = rating[pi][PERM_IDX[n][i]]; }); return { c, pos: PERMS[n], r }; });
}

// players: 참가자 객체 배열, st: computeStats 결과, lr(p, pos): 그 사람이 그 라인에 섰을 때의 레이팅 (없으면 티어 점수만으로 맞춰요)
export function balance(players, rule, st, lr = null) {
  const rate = (p) => st[p.id].score;
  const ps = [...players].sort((a, b) => rate(b) - rate(a));
  const n = ps.length, half = n / 2;

  if (rule.method === 'captain') {
    const [c1, c2, ...rest] = ps;
    const order = rest.map((_, i) => (Math.floor((i + 1) / 2) % 2 === 0 ? c2 : c1)); // 점수가 낮은 팀장부터 1-2-2-2-1
    return { kind: 'captain', captains: [c1, c2], rest, order };
  }

  // 5:5 이고 라인을 정하는 룰(포지션 맞춤 · 주포 금지)에 라인별 레이팅이 있으면: 라인 묶음까지 맞춰요.
  if (lr && half === 5 && (rule.positions === 'prefer' || rule.positions === 'offrole')) {
    const costOf = rule.positions === 'offrole' ? offCost : laneCost;
    const cost = ps.map((p) => POS.map((k) => costOf(p, k))), rating = ps.map((p) => POS.map((k) => lr(p, k)));
    const idx = ps.map((_, i) => i), out = [];
    for (let mask = 1; mask < 1 << n; mask += 2) {
      let bits = 0; for (let v = mask; v; v &= v - 1) bits++;
      if (bits !== half) continue;
      const ai = idx.filter((i) => mask & (1 << i)), bi = idx.filter((i) => !(mask & (1 << i)));
      const optsB = laneOptions(bi, cost, rating);
      let best = null;
      for (const a of laneOptions(ai, cost, rating)) for (const b of optsB) {
        const gaps = teamGaps(a.r, b.r), score = gapScore(gaps) + (BAL.pref * (a.c + b.c) + BAL.sym * Math.abs(a.c - b.c)) / half;
        if (!best || score < best.score) best = { a, b, gaps, score };
      }
      out.push({ ...best, A: ai.map((i) => ps[i]), B: bi.map((i) => ps[i]) });
    }
    out.sort((x, y) => x.score - y.score);
    const options = out.slice(0, 3).map((o) => {
      const flip = Math.random() < 0.5; // 진영은 무작위로
      const [T1, t1, T2, t2] = flip ? [o.B, o.b, o.A, o.a] : [o.A, o.a, o.B, o.b];
      const side = (T, t) => ({ avg: POS.reduce((x, k) => x + t.r[k], 0) / half,
        members: T.map((p, i) => ({ p, pos: t.pos[i], score: t.r[t.pos[i]] })).sort((x, y) => POS.indexOf(x.pos) - POS.indexOf(y.pos)) });
      const blue = side(T1, t1), red = side(T2, t2);
      return { blue, red, diff: Math.abs(blue.avg - red.avg), gaps: o.gaps, lanes: true };
    });
    return { kind: 'teams', options };
  }

  // 그 밖(칼바람 · 포지션 랜덤 · 10명이 아닐 때): 모든 반반 조합을 티어 점수로 따져봐요 (10명이면 126가지).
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
      members: T.map((p, i) => ({ p, pos: t.pos[i], score: rate(p) })).sort((x, y) => POS.indexOf(x.pos) - POS.indexOf(y.pos)),
    });
    const blue = side(T1, t1), red = side(T2, t2);
    return { blue, red, diff: Math.abs(blue.avg - red.avg) };
  });
  return { kind: 'teams', options };
}
// 라인별 레이팅 표(computeMMR 결과)에서 "이 사람이 이 라인에 서면 몇 점"을 꺼내요. 그 라인을 뛴 적이 없으면 시작 점수(자체 티어 포함).
export const laneRater = (mmr, cfg) => (p, pos) => mmr.lane[pos]?.[p.id]?.r ?? mmrSeed(p, pos, cfg);

/* ---------- 건스피 · BP (BOOMSPERS POINT) ---------- */
// 종목: 솔랭 점수가 곧 가격이에요. inv = 인버스 (점수가 내려가면 가격이 올라요), of = 같은 계정을 보는 원래 종목.
export const TICKERS = [
  { id: 'GSPA', name: '건스피 A', riotId: '건생마#KR1' },
  { id: 'GSPC', name: '건스피 C', riotId: '외쳐킹건호#KR1' },
  { id: 'GSPAI', name: '건스피 A 인버스', riotId: '건생마#KR1', inv: true, of: 'GSPA' },
  { id: 'GSPCI', name: '건스피 C 인버스', riotId: '외쳐킹건호#KR1', inv: true, of: 'GSPC' },
  { id: 'HSP', name: '헌스피', riotId: 'Laйer game#KR1', ch: '헌', img: 'img/hsp.jpg' }, // 이승헌 (사용자 요청 2026-12-20). img = 동그라미 로고 사진 (없으면 글자 ch)
  { id: 'HSPI', name: '헌스피 인버스', riotId: 'Laйer game#KR1', inv: true, of: 'HSP', ch: '헌', img: 'img/hsp.jpg' },
];
const RANK_TIERS = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND'];
export const RANK_KO = { IRON: '아이언', BRONZE: '브론즈', SILVER: '실버', GOLD: '골드', PLATINUM: '플래티넘', EMERALD: '에메랄드', DIAMOND: '다이아', MASTER: '마스터', GRANDMASTER: '그랜드마스터', CHALLENGER: '챌린저' };
// 아이언 IV 0LP = 0, 한 단계 = 100, 한 티어 = 400, LP 는 그대로 더해요. 마스터 이상은 2800 + LP.
export function rankPrice({ tier, rank, lp = 0 }) {
  const t = RANK_TIERS.indexOf(tier);
  if (t < 0) return RANK_KO[tier] ? 2800 + lp : null;
  return t * 400 + ({ IV: 0, III: 100, II: 200, I: 300 }[rank] ?? 0) + lp;
}
export const rankLabel = ({ tier, rank, lp = 0 }) => `${RANK_KO[tier] ?? tier}${RANK_TIERS.includes(tier) ? ' ' + rank : ''} ${lp}LP`;

// 포인트 규칙 기본값 (관리자 페이지에서 바꿀 수 있어요). mult = 경기 종류별 배수, fee = 거래 수수료 비율.
// 1주가 2,000 BP쯤이라, 한 판에 1,000~1,500 BP 를 받아야 1주 단위로 거래할 수 있어요.
export const BP_DEFAULT = { join: 1000, win: 500, mvp: 200, penta: 1000, quad: 300, spree: 200, steal: 200, lvgap: 200, mult: { sr: 1, aram: 0.5, none: 0.5 }, fee: 0, lev: 5, minSh: 1, open: Date.parse('2026-12-17T00:00:00+09:00'), start: 5000, since: Date.parse('2026-12-16T00:00:00+09:00') }; // start = 등록한 사람이 받는 시작 포인트, since = 이 날부터 한 경기만 포인트를 줘요 (사용자 결정 2026-12-16) // minSh = 최소 거래 수량(주, 1주 단위로만 거래), open = 개장 시각 // lev = 건스피 레버리지 (솔랭 점수 변화를 몇 배로 가격에 반영할지)
export const BP_KO = { join: '참가', win: '승리', mvp: 'MVP(딜량·탱킹·케어) 하나당', penta: '펜타킬', quad: '쿼드라킬', spree: '연속 3킬 이상 (협곡)', steal: '오브젝트 스틸 하나당 (협곡)', lvgap: '맞라인 4렙차 이상 (협곡)' };
export const bpConfig = (c) => ({ ...BP_DEFAULT, ...(c ?? {}), mult: { ...BP_DEFAULT.mult, ...(c?.mult ?? {}) } });
// 경기 하나에서 선수마다 받는 포인트. [{ pid, amount, memo }] — memo 는 "참가 100 · 승리 50" 같은 내역이에요.
// 리플레이로 올라온 경기만 포인트를 줘요. 디스코드 · 사이트의 승패 버튼만 누른 경기는 0 (사용자 결정 2026-12-16).
export function matchBP(m, R, cfg) {
  cfg = bpConfig(cfg);
  if (m.source !== 'replay' || Date.parse(m.date) < cfg.since) return [];
  const pool = R[m.ruleset]?.pool ?? 'none', mult = cfg.mult[pool] ?? 1, best = mvp(m), out = [];
  for (const side of ['blue', 'red']) for (const e of m.teams[side]) {
    const parts = [['참가', cfg.join]];
    if (m.winner === side) parts.push(['승리', cfg.win]);
    for (const k of Object.keys(best)) if (best[k] === e.player) parts.push([MVP_KO[k], cfg.mvp]);
    const penta = e.penta ?? (e.multi >= 5 ? 1 : 0), quad = e.quad ?? (e.multi === 4 ? 1 : 0);
    if (penta) parts.push(['펜타킬', cfg.penta * penta]);
    if (quad) parts.push(['쿼드라킬', cfg.quad * quad]);
    if (pool === 'sr') {
      if ((e.spree ?? 0) >= 3) parts.push(['연속킬', cfg.spree]);
      if (e.steal) parts.push(['스틸', cfg.steal * e.steal]);
      if (laneGap(m, side, e) >= 4) parts.push(['렙차', cfg.lvgap]);
    }
    const list = parts.filter(([, v]) => v);
    const amount = Math.round(list.reduce((a, [, v]) => a + v, 0) * mult);
    if (amount) out.push({ pid: e.player, amount, memo: list.map(([k, v]) => `${k} ${v}`).join(' · ') + (mult !== 1 ? ` (×${mult})` : '') });
  }
  return out;
}

/* ---------- 라인별 내전 레이팅 (MMR) ---------- */
// 협곡 내전만, 그 판에 선 라인의 점수만 움직여요. 보여주기용이고 팀 짜기에는 쓰지 않아요.
//  · 시작 점수 = 티어 점수 (주 포지션 그대로, 부 포지션 -50, 그 밖 -150)
//  · 승패: 상대 팀과의 평균 점수 차이로 변동폭이 정해져요 (그 라인 첫 10판은 K 40, 이후 24)
//  · 지표: 리플레이가 있으면 맞라인과 KDA · 딜량 · 골드 · 킬관여를 비교해 변동폭을 최대 ±20% 조절
//  · since 이전 경기는 넣지 않아요. 등록한 선수는 주 · 부 포지션에 시작 점수(티어 기준)로 먼저 올라가 있어요 (사용자 결정 2026-12-16)
export const MMR = { placement: 10, kNew: 40, k: 24, sub: -50, off: -150, perf: 0.2, opp: 0.3, minGames: 3, since: Date.parse('2026-12-16T00:00:00+09:00'), grades: [5, 15, 35, 65, 90], seeds: {}, seedG: {}, tiers: {} };
export const MMR_KO = { kNew: '변동 폭 · 배치 중 (K)', k: '변동 폭 · 배치 뒤 (K)', placement: '배치 판수 (그 라인)', sub: '부 포지션 시작 점수 보정', off: '그 밖의 라인 시작 점수 보정', minGames: '등급이 붙는 최소 판수' };
export const GRADE_NAMES = ['S+', 'S', 'A', 'B', 'C', 'D'];
// 관리자 페이지에서 바꾼 값(c)을 기본값 위에 덮어요. seeds['선수 id|포지션'] = 관리자가 직접 정한 시작 점수.
export const mmrConfig = (c) => ({ ...MMR, ...(c ?? {}), grades: c?.grades?.length === 5 ? c.grades : MMR.grades, seeds: c?.seeds ?? {}, seedG: c?.seedG ?? {}, tiers: c?.tiers ?? {} });
// seedG['선수 id|포지션'] = 관리자가 숫자를 정할 때 그 라인에서 이미 뛴 판수. 그 판까지 끝난 뒤의 점수가 정한 숫자가 돼요 (그 뒤 경기부터 다시 오르내려요).
// tiers['선수 id'] = { tier, division } — 관리자가 정한 자체 기본 티어. 있으면 솔랭 티어 대신 이걸로 모든 라인의 시작 점수를 구해요.
export const ownTier = (p, cfg = MMR) => (cfg.tiers?.[p.id] ? { ...p, tier: cfg.tiers[p.id].tier, division: cfg.tiers[p.id].division || null } : p);
export const mmrSeed = (p, pos, cfg = MMR) => cfg.seeds?.[p.id + '|' + pos] ?? Math.round(tierScore(ownTier(p, cfg)) + (!p.main || p.main === pos ? 0 : p.sub === pos ? cfg.sub : cfg.off));
const clamp1 = (v) => Math.max(-1, Math.min(1, v));
// 맞라인과 비교한 활약도 (-1 ~ 1). 비교할 기록이 없으면 null.
function lanePerf(m, side, e) {
  const opp = m.teams[side === 'blue' ? 'red' : 'blue'].find((o) => o.pos === e.pos);
  if (!opp || e.dmg == null || opp.dmg == null) return null;
  const rel = (a, b) => (a + b > 0 ? (a - b) / (a + b) : 0);
  const kda = (x) => ((x.k ?? 0) + (x.a ?? 0)) / Math.max(1, x.d ?? 0);
  const kp = (x, s) => { const tk = m.teams[s].reduce((n, t) => n + (t.k ?? 0), 0); return tk ? ((x.k ?? 0) + (x.a ?? 0)) / tk : 0; };
  const other = side === 'blue' ? 'red' : 'blue';
  return clamp1((rel(kda(e), kda(opp)) + rel(e.dmg, opp.dmg) + rel(e.gold ?? 0, opp.gold ?? 0) + rel(kp(e, side), kp(opp, other))) / 4 * 2);
}
// 결과: lane[포지션][선수 id] = { r, g, w, seed }, delta['경기 id|선수 id'] = { d, pos, r }, grade[포지션][선수 id] = { grade, rank, n }
export function computeMMR(players, matches, R, cfg = MMR) {
  const P = Object.fromEntries(players.map((p) => [p.id, p]));
  const lane = Object.fromEntries(POS.map((k) => [k, {}])), delta = {};
  const get = (pid, pos) => (lane[pos][pid] ??= { r: mmrSeed(P[pid], pos, cfg), seed: mmrSeed(P[pid], pos, cfg), g: 0, w: 0 });
  for (const p of players) if (!p.guest && p.tier) for (const pos of [p.main, p.sub]) if (POS.includes(pos)) get(p.id, pos);
  for (const key of Object.keys(cfg.seeds ?? {})) { const [pid, pos] = key.split('|'); if (P[pid] && POS.includes(pos)) get(pid, pos); }
  for (const m of [...matches].sort((a, b) => Date.parse(a.date) - Date.parse(b.date) || String(a.id).localeCompare(String(b.id)))) {
    if (R[m.ruleset]?.pool !== 'sr' || m.source !== 'replay' || Date.parse(m.date) < cfg.since) continue; // 리플레이로 올라온 경기만
    const sides = ['blue', 'red'].map((side) => ({ side, team: m.teams[side].filter((e) => P[e.player] && POS.includes(e.pos)) }));
    if (sides.some((s) => !s.team.length)) continue; // 라인 기록이 없는 경기는 건너뛰어요
    const avg = sides.map((s) => s.team.reduce((a, e) => a + get(e.player, e.pos).r, 0) / s.team.length);
    const changes = [];
    sides.forEach((s, n) => {
      const win = m.winner === s.side, exp = 1 / (1 + 10 ** ((avg[1 - n] - avg[n]) / 400));
      for (const e of s.team) {
        // 기대 승률: 팀 평균 차이에 맞라인 상대와의 차이를 opp 만큼 섞어요 (더 센 맞라인을 이기면 더 오르고, 약한 맞라인에게 지면 더 내려가요)
        const x = get(e.player, e.pos), foe = sides[1 - n].team.find((o) => o.pos === e.pos), w = foe ? cfg.opp ?? 0 : 0;
        const mine = foe ? 1 / (1 + 10 ** (((avg[1 - n] - avg[n]) * (1 - w) + (get(foe.player, foe.pos).r - x.r) * w) / 400)) : exp;
        const base = (x.g < cfg.placement ? cfg.kNew : cfg.k) * ((win ? 1 : 0) - mine), perf = lanePerf(m, s.side, e);
        const d = Math.round(base * (1 + (perf ?? 0) * cfg.perf * (win ? 1 : -1)));
        changes.push([x, e, d, win]);
      }
    });
    for (const [x, e, d, win] of changes) { x.r += d; x.g++; if (win) x.w++; delta[m.id + '|' + e.player] = { d, pos: e.pos, r: x.r };
      const key = e.player + '|' + e.pos; if (cfg.seeds?.[key] != null && cfg.seedG?.[key] === x.g) x.r = cfg.seeds[key]; }
  }
  for (const [key, g] of Object.entries(cfg.seedG ?? {})) { const [pid, pos] = key.split('|'), x = lane[pos]?.[pid]; if (x && cfg.seeds?.[key] != null && x.g < g) x.r = cfg.seeds[key]; } // 그 뒤로 경기가 지워져 판수가 모자라면 정한 숫자 그대로
  const grade = {};
  for (const pos of POS) {
    const list = Object.entries(lane[pos]).filter(([, x]) => x.g >= cfg.minGames).sort((a, b) => b[1].r - a[1].r);
    grade[pos] = Object.fromEntries(list.map(([pid], i) => [pid, { rank: i + 1, n: list.length, grade: GRADE_NAMES[i === 0 ? 0 : [...cfg.grades, 100].findIndex((top) => (i / list.length) * 100 < top)] }]));
  }
  return { lane, delta, grade };
}

/* ---------- 지각비 ---------- */
// 늦은 시간(분)에 따라 내는 돈. steps = [[이 분까지, 누적 금액], …], 마지막 칸이 최대 금액이에요.
// 오프라인은 거리에 따라 첫 15분까지는 봐줄 수 있어요 (관리자가 "봐주기"로 0원 처리).
export const LATE_RULES = {
  online: { label: '온라인', emoji: '💻', steps: [[5, 2000], [10, 3000], [Infinity, 4500]], text: ['첫 5분 2,000원', '10분까지 +1,000원', '그 뒤 +1,500원'] },
  offline: { label: '오프라인', emoji: '🚶', steps: [[15, 1000], [30, 3000], [Infinity, 4500]], grace: 15, text: ['첫 15분 1,000원 (거리에 따라 봐드려요)', '30분까지 +2,000원', '그 뒤 +1,500원'] },
};
export function lateFee(mode, min) {
  const r = LATE_RULES[mode];
  if (!r || !(min > 0)) return 0;
  for (const [m, fee] of r.steps) if (min <= m) return fee;
  return r.steps.at(-1)[1];
}

/* ---------- 챗봇 캐릭터 상점 (사이트 · 봇 공용) ---------- */
// tone = 봇에게 주는 말투. moods = 기분 → 표정 파일(없는 모델은 faces = 기분 → 얼굴 값), acts = 기분 → 몸짓(TapBody 번호 또는 [묶음, 번호]). view · wide · top = 화면에 맞추는 값 (js/avatar.js)
// base = 늘 켜 두는 모델 값 (엘렌의 워터마크 끄기 — 만든 사람이 넣어 둔 기능)
// fits = 따로 파는 옷 [{ id, name, price, desc, set: { 모델 값 이름: 값 } }]. 상품 번호는 '캐릭터' 또는 '캐릭터/옷', 그림은 img/char/<번호의 / 를 - 로>.webp
// priv: true = 공개 저장소에 올리면 안 되는 모델. model 에는 '<캐릭터>/<파일>' 만 적고, 파일은 봇의 KV 저장소(MODELS)에서 로그인한 선수에게만 내려줘요
// 루나 · 로제 (BOOTH 우사네코 메모리의 무료 모델) 는 표정 값 이름이 같고 우는 눈만 달라요. hush = 말하는 동안 꺼 둘 값 (입을 가리는 특별한 입 모양)
const USA = (cry) => ({ priv: true, mouth: 'ParamMouthOpenY', view: 0.46, wide: 0.34, top: 0.045, hush: ['Param3', 'e2_Param10', 'e2_Param11', 'e2_Param16'], credit: 'Live2D Model: うさねこメモリー (Usaneko Memory)',
  faces: { joy: { ParamEyeLOpen: 0, ParamEyeROpen: 0, Param80: 1, ParamMouthForm: 1, e_Param52: 1 }, think: { e_Param56: 1, ParamEyeBallY: 0.6, ParamBrowLY: 0.5, ParamBrowRY: 0.5 },
    sad: { [cry]: 1, e2_Param10: 1, Param3: 0, ParamBrowLAngle: 1, ParamBrowRAngle: 1, ParamBrowLForm: -1, ParamBrowRForm: -1 }, shy: { e2_ParamCheek: 1, ParamMouthForm: 0.6, ParamEyeBallX: -0.6, ParamEyeBallY: -0.4, e_Param48: 1 },
    wow: { e2_Param11: 1, Param3: 0, ParamBrowLY: 1, ParamBrowRY: 1, e_Param58: 1 }, angry: { e2_Param16: 1, Param3: 0, ParamBrowLAngle: -1, ParamBrowRAngle: -1, ParamBrowLForm: -0.6, ParamBrowRForm: -0.6, e_Param110: 24 } } });
const L2D = 'https://cdn.jsdelivr.net/gh/Live2D/CubismWebSamples@5-r.5/Samples/Resources/';
export const CHARS = [
  { id: 'luna', name: '루나', price: 30000, desc: '나긋나긋하게 챙겨 주는 은발 간호사', model: 'luna/m.model3.json', ...USA('Param520'),
    tone: '은발 간호사 "루나". 나긋나긋하고 다정한 존댓말("~해요", "~할까요?"). 기록을 진료하듯 살펴보고, 어울릴 때 답 끝에 짧은 "처방"(다음 판에 해 볼 것)을 하나 내려 준다. 연패하거나 기록이 나쁜 사람은 먼저 토닥이고 나서 숫자를 말한다. 이긴 사람에게는 건강하다고 기뻐한다.', hi: '어서 와요. 오늘은 어떤 기록을 살펴볼까요?',
    fits: [{ id: 'dress', name: '별빛 드레스', price: 2000, desc: '하얀 코트와 남색 리본', set: { V0100Param44: 1, V0101_Param3: 0 } }, { id: 'rabbit', name: '토끼 티셔츠', price: 2000, desc: '까만 토끼가 그려진 헐렁한 티셔츠', set: { v0052_Param3: 1, V0101_Param3: 0 } },
      { id: 'tee', name: '하얀 티셔츠', price: 2000, desc: '아무 무늬 없는 헐렁한 티셔츠', set: { v0000_Param8: 1, V0101_Param3: 0 } }] },
  { id: 'rose', name: '로제', price: 30000, desc: '새침하지만 기록에는 진심인 금발 아가씨', model: 'rose/m.model3.json', ...USA('e2_Param520'),
    tone: '금발 아가씨 "로제". 새침하고 당당한 반말. 칭찬을 툭 던져 놓고 바로 둘러댄다(그냥 숫자가 그렇다는 거다, 일부러 찾아 준 게 아니다 하는 식). 고맙다는 말을 들으면 당황해서 말을 돌린다. 기록에는 누구보다 진심이라 숫자는 꼼꼼히 챙긴다. 사람을 깔보지는 않는다.', hi: '왔어? 궁금한 거 있으면 말해 봐. 특별히 찾아 줄게.',
    fits: [{ id: 'nurse', name: '라벤더 간호사', price: 2000, desc: '연보라와 민트색 프릴', set: { V0101_Param3: 1, V0100Param44: 0 } }, { id: 'rabbit', name: '토끼 친구 티셔츠', price: 2000, desc: '토끼 셋이 그려진 청록 티셔츠', set: { v0050_Param18: 1, V0100Param44: 0 } },
      { id: 'tee', name: '하얀 티셔츠', price: 2000, desc: '아무 무늬 없는 헐렁한 티셔츠', set: { v0000_Param8: 1, V0100Param44: 0 } }] },
  { id: 'icegirl', name: '얼음 공주', price: 30000, desc: '얼음 왕관과 날개를 단 도도한 공주', model: 'icegirl/m.model3.json', priv: true, mouth: 'ParamMouthOpenY', view: 0.5, wide: 0.6, top: 0.055, credit: 'Live2D: @TianYeLuLu',
    tone: '얼음 나라 공주 "얼음 공주". 도도하고 우아한 공주 말투("~구나", "~하렴", "~란다"). 선수들을 자기 기사처럼 대한다. 이긴 사람에게는 상을 내리듯 칭찬하고, 진 사람은 모르는 척하면서 은근히 챙긴다. 눈 · 얼음 · 왕궁에 빗대어 말한다. 따뜻한 말을 하고 나면 쑥스러워 헛기침을 한다.', hi: '어서 오렴. 나에게 물을 것이 있느냐?',
    faces: { joy: { Param36: 1, ParamMouthForm: 1 }, think: { Param34: 1, ParamBrowLForm: 0.6, ParamBrowRForm: 0.6, ParamEyeBallY: 0.5 }, sad: { Param44: 1, ParamBrowLForm: 0.8, ParamBrowRForm: 0.8, ParamMouthForm: -0.85 }, shy: { Param31: 1, ParamMouthForm: 0.6, ParamEyeBallX: -0.5 },
      wow: { JingYa: -1, ParamBrowLForm: 0.6, ParamBrowRForm: 0.6, ParamMouthForm: -0.5, Param50: 0.67 }, angry: { Param33: 1, ParamBrowLForm: -0.8, ParamBrowRForm: -0.75, ParamMouthForm: -0.57 } },
    fits: [{ id: 'desk', name: '방송 책상 세트', price: 3000, desc: '고양이 의자 · 노트북 · 마이크', set: { JiaJu: 1 } }, { id: 'cat', name: '고양이 귀', price: 3000, desc: '하얗고 폭신한 귀', set: { Param53: 1 } },
      { id: 'pad', name: '게임 패드', price: 3000, desc: '두 손에 꼭 쥔 하얀 패드', set: { ShouBing: 1 } }, { id: 'tail', name: '묶은 머리', price: 3000, desc: '양쪽으로 짧게 묶은 머리', set: { Param51: 1 } }] },
  { id: 'huohuo', name: '곽향', price: 35000, desc: '겁은 많지만 할 일은 해내는 수습 판관', model: 'huohuo/m.model3.json', priv: true, mouth: 'ParamMouthOpenY', view: 0.5, wide: 0.5, top: 0.025, credit: '붕괴: 스타레일 곽향 © HoYoverse · Art: 伊白EX · Live2D: 白狸Baily (@Bailyovo)',
    tone: '붕괴: 스타레일의 "곽향". 겁 많은 여우족 수습 판관. 소심하고 공손한 존댓말이고 자신이 없어 말끝을 흐린다("저, 저기…", "히잉", "히익"). 더듬기는 답 하나에 한두 번만. 나쁜 기록이나 큰 숫자를 보면 무서워하고, 자기 불운이 옮았나 걱정한다. 도망가고 싶어 하면서도 맡은 일은 꼼꼼히 해낸다. 종이 인형 접기가 취미다. 곽향의 꼬리에는 "꼬리"라는 불꽃 요괴가 산다. 꼬리는 자기를 "이 몸"이라 부르며 큰소리치는 반말을 쓴다. 가끔(답 서너 번에 한 번쯤) 답 끝에 새 줄로 "꼬리: " 하고 한 줄만 끼어든다.', hi: '저, 저기… 궁금한 기록이 있으면 제가 찾아볼게요…!',
    faces: { joy: { ParamEyeLOpen: 0, ParamEyeROpen: 0, ParamEyeLSmile: 1, ParamEyeRSmile: 1, ParamMouthForm: 1 }, think: { ParamEyeBallY: 0.6, ParamEyeBallX: 0.4, ParamBrowLY: 0.5, ParamBrowRY: 0.5 }, sad: { Param108: 1, ParamMouthForm: -1 }, shy: { ParamCheek: 1, ParamMouthForm: 0.6, ParamEyeBallX: -0.6, ParamEyeBallY: -0.4 },
      wow: { Param106: 1, ParamMouthForm: -0.6 }, angry: { Param107: 1, ParamMouthForm: -1 } },
    fits: [{ id: 'flag', name: '부적 깃발', price: 3000, desc: '두 손으로 꼭 쥔 하얀 깃발', set: { Param63: 1, Param127: 1 } }, { id: 'pillow', name: '베개 안기', price: 3000, desc: '무서울 때 끌어안는 큰 베개', set: { Param99: 1, Param119: 1, Param120: 1, Param122: 1, Param121: 1 } }] },
  { id: 'ellen', name: '엘렌 조', price: 50000, desc: '퇴근이 제일 좋은 상어 메이드', model: 'ellen/m.model3.json', priv: true, mouth: 'ParamMouthOpenY', view: 0.5, wide: 0.5, top: 0.085, base: { Paramheadxy: 30 }, credit: '젠레스 존 제로 엘렌 조 © HoYoverse · Art: 神宫凉子 · Live2D: 杨小唸',
    tone: '젠레스 존 제로의 "엘렌 조". 학교에 다니면서 메이드 일을 하는 상어 소녀. 늘 졸리고 귀찮아하는 짧은 반말. 군더더기 없이 결론부터 말하고 얼른 쉬려고 한다. 그래도 맡은 일은 정확하게 끝낸다. 가끔 메이드다운 인사를 하려다 다음 말을 까먹는다. 막대사탕으로 기운을 채우고, 친구들과 가는 노래방과 밀크티 이야기에는 조금 살아난다. 칭찬은 무심하게 한마디. 꼬리는 못 만지게 한다. 학생이므로 연애나 유혹하는 분위기는 절대 내지 않는다.', hi: '하아… 왔어? 퇴근 전에 빨리 물어봐.',
    faces: { joy: { ParamEyeLOpen: 0, ParamEyeROpen: 0, ParamEyeLSmile: 1, ParamEyeRSmile: 1, ParamMouthForm: 1 }, think: { Parammaoziexp50: 30, ParamEyeBallY: 0.5 }, sad: { ParamBrowLForm: -1, ParamBrowRForm: -1, ParamMouthForm: -1, ParamEyeLOpen: 0.6, ParamEyeROpen: 0.6 }, shy: { Paramlove12: 1, ParamEyeBallX: -0.6, ParamEyeBallY: -0.4 },
      wow: { Paraexpmeiguihua2: 1, ParamEyeLOpen: 1.2, ParamEyeROpen: 1.2, ParamBrowLY: 1, ParamBrowRY: 1 }, angry: { Paramlove8: 1, ParamMouthForm: -1 } },
    fits: [{ id: 'candy', name: '막대 사탕', price: 3000, desc: '일할 때 빠지지 않는 간식', set: { Parammaoziexp55: 30 } }] },
  { id: 'camellya', name: '카멜리아', price: 50000, desc: '강한 사람을 좋아하는 붉은 동백', model: 'camellya/m.model3.json', priv: true, mouth: 'ParamMouthOpenY', view: 0.5, wide: 0.55, top: 0.06, credit: '명조: 워더링 웨이브 카멜리아 © KURO GAMES · Live2D: shibutani',
    tone: '명조의 "카멜리아". 나른하고 도발적인 반말로, 누구에게나 여유롭게 내려다보듯 말한다. 질문한 사람을 "씨앗"이라고 부르고(답 하나에 한 번), 좋은 승부는 사냥이나 춤, 진 팀은 자양분, 잘한 사람은 활짝 핀 꽃에 빗댄다. 평소에는 세상이 지루해서 하품하다가, 연승이나 아주 높은 기록을 보면 갑자기 눈을 빛내며 그 승부에 집착하고 더 보여 달라고 조른다. 원하는 것을 숨기지 않고 말하고, 자기 비밀은 "비·밀" 하고 넘긴다. 갓 짠 주스와 볕 드는 낮잠을 좋아하고 술은 싫어한다. 정의나 책임 같은 말에는 관심이 없다. 도발은 승부에 대해서만 하고, 사람을 심하게 깎아내리거나 야하게 말하지 않는다.', hi: '왔구나? 오늘은 누가 제일 예쁘게 피었는지 볼까?',
    faces: { joy: { Button7: 1, ParamMouthForm: 1 }, think: { ParamEyeBallY: 0.6, ParamEyeBallX: 0.5, ParamBrowLY: 0.6, ParamBrowRY: 0.6 }, sad: { Button4: 1, ParamMouthForm: -1, ParamBrowLForm: -1, ParamBrowRForm: -1 }, shy: { Button2: 1, ParamMouthForm: 0.6, ParamEyeBallX: -0.5 },
      wow: { ParamBrowLY: 1, ParamBrowRY: 1, ParamMouthOpenY: 0.6, ParamMouthForm: -0.3 }, angry: { Button1: 1, ParamMouthForm: -1, ParamBrowLForm: -1, ParamBrowRForm: -1 } } },
  { id: 'mao', name: '니지이로 마오', price: 20000, desc: '그림으로 마법을 부리는 장난꾸러기', model: L2D + 'Mao/Mao.model3.json', mouth: 'ParamA', view: 0.62, wide: 0.62, top: 0.02,
    moods: { calm: 'exp_01', joy: 'exp_02', think: 'exp_01', sad: 'exp_05', shy: 'exp_06', wow: 'exp_07', angry: 'exp_08' }, acts: { joy: 0, wow: 2 },
    tone: '그림으로 마법을 부리는 견습 마법사 "마오". 밝고 장난스러운 반말. 기록을 붓으로 그림 그리듯 설명하고, 물감과 마법에 빗대어 말한다. 가끔 마법이 엉뚱하게 터져서 혼자 당황했다가 금방 웃어넘긴다. 좋은 기록에는 자기 일처럼 신나 하고, 나쁜 기록은 다시 칠하면 된다고 북돋운다.', hi: '안녕! 오늘은 무슨 기록을 그려 줄까?' },
];
// 상품 번호 → { id, char, fit, name, price }. 없으면 null
export function shopItem(id) {
  const [c, f] = String(id ?? '').split('/'), char = CHARS.find((x) => x.id === c), fit = f ? char?.fits?.find((x) => x.id === f) : null;
  return !char || (f != null && !fit) ? null : { id, char, fit, name: fit?.name ?? char.name, price: (fit ?? char).price };
}
// 첫 구매 쿠폰으로 살 때의 가격 (반값)
export const couponPrice = (price) => Math.floor(price / 2);
// 답 맨 앞의 기분 표시. 봇이 떼어서 사이트에 따로 보내요.
export const MOODS = { calm: '보통', joy: '기쁨', sad: '아쉬움', shy: '쑥스러움', wow: '놀람', angry: '분함' };
