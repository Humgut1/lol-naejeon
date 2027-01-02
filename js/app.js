// 내전 도우미 — 빌드 없이 돌아가는 정적 앱. 데이터는 data/*.json 에서 읽어요.
import { POS, POS_KO, MVP_KO, tierLabel, computeStats, computeMMR, mmrConfig, ownTier, isReplay, champStats, mvp, laneGap, riotNorm, findByRiot as coreFindByRiot, balance as coreBalance, laneRater, teamGaps } from './core.js';
import { readRofl } from './rofl.js';
import * as GS from './gspi.js';
import * as LT from './late.js';
import * as CH from './chat.js';
import * as SH from './shop.js';
import { view as viewGuide } from './guide.js';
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
  up: null, queue: [], fold: new Set(), pOpen: new Set(), ticket: localStorage.getItem(KEY) ?? '',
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
    S.splash = Object.fromEntries(Object.values(data).map((c) => [c.name, dd + '/cdn/img/champion/splash/' + c.id + '_0.jpg']));
    S.champId = Object.fromEntries(Object.values(data).map((c) => [c.id.toLowerCase(), c.name])); // 리플레이 속 영문 이름 → 한글 이름
    S.dd = dd; S.ver = ver; // 아이템 그림 주소에 써요
    render();
    // 소환사 주문 · 룬 그림 (빌드 표시용). 늦게 와도 되고, 실패하면 빈칸으로 보여요.
    Promise.all(['summoner', 'runesReforged'].map((f) => fetch(`${dd}/cdn/${ver}/data/ko_KR/${f}.json`).then((r) => r.json()))).then(([sp, ru]) => {
      S.spell = Object.fromEntries(Object.values(sp.data).map((c) => [c.key, `${dd}/cdn/${ver}/img/spell/${c.image.full}`]));
      S.rune = {};
      for (const t of ru) { S.rune[t.id] = `${dd}/cdn/img/${t.icon}`; for (const slot of t.slots) for (const r of slot.runes) S.rune[r.id] = `${dd}/cdn/img/${r.icon}`; }
      render();
    }).catch(() => {});
    // 증바람 증강 이름 · 그림 (증강이 저장된 경기가 있을 때만 받아요)
    if (S.matches.some((m) => [...(m.teams?.blue ?? []), ...(m.teams?.red ?? [])].some((e) => e.augs))) {
      fetch(CD + '/ko_kr/v1/cherry-augments.json').then((r) => r.json()).then((list) => {
        S.aug = Object.fromEntries(list.map((x) => [x.id, { n: x.nameTRA, r: (x.rarity ?? '').slice(1).toLowerCase(),
          i: CD + '/default/' + String(x.augmentSmallIconPath ?? '').replace('/lol-game-data/assets/', '').toLowerCase() }]));
        render();
      }).catch(() => {});
    }
  } catch { /* 아이콘 없이 계속 */ }
}
const champIcon = (name) => (S.champ?.[name] ? '<img class="cicon" src="' + S.champ[name] + '" alt="" loading="lazy">' : '');
const allMatches = () => S.matches.filter(isReplay).sort((a, b) => Date.parse(a.date) - Date.parse(b.date) || String(a.id).localeCompare(String(b.id)));
const saveLocal = () => { localStorage.setItem(LS, JSON.stringify(S.local)); compute(); };

/* ---------- 통계 · 밸런싱 (로직은 core.js) ---------- */
// S.st = 통계에 넣는 모든 경기, S.sp.sr / S.sp.aram = 협곡만 · 칼바람만
function compute() {
  const all = allMatches();
  S.st = computeStats(S.players, all, S.R);
  S.sp = { sr: computeStats(S.players, all, S.R, 'sr'), aram: computeStats(S.players, all, S.R, 'aram') };
  S.lead = { sr: leaders('sr'), aram: leaders('aram') };
  S.mmrCfg = mmrConfig(GS.publicState()?.mmr);
  S.mmr = computeMMR(S.players, all, S.R, S.mmrCfg); // 라인별 내전 레이팅 (보여주기용, 설정은 관리자 페이지)
}
const kda = (x) => (x.kg ? ((x.k + x.a) / Math.max(1, x.d)).toFixed(2) : '-');
const balance = (ids, rule) => coreBalance(ids.map((id) => S.P[id]), rule, S.st, laneRater(S.mmr, S.mmrCfg)); // 라인별 레이팅(자체 티어 포함)으로 맞춰요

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
  const team = (t, cls, nm) => `<div class="team ${cls}"><h3><span>${nm}</span><span class="num">${o.lanes ? '평균 레이팅' : '티어 점수'} ${Math.round(t.avg)}</span></h3><ul>${t.members.map((m, i) => `<li class="drag ${S.pick === cls + '|' + i ? 'pick' : ''}" draggable="true" data-act="tswap" data-id="${cls}|${i}">${posTag(m.p, m.pos)}<span class="nm">${esc(m.p.name)}</span><span class="rt">${o.lanes ? `<b class="num">${m.score}</b> · ` : ''}${esc(tierLabel(m.p))}</span></li>`).join('')}</ul></div>`;
  const gap = (label, v, warn) => `<span class="gapchip ${v >= warn ? 'warn' : ''}">${label} <b class="num">${Math.round(v)}</b></span>`;
  return `<section class="card" id="result">
    <div class="row between"><h2>${rule.emoji} 이렇게 나눠봤어요</h2>
      <div class="chips">${res.options.map((x, i) => `${chip(i === S.opt, 'opt', `${i}`, `${i + 1}안`)}`).join('')}</div></div>
    <p class="small muted" style="margin-top:6px">${o.custom ? '<b>직접 바꾼 조합이에요</b>' : o.lanes ? '라인별 레이팅으로 맞춘 조합이에요 (팀 전체 · 미드+정글 · 원딜+서폿 · 탑 순으로 차이를 줄여요)' : '티어와 포지션만으로 맞춘 조합이에요'}${o.lanes ? '' : ` · 평균 티어 점수 차 ${Math.round(o.diff)}`}</p>
    ${o.gaps ? `<p class="row" style="gap:6px;margin-top:8px">${gap('팀 평균 차', o.gaps.total, 40)}${gap('미드+정글 차', o.gaps.midjgl, 80)}${gap('원딜+서폿 차', o.gaps.bot, 80)}${gap('탑 차', o.gaps.top, 200)}</p>` : ''}
    <p class="small muted" style="margin-top:4px">✋ 사람을 끌어서 다른 사람 위에 놓으면 둘의 자리(팀 · 라인)가 바뀌어요. 휴대폰에서는 두 사람을 차례로 누르면 돼요.</p>
    <div class="vs" style="margin-top:12px">${team(o.blue, 'blue', '블루')}${team(o.red, 'red', '레드')}</div>
    ${o.blue.members.some((m) => m.pos) ? '<p class="small muted" style="margin-top:8px"><span class="pos off">주황</span> 은 주/부 포지션이 아닌 자리예요.</p>' : ''}
    <div class="row" style="margin-top:14px">
      <button class="${btn('sm')}" data-act="copy">📋 디스코드용 복사</button>
      <span style="flex:1"></span>
      <span class="small muted">경기가 끝나면 전적 탭에서 리플레이를 올려 주세요. 리플레이로만 기록돼요.</span>
    </div>
  </section>`;
}

// 팀 짜기 결과에서 두 사람의 자리(팀 · 라인)를 맞바꿔요. 자리(라인)는 그대로 두고 사람만 바꿔요.
function swapSlots(a, b) {
  const o = S.result?.options?.[S.opt]; if (!o || a === b) return;
  const at = (k) => { const [side, i] = k.split('|'); return o[side]?.members[+i]; }, x = at(a), y = at(b);
  if (!x || !y) return;
  [x.p, y.p] = [y.p, x.p]; [x.score, y.score] = [y.score, x.score];
  if (o.lanes) { // 라인이 바뀌면 그 라인 레이팅으로 다시 봐요
    const lr = laneRater(S.mmr, S.mmrCfg), r = (t) => Object.fromEntries(t.members.map((m) => [m.pos, (m.score = lr(m.p, m.pos))]));
    o.gaps = teamGaps(r(o.blue), r(o.red));
  }
  for (const side of ['blue', 'red']) o[side].avg = o[side].members.reduce((n, m) => n + (m.score ?? 0), 0) / o[side].members.length;
  o.diff = Math.abs(o.blue.avg - o.red.avg); o.custom = true;
}

function resultText() {
  const o = S.result.options[S.opt], rule = S.R[S.rule];
  const line = (t) => t.members.map((m) => `${m.pos ? POS_KO[m.pos] + ' ' : ''}${m.p.name}`).join(' / ');
  return `${rule.emoji} ${rule.name}\n🟦 블루 (평균 ${Math.round(o.blue.avg)}): ${line(o.blue)}\n🟥 레드 (평균 ${Math.round(o.red.avg)}): ${line(o.red)}`;
}

/* ---------- 리플레이 올리기 ---------- */
const findByRiot = (e) => coreFindByRiot(S.players, e)?.p; // 본캐 · 부캐 닉네임 모두로 찾아요
const champName = (id) => S.champId?.[String(id).toLowerCase()] ?? id;

// 리플레이 요약 → 전적 카드와 같은 모양 (미리보기용)
function upMatch() {
  const u = S.up, side = (s) => u.sum.players.filter((p) => p.side === s).sort((a, b) => POS.indexOf(a.pos) - POS.indexOf(b.pos))
    .map((p) => ({ ...p, player: findByRiot(p)?.id ?? p.riotId.split('#')[0], unknown: !findByRiot(p), champion: champName(p.champId) }));
  return { id: 'preview', date: u.date, ruleset: u.rule, winner: u.sum.players.find((p) => p.win)?.side, duration: u.sum.duration, teams: { blue: side('blue'), red: side('red') } };
}

function uploadCard() {
  const u = S.up;
  const pick = `<label class="${btn('sm')}" style="cursor:pointer"><input type="file" id="rofl" accept=".rofl" multiple hidden>${u ? '다른 파일' : '파일 고르기'}</label>`;
  const need = ticketOk() ? '' : `<p class="small" style="margin-top:8px">${badge(S.ticket ? '링크 만료' : '올리기 링크 필요', 'carrot')} 디스코드에서 <code>/리플레이</code> 를 치고, 봇이 주는 버튼으로 이 페이지를 열어주세요.</p>`;
  if (!u) return `<section class="card"><div class="row between"><div><h2>🎬 리플레이 올리기</h2><p class="small muted">.rofl 파일에서 결과표만 읽어서 보관해요 (나중에 새 통계를 만들 때 써요). 파일 자체는 어디에도 올라가지 않아요. 여러 개를 한 번에 골라도 돼요.</p></div>${pick}</div>${need}</section>`;
  const m = upMatch(), unknown = [...m.teams.blue, ...m.teams.red].filter((e) => e.unknown);
  return `<section class="card"><div class="row between"><h2>🎬 이 경기를 등록할까요?${S.queue.length ? ` <span class="small muted">뒤에 ${S.queue.length}판 더 있어요</span>` : ''}</h2>${pick}</div>
    <p class="small muted" style="margin:4px 0 10px">${esc(u.name)}</p>
    ${matchCard(m, true)}
    ${unknown.length ? `<p class="small muted" style="margin-top:8px">${badge('미등록', 'carrot')} ${unknown.length}명은 롤 닉네임으로 임시 기록돼요. 나중에 <code>/등록</code> 에 같은 롤닉네임을 넣으면 기록이 이어져요.</p>` : ''}
    <details class="small muted" style="margin-top:8px"><summary>이 파일에 들어 있는 항목 ${u.sum.keys?.length ?? 0}개 보기</summary><p style="margin-top:6px;word-break:break-all">${esc((u.sum.keys ?? []).join(', '))}</p></details>
    ${u.again ? `<p class="small" style="margin-top:12px">${badge('다시 올리기', 'blue')} 이미 등록된 경기예요. 날짜 · 룰 · 선수는 그대로 두고 새 항목을 채우고 결과표 원본을 보관해요.</p>${need}` : `    <div class="chips" style="margin-top:12px">${S.rulesets.filter((r) => r.method !== 'captain').map((r) => chip(r.id === u.rule, 'uprule', r.id, `${r.emoji} ${esc(r.name)}`)).join('')}</div>
    ${need}
    <h3 style="font-size:15px;margin-top:16px">📅 언제 한 경기인가요?</h3>
    <p class="small muted" style="margin-top:2px">리플레이 파일에는 경기 날짜가 없어요. 날짜를 골라야 등록할 수 있어요.</p>
    <div class="row" style="margin-top:8px;flex-wrap:wrap">
      <div class="chips">${[[0, '오늘'], [1, '어제']].map(([n, l]) => chip(u.asked && dayOf(u.date) === dayAgo(n), 'upday', n, `${l} (${fmtDate(dayAgo(n) + 'T12:00')})`)).join('')}</div>
      <label class="small muted">다른 날 <input class="field" id="update" type="date" style="width:auto" max="${dayAgo(0)}" value="${u.asked ? dayOf(u.date) : ''}"></label>
    </div>
`}
    <div class="row" style="margin-top:12px">
      <span class="small">${u.again ? '' : u.asked ? `<b>${fmtDate(u.date)}</b> 경기로 등록해요` : badge('날짜를 골라주세요', 'carrot')}</span>
      <span style="flex:1"></span>
      <button class="${btn('sm')}" data-act="upcancel">${S.queue.length ? '건너뛰기' : '취소'}</button>
      ${S.queue.length ? `<button class="${btn('sm')}" data-act="upall" ${u.busy || !u.asked || !ticketOk() ? 'disabled' : ''}>${u.again ? `${S.queue.length + 1}판 모두 등록` : `${S.queue.length + 1}판 모두 이 날짜로 등록`}</button>` : ''}
      <button class="${btn('primary sm')}" data-act="upsend" ${u.busy || !u.asked || !ticketOk() ? 'disabled' : ''}>${u.busy ? '등록 중…' : '등록하기'}</button>
    </div></section>`;
}

const localInput = (iso) => { const d = new Date(iso); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
// 날짜만 다뤄요 (시각은 낮 12시로 고정). dayAgo(0) = 오늘, dayAgo(1) = 어제
const dayOf = (iso) => localInput(iso).slice(0, 10);
const dayAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return dayOf(d.toISOString()); };
const noon = (day) => new Date(day + 'T12:00').toISOString();
async function pickReplay(files) {
  const ups = [], errors = []; let kept;
  for (const file of files) {
    try {
      const sum = await readRofl(file, file.name);
      if (sum.players.length % 2 || sum.players.length > 10) throw new Error('5:5 경기가 아니에요');
      if (!sum.gameId) throw new Error('파일 이름에서 경기 번호를 찾지 못했어요 (KR-숫자.rofl 이름 그대로 올려주세요)');
      // 이미 올린 경기라도 새 항목(아이템 · 레벨 · 핑 등)이 비어 있으면 다시 올려서 채울 수 있어요
      const old = S.matches.find((m) => m.id === 'r' + sum.gameId || m.replayId === sum.gameId);
      // 결과표 원본이 아직 보관되지 않은 경기는 다시 올려서 보관할 수 있어요 (kept = 보관된 경기 번호, 못 받았으면 null)
      if (old && kept === undefined) kept = await fetch(BOT + '/replay/keys?list=1').then((r) => (r.ok ? r.json() : null)).then((j) => j?.gids ?? null).catch(() => null);
      if (old && (kept ? kept.includes(sum.gameId) : old.teams.blue[0]?.lv != null || sum.players[0].lv == null)) throw new Error('이미 등록된 경기예요');
      if (old) { ups.push({ sum, name: file.name, again: true, asked: true, date: old.date, rule: old.ruleset }); continue; }
      ups.push({ sum, name: file.name, date: new Date(file.lastModified || Date.now()).toISOString(), rule: sum.players.every((p) => p.pos) ? 'standard' : (S.R.aram ? 'aram' : 'standard') });
    } catch (e) { errors.push(files.length > 1 ? `${file.name}: ${e.message}` : e.message); }
  }
  ups.sort((a, b) => a.sum.gameId.localeCompare(b.sum.gameId)); // 경기 번호 순 = 진행한 순서
  S.up = ups.shift() ?? null; S.queue = ups;
  if (errors.length) toast(errors.length > 1 ? `${errors.length}개 파일은 건너뛰었어요 (${errors[0]})` : errors[0]);
  render();
}

async function sendReplay(all = false) {
  const u = S.up;
  if (!u) return;
  if (!ticketOk()) return toast('디스코드에서 /리플레이 로 올리기 링크를 받아주세요');
  if (!u.asked) return toast('언제 한 경기인지 날짜를 골라주세요');
  u.busy = true; render();
  try {
    const players = u.sum.players.map(({ champId, ...p }) => ({ ...p, champion: champName(champId) }));
    const r = await fetch(BOT + '/replay', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ticket: S.ticket, match: { gameId: u.sum.gameId, again: !!u.again, date: u.date, duration: u.sum.duration, ruleset: u.rule, players }, raw: u.sum.raw }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error ?? `등록 실패 (${r.status})`);
    // 사이트 데이터는 1~2분 뒤에 갱신되니, 지금 화면에는 바로 넣어서 보여줘요.
    for (const p of j.players) { const i = S.players.findIndex((x) => x.id === p.id); if (i < 0) S.players.push(p); else S.players[i] = p; }
    S.P = Object.fromEntries(S.players.map((p) => [p.id, p]));
    S.matches = [...S.matches.filter((x) => x.id !== j.match.id), j.match];
    S.up = S.queue.shift() ?? null; compute();
    if (S.up && !S.up.again) { S.up.date = u.date; S.up.asked = all; } // 다음 판은 같은 날짜를 미리 넣어두되, 하나씩 올릴 때는 다시 물어봐요
    toast(S.up ? `등록했어요 · ${S.queue.length + 1}판 남았어요` : j.refreshed ? '새 항목을 채웠어요' : j.merged ? '승패 버튼으로 기록한 경기에 상세 기록을 채웠어요' : '경기를 등록했어요');
  } catch (e) { u.busy = false; all = false; toast(e.message === 'Failed to fetch' ? '봇 서버에 연결하지 못했어요' : e.message); }
  render();
  if (all && S.up) return sendReplay(true);
}

/* ---------- 화면: 전적 ---------- */
const MVP_ICON = { dmg: '🗡️', tank: '🛡️', care: '💚' };
// 전적 카드: 팀별 표 (선수 · KDA · 피해량 · 받은 피해 · CS · 골드). 접으면 한 줄 요약만 보여요.
const MULTI_KO = { 3: '트리플킬', 4: '쿼드라킬', 5: '펜타킬' };
const kdaTone = (e) => { const v = (e.k + e.a) / Math.max(1, e.d); return e.d === 0 || v >= 5 ? 'best' : v >= 3 ? 'good' : ''; };
// 연속 킬 칭호 (게임 안 아나운서 문구에서 따왔어요): 3 학살자 · 4 광란 · 5 저지불가 · 6 지배자 · 7 화신 · 8 이상 전설
const SPREE = [[8, '전설'], [7, '화신'], [6, '지배자'], [5, '저지불가'], [4, '광란'], [3, '학살자']];
const spreeName = (n) => SPREE.find(([min]) => (n ?? 0) >= min)?.[1];
// 빌드: 아이템 7칸(마지막은 장신구), 소환사 주문 2개 + 핵심 룬 + 보조 룬 계열
const pic = (cls, src) => (src ? `<img class="${cls}" src="${src}" alt="" loading="lazy">` : `<span class="${cls} none"></span>`);
const CD = 'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global';
const augIcons = (e) => (e.augs?.some(Boolean) ? `<span class="augs">${e.augs.filter(Boolean).map((id) => { const a = S.aug?.[id];
  return a ? `<img class="ag ${a.r}" src="${a.i}" alt="${esc(a.n)}" title="${esc(a.n)}" loading="lazy">` : `<span class="ag none" title="증강 ${id}"></span>`; }).join('')}</span>` : '');
const buildIcons = (e) => (e.items ? `<span class="items">${e.items.map((id, i) => pic(i === 6 ? 'it tr' : 'it', id && S.ver ? `${S.dd}/cdn/${S.ver}/img/item/${id}.png` : '')).join('')}</span>` : '') + augIcons(e);
const miniIcons = (e) => (e.spells || e.runes ? `<span class="mini4">${pic('mi', S.spell?.[e.spells?.[0]])}${pic('mi rn', S.rune?.[e.runes?.[0]])}${pic('mi', S.spell?.[e.spells?.[1]])}${pic('mi rn', S.rune?.[e.runes?.[2]])}</span>` : '');
// 한 경기에서 선수 이름 옆에 붙는 표시: 딜량·탱킹·케어 1등, 멀티킬, 연속 킬, 맞라인 레벨 차이(4 이상), 스틸
function entryTags(m, side, e, best = mvp(m)) {
  const t = Object.entries(best).filter(([, v]) => v === e.player).map(([k]) => `<span class="tag mvp-${k}" title="이 경기 ${MVP_KO[k]} 1등">${MVP_ICON[k]} ${MVP_KO[k]}</span>`);
  if (MULTI_KO[Math.min(5, e.multi ?? 0)]) t.push(`<span class="tag multi">${MULTI_KO[Math.min(5, e.multi)]}</span>`);
  if (S.R[m.ruleset]?.pool !== 'sr') return t.join(''); // 연속 킬 · 렙차 · 스틸 표시는 일단 협곡 내전에만
  if (spreeName(e.spree)) t.push(`<span class="tag spree" title="죽지 않고 ${e.spree}연속 킬">${spreeName(e.spree)}</span>`);
  const gap = laneGap(m, side, e);
  if (gap >= 4) t.push(`<span class="tag lv" title="맞라인보다 ${gap}레벨 높아요">${gap}렙차</span>`);
  if (e.steal) t.push(`<span class="tag">스틸 ${e.steal}</span>`);
  return t.join('');
}
// 라인별 레이팅: 경기마다 오르내린 점수와 등급 배지
const mmrTag = (mid, pid) => { const x = S.mmr?.delta[mid + '|' + pid]; return x ? `<span class="tag mmr ${x.d >= 0 ? 'up' : 'down'}" title="${POS_KO[x.pos]} 레이팅 ${x.r}">${x.d >= 0 ? '▲' : '▼'}${Math.abs(x.d)}</span>` : ''; };
const gradeBadge = (g) => `<span class="grade g-${g ? g.grade.replace('+', 'p') : 'none'}">${g ? g.grade : '배치'}</span>`;
function viewMMR() {
  const MMR = S.mmrCfg, since = new Date(MMR.since + 9 * 3600e3);
  const lanes = POS.map((pos) => {
    const rows = Object.entries(S.mmr.lane[pos]).filter(([id]) => S.P[id]).sort((a, b) => !!S.mmr.grade[pos][b[0]] - !!S.mmr.grade[pos][a[0]] || b[1].r - a[1].r);
    return `<section class="card"><h2>${POS_KO[pos]}</h2>
      ${rows.length ? rows.map(([id, x]) => { const g = S.mmr.grade[pos][id];
        return `<button class="mrow" data-act="player" data-id="${id}"><span class="no num">${g ? g.rank : '-'}</span>${gradeBadge(g)}<span class="mn"><b>${esc(S.P[id].name)}</b><small>${S.mmrCfg.seeds[id + '|' + pos] != null ? '<b class="own-tier">자체 티어</b>' : S.mmrCfg.tiers[id] ? '<b class="own-tier">자체</b> ' + esc(tierLabel(ownTier(S.P[id], S.mmrCfg))) : esc(tierLabel(S.P[id]))}${S.P[id].main === pos ? ' · 주 포지션' : S.P[id].sub === pos ? ' · 부 포지션' : ''}</small></span>
          <span class="mr num"><b>${x.r}</b>${x.g ? `<small class="${x.r >= x.seed ? 'up' : 'down'}">${x.r >= x.seed ? '+' : ''}${x.r - x.seed} · ${x.w}승 ${x.g - x.w}패</small>` : '<small>시작 점수</small>'}</span></button>`; }).join('') : '<p class="empty">아직 기록이 없어요</p>'}</section>`; }).join('');
  return `<section class="card"><h2>라인별 내전 레이팅</h2>
    <p class="sub">${since.getUTCMonth() + 1}월 ${since.getUTCDate()}일부터 한 협곡 내전만 반영해요. 그 판에 선 라인의 점수만 움직여요. 시작 점수는 현재 티어(부 포지션 ${MMR.sub}, 그 밖의 라인 ${MMR.off}), 이기면 오르고 지면 내려가요. 강한 팀이나 나보다 점수가 높은 맞라인을 이기면 더 많이 오르고, 리플레이가 있으면 맞라인보다 잘한 만큼 최대 ${MMR.perf * 100}% 더 얹어요.</p>
    <p class="row small" style="gap:6px">${['S+', 'S', 'A', 'B', 'C', 'D'].map((g) => gradeBadge({ grade: g })).join('')}<span class="muted">라인별 순위로 나눠요 (상위 ${MMR.grades.join(' · ')}%). ${MMR.minGames}판 미만은 배치 중이에요. 팀 짜기에는 쓰지 않아요.</span></p></section>
  <div class="mmr-grid">${lanes}</div>`;
}
function matchCard(m, preview = false, defOpen = true, embed = false) {
  const r = S.R[m.ruleset], best = mvp(m);
  const all = [...m.teams.blue, ...m.teams.red];
  const rich = all.some((e) => e.dmg != null), hasKda = all.some((e) => e.k != null);
  const open = preview || embed || defOpen !== S.fold.has(m.id);
  const hasBuild = all.some((e) => e.items);
  const max = (key) => Math.max(1, ...all.map((e) => e[key] ?? 0));
  const maxDmg = max('dmg'), maxTaken = max('taken'), mins = Math.max(1, (m.duration || 0) / 60);
  const sum = (side, key) => m.teams[side].reduce((a, e) => a + (e[key] ?? 0), 0);
  const name = (e) => S.P[e.player]?.name ?? e.player;
  const guest = (e) => e.unknown || S.P[e.player]?.guest;
  const bar = (v, mx, cls) => `<span class="mbar ${cls}"><i style="width:${Math.round(((v ?? 0) / mx) * 100)}%"></i></span>`;
  const row = (e, side) => {
    const kills = sum(side, 'k');
    return `<div class="pr">
      <span class="pl">${champFace(e.champion, e.lv)}${miniIcons(e)}${e.pos ? `<span class="pos">${POS_KO[e.pos]}</span>` : ''}
        <span class="pn">${S.P[e.player] ? `<button class="pname ${guest(e) ? 'g' : ''}" data-act="player" data-id="${e.player}">${esc(name(e))}</button>` : `<b class="pname g">${esc(name(e))}</b>`}<span class="ps">${esc(e.champion ?? '')}${guest(e) ? '<i>미등록</i>' : ''}${entryTags(m, side, e, best)}${preview ? '' : mmrTag(m.id, e.player) + GS.bpTag(m.id, e.player)}</span></span></span>
      ${hasKda ? `<span class="c kda">${e.k != null ? `<b class="num">${e.k} / <em>${e.d}</em> / ${e.a}</b><small class="num ${kdaTone(e)}">${e.d === 0 ? 'Perfect' : ((e.k + e.a) / e.d).toFixed(2)}${kills ? `<span class="kp"> · 킬관여 ${Math.round(((e.k + e.a) / kills) * 100)}%</span>` : ''}</small>` : ''}</span>` : ''}
      ${rich ? `<span class="c dmg"><b class="num">${(e.dmg ?? 0).toLocaleString()}</b>${bar(e.dmg, maxDmg, side)}</span>
      <span class="c taken"><b class="num">${(e.taken ?? 0).toLocaleString()}</b>${bar(e.taken, maxTaken, 'gray')}</span>
      <span class="c cs"><b class="num">${e.cs ?? 0}</b><small class="num">분당 ${((e.cs ?? 0) / mins).toFixed(1)}</small></span>
      <span class="c gold"><b class="num">${((e.gold ?? 0) / 1000).toFixed(1)}k</b></span>` : ''}
      ${hasBuild ? `<span class="c build">${buildIcons(e)}</span>` : ''}
    </div>`;
  };
  const team = (side, nm) => {
    const win = m.winner === side;
    return `<div class="tm ${side} ${rich ? 'rich' : hasKda ? 'mid' : 'plain'} ${hasBuild ? 'build' : ''}">
      <div class="pr th"><span class="pl"><span class="res ${win ? 'win' : ''}">${win ? '승리' : '패배'}</span><b>${nm}팀</b>${hasKda ? `<span class="tot num">${sum(side, 'k')} / ${sum(side, 'd')} / ${sum(side, 'a')}${rich ? ` · ${(sum(side, 'gold') / 1000).toFixed(1)}k 골드` : ''}</span>` : ''}</span>
        ${hasKda ? '<span class="c kda">KDA</span>' : ''}${rich ? '<span class="c dmg">피해량</span><span class="c taken">받은 피해</span><span class="c cs">CS</span><span class="c gold">골드</span>' : ''}${hasBuild ? '<span class="c build">아이템</span>' : ''}</div>
      ${m.teams[side].map((e) => row(e, side)).join('')}</div>`;
  };
  // 접었을 때: 팀마다 챔피언 얼굴과 이름만 한 줄로
  const brief = (side, nm) => `<div class="brief ${side}"><span class="res ${m.winner === side ? 'win' : ''}">${m.winner === side ? '승' : '패'}</span><b>${nm}</b><span class="names">${m.teams[side].map((e) => `<span>${champIcon(e.champion)}${esc(name(e))}</span>`).join('')}</span></div>`;
  const score = hasKda ? `<span class="score num"><b class="blue">${sum('blue', 'k')}</b><i>:</i><b class="red">${sum('red', 'k')}</b></span>` : '';
  const head = `<div class="mh">
      <span class="mh-l">${badge(`${r ? `${r.emoji} ${esc(r.name)}` : esc(m.ruleset)}`, 'carrot')}<span class="when">${preview && !S.up?.asked ? '날짜 미정' : fmtDate(m.date)}${m.duration ? ` · ${Math.round(m.duration / 60)}분` : ''}</span>
        ${r && !r.pool ? badge('통계 제외') : ''}${m.source === 'local' ? badge('내 브라우저에만 저장', 'green') : ''}</span>
      <span class="mh-c"><span class="win-${m.winner}">${m.winner === 'blue' ? '블루' : '레드'} 승리</span>${score}</span>
      <span class="mh-r">${!preview && rich ? `<button class="${btn('sm')}" data-act="match" data-id="${m.id}">그래프</button>` : ''}${preview ? '' : `<button class="fold" data-act="fold" data-id="${m.id}" aria-label="${open ? '접기' : '펼치기'}">${open ? '▴' : '▾'}</button>`}</span></div>`;
  const body = head + (open ? `<div class="tms">${team('blue', '블루')}${team('red', '레드')}</div>` : `<div class="briefs">${brief('blue', '블루')}${brief('red', '레드')}</div>`);
  if (embed) return `<div class="match embed"><div class="tms">${team('blue', '블루')}${team('red', '레드')}</div></div>`;
  return preview ? `<div class="match pv">${body}</div>` : `<section class="card match">${body}</section>`;
}
const champFace = (name, lv) => `<span class="cf">${S.champ?.[name] ? `<img class="cface" src="${S.champ[name]}" alt="" loading="lazy">` : `<span class="cface ph">${esc((name ?? '?').slice(0, 1))}</span>`}${lv != null ? `<i class="num">${lv}</i>` : ''}</span>`;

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

const fmtDate = (iso) => { const d = new Date(iso); return `${d.getMonth() + 1}월 ${d.getDate()}일`; };

function viewMatches() {
  const list = allMatches().reverse().filter((m) => S.filter === 'all' || m.ruleset === S.filter);
  return `${searchBox()}
  ${uploadCard()}
  <div class="chips">${chip(S.filter === 'all', 'filter', `all`, `전체`)}${S.rulesets.map((r) => `${chip(S.filter === r.id, 'filter', `${r.id}`, `${r.emoji} ${esc(r.name)}`)}`).join('')}</div>
  ${S.local.length ? `<section class="card"><div class="row between"><span class="small">팀 짜기에서 직접 기록한 경기 <b>${S.local.length}</b>개는 이 브라우저에만 있어요.</span><span class="row"><button class="${btn('sm')}" data-act="export">JSON 내보내기</button><button class="${btn('sm')}" data-act="wipe">지우기</button></span></div></section>` : ''}
  ${list.length ? list.map((m, i) => `${i === 0 || dayOf(list[i - 1].date) !== dayOf(m.date) ? `<h3 class="day">${fmtDate(m.date)} <span>${list.filter((x) => dayOf(x.date) === dayOf(m.date)).length}판</span></h3>` : ''}${matchCard(m, false, i < 3)}`).join('') : '<p class="empty">아직 기록된 경기가 없어요</p>'}`;
}

/* ---------- 화면: 통계 ---------- */
const streakOf = (x) => { let n = 0; for (const w of [...x.form].reverse()) { if (!w) break; n++; } return n; };
const topChamp = (x) => Object.entries(x.champ).sort((a, b) => b[1].g - a[1].g || b[1].w - a[1].w)[0]?.[0];
const faceChamp = (p) => topChamp(S.st[p.id]) ?? p.champs?.[0];
// 선수 얼굴: 가장 많이 한 챔피언 (없으면 이름 첫 글자)
const avatar = (p, size = 44) => {
  const src = S.champ?.[faceChamp(p)];
  return src ? `<img class="avatar" style="width:${size}px;height:${size}px" src="${src}" alt="" loading="lazy">` : `<span class="avatar ph" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.42)}px">${esc(p.name.slice(0, 1))}</span>`;
};

// 기록 1등들 (칭호와 명예의 전당이 같이 써요)
function leaders(pool) {
  const act = S.players.filter((p) => S.sp[pool][p.id].g);
  const top = (f) => { const p = [...act].sort((a, b) => f(b) - f(a))[0]; return p && f(p) > 0 ? p.id : null; };
  const x = (p) => S.sp[pool][p.id];
  // DPG (골드당 딜량, 서폿으로 한 판 제외): 2판 이상 한 사람 중 가장 높은 사람 = 소년가장, 가장 낮은 사람 = 하마
  const dpgs = act.filter((p) => x(p).nsG >= 2 && x(p).nsGold > 0).map((p) => [p.id, x(p).nsDmg / x(p).nsGold]).sort((a, b) => b[1] - a[1]);
  return {
    dpg: dpgs[0]?.[0] ?? null, hippo: dpgs.length > 1 ? dpgs[dpgs.length - 1][0] : null,
    dmg: top((p) => (x(p).nsDur ? x(p).nsDmg / x(p).nsDur : 0)), tank: top((p) => x(p).mvp.tank), care: top((p) => x(p).mvp.care),
    kda: top((p) => (x(p).kg >= 2 ? (x(p).k + x(p).a) / Math.max(1, x(p).d) : 0)), games: top((p) => (x(p).g >= 5 ? x(p).g : 0)),
    tower: top((p) => (x(p).ng ? x(p).tdmg / x(p).ng : 0)), steal: top((p) => x(p).steal), ward: top((p) => (x(p).ng ? x(p).wards / x(p).ng : 0)), wkill: top((p) => (x(p).ng ? x(p).wkill / x(p).ng : 0)),
    lane: top((p) => (x(p).lg >= 2 ? x(p).lane / x(p).lg : 0)), camp: top((p) => (x(p).cg >= 2 ? x(p).camp / x(p).cg : 0)),
    plate: top((p) => (x(p).xg >= 2 ? x(p).plate / x(p).xg : 0)), dead: top((p) => (x(p).xg >= 2 ? x(p).dead / x(p).xg : 0)),
  };
}
// 칭호: 기록에 따라 자동으로 붙는 별명
function titles(p, pool = S.pool) {
  const x = S.sp[pool][p.id], L = S.lead[pool], t = [];
  if (GS.topInvestor() === p.id) t.push(['📈 붐스닥 큰손', 'red']); // 건스피 투자 손익 1등
  if (streakOf(x) >= 3) t.push([`🔥 ${streakOf(x)}연승 중`, 'red']);
  if (x.penta) t.push(['🖐️ 펜타킬러', 'carrot']);
  if (pool === 'sr') { // 아래 칭호는 일단 협곡 내전에만 붙여요
    if (!x.penta && x.quadra) t.push(['✌️ 쿼드라킬러', 'carrot']);
    if (spreeName(x.spree)) t.push([`🩸 ${spreeName(x.spree)}`, 'red']);
    if (x.lvgap >= 4) t.push([`🆙 ${x.lvgap}렙차`, 'blue']);
    if (L.tower === p.id) t.push(['🏚️ 철거왕', 'carrot']);
    if (L.steal === p.id) t.push(['🥷 스틸왕', 'red']);
    if (L.ward === p.id) t.push(['👁️ 와드왕', 'green']);
    if (L.wkill === p.id) t.push(['🧹 와드 지우개', 'blue']);
    if (L.dpg === p.id) t.push(['👦 소년가장', 'blue']);
    if (L.hippo === p.id) t.push(['🦛 하마', 'gray']);
    if (L.lane === p.id) t.push(['🥊 라딸왕', 'red']);
    if (L.camp === p.id) t.push(['🏕️ 풀캠왕', 'green']);
    if (L.plate === p.id) t.push(['⛏️ 채굴왕', 'carrot']);
    if (L.dead === p.id) t.push(['👻 흑백 화면 단골', 'gray']);
  }
  if (L.dmg === p.id) t.push(['🗡️ 딜량왕', 'carrot']);
  if (L.tank === p.id) t.push(['🛡️ 든든한 방패', 'blue']);
  if (L.care === p.id) t.push(['💚 수호천사', 'green']);
  if (L.kda === p.id) t.push(['⚔️ KDA 장인', 'carrot']);
  const ace = Object.entries(x.champ).filter(([, v]) => v.g >= 3 && v.w / v.g >= 0.6).sort((a, b) => b[1].g - a[1].g)[0];
  if (ace) t.push([`🎯 ${ace[0]} 장인`, 'blue']);
  if (L.games === p.id) t.push(['🏃 개근상', 'green']);
  if (x.g && x.g <= 2) t.push(['🌱 새싹', 'green']);
  return t;
}
const titleBadges = (p, max = 9) => titles(p).slice(0, max).map(([label, tone]) => badge(esc(label), tone)).join('');

// 명예의 전당: 눈에 띄는 기록을 카드로
function hallOfFame(pool) {
  const ms = allMatches().filter((m) => (S.R[m.ruleset]?.pool ?? null) === pool);
  const act = S.players.filter((p) => S.st[p.id].pg[pool].g);
  if (!act.length) return '';
  const x = (p) => S.sp[pool][p.id];
  const top = (f) => { const p = [...act].sort((a, b) => f(b) - f(a))[0]; return p && f(p) > 0 ? p : null; };
  const cards = [];
  const add = (emoji, title, p, value, champ) => p && cards.push({ emoji, title, p, value, champ });
  let p;
  if ((p = top((q) => (x(q).nsDur ? x(q).nsDmg / x(q).nsDur : 0)))) add('🗡️', '딜량왕', p, `DPM ${Math.round(x(p).nsDmg / (x(p).nsDur / 60)).toLocaleString()}`);
  if ((p = top((q) => (x(q).kg >= 2 ? (x(q).k + x(q).a) / Math.max(1, x(q).d) : 0)))) add('⚔️', 'KDA 장인', p, `KDA ${kda(x(p))}`);
  if ((p = top((q) => x(q).mvp.tank))) add('🛡️', '든든한 방패', p, `탱킹 1등 ${x(p).mvp.tank}회`);
  if ((p = top((q) => x(q).mvp.care))) add('💚', '수호천사', p, `케어 1등 ${x(p).mvp.care}회`);
  if ((p = top((q) => (streakOf(x(q)) >= 2 ? streakOf(x(q)) : 0)))) add('🔥', '연승 행진', p, `${streakOf(x(p))}연승 중`);
  if ((p = top((q) => x(q).penta))) add('🖐️', '펜타킬러', p, `펜타킬 ${x(p).penta}회`);
  // 한 경기 최고 기록
  const best = (key) => ms.flatMap((m) => [...m.teams.blue, ...m.teams.red]).filter((e) => e[key] != null && S.P[e.player]).sort((a, b) => b[key] - a[key])[0];
  let e;
  if ((e = best('dmg'))) add('💥', '한 경기 최다 딜', S.P[e.player], e.dmg.toLocaleString(), e.champion);
  if ((e = best('k')) && e.k >= 5) add('🩸', '한 경기 최다 킬', S.P[e.player], `${e.k}킬 (${e.k}/${e.d}/${e.a})`, e.champion);
  if ((p = top((q) => (x(q).g >= 5 ? x(q).g : 0)))) add('🏃', '개근상', p, `${x(p).g}판 출석`);
  const duos = [];
  for (const a of act) for (const [q, v] of Object.entries(x(a).duo)) if (a.id < q && v.g >= 3 && S.P[q]) duos.push({ a, b: S.P[q], ...v });
  duos.sort((m, n) => n.w / n.g - m.w / m.g || n.g - m.g);
  const duo = duos[0] && duos[0].w / duos[0].g >= 0.6 ? duos[0] : null;
  const card = (c) => `<button class="fame" data-act="player" data-id="${c.p.id}">
      <span class="fame-t">${c.emoji} ${c.title}</span>
      ${c.champ && S.champ?.[c.champ] ? `<img class="avatar" style="width:56px;height:56px" src="${S.champ[c.champ]}" alt="">` : avatar(c.p, 56)}
      <b>${esc(c.p.name)}</b><span class="fame-v num">${esc(c.value)}</span></button>`;
  const duoCard = duo ? `<div class="fame"><span class="fame-t">💞 찰떡 듀오</span><span class="duo">${avatar(duo.a, 44)}${avatar(duo.b, 44)}</span><b>${esc(duo.a.name)} + ${esc(duo.b.name)}</b><span class="fame-v num">같은 팀 ${duo.g}판 ${pct(duo.w, duo.g)}%</span></div>` : '';
  return `<section class="card"><h2>🏆 명예의 전당</h2><p class="sub">${POOL_KO[pool]} 내전 ${ms.length}판에서 나온 기록이에요</p><div class="fames">${cards.map(card).join('')}${duoCard}</div></section>`;
}

function viewRank() {
  const pool = S.pool;
  const head = `${sampleBanner()}
  <div class="row between"><div class="chips">${chip(S.rankTab === 'player', 'ranktab', 'player', '선수')}${chip(S.rankTab === 'mmr', 'ranktab', 'mmr', '레이팅')}${chip(S.rankTab === 'stat', 'ranktab', 'stat', '스탯 랭킹')}${chip(S.rankTab === 'champ', 'ranktab', 'champ', '챔피언')}</div>
    <div class="chips">${Object.entries(POOL_KO).map(([k, v]) => `${chip(pool === k, 'pool', `${k}`, `${v}`)}`).join('')}</div></div>`;
  if (S.rankTab === 'mmr') return head + viewMMR();
  if (S.rankTab === 'champ') return head + viewChamps(pool);
  if (S.rankTab === 'stat') return head + viewStats(pool);
  const played = S.players.filter((p) => S.st[p.id].pg[pool].g), idle = S.players.filter((p) => !S.st[p.id].pg[pool].g && !p.guest);
  const rows = [...played].sort((a, b) => { const x = S.st[a.id].pg[pool], y = S.st[b.id].pg[pool]; return y.w - x.w || pct(y.w, y.g) - pct(x.w, x.g) || x.g - y.g; }).map((p, i) => {
    const x = S.sp[pool][p.id], g = x.pg[pool], champs = Object.entries(x.champ).sort((a, b) => b[1].g - a[1].g).slice(0, 3).map(([c]) => champIcon(c)).join('');
    return `<button class="rrow" data-act="player" data-id="${p.id}">
      <span class="no">${['🥇', '🥈', '🥉'][i] ?? i + 1}</span>
      ${avatar(p)}
      <span class="who"><span class="row" style="gap:6px"><b>${esc(p.name)}</b><span class="small muted">${esc(tierLabel(p))}${p.main ? ` · ${POS_KO[p.main]}` : ''}</span></span>
        <span class="row" style="gap:4px;margin-top:4px">${titleBadges(p, 3)}</span>
        <span class="wr"><span class="wrbar"><i style="width:${pct(g.w, g.g)}%"></i></span><span class="num small"><b>${pct(g.w, g.g)}%</b> · ${g.w}승 ${g.g - g.w}패</span></span></span>
      <span class="side"><span class="mini">${champs}</span><span class="form">${x.form.slice(-5).map((w) => `<i class="${w ? 'w' : ''}"></i>`).join('')}</span></span>
    </button>`;
  }).join('');
  return `${head}
  ${hallOfFame(pool)}
  <section class="card"><h2>선수 순위</h2><p class="sub">승수 순이에요. 눌러서 선수 카드를 볼 수 있어요.</p>
    ${rows ? `<div class="rank">${rows}</div>` : '<p class="empty">아직 기록된 경기가 없어요</p>'}
    ${idle.length ? `<p class="small muted" style="margin-top:12px">아직 ${POOL_KO[pool]} 기록이 없는 선수: ${idle.map((p) => `<button class="link" data-act="player" data-id="${p.id}">${esc(p.name)}</button>`).join(', ')}</p>` : ''}</section>`;
}

// 스탯 랭킹: 항목마다 상위 5명. [이모지, 이름, 값 구하기, 보여주는 법, 적을수록 좋은지, 협곡에서만 보일지]
const per = (a, b) => (b ? a / b : null), f1 = (v) => v.toFixed(1), int = (v) => Math.round(v).toLocaleString();
const PING_KO = { all_in: '총공격', assist_me: '지원 요청', bait: '미끼', basic: '기본 핑', command: '일반 핑', danger: '위험', enemy_missing: '적 사라짐', enemy_vision: '적 시야', get_back: '물러나', hold: '대기', need_vision: '시야 필요', on_my_way: '가는 중', push: '압박', retreat: '후퇴', vision_cleared: '시야 제거' };
const STATS = [
  ['전투'],
  ['⚔️', 'KDA', (x) => (x.kg ? (x.k + x.a) / Math.max(1, x.d) : null), (v) => v.toFixed(2)],
  ['🎯', '킬 관여율', (x) => (x.tk ? ((x.k + x.a) / x.tk) * 100 : null), (v) => Math.round(v) + '%'],
  ['🩸', '평균 킬', (x) => per(x.k, x.kg), f1],
  ['🤝', '평균 어시스트', (x) => per(x.a, x.kg), f1],
  ['🛟', '평균 데스 (적은 순)', (x) => per(x.d, x.kg), f1, true],
  ['🔥', 'DPM (분당 딜량 · 서폿으로 한 판 제외)', (x) => per(x.nsDmg, x.nsDur / 60), int],
  ['👦', '소년가장 (DPG 높은 순 · 골드당 딜량, 서폿으로 한 판 제외)', (x) => per(x.nsDmg, x.nsGold), (v) => v.toFixed(2), false, true],
  ['🦛', '하마 (DPG 낮은 순)', (x) => per(x.nsDmg, x.nsGold), (v) => v.toFixed(2), true, true],
  ['🛡️', '평균 받은 피해', (x) => per(x.taken, x.dg), int],
  ['💚', '평균 회복 · 보호막', (x) => per(x.heal, x.dg), int],
  ['성장'],
  ['🌾', '분당 CS', (x) => per(x.cs, x.dur / 60), f1],
  ['💰', '분당 골드', (x) => per(x.gold, x.dur / 60), int],
  ['🌅', '15분 전 킬 관여 (판당 평균)', (x) => per(x.early, x.xg), f1, false, true],
  ['🥊', '라딸왕 (라인전 점수 · 맞라인과 비교, 50 = 비김 · 서폿 · 정글 제외)', (x) => per(x.lane, x.lg), f1, false, true],
  ['🏕️', '풀캠왕 (정글 점수 · 상대 정글과 비교, 50 = 비김)', (x) => per(x.camp, x.cg), f1, false, true],
  ['⛏️', '채굴왕 (판당 포탑 방패 골드)', (x) => per(x.plate, x.xg), int, false, true],
  ['⚰️', '죽어 있던 시간 (판당 평균)', (x) => per(x.dead, x.xg), (v) => `${Math.floor(v / 60)}분 ${Math.round(v % 60)}초`, false, true],
  ['🆙', '맞라인 최대 레벨 차이', (x) => x.lvgap, (v) => v + '레벨', false, true],
  ['시야 · 오브젝트'],
  ['👁️', '평균 시야 점수', (x) => per(x.vision, x.dg), f1],
  ['🔦', '와드왕 (평균 와드 설치)', (x) => per(x.wards, x.ng), f1, false, true],
  ['🧹', '와드 지우개 (평균 와드 제거)', (x) => per(x.wkill, x.ng), f1, false, true],
  ['🔴', '평균 제어 와드', (x) => per(x.cwards, x.ng), f1, false, true],
  ['🏚️', '철거왕 (평균 포탑 피해)', (x) => per(x.tdmg, x.ng), int, false, true],
  ['🗼', '평균 포탑 파괴 관여', (x) => per(x.towers, x.ng), f1, false, true],
  ['🥷', '스틸왕 (오브젝트 스틸)', (x) => x.steal, (v) => v + '회', false, true],
  ['연속 킬'],
  ['2️⃣', '더블킬', (x) => x.dbl, (v) => v + '회', false, true],
  ['3️⃣', '트리플킬', (x) => x.tri, (v) => v + '회', false, true],
  ['4️⃣', '쿼드라킬', (x) => x.quadra, (v) => v + '회', false, true],
  ['🖐️', '펜타킬', (x) => x.penta, (v) => v + '회', false, true],
  ['💀', '죽지 않고 최다 연속 킬', (x) => x.spree, (v) => `${v}킬${spreeName(v) ? ` · ${spreeName(v)}` : ''}`, false, true],
];
function viewStats(pool) {
  const st = S.sp[pool], act = S.players.filter((p) => st[p.id].g >= S.minG);
  // 핑은 파일에 들어 있는 종류만큼 자동으로 늘어나요 (한 판당 평균)
  const kinds = [...new Set(act.flatMap((p) => Object.keys(st[p.id].pings)))].sort((a, b) => (PING_KO[a] ?? a).localeCompare(PING_KO[b] ?? b));
  const pingStats = kinds.length && pool === 'sr' ? [['핑 (한 판당 평균)'], ['📣', '전체 핑', (x) => per(x.pingAll, x.png), f1], ...kinds.map((k) => ['📍', PING_KO[k] ?? k, (x) => per(x.pings[k] ?? 0, x.png), f1])] : [];
  let group = '', any = false;
  const cards = [...STATS, ...pingStats].map(([emoji, title, get, fmt, asc, srOnly]) => {
    if (!get) { group = emoji; return ''; }
    if (srOnly && pool !== 'sr') return '';
    const list = act.map((p) => ({ p, v: get(st[p.id]) })).filter((r) => r.v != null && Number.isFinite(r.v) && (asc || r.v > 0)).sort((a, b) => (asc ? a.v - b.v : b.v - a.v));
    if (!list.length) return '';
    const max = Math.max(...list.map((r) => r.v), 1e-9), head = group ? `<h3 class="day grp">${group}</h3>` : '';
    group = ''; any = true;
    return `${head}<section class="card statcard"><h2>${emoji} ${title}</h2>${list.slice(0, 5).map((r, i) => `<button class="srow" data-act="player" data-id="${r.p.id}">
        <span class="no">${['🥇', '🥈', '🥉'][i] ?? i + 1}</span>${avatar(r.p, 30)}<span class="sn"><b>${esc(r.p.name)}</b><span class="mbar gray"><i style="width:${Math.round((r.v / max) * 100)}%"></i></span></span>
        <span class="sv num"><b>${fmt(r.v)}</b></span></button>`).join('')}</section>`;
  }).join('');
  const waiting = pool === 'sr' && act.some((p) => st[p.id].dg) && !act.some((p) => st[p.id].ng);
  return `<div class="row between"><p class="small muted">${POOL_KO[pool]} 내전 기록으로 계산해요. 리플레이로 올린 경기만 딜량 · CS 같은 수치가 있어요.</p>
      <div class="chips">${[[1, '전체'], [3, '3판 이상'], [5, '5판 이상']].map(([n, l]) => chip(S.minG === n, 'ming', n, l)).join('')}</div></div>
    ${any ? `<div class="stats">${cards}</div>` : '<p class="empty">조건에 맞는 기록이 없어요</p>'}
    ${waiting ? '<p class="small muted">와드 · 철거 · 스틸 · 연속 킬 · 핑 랭킹은 새 항목이 들어 있는 리플레이가 올라오면 나타나요. 예전에 올린 경기는 같은 파일을 다시 올리면 채워져요.</p>' : ''}`;
}

// 챔피언 통계: 표본이 적을 때 승률이 튀지 않게 살짝 눌러서 등급을 매겨요.
const grade = (c) => { const s = (c.w + 2) / (c.g + 4); return s >= 0.6 ? 'S' : s >= 0.53 ? 'A' : s >= 0.47 ? 'B' : 'C'; };
function viewChamps(pool) {
  const { games, champs } = champStats(allMatches(), S.R, pool);
  const list = Object.entries(champs).filter(([, c]) => c.g >= S.minG).sort((a, b) => (b[1].w + 2) / (b[1].g + 4) - (a[1].w + 2) / (a[1].g + 4) || b[1].g - a[1].g);
  const rows = list.map(([name, c], i) => `<tr data-act="champ" data-id="${esc(name)}" style="cursor:pointer"><td><span class="muted num" style="display:inline-block;width:26px">${i + 1}</span>${champIcon(name)}<b>${esc(name)}</b></td>
    <td><span class="grade g${grade(c)}">${grade(c)}</span></td><td><span class="wr" style="margin:0;justify-content:flex-end"><span class="wrbar" style="max-width:70px"><i style="width:${pct(c.w, c.g)}%"></i></span><b class="num">${pct(c.w, c.g)}%</b></span></td><td class="num">${pct(c.g, games)}%</td><td class="num">${c.g}판<div class="small muted">${c.w}승 ${c.g - c.w}패</div></td></tr>`).join('');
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

/* ---------- 화면: 전적검색 · 개인 전적 ---------- */
function searchBox() {
  return `<div class="search"><span class="si">🔎</span><input id="q" type="search" placeholder="이름 검색 · 매치업은 A vs B" autocomplete="off" enterkeyhint="search"><div id="qlist" class="qlist"></div></div>`;
}
const findPlayers = (q) => { const k = riotNorm(q); return k ? S.players.filter((p) => [p.name, p.riotId, ...(p.alts ?? [])].some((v) => riotNorm(v).includes(k))).sort((a, b) => S.st[b.id].g - S.st[a.id].g).slice(0, 8) : []; };
const searchList = (q) => {
  const two = q.match(/^(.+?)\s+(?:vs\.?|대)\s+(.+)$/i); // "임세준 vs 김동현" → 매치업
  if (two) { const a = findPlayers(two[1])[0], b = findPlayers(two[2]).find((p) => p.id !== a?.id);
    return a && b ? `<button data-act="vs" data-id="${a.id}|${b.id}">${avatar(a, 30)}${avatar(b, 30)}<b>${esc(a.name)} vs ${esc(b.name)}</b><span class="small muted">매치업 보기</span></button>` : '<p class="small muted">두 사람을 찾지 못했어요</p>'; }
  const r = findPlayers(q);
  return r.length ? r.map((p) => `<button data-act="player" data-id="${p.id}">${avatar(p, 30)}<b>${esc(p.name)}</b><span class="small muted">${esc([p.riotId, ...(p.alts ?? [])].filter(Boolean).join(' · '))}${p.guest ? ' · 미등록' : ''} · ${S.st[p.id].g}판</span></button>`).join('') : q.trim() ? '<p class="small muted">찾는 선수가 없어요</p>' : ''; };

function viewPlayer(id) {
  const p = S.P[id];
  if (!p) return `${searchBox()}<p class="empty">선수를 찾지 못했어요</p>`;
  const pool = S.pool, x = S.sp[pool][id], splash = S.splash?.[faceChamp(p)];
  const mine = allMatches().reverse().flatMap((m) => ['blue', 'red'].flatMap((side) => m.teams[side].filter((e) => e.player === id).map((e) => ({ m, e, side, win: m.winner === side }))));
  const champs = Object.entries(x.champ).sort((a, b) => b[1].g - a[1].g || b[1].w - a[1].w).slice(0, 5);
  const posList = Object.entries(x.pos).sort((a, b) => b[1].g - a[1].g);
  const duo = Object.entries(x.duo).filter(([q, v]) => v.g >= 2 && v.w / v.g >= 0.5 && S.P[q]).sort((a, b) => b[1].w / b[1].g - a[1].w / a[1].g || b[1].g - a[1].g).slice(0, 4);
  // 맞라인 상대 전적: 같은 라인에서 마주친 사람별로 내가 이긴 판 / 만난 판
  const vsMap = {};
  for (const { m, e, side, win } of mine) {
    if (S.R[m.ruleset]?.pool !== pool || !e.pos) continue;
    const o = m.teams[side === 'blue' ? 'red' : 'blue'].find((t) => t.pos === e.pos && S.P[t.player]);
    if (!o) continue;
    const v = (vsMap[e.pos + '|' + o.player] ??= { g: 0, w: 0 }); v.g++; if (win) v.w++;
  }
  const vs = Object.entries(vsMap).sort((a, b) => b[1].g - a[1].g || b[1].w - a[1].w).slice(0, 8);
  // 적으로 만난 사람별 승률 (라인 상관없이)
  const foeMap = {};
  for (const { m, side, win } of mine) {
    if (S.R[m.ruleset]?.pool !== pool) continue;
    for (const t of m.teams[side === 'blue' ? 'red' : 'blue']) if (S.P[t.player]) { const v = (foeMap[t.player] ??= { g: 0, w: 0 }); v.g++; if (win) v.w++; }
  }
  const foes = Object.entries(foeMap).sort((a, b) => b[1].g - a[1].g || b[1].w - a[1].w).slice(0, 8);
  const wrRow = (label, v, act = '') => `<div class="statrow" ${act}><span class="sl">${label}</span><span class="wrbar"><i style="width:${pct(v.w, v.g)}%"></i></span><span class="num small"><b>${pct(v.w, v.g)}%</b> · ${v.g}판</span></div>`;
  const kpi = (b, label) => `<div class="kpi"><b>${b}</b><span>${label}</span></div>`;
  const records = [x.dbl && `더블킬 ${x.dbl}`, x.tri && `트리플킬 ${x.tri}`, x.quadra && `쿼드라킬 ${x.quadra}`, x.penta && `펜타킬 ${x.penta}`, x.spree >= 3 && `최다 연속 ${x.spree}킬`, x.steal && `스틸 ${x.steal}`].filter(Boolean);

  const row = ({ m, e, side, win }) => {
    const r = S.R[m.ruleset], kills = m.teams[side].reduce((a, t) => a + (t.k ?? 0), 0), mins = Math.max(1, (m.duration || 0) / 60), open = S.pOpen.has(m.id);
    const who = (t) => S.P[t.player] ? `<button data-act="player" data-id="${t.player}" class="${t.player === id ? 'me' : ''}">${champIcon(t.champion)}<span>${esc(S.P[t.player].name)}</span></button>` : '';
    return `<section class="card prow ${win ? 'w' : 'l'}"><div class="prow-in">
        <div class="p-res"><b>${win ? '승리' : '패배'}</b><span>${r ? `${r.emoji} ${esc(r.name)}` : esc(m.ruleset)}</span><span>${fmtDate(m.date)}${m.duration ? ` · ${Math.round(mins)}분` : ''}</span>${r && !r.pool ? '<span class="ex">통계 제외</span>' : ''}</div>
        <div class="p-ch">${champFace(e.champion, e.lv)}${miniIcons(e)}<span class="p-cn"><b>${esc(e.champion ?? '')}</b>${e.pos ? `<small>${POS_KO[e.pos]}</small>` : ''}</span></div>
        <div class="p-kda">${e.k != null ? `<b class="num">${e.k} / <em>${e.d}</em> / ${e.a}</b><small class="num ${kdaTone(e)}">${e.d === 0 ? 'Perfect' : ((e.k + e.a) / e.d).toFixed(2)} 평점${kills ? ` · 킬관여 ${Math.round(((e.k + e.a) / kills) * 100)}%` : ''}</small>` : '<small>상세 기록 없음</small>'}<span class="p-tags">${entryTags(m, side, e)}${mmrTag(m.id, id)}${GS.bpTag(m.id, id)}</span></div>
        <div class="p-st num">${e.dmg != null ? `<span>딜량 <b>${e.dmg.toLocaleString()}</b></span><span>CS <b>${e.cs}</b> (${(e.cs / mins).toFixed(1)})</span><span>골드 <b>${(e.gold / 1000).toFixed(1)}k</b></span>` : ''}</div>
        <div class="p-items">${buildIcons(e)}</div>
        <div class="p-teams"><div>${m.teams.blue.map(who).join('')}</div><div>${m.teams.red.map(who).join('')}</div></div>
        <button class="fold" data-act="pfold" data-id="${m.id}" aria-label="${open ? '접기' : '경기 전체 보기'}">${open ? '▴' : '▾'}</button>
      </div>${open ? matchCard(m, false, true, true) : ''}</section>`;
  };

  return `${searchBox()}
  <section class="card profile" ${splash ? `style="background-image:linear-gradient(90deg,var(--bg) 35%,transparent),url('${splash}')"` : ''}>
    ${avatar(p, 76)}
    <div class="pf-in"><h1>${esc(p.name)}</h1>
      <p class="small muted">${esc(tierLabel(p))}${p.guest ? '' : ` · 주 ${POS_KO[p.main]} / 부 ${POS_KO[p.sub]}`}${p.riotId ? ` · ${esc(p.riotId)}` : ''}${p.alts?.length ? ` · 부캐 ${esc(p.alts.join(', '))}` : ''}${GS.balanceOf(p.id) != null ? ` · <a href="#/gspi"><b class="num">${GS.balanceOf(p.id).toLocaleString()} BP</b></a>` : ''}</p>
      ${titles(p).length ? `<p class="row" style="margin-top:8px;gap:6px">${titleBadges(p)}</p>` : ''}
      ${POS.some((k) => S.mmr.lane[k][p.id]) ? `<p class="row plane" style="margin-top:8px;gap:6px">${POS.filter((k) => S.mmr.lane[k][p.id]).map((k) => `<span class="pl-mmr">${POS_KO[k]}${S.mmrCfg.seeds[p.id + '|' + k] != null ? ' <b class="own-tier">자체 티어</b>' : ''} ${gradeBadge(S.mmr.grade[k][p.id])}<b class="num">${S.mmr.lane[k][p.id].r}</b></span>`).join('')}</p>` : ''}
      ${p.guest ? `<p class="small muted" style="margin-top:6px">리플레이로만 기록된 선수예요. 디스코드에서 <code>/등록</code> 에 같은 롤닉네임을 넣으면 정식 선수가 돼요.</p>` : ''}</div>
  </section>
  <section class="card">
    <div class="row between"><h2>${POOL_KO[pool]} 내전 요약</h2><div class="chips">${Object.entries(POOL_KO).map(([k, v]) => chip(pool === k, 'pool', k, v)).join('')}</div></div>
    ${x.g ? `<div class="psum">
      <div class="donut" style="--p:${pct(x.w, x.g)}"><span><b class="num">${pct(x.w, x.g)}%</b><small class="num">${x.g}전 ${x.w}승 ${x.g - x.w}패</small></span></div>
      <div class="kpis num">${kpi(kda(x), 'KDA')}${kpi(x.kg ? `${(x.k / x.kg).toFixed(1)} / ${(x.d / x.kg).toFixed(1)} / ${(x.a / x.kg).toFixed(1)}` : '-', '평균 K / D / A')}${kpi(x.tk ? Math.round(((x.k + x.a) / x.tk) * 100) + '%' : '-', '킬 관여율')}${kpi(x.nsDur ? Math.round(x.nsDmg / (x.nsDur / 60)).toLocaleString() : x.dur ? Math.round(x.dmg / (x.dur / 60)).toLocaleString() : '-', x.nsDur || !x.dur ? 'DPM (서폿 판 제외)' : 'DPM')}${kpi(x.dur ? (x.cs / (x.dur / 60)).toFixed(1) : '-', '분당 CS')}${kpi(x.form.slice(-5).map((w) => (w ? '승' : '패')).join(' ') || '-', '최근 5판')}</div>
    </div>
    ${records.length ? `<p class="row small" style="margin-top:12px;gap:6px"><span class="muted">기록</span>${records.map((t) => badge(t)).join('')}</p>` : ''}
    <div class="pcols">
      ${champs.length ? `<div><h3>자주 한 챔피언</h3>${champs.map(([c, v]) => wrRow(`${champIcon(c)}${esc(c)}`, v)).join('')}</div>` : ''}
      ${posList.length ? `<div><h3>포지션별</h3>${posList.map(([k, v]) => wrRow(POS_KO[k], v)).join('')}</div>` : ''}
      ${duo.length ? `<div><h3>같은 팀일 때 잘 맞는 사람</h3>${duo.map(([q, v]) => wrRow(esc(S.P[q].name), v)).join('')}</div>` : ''}
      ${vs.length ? `<div><h3>맞라인 상대 전적</h3>${vs.map(([k, v]) => { const [pos, q] = k.split('|'); return wrRow(`<small class="muted">${POS_KO[pos]}</small> vs ${esc(S.P[q].name)}`, v, `data-act="vs" data-id="${id}|${q}" style="cursor:pointer"`); }).join('')}</div>` : ''}
      ${foes.length ? `<div><h3>적으로 만난 사람 <small class="muted">누르면 매치업</small></h3>${foes.map(([q, v]) => wrRow(`vs ${esc(S.P[q].name)}`, v, `data-act="vs" data-id="${id}|${q}" style="cursor:pointer"`)).join('')}</div>` : ''}
    </div>` : `<p class="empty">아직 ${POOL_KO[pool]} 경기 기록이 없어요</p>`}
  </section>
  <h3 class="day">최근 경기 <span>${mine.length}판 · 모든 룰</span></h3>
  ${mine.length ? mine.map(row).join('') : '<p class="empty">아직 경기 기록이 없어요</p>'}`;
}

/* ---------- 화면: 매치업 (두 사람이 적으로 만난 판) ---------- */
function viewVs(a, b) {
  const A = S.P[a], B = S.P[b];
  if (!A || !B || a === b) return `${searchBox()}<p class="empty">선수를 찾지 못했어요</p>`;
  const games = [], same = { g: 0, w: 0 };
  for (const m of allMatches().reverse()) {
    const find = (id) => { for (const side of ['blue', 'red']) { const e = m.teams[side].find((t) => t.player === id); if (e) return { e, side }; } return null; };
    if (S.R[m.ruleset]?.pool !== 'sr') continue; // 매치업은 협곡 내전만 (사용자 결정 2026-12-20)
    const x = find(a), y = find(b);
    if (!x || !y) continue;
    if (x.side === y.side) { same.g++; if (m.winner === x.side) same.w++; continue; }
    games.push({ m, x: x.e, y: y.e, sx: x.side, sy: y.side, win: m.winner === x.side });
  }
  const g = games.length, w = games.filter((r) => r.win).length;
  const lane = games.filter((r) => r.x.pos && r.x.pos === r.y.pos), lw = lane.filter((r) => r.win).length;
  // 평균 지표는 맞라인으로 만난 판만 (라인이 다르면 비교가 안 맞아요 — 사용자 요청 2026-12-20)
  const agg = (key, skey) => { const o = { n: 0, k: 0, d: 0, a: 0, tk: 0, dmg: 0, taken: 0, cs: 0, gold: 0, vision: 0, min: 0 };
    for (const r of lane) { const e = r[key]; if (e.dmg == null) continue;
      o.n++; o.k += e.k ?? 0; o.d += e.d ?? 0; o.a += e.a ?? 0; o.tk += r.m.teams[r[skey]].reduce((n, t) => n + (t.k ?? 0), 0);
      o.dmg += e.dmg; o.taken += e.taken ?? 0; o.cs += e.cs ?? 0; o.gold += e.gold ?? 0; o.vision += e.vision ?? 0; o.min += (r.m.duration || 0) / 60; }
    return o; };
  const sa = agg('x', 'sx'), sb = agg('y', 'sy'), int = (v) => Math.round(v).toLocaleString(), f1 = (v) => v.toFixed(1), f2 = (v) => v.toFixed(2);
  const ROWS = [
    ['KDA', (o) => (o.k + o.a) / Math.max(1, o.d), f2], ['평균 킬', (o) => o.k / o.n, f1], ['평균 데스', (o) => o.d / o.n, f1, true], ['평균 어시', (o) => o.a / o.n, f1],
    ['킬 관여율', (o) => (o.tk ? ((o.k + o.a) / o.tk) * 100 : 0), (v) => Math.round(v) + '%'], ['DPM', (o) => o.dmg / Math.max(1, o.min), int], ['평균 받은 피해', (o) => o.taken / o.n, int],
    ['분당 CS', (o) => o.cs / Math.max(1, o.min), f1], ['분당 골드', (o) => o.gold / Math.max(1, o.min), int], ['DPG (골드당 딜)', (o) => (o.gold ? o.dmg / o.gold : 0), f2], ['평균 시야 점수', (o) => o.vision / o.n, f1],
  ];
  const cmp = sa.n ? ROWS.map(([label, get, fmt, low]) => { const va = get(sa), vb = get(sb), up = low ? va < vb : va > vb, dn = low ? vb < va : vb > va;
    const mx = Math.max(va, vb, 1e-9), bar = (v, on, cls) => `<span class="vbar ${cls} ${on ? 'on' : ''}"><i style="width:${Math.max(3, Math.round((v / mx) * 100))}%"></i></span>`;
    return `<div class="vsrow"><b class="num ${up ? 'hi' : ''}">${fmt(va)}</b>${bar(va, up, 'a')}<span>${label}</span>${bar(vb, dn, 'b')}<b class="num ${dn ? 'hi' : ''}">${fmt(vb)}</b></div>`; }).join('') : '';
  const wins = sa.n ? ROWS.reduce((n, [, get, , low]) => { const va = get(sa), vb = get(sb); return [n[0] + ((low ? va < vb : va > vb) ? 1 : 0), n[1] + ((low ? vb < va : vb > va) ? 1 : 0)]; }, [0, 0]) : [0, 0];
  const who = (p, cls = '') => `<button class="vs-p ${cls}" data-act="player" data-id="${p.id}">${avatar(p, 56)}<b>${esc(p.name)}</b></button>`;
  return `${searchBox()}
  <section class="card vsc">
    <div class="vs-top">${who(A)}<div class="vs-sc"><b class="num">${w} : ${g - w}</b><small>${g ? `협곡에서 적으로 ${g}판 · ${esc(A.name)} 승률 ${pct(w, g)}%` : '협곡에서 적으로 만난 판이 없어요'}</small></div>${who(B)}</div>
    ${g ? `<div class="vs-bar"><i style="width:${pct(w, g)}%"></i></div>` : ''}
    <p class="row small" style="gap:6px;margin-top:12px;justify-content:center">${lane.length ? badge(`맞라인 ${lane.length}판 · ${lw}승 ${lane.length - lw}패`, 'blue') : ''}${same.g ? badge(`같은 팀 ${same.g}판 · ${same.w}승 ${same.g - same.w}패`, 'green') : ''}</p>
  </section>
  ${cmp ? `<section class="card vs-card"><h2>맞라인으로 만난 판의 평균</h2><p class="small muted">${[...new Set(lane.map((r) => POS_KO[r.x.pos]))].join(' · ')} ${sa.n}판 기준 · 막대가 길고 색이 있는 쪽이 앞서요</p>
    <div class="vs-cmp"><div class="vs-head"><span class="a">${avatar(A, 28)}<b>${esc(A.name)}</b><em class="num">${wins[0]}개 우세</em></span><span class="b"><em class="num">${wins[1]}개 우세</em><b>${esc(B.name)}</b>${avatar(B, 28)}</span></div>${cmp}</div></section>` : g ? '<section class="card"><h2>맞라인으로 만난 판의 평균</h2><p class="empty">같은 라인으로 붙은 판이 아직 없어서 지표 비교는 없어요</p></section>' : ''}
  ${g ? `<h3 class="day">적으로 만난 경기 <span>${g}판</span></h3>${games.map((r, i) => `<p class="vs-res small"><b class="${r.win ? 'w' : 'l'}">${esc(r.win ? A.name : B.name)} 승</b> · ${fmtDate(r.m.date)}${r.x.pos && r.x.pos === r.y.pos ? ` · ${POS_KO[r.x.pos]} 맞라인` : ''} · ${esc(r.x.champion ?? '')} vs ${esc(r.y.champion ?? '')}</p>${matchCard(r.m, false, i < 2)}`).join('')}` : ''}`;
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
const VIEWS = { team: viewTeam, matches: viewMatches, rank: viewRank, rules: viewRules, gspi: () => GS.view(), late: () => LT.view(), chat: () => '' /* chat.js 가 #app 밖에 따로 그려요 */, shop: () => SH.view(), admin: () => GS.viewAdmin(), guide: () => viewGuide({ esc, btn, state: GS.publicState() }) };
const tab = () => { const t = location.hash.replace('#/', '').split('?')[0]; return t.startsWith('p/') || t.startsWith('vs/') ? 'matches' : t === 'admin' ? 'admin' : t.startsWith('gspi/') ? 'gspi' : t.startsWith('shop/') ? 'shop' : VIEWS[t] ? t : 'team'; };
const HOME = ['team', 'matches', 'rank', 'late', 'rules']; // 위쪽 '내전' 메뉴로 묶은 화면. 왼쪽 사이드바(좁은 화면은 위쪽 줄)에서 골라요
const pageId = () => { const t = location.hash.replace('#/', '').split('?')[0]; return t.startsWith('p/') ? decodeURIComponent(t.slice(2)) : null; };
function render() {
  const t = tab();
  const h = location.hash.replace('#/', '').split('?')[0];
  $('#app').innerHTML = pageId() ? viewPlayer(pageId()) : h.startsWith('vs/') ? viewVs(...h.slice(3).split('/').map(decodeURIComponent)) : h.startsWith('gspi/') ? GS.view(h.slice(5)) : h.startsWith('shop/') ? SH.view(h.slice(5)) : h === 'admin' ? GS.viewAdmin() : VIEWS[t]();
  const home = HOME.includes(t); $('#side').hidden = !home; document.body.classList.toggle('inhouse', home);
  document.querySelectorAll('#side a').forEach((a) => a.classList.toggle('on', a.dataset.tab === t));
  document.querySelectorAll('#tabs a').forEach((a) => { a.classList.toggle('on', a.dataset.tab === (home ? 'home' : t)); if (a.dataset.tab === 'admin') a.hidden = !GS.isAdmin(); });
  CH.sync(t === 'chat'); SH.sync(t === 'shop');
}
function toast(msg) { const el = $('#toast'); el.textContent = msg; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (el.hidden = true), 2200); }

const ACT = {
  toggle: (id) => { S.sel.has(id) ? S.sel.delete(id) : S.sel.add(id); S.result = null; },
  clear: () => { S.sel.clear(); S.result = null; },
  rule: (id) => { S.rule = id; S.result = null; },
  use: (id) => { S.rule = id; S.result = null; location.hash = '#/team'; },
  make: () => { S.pick = null; S.result = balance([...S.sel], S.R[S.rule]); S.opt = 0; return () => $('#result')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
  opt: (id) => { S.opt = +id; S.pick = null; },
  tswap: (id) => { if (!S.pick) S.pick = id; else { swapSlots(S.pick, id); S.pick = null; } },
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
  fold: (id) => { S.fold.has(id) ? S.fold.delete(id) : S.fold.add(id); },
  uprule: (id) => { S.up.rule = id; },
  upday: (id) => { S.up.date = noon(dayAgo(+id)); S.up.asked = true; },
  upcancel: () => { S.up = S.queue.shift() ?? null; },
  upsend: () => { sendReplay(); return false; },
  upall: () => { sendReplay(true); return false; },
  gdjump: (id) => { document.getElementById('gd-' + id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return false; },
  vs: (id) => { location.hash = '#/vs/' + id.split('|').map(encodeURIComponent).join('/'); return false; },
  player: (id) => { $('#sheet').hidden = true; location.hash = '#/p/' + encodeURIComponent(id); return false; },
  pfold: (id) => { S.pOpen.has(id) ? S.pOpen.delete(id) : S.pOpen.add(id); },
  export: () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(S.local, null, 2)], { type: 'application/json' }));
    a.download = 'local-matches.json'; a.click(); URL.revokeObjectURL(a.href); return false;
  },
  wipe: () => { if (!confirm('이 브라우저에 저장한 경기 기록을 모두 지울까요?')) return false; S.local = []; saveLocal(); },
};

Object.assign(ACT, GS.ACT, LT.ACT, SH.ACT);

document.addEventListener('click', (ev) => {
  if (ev.target.closest('[data-close]')) { $('#sheet').hidden = true; return; }
  const el = ev.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const after = ACT[el.dataset.act]?.(el.dataset.id);
  if (after === false) return;
  render();
  if (typeof after === 'function') after();
});
// 팀 짜기 결과: 끌어다 놓아서 자리 바꾸기
let dragFrom = null;
document.addEventListener('dragstart', (ev) => { const el = ev.target.closest?.('[data-act=tswap]'); if (el) { dragFrom = el.dataset.id; ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', dragFrom); } });
document.addEventListener('dragover', (ev) => { if (dragFrom && ev.target.closest?.('[data-act=tswap]')) ev.preventDefault(); });
document.addEventListener('drop', (ev) => { const el = ev.target.closest?.('[data-act=tswap]'); if (dragFrom && el) { ev.preventDefault(); swapSlots(dragFrom, el.dataset.id); S.pick = null; render(); } dragFrom = null; });
document.addEventListener('dragend', () => { dragFrom = null; });
document.addEventListener('change', (ev) => {
  if (ev.target.id === 'rofl' && ev.target.files.length) pickReplay([...ev.target.files]);
  if (ev.target.id === 'update' && S.up && ev.target.value) { S.up.date = noon(ev.target.value); S.up.asked = true; render(); }
});
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') $('#sheet').hidden = true;
  if (ev.key === 'Enter' && ev.target.id === 'q') { const p = findPlayers(ev.target.value)[0]; if (p) ACT.player(p.id); else toast('찾는 선수가 없어요'); }
});
// 검색창: 글자를 칠 때마다 화면 전체를 다시 그리면 입력이 끊기니까 목록만 바꿔요
document.addEventListener('input', (ev) => { if (ev.target.id === 'q') $('#qlist').innerHTML = searchList(ev.target.value); });
window.addEventListener('hashchange', () => { grabTicket(); GS.grabSession(); if (location.hash.startsWith('#/gspi')) GS.load(); $('#sheet').hidden = true; render(); window.scrollTo(0, 0); });

load().then(() => { CH.init({ $, esc, toast }); SH.init({ $, esc, toast, render, btn, chip }); render(); LT.init({ S, $, esc, toast, render, btn, chip, badge, BOT }); GS.init({ S, $, esc, toast, render, btn, chip, badge, BOT, onState: () => { const k = JSON.stringify(GS.publicState()?.mmr ?? null); if (k !== S.mmrKey) { S.mmrKey = k; compute(); } } }); }).catch((e) => { $('#app').innerHTML = `<p class="empty">데이터를 불러오지 못했어요 (${esc(e.message)})</p>`; });
