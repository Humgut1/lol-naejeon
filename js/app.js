// 내전 도우미 — 빌드 없이 돌아가는 정적 앱. 데이터는 data/*.json 에서 읽어요.
import { POS, POS_KO, MVP_KO, tierLabel, computeStats, champStats, mvp, balance as coreBalance } from './core.js';
import { readRofl } from './rofl.js';
const BOT = 'https://lol-naejeon-bot.jd-compare.workers.dev'; // 리플레이 결과를 받아 기록하는 봇 서버
const KEY = 'naejeon.ticket'; // 디스코드 /리플레이 로 받은 올리기 링크의 표식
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
  pool: 'sr', filter: 'all', rankTab: 'player', minG: 1,
  up: null, ticket: localStorage.getItem(KEY) ?? '',
};
// 올리기 링크(#/matches?t=…)로 들어왔으면 표식을 기억해 두고 주소에서는 지워요.
function grabTicket() {
  const [path, query] = location.hash.split('?');
  const t = new URLSearchParams(query ?? '').get('t');
  if (t) { S.ticket = t; localStorage.setItem(KEY, t); history.replaceState(null, '', location.pathname + path); }
}
grabTicket();
const ticketOk = () => +(S.ticket.split('.')[1] ?? 0) > Date.now() / 1000;

/* ---------- 데이터 ---------- */
async function load() {
  const get = (f) => fetch(`data/${f}.json`, { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error(f); return r.json(); });
  [S.players, S.matches, S.rulesets] = await Promise.all([get('players'), get('matches'), get('rulesets')]);
  S.P = Object.fromEntries(S.players.map((p) => [p.id, p]));
  S.R = Object.fromEntries(S.rulesets.map((r) => [r.id, r]));
  try { S.local = JSON.parse(localStorage.getItem(LS) || '[]'); } catch { S.local = []; }
  compute();
  loadChampions(); // 아이콘은 늦게 와도 되니 기다리지 않아요
}

// 챔피언 아이콘: Riot Data Dragon (키 없이 쓸 수 있는 공식 이미지). 실패하면 아이콘 없이 보여줘요.
async function loadChampions() {
  try {
    const dd = 'https://ddragon.leagueoflegends.com';
    const [ver] = await fetch(dd + '/api/versions.json').then((r) => r.json());
    const { data } = await fetch(dd + '/cdn/' + ver + '/data/ko_KR/champion.json').then((r) => r.json());
    S.champ = Object.fromEntries(Object.values(data).map((c) => [c.name, dd + '/cdn/' + ver + '/img/champion/' + c.image.full]));
    S.champId = Object.fromEntries(Object.values(data).map((c) => [c.id.toLowerCase(), c.name])); // 리플레이 속 영문 이름 → 한글 이름
    render();
  } catch { /* 아이콘 없이 계속 */ }
}
const champIcon = (name) => (S.champ?.[name] ? '<img class="cicon" src="' + S.champ[name] + '" alt="" loading="lazy">' : '');
const allMatches = () => [...S.matches, ...S.local].sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
const saveLocal = () => { localStorage.setItem(LS, JSON.stringify(S.local)); compute(); };

/* ---------- 통계 · 밸런싱 (로직은 core.js) ---------- */
function compute() { S.st = computeStats(S.players, allMatches(), S.R); }
const kda = (x) => (x.kg ? ((x.k + x.a) / Math.max(1, x.d)).toFixed(2) : '-');
const balance = (ids, rule) => coreBalance(ids.map((id) => S.P[id]), rule, S.st);

/* ---------- 화면: 팀 짜기 ---------- */
const posTag = (p, pos) => (pos ? `<span class="pos ${p && p.main !== pos && p.sub !== pos ? 'off' : ''}">${POS_KO[pos]}</span>` : '');
const sampleBanner = () => (S.matches.some((m) => m.source === 'sample') ? '<div class="seed-callout__root seed-callout__root--tone_informative"><div class="seed-callout__content"><span class="seed-callout__description seed-callout__description--tone_informative">🥕 지금 보이는 선수와 전적은 모두 샘플 데이터예요. 실제 내전 데이터로 바꾸면 그대로 반영돼요.</span></div></div>' : '');

function viewTeam() {
  const rule = S.R[S.rule];
  const pool = rule.pool ?? 'sr';
  const n = S.sel.size;
  const ok = n >= 2 && n % 2 === 0 && n <= 10 && (rule.method !== 'captain' || n >= 4);
  const hint = n === 0 ? '오늘 참가하는 사람을 골라주세요' : n > 10 ? '최대 10명까지 가능해요' : n % 2 ? '짝수 인원이 필요해요' : n < 10 ? `${n / 2}:${n / 2}로 나눠요 (포지션 배정은 10명일 때만)` : '5:5 준비 완료!';
  const roster = S.players.filter((p) => !p.guest).sort((a, b) => S.st[b.id].score - S.st[a.id].score).map((p) => `
    <button class="pcard ${S.sel.has(p.id) ? 'on' : ''}" data-act="toggle" data-id="${p.id}">
      <span><b>${esc(p.name)}</b><span class="check">✓</span></span>
      <span class="meta">${esc(tierLabel(p))} · ${POS_KO[p.main]}/${POS_KO[p.sub]}</span>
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
      <h2>👑 팀장 드래프트</h2><p class="sub">티어가 낮은 팀장부터 1-2-2-2-1 순서로 뽑아요.</p>
      <div class="vs">${[[c1, 'blue', '블루'], [c2, 'red', '레드']].map(([c, cls, nm]) => `<div class="team ${cls}"><h3>${nm} 팀장</h3><ul><li><span class="nm">${esc(c.name)}</span><span class="rt">${esc(tierLabel(c))}</span></li></ul></div>`).join('')}</div>
      <h3 style="font-size:14px;margin-top:16px">픽 순서</h3>
      <div class="draft">${res.order.map((c, i) => `${badge(`${i + 1}픽 ${esc(c.name)}`, c === c1 ? 'blue' : 'red')}`).join('')}</div>
      <h3 style="font-size:14px;margin-top:16px">뽑을 수 있는 사람</h3>
      <div class="draft">${res.rest.map((p) => `${badge(`${esc(p.name)} · ${esc(tierLabel(p))} · ${POS_KO[p.main]}`)}`).join('')}</div>
    </section>`;
  }
  const o = res.options[S.opt];
  const team = (t, cls, nm) => `<div class="team ${cls}"><h3><span>${nm}</span><span class="num">티어 점수 ${Math.round(t.avg)}</span></h3><ul>${t.members.map((m) => `<li>${posTag(m.p, m.pos)}<span class="nm">${esc(m.p.name)}</span><span class="rt">${esc(tierLabel(m.p))}</span></li>`).join('')}</ul></div>`;
  return `<section class="card" id="result">
    <div class="row between"><h2>${rule.emoji} 이렇게 나눠봤어요</h2>
      <div class="chips">${res.options.map((x, i) => `${chip(i === S.opt, 'opt', `${i}`, `${i + 1}안`)}`).join('')}</div></div>
    <p class="small muted" style="margin-top:6px">티어와 포지션만으로 맞춘 조합이에요 · 평균 티어 점수 차 ${Math.round(o.diff)}</p>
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

/* ---------- 리플레이 올리기 ---------- */
const riotNorm = (s) => String(s ?? '').toLowerCase().replace(/\s/g, '');
const findByRiot = (e) => S.players.find((p) => (e.puuid && p.rpuuid === e.puuid) || (p.riotId && riotNorm(p.riotId) === riotNorm(e.riotId)));
const champName = (id) => S.champId?.[String(id).toLowerCase()] ?? id;

// 리플레이 요약 → 전적 카드와 같은 모양 (미리보기용)
function upMatch() {
  const u = S.up, side = (s) => u.sum.players.filter((p) => p.side === s).sort((a, b) => POS.indexOf(a.pos) - POS.indexOf(b.pos))
    .map((p) => ({ ...p, player: findByRiot(p)?.id ?? p.riotId.split('#')[0], unknown: !findByRiot(p), champion: champName(p.champId) }));
  return { id: 'preview', date: u.date, ruleset: u.rule, winner: u.sum.players.find((p) => p.win)?.side, duration: u.sum.duration, teams: { blue: side('blue'), red: side('red') } };
}

function uploadCard() {
  const u = S.up;
  const pick = `<label class="${btn('sm')}" style="cursor:pointer"><input type="file" id="rofl" accept=".rofl" hidden>${u ? '다른 파일' : '파일 고르기'}</label>`;
  const need = ticketOk() ? '' : `<p class="small" style="margin-top:8px">${badge(S.ticket ? '링크 만료' : '올리기 링크 필요', 'carrot')} 디스코드에서 <code>/리플레이</code> 를 치고, 봇이 주는 버튼으로 이 페이지를 열어주세요.</p>`;
  if (!u) return `<section class="card"><div class="row between"><div><h2>🎬 리플레이 올리기</h2><p class="small muted">.rofl 파일에서 결과표만 읽어요. 파일 자체는 어디에도 올라가지 않아요.</p></div>${pick}</div>${need}</section>`;
  const m = upMatch(), unknown = [...m.teams.blue, ...m.teams.red].filter((e) => e.unknown);
  return `<section class="card"><div class="row between"><h2>🎬 이 경기를 등록할까요?</h2>${pick}</div>
    <p class="small muted" style="margin:4px 0 10px">${esc(u.name)}</p>
    ${matchCard(m, true)}
    ${unknown.length ? `<p class="small muted" style="margin-top:8px">${badge('미등록', 'carrot')} ${unknown.length}명은 롤 닉네임으로 임시 기록돼요. 나중에 <code>/등록</code> 에 같은 롤닉네임을 넣으면 기록이 이어져요.</p>` : ''}
    <div class="chips" style="margin-top:12px">${S.rulesets.filter((r) => r.method !== 'captain').map((r) => chip(r.id === u.rule, 'uprule', r.id, `${r.emoji} ${esc(r.name)}`)).join('')}</div>
    ${need}
    <div class="row" style="margin-top:12px">
      <span style="flex:1"></span>
      <button class="${btn('sm')}" data-act="upcancel">취소</button>
      <button class="${btn('primary sm')}" data-act="upsend" ${u.busy || !ticketOk() ? 'disabled' : ''}>${u.busy ? '등록 중…' : '등록하기'}</button>
    </div></section>`;
}

async function pickReplay(file) {
  try {
    const sum = await readRofl(file, file.name);
    if (sum.players.length % 2 || sum.players.length > 10) throw new Error('5:5 경기가 아니에요');
    if (!sum.gameId) throw new Error('파일 이름에서 경기 번호를 찾지 못했어요 (KR-숫자.rofl 이름 그대로 올려주세요)');
    S.up = { sum, name: file.name, date: new Date(file.lastModified || Date.now()).toISOString(), rule: sum.players.every((p) => p.pos) ? 'standard' : (S.R.aram ? 'aram' : 'standard') };
  } catch (e) { S.up = null; toast(e.message); }
  render();
}

async function sendReplay() {
  const u = S.up;
  if (!ticketOk()) return toast('디스코드에서 /리플레이 로 올리기 링크를 받아주세요');
  u.busy = true; render();
  try {
    const players = u.sum.players.map(({ champId, ...p }) => ({ ...p, champion: champName(champId) }));
    const r = await fetch(BOT + '/replay', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ticket: S.ticket, match: { gameId: u.sum.gameId, date: u.date, duration: u.sum.duration, ruleset: u.rule, players } }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error ?? `등록 실패 (${r.status})`);
    // 사이트 데이터는 1~2분 뒤에 갱신되니, 지금 화면에는 바로 넣어서 보여줘요.
    for (const p of j.players) { const i = S.players.findIndex((x) => x.id === p.id); if (i < 0) S.players.push(p); else S.players[i] = p; }
    S.P = Object.fromEntries(S.players.map((p) => [p.id, p]));
    S.matches = [...S.matches.filter((x) => x.id !== j.match.id), j.match];
    S.up = null; compute();
    toast(j.merged ? '승패 버튼으로 기록한 경기에 상세 기록을 채웠어요' : '경기를 등록했어요');
  } catch (e) { u.busy = false; toast(e.message === 'Failed to fetch' ? '봇 서버에 연결하지 못했어요' : e.message); }
  render();
}

/* ---------- 화면: 전적 ---------- */
const MVP_ICON = { dmg: '🗡️', tank: '🛡️', care: '💚' };
function matchCard(m, preview = false) {
  const r = S.R[m.ruleset], best = mvp(m);
  const tags = (id) => Object.entries(best).filter(([, v]) => v === id).map(([k]) => `<span class="mvp" title="${MVP_KO[k]} 1등">${MVP_ICON[k]}${MVP_KO[k]}</span>`).join('');
  const team = (side, nm) => {
    const win = m.winner === side;
    return `<div class="team ${side} ${win ? '' : 'lose'}"><h3><span>${nm} ${win ? '승리 🎉' : '패배'}</span></h3><ul>${m.teams[side].map((e) => `
      <li>${posTag(null, e.pos)}<span class="nm">${esc(S.P[e.player]?.name ?? e.player)}</span>${e.unknown || S.P[e.player]?.guest ? '<span class="mvp">미등록</span>' : ''}${tags(e.player)}${champIcon(e.champion)}<span class="champ">${esc(e.champion ?? '')}</span>${e.k != null ? `<span class="kda num">${e.k}/${e.d}/${e.a}</span>` : ''}</li>`).join('')}</ul></div>`;
  };
  const body = `<div class="match-head">${badge(`${r ? `${r.emoji} ${esc(r.name)}` : esc(m.ruleset)}`, 'carrot')}<span>${fmtDate(m.date)}</span>${m.duration ? `<span>· ${Math.round(m.duration / 60)}분</span>` : ''}
      ${r && !r.pool ? badge('통계 제외') : ''}${m.source === 'local' ? badge('내 브라우저에만 저장', 'green') : ''}
      ${!preview && m.teams.blue[0]?.dmg != null ? `<span style="flex:1"></span><button class="${btn('sm')}" data-act="match" data-id="${m.id}">자세히</button>` : ''}</div>
    <div class="vs">${team('blue', '블루')}${team('red', '레드')}</div>`;
  return preview ? `<div class="match" style="padding:0">${body}</div>` : `<section class="card match">${body}</section>`;
}

// 경기 상세: 딜량 · 받은 피해 막대와 수치 표
function matchSheet(id) {
  const m = allMatches().find((x) => x.id === id), r = S.R[m.ruleset];
  const all = ['blue', 'red'].flatMap((side) => m.teams[side].map((e) => ({ ...e, side })));
  const bars = (key, title) => { const max = Math.max(1, ...all.map((e) => e[key] ?? 0));
    return `<h3>${title}</h3><div class="bars">${all.map((e) => `<div class="barrow"><span class="bn">${champIcon(e.champion)}${esc(S.P[e.player]?.name ?? e.player)}</span><span class="bar ${e.side}"><i style="width:${Math.round(((e[key] ?? 0) / max) * 100)}%"></i></span><span class="num bv">${(e[key] ?? 0).toLocaleString()}</span></div>`).join('')}</div>`; };
  return `<h2>${r ? `${r.emoji} ${esc(r.name)}` : ''}</h2>
    <p class="small muted" style="margin-top:4px">${fmtDate(m.date)} · ${Math.round(m.duration / 60)}분 · ${m.winner === 'blue' ? '블루' : '레드'} 승리</p>
    ${bars('dmg', '🗡️ 챔피언에게 준 피해')}${bars('taken', '🛡️ 받은 피해')}${all.some((e) => e.heal) ? bars('heal', '💚 아군 회복 · 보호막') : ''}
    <h3>그 밖의 기록</h3><table class="tbl"><tr class="muted small"><td>선수</td><td>KDA</td><td>CS</td><td>골드</td><td>시야</td></tr>${all.map((e) => `<tr><td>${champIcon(e.champion)}${esc(S.P[e.player]?.name ?? e.player)}</td><td class="num">${e.k}/${e.d}/${e.a}</td><td class="num">${e.cs}</td><td class="num">${(e.gold / 1000).toFixed(1)}k</td><td class="num">${e.vision}</td></tr>`).join('')}</table>`;
}

const fmtDate = (iso) => { const d = new Date(iso); return `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

function viewMatches() {
  const list = allMatches().reverse().filter((m) => S.filter === 'all' || m.ruleset === S.filter);
  const card = (m) => matchCard(m);
  return `${sampleBanner()}
  ${uploadCard()}
  <div class="chips">${chip(S.filter === 'all', 'filter', `all`, `전체`)}${S.rulesets.map((r) => `${chip(S.filter === r.id, 'filter', `${r.id}`, `${r.emoji} ${esc(r.name)}`)}`).join('')}</div>
  ${S.local.length ? `<section class="card"><div class="row between"><span class="small">팀 짜기에서 직접 기록한 경기 <b>${S.local.length}</b>개는 이 브라우저에만 있어요.</span><span class="row"><button class="${btn('sm')}" data-act="export">JSON 내보내기</button><button class="${btn('sm')}" data-act="wipe">지우기</button></span></div></section>` : ''}
  ${list.length ? list.map(card).join('') : '<p class="empty">아직 기록된 경기가 없어요</p>'}`;
}

/* ---------- 화면: 랭킹 ---------- */
function viewRank() {
  const pool = S.pool;
  const head = `${sampleBanner()}
  <div class="row between"><div class="chips">${chip(S.rankTab === 'player', 'ranktab', 'player', '선수')}${chip(S.rankTab === 'champ', 'ranktab', 'champ', '챔피언')}</div>
    <div class="chips">${Object.entries(POOL_KO).map(([k, v]) => `${chip(pool === k, 'pool', `${k}`, `${v}`)}`).join('')}</div></div>`;
  if (S.rankTab === 'champ') return head + viewChamps(pool);
  const rows = [...S.players].sort((a, b) => { const x = S.st[a.id].pg[pool], y = S.st[b.id].pg[pool]; return y.w - x.w || pct(y.w, y.g) - pct(x.w, x.g) || x.g - y.g; }).map((p, i) => {
    const x = S.st[p.id], g = x.pg[pool];
    return `<button class="rrow" data-act="player" data-id="${p.id}">
      <span class="no">${['🥇', '🥈', '🥉'][i] ?? i + 1}</span>
      <span class="who"><b>${esc(p.name)}</b> ${badge(`${esc(tierLabel(p))}`)}
        <span class="meta num"><span>${POS_KO[p.main] ?? '미등록'}</span><span>${g.g ? `${g.w}승 ${g.g - g.w}패 · ${pct(g.w, g.g)}%` : '기록 없음'}</span><span class="form">${x.form.slice(-5).map((w) => `<i class="${w ? 'w' : ''}"></i>`).join('')}</span></span></span>
      <span class="score num"><b>${g.w}승</b><div class="small muted">${g.g}판</div></span>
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
    hot && streak(hot) >= 2 && ['🔥 연승 중', esc(hot.name), `${streak(hot)}연승`],
    kd && ['⚔️ KDA 1위', esc(kd.name), kda(S.st[kd.id])],
    ...Object.keys(MVP_KO).map((k) => { const p = top((x) => S.st[x.id].mvp[k]); return p && S.st[p.id].mvp[k] ? [`${MVP_ICON[k]} ${MVP_KO[k]} 1등 최다`, esc(p.name), `${S.st[p.id].mvp[k]}회`] : null; }),
    (() => { const p = top((x) => S.st[x.id].penta); return p && S.st[p.id].penta ? ['🖐️ 펜타킬', esc(p.name), `${S.st[p.id].penta}회`] : null; })(),
    most && ['🏃 개근상', esc(most.name), `${S.st[most.id].g}판`],
  ].filter(Boolean);

  return `${head}
  <section class="card"><div class="rank">${rows}</div></section>
  ${fun.length ? `<section class="card"><h2>이런 기록도 있어요</h2><table class="tbl" style="margin-top:8px">${fun.map(([t, who, v]) => `<tr><td>${t}</td><td><b>${who}</b></td><td class="num muted">${v}</td></tr>`).join('')}</table></section>` : ''}`;
}

// 챔피언 통계: 표본이 적을 때 승률이 튀지 않게 살짝 눌러서 등급을 매겨요.
const grade = (c) => { const s = (c.w + 2) / (c.g + 4); return s >= 0.6 ? 'S' : s >= 0.53 ? 'A' : s >= 0.47 ? 'B' : 'C'; };
function viewChamps(pool) {
  const { games, champs } = champStats(allMatches(), S.R, pool);
  const list = Object.entries(champs).filter(([, c]) => c.g >= S.minG).sort((a, b) => (b[1].w + 2) / (b[1].g + 4) - (a[1].w + 2) / (a[1].g + 4) || b[1].g - a[1].g);
  const rows = list.map(([name, c], i) => `<tr data-act="champ" data-id="${esc(name)}" style="cursor:pointer"><td><span class="muted num" style="display:inline-block;width:26px">${i + 1}</span>${champIcon(name)}<b>${esc(name)}</b></td>
    <td><span class="grade g${grade(c)}">${grade(c)}</span></td><td class="num"><b>${pct(c.w, c.g)}%</b></td><td class="num">${pct(c.g, games)}%</td><td class="num">${c.g}판<div class="small muted">${c.w}승 ${c.g - c.w}패</div></td></tr>`).join('');
  return `<section class="card"><div class="row between"><h2>챔피언 통계 <span class="small muted">경기 ${games}판 · 챔피언 ${Object.keys(champs).length}개</span></h2>
      <div class="chips">${[[1, '전체'], [3, '3판 이상'], [5, '5판 이상']].map(([n, l]) => chip(S.minG === n, 'ming', n, l)).join('')}</div></div>
    ${list.length ? `<table class="tbl" style="margin-top:10px"><tr class="muted small"><td>챔피언</td><td>등급</td><td>승률</td><td>픽률</td><td>판수</td></tr>${rows}</table>` : '<p class="empty">조건에 맞는 챔피언 기록이 없어요</p>'}</section>`;
}
function champSheet(name) {
  const c = champStats(allMatches(), S.R, S.pool).champs[name];
  const by = Object.entries(c.by).sort((a, b) => b[1].g - a[1].g || b[1].w - a[1].w);
  return `<h2>${champIcon(name)} ${esc(name)}</h2>
    <div class="kpis num"><div class="kpi"><b>${grade(c)}</b><span>등급</span></div><div class="kpi"><b>${c.g}</b><span>판수</span></div><div class="kpi"><b>${pct(c.w, c.g)}%</b><span>${c.w}승 ${c.g - c.w}패</span></div><div class="kpi"><b>${c.kg ? ((c.k + c.a) / Math.max(1, c.d)).toFixed(2) : '-'}</b><span>KDA</span></div></div>
    <h3>누가 했나요</h3><table class="tbl">${by.map(([id, v]) => `<tr><td>${esc(S.P[id]?.name ?? id)}</td><td class="num">${v.g}판</td><td class="num">${v.w}승 ${v.g - v.w}패</td><td class="num"><b>${pct(v.w, v.g)}%</b></td></tr>`).join('')}</table>`;
}

function playerSheet(id) {
  const p = S.P[id], x = S.st[id];
  const rows = (o, label, lim, icon) => Object.entries(o).sort((a, b) => b[1].g - a[1].g).slice(0, lim).map(([k, v]) => `<tr><td>${icon ? icon(k) : ''}${esc(label(k))}</td><td class="num">${v.g}판</td><td class="num">${v.w}승 ${v.g - v.w}패</td><td class="num"><b>${pct(v.w, v.g)}%</b></td></tr>`).join('');
  const duo = Object.entries(x.duo).filter(([, v]) => v.g >= 3).sort((a, b) => b[1].w / b[1].g - a[1].w / a[1].g);
  const duoObj = Object.fromEntries([...duo.slice(0, 3), ...(duo.length > 4 ? [duo.at(-1)] : [])]);
  return `<h2>${esc(p.name)}</h2>
    <p class="row" style="margin-top:6px">${badge(`${esc(tierLabel(p))}`, 'carrot')}${p.guest ? '' : `${badge(`주 ${POS_KO[p.main]}`)}${badge(`부 ${POS_KO[p.sub]}`)}`}</p>
    ${p.guest ? `<p class="small muted" style="margin-top:8px">리플레이로만 기록된 선수예요 (${esc(p.riotId)}). 디스코드에서 <code>/등록</code> 에 같은 롤닉네임을 넣으면 정식 선수가 돼요.</p>` : ''}
    ${p.champs?.length ? `<p class="row small" style="margin-top:10px"><span class="muted">주 챔피언</span>${p.champs.map((c) => `<span class="row" style="gap:4px">${champIcon(c)}${esc(c)}</span>`).join('')}</p>` : ''}
    <div class="kpis num">
      <div class="kpi"><b>${esc(tierLabel(p))}</b><span>티어</span></div>
      <div class="kpi"><b>${x.g}</b><span>경기</span></div>
      <div class="kpi"><b>${pct(x.w, x.g)}%</b><span>${x.w}승 ${x.g - x.w}패</span></div>
      <div class="kpi"><b>${kda(x)}</b><span>KDA</span></div>
    </div>
    ${x.dg ? `<p class="row small" style="margin-top:12px">${badge(`평균 딜량 ${Math.round(x.dmg / x.dg).toLocaleString()}`)}${Object.keys(MVP_KO).filter((k) => x.mvp[k]).map((k) => badge(`${MVP_ICON[k]} ${MVP_KO[k]} 1등 ${x.mvp[k]}회`, 'green')).join('')}${x.quadra ? badge(`쿼드라킬 ${x.quadra}회`, 'blue') : ''}${x.penta ? badge(`🖐️ 펜타킬 ${x.penta}회`, 'carrot') : ''}</p>` : ''}
    ${Object.keys(x.pos).length ? `<h3>포지션별</h3><table class="tbl">${rows(x.pos, (k) => POS_KO[k], 5)}</table>` : ''}
    ${Object.keys(x.champ).length ? `<h3>자주 한 챔피언</h3><table class="tbl">${rows(x.champ, (k) => k, 5, champIcon)}</table>` : ''}
    ${duo.length ? `<h3>같은 팀일 때</h3><table class="tbl">${rows(duoObj, (k) => S.P[k].name, 4)}</table>` : ''}
    ${x.g ? '' : '<p class="empty">아직 경기 기록이 없어요</p>'}`;
}

/* ---------- 화면: 룰 ---------- */
function viewRules() {
  const posKo = { prefer: '주/부 포지션 우선', none: '포지션 자유', random: '포지션 랜덤', offrole: '주 포지션 금지' };
  return `<div class="rules">${S.rulesets.map((r) => `<section class="card rule">
      <div class="emoji">${r.emoji}</div><h2>${esc(r.name)}</h2><p class="muted" style="font-size:14px">${esc(r.desc)}</p>
      <div class="row">${badge(`${r.pool ? POOL_KO[r.pool] + ' 전적에 집계' : '통계 제외'}`, r.pool ? 'green' : '')}${badge(`${r.method === 'captain' ? '팀장 드래프트' : posKo[r.positions]}`)}</div>
      ${r.notes?.length ? `<ul>${r.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
      <button class="${btn('')}" data-act="use" data-id="${r.id}">이 룰로 팀 짜기</button></section>`).join('')}</div>
  <section class="card"><h2>새 룰 추가하기</h2>
    <p class="muted" style="font-size:14px;margin-top:6px"><code>data/rulesets.json</code> 에 항목 하나만 추가하면 팀 짜기·전적·랭킹에 바로 붙어요.
    <code>pool</code>(어느 전적에 집계할지), <code>method</code>(tier · captain), <code>positions</code>(prefer · none · random · offrole) 세 가지 조합으로 동작이 정해져요.</p></section>`;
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
  ranktab: (id) => { S.rankTab = id; },
  ming: (id) => { S.minG = +id; },
  champ: (id) => { $('#sheet-content').innerHTML = champSheet(id); $('#sheet').hidden = false; return false; },
  match: (id) => { $('#sheet-content').innerHTML = matchSheet(id); $('#sheet').hidden = false; return false; },
  uprule: (id) => { S.up.rule = id; },
  upcancel: () => { S.up = null; },
  upsend: () => { sendReplay(); return false; },
  player: (id) => { $('#sheet-content').innerHTML = playerSheet(id); $('#sheet').hidden = false; return false; },
  export: () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(S.local, null, 2)], { type: 'application/json' }));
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
document.addEventListener('change', (ev) => { if (ev.target.id === 'rofl' && ev.target.files[0]) pickReplay(ev.target.files[0]); });
document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') $('#sheet').hidden = true; });
window.addEventListener('hashchange', () => { grabTicket(); $('#sheet').hidden = true; render(); window.scrollTo(0, 0); });

load().then(render).catch((e) => { $('#app').innerHTML = `<p class="empty">데이터를 불러오지 못했어요 (${esc(e.message)})</p>`; });
