// 내전 도우미 — 빌드 없이 돌아가는 정적 앱. 데이터는 data/*.json 에서 읽어요.
const POS = ['TOP', 'JGL', 'MID', 'ADC', 'SUP'];
const POS_KO = { TOP: '탑', JGL: '정글', MID: '미드', ADC: '원딜', SUP: '서폿' };
const POOL_KO = { sr: '협곡', aram: '칼바람' };
const LS = 'naejeon.local.v1';

const $ = (s, el = document) => el.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (w, g) => (g ? Math.round((w / g) * 100) : 0);
const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// 공식 SEED(@seed-design/css) 컴포넌트 클래스 조립
const v = (base, o, compound) => [base, ...Object.entries(o).map(([k, x]) => `${base}--${k}_${x}`), `${base}--${compound}`].join(' ');
const btn = (mods = '') => {
  const m = mods.split(' ');
  const size = m.includes('primary') ? 'large' : m.includes('sm') ? 'small' : 'medium';
  return v('seed-action-button', { variant: m.includes('primary') ? 'brandSolid' : 'neutralWeak', size, layout: 'withText' }, `size_${size}-layout_withText`) + (m.includes('wide') ? ' wide' : '');
};
const chip = (on, act, id, label) => {
  const o = { variant: 'solid', size: 'medium', layout: 'withText' }, c = 'size_medium-layout_withText';
  return `<button class="${v('seed-chip__root', o, c)}" ${on ? 'data-checked' : ''} data-act="${act}" data-id="${id}"><span class="${v('seed-chip__label', o, c)}" ${on ? 'data-checked' : ''}>${label}</span></button>`;
};
const TONE = { carrot: 'brand', green: 'positive', blue: 'informative', red: 'critical' };
const badge = (label, tone = '') => {
  const o = { size: 'medium', variant: 'weak', tone: TONE[tone] ?? 'neutral' }, c = `tone_${o.tone}-variant_weak`;
  return `<span class="${v('seed-badge__root', o, c)}"><span class="${v('seed-badge__label', o, c)}">${label}</span></span>`;
};

const S = {
  players: [], matches: [], rulesets: [], local: [],
  P: {}, R: {}, st: {},
  sel: new Set(), rule: 'standard', result: null, opt: 0,
  pool: 'sr', filter: 'all',
};

/* ---------- 데이터 ---------- */
async function load() {
  const get = (f) => fetch(`data/${f}.json`, { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error(f); return r.json(); });
  [S.players, S.matches, S.rulesets] = await Promise.all([get('players'), get('matches'), get('rulesets')]);
  S.P = Object.fromEntries(S.players.map((p) => [p.id, p]));
  S.R = Object.fromEntries(S.rulesets.map((r) => [r.id, r]));
  try { S.local = JSON.parse(localStorage.getItem(LS) || '[]'); } catch { S.local = []; }
  compute();
}
const allMatches = () => [...S.matches, ...S.local].sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
const saveLocal = () => { localStorage.setItem(LS, JSON.stringify(S.local)); compute(); };

/* ---------- 레이팅 · 통계 ---------- */
// Elo 방식: 팀 평균 레이팅으로 기대 승률을 구하고, 처음 10판은 변동 폭을 키워요.
function compute() {
  const st = {};
  for (const p of S.players) {
    st[p.id] = { g: 0, w: 0, k: 0, d: 0, a: 0, kg: 0, pos: {}, champ: {}, duo: {}, form: [],
      rating: { sr: p.seed, aram: p.seed }, pg: { sr: { g: 0, w: 0 }, aram: { g: 0, w: 0 } }, hist: { sr: [p.seed], aram: [p.seed] } };
  }
  const bump = (o, key, win) => { const x = (o[key] ??= { g: 0, w: 0 }); x.g++; if (win) x.w++; };
  for (const m of allMatches()) {
    const pool = S.R[m.ruleset]?.pool ?? null;
    const sides = ['blue', 'red'].map((side) => ({ side, win: m.winner === side, team: m.teams[side].filter((e) => st[e.player]) }));
    m._d = {};
    if (pool && sides.every((s) => s.team.length)) {
      const avg = sides.map((s) => s.team.reduce((a, e) => a + st[e.player].rating[pool], 0) / s.team.length);
      sides.forEach((s, i) => {
        const exp = 1 / (1 + 10 ** ((avg[1 - i] - avg[i]) / 400));
        for (const e of s.team) {
          const x = st[e.player];
          const d = (x.pg[pool].g < 10 ? 40 : 28) * ((s.win ? 1 : 0) - exp);
          m._d[e.player] = d;
        }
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
  S.st = st;
}
const kda = (x) => (x.kg ? ((x.k + x.a) / Math.max(1, x.d)).toFixed(2) : '-');
const ratingOf = (id, pool) => Math.round(S.st[id].rating[pool]);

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

function balance(ids, rule) {
  const pool = rule.pool ?? 'sr';
  const rate = (p) => S.st[p.id].rating[pool];
  const ps = ids.map((id) => S.P[id]).sort((a, b) => rate(b) - rate(a));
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
    // 진영은 무작위로
    const flip = Math.random() < 0.5;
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

/* ---------- 화면: 팀 짜기 ---------- */
const posTag = (p, pos) => (pos ? `<span class="pos ${p && p.main !== pos && p.sub !== pos ? 'off' : ''}">${POS_KO[pos]}</span>` : '');
const sampleBanner = () => (S.matches.some((m) => m.source === 'sample') ? '<div class="seed-callout__root seed-callout__root--tone_informative"><div class="seed-callout__content"><span class="seed-callout__description seed-callout__description--tone_informative">🥕 지금 보이는 선수와 전적은 모두 샘플 데이터예요. 실제 내전 데이터로 바꾸면 그대로 반영돼요.</span></div></div>' : '');

function viewTeam() {
  const rule = S.R[S.rule];
  const pool = rule.pool ?? 'sr';
  const n = S.sel.size;
  const ok = n >= 2 && n % 2 === 0 && n <= 10 && (rule.method !== 'captain' || n >= 4);
  const hint = n === 0 ? '오늘 참가하는 사람을 골라주세요' : n > 10 ? '최대 10명까지 가능해요' : n % 2 ? '짝수 인원이 필요해요' : n < 10 ? `${n / 2}:${n / 2}로 나눠요 (포지션 배정은 10명일 때만)` : '5:5 준비 완료!';
  const roster = [...S.players].sort((a, b) => S.st[b.id].rating[pool] - S.st[a.id].rating[pool]).map((p) => `
    <button class="pcard ${S.sel.has(p.id) ? 'on' : ''}" data-act="toggle" data-id="${p.id}">
      <span><b>${esc(p.name)}</b><span class="check">✓</span></span>
      <span class="meta num">${ratingOf(p.id, pool)} · ${POS_KO[p.main]}/${POS_KO[p.sub]}</span>
    </button>`).join('');

  return `${sampleBanner()}
  <section class="card">
    <h2>어떤 룰로 할까요?</h2>
    <div class="chips" style="margin-top:10px">${S.rulesets.map((r) => `${chip(r.id === S.rule, 'rule', `${r.id}`, `${r.emoji} ${esc(r.name)}`)}`).join('')}</div>
    <p class="muted small" style="margin-top:10px">${esc(rule.desc)}</p>
  </section>
  <section class="card">
    <div class="row between"><h2>참가자 <span style="color:var(--carrot)">${n}</span>명</h2>${n ? `<button class="${btn('sm')}" data-act="clear">모두 해제</button>` : ''}</div>
    <p class="sub">${hint}</p>
    <div class="roster">${roster}</div>
    <button class="${btn('primary wide')}" style="margin-top:14px" data-act="make" ${ok ? '' : 'disabled'}>${S.result ? '다시 짜기' : '팀 짜기'}</button>
  </section>
  ${S.result ? viewResult(rule) : ''}`;
}

function viewResult(rule) {
  const res = S.result;
  if (res.kind === 'captain') {
    const [c1, c2] = res.captains;
    return `<section class="card" id="result">
      <h2>👑 팀장 드래프트</h2><p class="sub">레이팅이 낮은 팀장부터 1-2-2-2-1 순서로 뽑아요.</p>
      <div class="vs">${[[c1, 'blue', '블루'], [c2, 'red', '레드']].map(([c, cls, nm]) => `<div class="team ${cls}"><h3>${nm} 팀장</h3><ul><li><span class="nm">${esc(c.name)}</span><span class="rt num">${ratingOf(c.id, res.pool)}</span></li></ul></div>`).join('')}</div>
      <h3 style="font-size:14px;margin-top:16px">픽 순서</h3>
      <div class="draft">${res.order.map((c, i) => `${badge(`${i + 1}픽 ${esc(c.name)}`, c === c1 ? 'blue' : 'red')}`).join('')}</div>
      <h3 style="font-size:14px;margin-top:16px">뽑을 수 있는 사람</h3>
      <div class="draft">${res.rest.map((p) => `${badge(`${esc(p.name)} ${ratingOf(p.id, res.pool)} · ${POS_KO[p.main]}`)}`).join('')}</div>
    </section>`;
  }
  const o = res.options[S.opt];
  const team = (t, cls, nm) => `<div class="team ${cls}"><h3><span>${nm}</span><span class="num">평균 ${Math.round(t.avg)}</span></h3><ul>${t.members.map((m) => `<li>${posTag(m.p, m.pos)}<span class="nm">${esc(m.p.name)}</span><span class="rt num">${m.rating}</span></li>`).join('')}</ul></div>`;
  const pb = Math.round(o.pBlue * 100);
  return `<section class="card" id="result">
    <div class="row between"><h2>${rule.emoji} 이렇게 나눠봤어요</h2>
      <div class="chips">${res.options.map((x, i) => `${chip(i === S.opt, 'opt', `${i}`, `${i + 1}안`)}`).join('')}</div></div>
    <div class="prob"><i style="width:${pb}%"></i></div>
    <p class="small muted row between"><span>블루 예상 승률 ${pb}%</span><span>레이팅 차 ${Math.round(o.diff)}</span><span>레드 ${100 - pb}%</span></p>
    <div class="vs" style="margin-top:12px">${team(o.blue, 'blue', '블루')}${team(o.red, 'red', '레드')}</div>
    ${o.blue.members.some((m) => m.pos) ? '<p class="small muted" style="margin-top:8px"><span class="pos off">주황</span> 은 주/부 포지션이 아닌 자리예요.</p>' : ''}
    <div class="row" style="margin-top:14px">
      <button class="${btn('sm')}" data-act="copy">📋 디스코드용 복사</button>
      <span style="flex:1"></span>
      <span class="small muted">경기 끝났나요?</span>
      <button class="${btn('sm')}" data-act="win" data-id="blue">🟦 블루 승</button>
      <button class="${btn('sm')}" data-act="win" data-id="red">🟥 레드 승</button>
    </div>
  </section>`;
}

function resultText() {
  const o = S.result.options[S.opt], rule = S.R[S.rule];
  const line = (t) => t.members.map((m) => `${m.pos ? POS_KO[m.pos] + ' ' : ''}${m.p.name}`).join(' / ');
  return `${rule.emoji} ${rule.name}\n🟦 블루 (평균 ${Math.round(o.blue.avg)}): ${line(o.blue)}\n🟥 레드 (평균 ${Math.round(o.red.avg)}): ${line(o.red)}`;
}

/* ---------- 화면: 전적 ---------- */
const fmtDate = (iso) => { const d = new Date(iso); return `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

function viewMatches() {
  const list = allMatches().reverse().filter((m) => S.filter === 'all' || m.ruleset === S.filter);
  const card = (m) => {
    const r = S.R[m.ruleset];
    const team = (side, nm) => {
      const win = m.winner === side;
      const ds = m.teams[side].map((e) => m._d?.[e.player]).filter((v) => v != null);
      const d = ds.length ? Math.round(ds.reduce((a, b) => a + b, 0) / ds.length) : null;
      return `<div class="team ${side} ${win ? '' : 'lose'}"><h3><span>${nm} ${win ? '승리 🎉' : '패배'}</span>${d != null ? `<span class="num">${d > 0 ? '+' : ''}${d}</span>` : ''}</h3><ul>${m.teams[side].map((e) => `
        <li>${posTag(null, e.pos)}<span class="nm">${esc(S.P[e.player]?.name ?? e.player)}</span><span class="champ">${esc(e.champion ?? '')}</span>${e.k != null ? `<span class="kda num">${e.k}/${e.d}/${e.a}</span>` : ''}</li>`).join('')}</ul></div>`;
    };
    return `<section class="card match">
      <div class="match-head">${badge(`${r ? `${r.emoji} ${esc(r.name)}` : esc(m.ruleset)}`, 'carrot')}<span>${fmtDate(m.date)}</span>${m.duration ? `<span>· ${Math.round(m.duration / 60)}분</span>` : ''}
        ${r && !r.pool ? badge('레이팅 미반영') : ''}${m.source === 'local' ? badge('내 브라우저에만 저장', 'green') : ''}</div>
      <div class="vs">${team('blue', '블루')}${team('red', '레드')}</div></section>`;
  };
  return `${sampleBanner()}
  <div class="chips">${chip(S.filter === 'all', 'filter', `all`, `전체`)}${S.rulesets.map((r) => `${chip(S.filter === r.id, 'filter', `${r.id}`, `${r.emoji} ${esc(r.name)}`)}`).join('')}</div>
  ${S.local.length ? `<section class="card"><div class="row between"><span class="small">팀 짜기에서 직접 기록한 경기 <b>${S.local.length}</b>개는 이 브라우저에만 있어요.</span><span class="row"><button class="${btn('sm')}" data-act="export">JSON 내보내기</button><button class="${btn('sm')}" data-act="wipe">지우기</button></span></div></section>` : ''}
  ${list.length ? list.map(card).join('') : '<p class="empty">아직 기록된 경기가 없어요</p>'}`;
}

/* ---------- 화면: 랭킹 ---------- */
function viewRank() {
  const pool = S.pool;
  const rows = [...S.players].sort((a, b) => S.st[b.id].rating[pool] - S.st[a.id].rating[pool]).map((p, i) => {
    const x = S.st[p.id], g = x.pg[pool];
    return `<button class="rrow" data-act="player" data-id="${p.id}">
      <span class="no">${['🥇', '🥈', '🥉'][i] ?? i + 1}</span>
      <span class="who"><b>${esc(p.name)}</b> ${badge(`${esc(p.tier)}`)}
        <span class="meta num"><span>${POS_KO[p.main]}</span><span>${g.g ? `${g.w}승 ${g.g - g.w}패 · ${pct(g.w, g.g)}%` : '기록 없음'}</span><span class="form">${x.form.slice(-5).map((w) => `<i class="${w ? 'w' : ''}"></i>`).join('')}</span></span></span>
      <span class="score num"><b>${ratingOf(p.id, pool)}</b><div class="small muted">${g.g}판</div></span>
    </button>`;
  }).join('');

  // 재미용 기록들
  const act = S.players.filter((p) => S.st[p.id].g);
  const top = (f) => act.length ? [...act].sort((a, b) => f(b) - f(a))[0] : null;
  const duos = [];
  for (const p of S.players) for (const [q, v] of Object.entries(S.st[p.id].duo)) if (p.id < q && v.g >= 4) duos.push({ a: p, b: S.P[q], ...v });
  duos.sort((x, y) => y.w / y.g - x.w / x.g || y.g - x.g);
  const most = top((p) => S.st[p.id].g), kd = top((p) => (S.st[p.id].kg >= 3 ? (S.st[p.id].k + S.st[p.id].a) / Math.max(1, S.st[p.id].d) : 0));
  const streak = (p) => { let n = 0; for (const w of [...S.st[p.id].form].reverse()) { if (!w) break; n++; } return n; };
  const hot = top(streak);
  const fun = [
    duos[0] && ['💞 찰떡 듀오', `${esc(duos[0].a.name)} + ${esc(duos[0].b.name)}`, `${duos[0].g}판 ${pct(duos[0].w, duos[0].g)}%`],
    duos.length > 1 && ['💔 상극 듀오', `${esc(duos.at(-1).a.name)} + ${esc(duos.at(-1).b.name)}`, `${duos.at(-1).g}판 ${pct(duos.at(-1).w, duos.at(-1).g)}%`],
    hot && streak(hot) >= 2 && ['🔥 연승 중', esc(hot.name), `${streak(hot)}연승`],
    kd && ['🗡️ KDA 1위', esc(kd.name), kda(S.st[kd.id])],
    most && ['🏃 개근상', esc(most.name), `${S.st[most.id].g}판`],
  ].filter(Boolean);

  return `${sampleBanner()}
  <div class="chips">${Object.entries(POOL_KO).map(([k, v]) => `${chip(pool === k, 'pool', `${k}`, `${v} 레이팅`)}`).join('')}</div>
  <section class="card"><div class="rank">${rows}</div></section>
  ${fun.length ? `<section class="card"><h2>이런 기록도 있어요</h2><table class="tbl" style="margin-top:8px">${fun.map(([t, who, v]) => `<tr><td>${t}</td><td><b>${who}</b></td><td class="num muted">${v}</td></tr>`).join('')}</table></section>` : ''}`;
}

function playerSheet(id) {
  const p = S.P[id], x = S.st[id];
  const h = x.hist.sr, lo = Math.min(...h), hi = Math.max(...h), span = hi - lo || 1;
  const pts = h.map((v, i) => `${(i / Math.max(1, h.length - 1)) * 300},${66 - ((v - lo) / span) * 60}`).join(' ');
  const rows = (o, label, lim) => Object.entries(o).sort((a, b) => b[1].g - a[1].g).slice(0, lim).map(([k, v]) => `<tr><td>${esc(label(k))}</td><td class="num">${v.g}판</td><td class="num">${v.w}승 ${v.g - v.w}패</td><td class="num"><b>${pct(v.w, v.g)}%</b></td></tr>`).join('');
  const duo = Object.entries(x.duo).filter(([, v]) => v.g >= 3).sort((a, b) => b[1].w / b[1].g - a[1].w / a[1].g);
  const duoObj = Object.fromEntries([...duo.slice(0, 3), ...(duo.length > 4 ? [duo.at(-1)] : [])]);
  return `<h2>${esc(p.name)}</h2>
    <p class="row" style="margin-top:6px">${badge(`${esc(p.tier)}`, 'carrot')}${badge(`주 ${POS_KO[p.main]}`)}${badge(`부 ${POS_KO[p.sub]}`)}</p>
    <div class="kpis num">
      <div class="kpi"><b>${ratingOf(id, 'sr')}</b><span>협곡</span></div>
      <div class="kpi"><b>${ratingOf(id, 'aram')}</b><span>칼바람</span></div>
      <div class="kpi"><b>${pct(x.w, x.g)}%</b><span>${x.w}승 ${x.g - x.w}패</span></div>
      <div class="kpi"><b>${kda(x)}</b><span>KDA</span></div>
    </div>
    ${h.length > 1 ? `<h3>협곡 레이팅 변화</h3><svg class="spark" viewBox="0 0 300 72" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="var(--carrot)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg><p class="small muted row between num"><span>시작 ${Math.round(h[0])}</span><span>최고 ${Math.round(hi)}</span><span>현재 ${Math.round(h.at(-1))}</span></p>` : ''}
    ${Object.keys(x.pos).length ? `<h3>포지션별</h3><table class="tbl">${rows(x.pos, (k) => POS_KO[k], 5)}</table>` : ''}
    ${Object.keys(x.champ).length ? `<h3>자주 한 챔피언</h3><table class="tbl">${rows(x.champ, (k) => k, 5)}</table>` : ''}
    ${duo.length ? `<h3>같은 팀일 때</h3><table class="tbl">${rows(duoObj, (k) => S.P[k].name, 4)}</table>` : ''}
    ${x.g ? '' : '<p class="empty">아직 경기 기록이 없어요</p>'}`;
}

/* ---------- 화면: 룰 ---------- */
function viewRules() {
  const posKo = { prefer: '주/부 포지션 우선', none: '포지션 자유', random: '포지션 랜덤', offrole: '주 포지션 금지' };
  return `<div class="rules">${S.rulesets.map((r) => `<section class="card rule">
      <div class="emoji">${r.emoji}</div><h2>${esc(r.name)}</h2><p class="muted" style="font-size:14px">${esc(r.desc)}</p>
      <div class="row">${badge(`${r.pool ? POOL_KO[r.pool] + ' 레이팅 반영' : '레이팅 미반영'}`, r.pool ? 'green' : '')}${badge(`${r.method === 'captain' ? '팀장 드래프트' : posKo[r.positions]}`)}</div>
      ${r.notes?.length ? `<ul>${r.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
      <button class="${btn('')}" data-act="use" data-id="${r.id}">이 룰로 팀 짜기</button></section>`).join('')}</div>
  <section class="card"><h2>새 룰 추가하기</h2>
    <p class="muted" style="font-size:14px;margin-top:6px"><code>data/rulesets.json</code> 에 항목 하나만 추가하면 팀 짜기·전적·랭킹에 바로 붙어요.
    <code>pool</code>(어느 레이팅에 반영할지), <code>method</code>(mmr · captain), <code>positions</code>(prefer · none · random · offrole) 세 가지 조합으로 동작이 정해져요.</p></section>`;
}

/* ---------- 라우팅 · 이벤트 ---------- */
const VIEWS = { team: viewTeam, matches: viewMatches, rank: viewRank, rules: viewRules };
const tab = () => { const t = location.hash.replace('#/', ''); return VIEWS[t] ? t : 'team'; };
function render() {
  const t = tab();
  $('#app').innerHTML = VIEWS[t]();
  document.querySelectorAll('#tabs a').forEach((a) => a.classList.toggle('on', a.dataset.tab === t));
}
function toast(msg) { const el = $('#toast'); el.textContent = msg; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (el.hidden = true), 2200); }

const ACT = {
  toggle: (id) => { S.sel.has(id) ? S.sel.delete(id) : S.sel.add(id); S.result = null; },
  clear: () => { S.sel.clear(); S.result = null; },
  rule: (id) => { S.rule = id; S.result = null; },
  use: (id) => { S.rule = id; S.result = null; location.hash = '#/team'; },
  make: () => { S.result = balance([...S.sel], S.R[S.rule]); S.opt = 0; return () => $('#result')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
  opt: (id) => { S.opt = +id; },
  copy: () => { navigator.clipboard?.writeText(resultText()).then(() => toast('복사했어요! 디스코드에 붙여넣어 보세요'), () => toast('복사에 실패했어요')); },
  win: (side) => {
    const o = S.result.options[S.opt];
    const line = (t) => t.members.map((m) => ({ player: m.p.id, ...(m.pos ? { pos: m.pos } : {}) }));
    S.local.push({ id: 'L' + Date.now(), date: new Date().toISOString(), ruleset: S.rule, winner: side, teams: { blue: line(o.blue), red: line(o.red) }, source: 'local' });
    saveLocal(); S.result = null;
    toast(`${side === 'blue' ? '블루' : '레드'} 승리로 기록했어요`);
  },
  filter: (id) => { S.filter = id; },
  pool: (id) => { S.pool = id; },
  player: (id) => { $('#sheet-content').innerHTML = playerSheet(id); $('#sheet').hidden = false; return false; },
  export: () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(S.local.map(({ _d, ...m }) => m), null, 2)], { type: 'application/json' }));
    a.download = 'local-matches.json'; a.click(); URL.revokeObjectURL(a.href); return false;
  },
  wipe: () => { if (!confirm('이 브라우저에 저장한 경기 기록을 모두 지울까요?')) return false; S.local = []; saveLocal(); },
};

document.addEventListener('click', (ev) => {
  if (ev.target.closest('[data-close]')) { $('#sheet').hidden = true; return; }
  const el = ev.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const after = ACT[el.dataset.act]?.(el.dataset.id);
  if (after === false) return;
  render();
  if (typeof after === 'function') after();
});
document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') $('#sheet').hidden = true; });
window.addEventListener('hashchange', () => { $('#sheet').hidden = true; render(); window.scrollTo(0, 0); });

load().then(render).catch((e) => { $('#app').innerHTML = `<p class="empty">데이터를 불러오지 못했어요 (${esc(e.message)})</p>`; });
