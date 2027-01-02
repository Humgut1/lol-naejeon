// 건스피(모의 투자) · BP(BOOMSPERS POINT) 화면. 데이터는 봇 서버(/gspi/*)에서 받아요.
import { TICKERS, BP_KO, bpConfig, mmrConfig, mmrSeed, ownTier, tierLabel, TIER_SEED, MMR_KO, POS, POS_KO } from './core.js';

const SKEY = 'naejeon.session'; // 디스코드 로그인 표식 (이 브라우저에 30일 동안 남아요)
const SHARE = 1e6;
const G = { state: null, me: null, token: localStorage.getItem(SKEY) ?? '', at: 0, range: 'w', sort: 'total', err: '', trade: null, ledger: null, busy: false };
let C; // app.js 가 넘겨주는 도구들 { S, $, esc, toast, render, btn, chip, badge, BOT }

const n = (v) => Math.round(v).toLocaleString();
const sh = (v) => (v / SHARE).toLocaleString(undefined, { maximumFractionDigits: 4 });
const sign = (v) => (v > 0 ? '+' : '') + n(v);
const tone = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : '');
const when = (ts) => { const d = new Date(ts), p = (x) => String(x).padStart(2, '0'); return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`; };
const pname = (pid) => C.S.P[pid]?.name ?? pid;
const price = (id) => G.state?.prices[id]?.price ?? 0;
const tk = (id) => TICKERS.find((t) => t.id === id);

/* ---------- 서버와 주고받기 ---------- */
async function call(path, body) {
  const r = await fetch(C.BOT + path, { method: body ? 'POST' : 'GET', headers: { ...(G.token ? { authorization: 'Bearer ' + G.token } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({ error: '서버 응답을 읽지 못했어요' }));
  if (r.status === 401 && G.token) { G.token = ''; G.me = null; localStorage.removeItem(SKEY); }
  if (!r.ok) throw new Error(j.error ?? '요청에 실패했어요');
  return j;
}
export async function load(force = false) {
  if (!force && Date.now() - G.at < 30000) return;
  G.at = Date.now();
  try {
    const [state, me] = await Promise.all([call('/gspi/state'), G.token ? call('/gspi/me').catch(() => null) : null]);
    G.state = state; G.me = me; G.err = ''; C.onState?.();
    G.earn = {}; for (const [ref, pid, amount, memo] of state.earn) G.earn[ref + '|' + pid] = { amount, memo };
  } catch (e) { G.err = e.message; G.at = 0; } // 실패했으면 다음에 바로 다시 시도해요
  C.render();
}
export function init(ctx) { C = ctx; grabSession(); load();
  document.addEventListener('input', (ev) => { if (ev.target.id === 'bd-text') G.draft = ev.target.value; });
  document.addEventListener('keydown', (ev) => { if (ev.target.id === 'bd-text' && ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); sendPost(ev.target.dataset.id); } }); setInterval(() => { if (location.hash.startsWith('#/gspi') && !document.hidden) load(); }, 60000); }
// 로그인하고 돌아왔을 때(#/gspi?s=…) 표식을 기억하고 주소에서는 지워요.
export function grabSession() {
  const [path, query] = location.hash.split('?'), q = new URLSearchParams(query ?? '');
  if (!q.get('s') && !q.get('e')) return;
  if (q.get('s')) { G.token = q.get('s'); localStorage.setItem(SKEY, G.token); G.at = 0; if (C) load(true); }
  if (q.get('e')) setTimeout(() => C.toast(q.get('e')), 300);
  const back = sessionStorage.getItem('naejeon.back'); sessionStorage.removeItem('naejeon.back'); // 챗봇 · 상점에서 로그인했으면 보던 화면으로 돌아가요
  history.replaceState(null, '', location.pathname + (q.get('s') && /^#\/(chat$|shop)/.test(back ?? '') ? back : path));
}

/* ---------- 전적 화면에 붙는 "+N BP" ---------- */
export const bpOf = (mid, pid) => G.earn?.[mid + '|' + pid] ?? null;
export const bpTag = (mid, pid) => { const b = bpOf(mid, pid); return b ? `<span class="tag bp" title="${C.esc(b.memo ?? '')}">+${n(b.amount)} BP</span>` : ''; };
export const publicState = () => G.state;
export const isAdmin = () => !!G.me?.admin; // 관리자로 로그인했을 때만 관리자 탭을 보여줘요
export const balanceOf = (pid) => G.state?.balances[pid] ?? null;
// 지각비 탭(late.js)도 같은 로그인을 써요
export const api = (path, body) => call(path, body);
export const botUrl = (path) => C.BOT + path;
export const me = () => G.me;
export const token = () => G.token;
export { loginBtn };

/* ---------- 계산 ---------- */
// 기준 시각(from) 바로 전의 가격. 없으면 첫 가격.
function priceAt(id, from) {
  let p = null, first = null;
  for (const [t, ts, v] of G.state?.ticks ?? []) { if (t !== id) continue; first ??= v; if (ts <= from) p = v; }
  return p ?? first ?? 0;
}
const dayStart = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
function change(id, from = dayStart()) { const base = priceAt(id, from), now = price(id); return { diff: now - base, pct: base ? ((now - base) / base) * 100 : 0 }; }
const chg = (c) => `<span class="num gchg ${tone(c.diff)}">${sign(c.diff)} (${c.pct >= 0 ? '+' : ''}${c.pct.toFixed(1)}%)</span>`;
// 사람별 현황: 내전으로 번 BP(earn), 투자 손익(pnl = 판 돈 − 산 돈 + 가진 주식의 지금 가치), 총 자산(total)
function assets() {
  const out = {}, row = (pid) => (out[pid] ??= { pid, bp: 0, stock: 0, earn: 0, pnl: 0, admin: 0, n: 0 });
  for (const [pid, b] of Object.entries(G.state?.balances ?? {})) row(pid).bp = b;
  for (const [pid, id, s] of G.state?.holdings ?? []) row(pid).stock += Math.floor((s * price(id)) / SHARE);
  for (const [pid, x] of Object.entries(G.state?.sums ?? {})) Object.assign(row(pid), { earn: x.earn, pnl: x.trade, admin: x.admin, n: x.n });
  return Object.values(out).map((a) => ({ ...a, pnl: a.pnl + a.stock, total: a.bp + a.stock }));
}
// 건스피 투자로 가장 많이 번 사람 (이익이 난 사람 중 1등). 칭호 "건스피 큰손"을 받아요.
export function topInvestor() { const a = assets().filter((x) => x.pnl > 0 && C.S.P[x.pid]).sort((x, y) => y.pnl - x.pnl)[0]; return a?.pid ?? null; }
const DASH = { total: '총 자산', pnl: '투자 손익', earn: '내전으로 번 BP' };
function dashboard() {
  const rows = assets().filter((a) => C.S.P[a.pid]).sort((a, b) => b[G.sort] - a[G.sort] || b.total - a.total), top = topInvestor();
  return `<section class="card"><div class="row between"><h2>포인트 대시보드</h2><div class="chips">${Object.entries(DASH).map(([k, label]) => C.chip(G.sort === k, 'gsort', k, label + '순')).join('')}</div></div>
    <p class="sub">누가 내전으로 얼마를 벌고, 붐스닥 투자로 얼마를 벌거나 잃었는지. 투자 손익 1등은 <b>📈 붐스닥 큰손</b> 칭호를 받아요.</p>
    ${rows.length ? `<div class="dash"><div class="drow dh"><span>#</span><span>이름</span><span>내전으로 번 BP</span><span>투자 손익</span><span>총 자산</span></div>
      ${rows.map((a, i) => `<div class="drow"><span class="num muted">${i + 1}</span><span class="dn"><button class="pname" data-act="player" data-id="${a.pid}">${C.esc(pname(a.pid))}</button>${a.pid === top ? '<span class="tag bp">📈 큰손</span>' : ''}${a.n ? `<small class="num">거래 ${a.n}번${a.stock ? ` · 주식 ${n(a.stock)}` : ''}</small>` : ''}</span>
        <span class="num">${n(a.earn)}${a.admin ? `<small class="num">관리자 ${sign(a.admin)}</small>` : ''}</span><b class="num ${tone(a.pnl)}">${a.n || a.pnl ? sign(a.pnl) : '-'}</b><b class="num">${n(a.total)}</b></div>`).join('')}</div>` : '<p class="empty">아직 포인트가 없어요</p>'}
  </section>`;
}

// 청산까지 남은 솔랭 점수: 가격 = 기준 가격 + 레버리지 × (점수 − 기준 점수) 가 0 이 되는 지점
function liq(id) {
  const b = G.state?.bases?.[id], lev = bpConfig(G.state?.config).lev;
  if (!b || b.score == null || b.now == null) return null;
  if (tk(id)?.inv) { const at = Math.floor(b.score + b.price / lev); return { lev, at, left: at - b.now, now: b.now, inv: true }; } // 인버스는 점수가 오르면 청산
  const at = Math.ceil(b.score - b.price / lev);
  return { lev, at, left: b.now - at, now: b.now };
}

// 게임 중 거래 정지: 솔랭 게임 시작 5분 뒤부터, 게임이 끝나 가격이 바뀔 때까지 (인버스도 같은 계정을 봐요)
function live(id) {
  const l = G.state?.live?.[tk(id)?.of ?? id], grace = G.state?.grace ?? 3e5;
  if (!l || !l.st || l.st === 'open') return null;
  if (l.st === 'early') { const until = l.start ? l.start + grace : 0;
    if (until && Date.now() > until) return { stop: true, tag: '🔴 게임 중', text: '🔴 솔랭 게임 중이라 거래가 멈췄어요. 게임이 끝나 가격이 바뀌면 다시 열려요. 그동안은 예약만 할 수 있어요.' };
    return { stop: false, tag: '🟡 게임 시작', text: `🟡 솔랭 게임이 시작됐어요. ${until ? new Date(until).toTimeString().slice(0, 5) + '까지만' : '시작 5분까지만'} 거래할 수 있어요.` }; }
  if (l.st === 'wait') return { stop: true, tag: '⏳ 갱신 대기', text: '⏳ 게임이 방금 끝났어요. 가격이 새로 바뀌면 거래가 다시 열려요.' };
  return { stop: true, tag: '🔴 게임 중', text: '🔴 솔랭 게임 중이라 거래가 멈췄어요. 게임이 끝나 가격이 바뀌면 다시 열려요. 그동안은 예약만 할 수 있어요.' };
}

/* ---------- 차트 (계단식 선 그래프) ---------- */
const RANGES = { d: ['1일', 864e5], w: ['1주', 7 * 864e5], m: ['1달', 30 * 864e5], all: ['전체', 0] };
function chart(id) {
  const all = (G.state?.ticks ?? []).filter(([t]) => t === id).map(([, ts, v]) => [ts, v]);
  if (!all.length) return '<p class="empty">아직 가격 기록이 없어요</p>';
  const now = Date.now(), from = RANGES[G.range][1] ? now - RANGES[G.range][1] : all[0][0];
  const pts = [[from, priceAt(id, from)], ...all.filter(([ts]) => ts > from), [now, price(id)]];
  const W = 640, H = 220, P = 14, vs = pts.map((p) => p[1]), lo = Math.min(...vs), hi = Math.max(...vs), span = hi - lo || 1;
  const x = (ts) => ((ts - from) / Math.max(1, now - from)) * W, y = (v) => P + (1 - (v - lo) / span) * (H - 2 * P);
  let d = `M0,${y(pts[0][1]).toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) d += `H${x(pts[i][0]).toFixed(1)}V${y(pts[i][1]).toFixed(1)}`;
  const cls = tone(pts.at(-1)[1] - pts[0][1]) || 'flat';
  return `<div class="gchart ${cls}" data-pts="${C.esc(JSON.stringify(pts))}" data-from="${from}" data-now="${now}">
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="가격 그래프">
      <defs><linearGradient id="gfill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".22"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
      <path d="${d}V${H}H0Z" fill="url(#gfill)"/><path d="${d}" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
    </svg><i class="gcur" hidden></i><span class="gtip num" hidden></span>
    <span class="ghi num">최고 ${n(hi)}</span><span class="glo num">최저 ${n(lo)}</span></div>`;
}
// 그래프 위에 손가락·마우스를 올리면 그때의 가격을 보여줘요
function hover(ev) {
  const el = ev.target.closest?.('.gchart');
  if (!el) return;
  const box = el.getBoundingClientRect(), r = Math.min(1, Math.max(0, (ev.clientX - box.left) / box.width));
  const from = +el.dataset.from, ts = from + r * (+el.dataset.now - from), pts = JSON.parse(el.dataset.pts);
  let v = pts[0][1]; for (const [t, p] of pts) if (t <= ts) v = p;
  const cur = el.querySelector('.gcur'), tip = el.querySelector('.gtip');
  cur.hidden = tip.hidden = false; cur.style.left = r * 100 + '%';
  tip.textContent = `${n(v)} BP · ${when(ts)}`; tip.style.left = Math.min(78, Math.max(0, r * 100 - 11)) + '%';
}

/* ---------- 화면: 건스피 ---------- */
const logo = (t) => `<span class="glogo ${t.of ?? t.id}${t.inv ? ' inv' : ''}${t.img ? ' pic' : ''}"${t.img ? ` style="background-image:url(${t.img})"` : ''}>${t.img ? '' : t.ch ?? (t.of ?? t.id).slice(-1)}</span>`;
const loginBtn = () => (G.state?.login === false ? '<span class="small muted">디스코드 로그인은 준비 중이에요</span>' : `<a class="${C.btn('primary')}" href="${C.BOT}/auth/login">디스코드로 로그인</a>`);

function myCard() {
  if (!G.me) return `<section class="card ghero"><div><h2>내전으로 모은 BP로 투자해 보세요</h2><p class="sub" style="margin:4px 0 0">로그인하면 내 포인트로 붐스닥 종목을 사고팔 수 있어요. 한 번 로그인하면 이 브라우저에서는 30일 동안 유지돼요.</p></div>${loginBtn()}</section>`;
  if (!G.me.pid) return `<section class="card ghero"><div><h2>아직 내전 선수로 등록하지 않았어요</h2><p class="sub" style="margin:4px 0 0">디스코드에서 <code>/등록</code> 을 먼저 하면 포인트를 받고 거래할 수 있어요.</p></div><button class="${C.btn('sm')}" data-act="glogout">로그아웃</button></section>`;
  const hs = Object.entries(G.me.holdings), stock = hs.reduce((a, [id, h]) => a + Math.floor((h.sh * price(id)) / SHARE), 0), cost = hs.reduce((a, [, h]) => a + h.cost, 0);
  return `<section class="card">
    <div class="row between"><span class="small muted">${C.esc(G.me.name)} 님의 총 자산</span><span class="row">${G.me.admin ? `<a class="${C.btn('sm')}" href="#/admin">관리자</a>` : ''}<button class="${C.btn('sm')}" data-act="glogout">로그아웃</button></span></div>
    <p class="gtotal num">${n(G.me.bal + stock)} <small>BP</small></p>
    <div class="gsplit num"><span>쓸 수 있는 BP <b>${n(G.me.bal)}</b></span><span>주식 <b>${n(stock)}</b></span>${cost ? `<span>평가 손익 <b class="${tone(stock - cost)}">${sign(stock - cost)} (${(((stock - cost) / cost) * 100).toFixed(1)}%)</b></span>` : ''}</div>
    ${hs.length ? `<div class="glist" style="margin-top:12px">${hs.map(([id, h]) => { const t = tk(id), val = Math.floor((h.sh * price(id)) / SHARE);
      return `<a class="grow" href="#/gspi/${id}">${logo(t)}<span class="gname"><b>${t.name}</b><small class="num">${sh(h.sh)}주 · 평균 ${n((h.cost * SHARE) / h.sh)}</small></span><span class="gpr"><b class="num">${n(val)}</b><small class="num ${tone(val - h.cost)}">${sign(val - h.cost)} (${h.cost ? (((val - h.cost) / h.cost) * 100).toFixed(1) : '0.0'}%)</small></span></a>`; }).join('')}</div>` : ''}
  </section>`;
}

function ledgerRow(r, who = false) {
  const m = r.ref && C.S.matches.find((x) => x.id === r.ref), rule = m && C.S.R[m.ruleset];
  const what = r.kind === 'earn' && r.ref === 'start' ? '🎁 시작 포인트' : r.kind === 'earn' ? `${rule ? `${rule.emoji} ${C.esc(rule.name)}` : '내전'}<small>${C.esc(r.memo ?? '')}</small>`
    : r.kind === 'buy' || r.kind === 'sell' ? `${tk(r.ticker)?.name ?? r.ticker} ${r.kind === 'buy' ? '사기' : '팔기'}<small class="num">${sh(Math.abs(r.shares))}주 · 1주 ${n(r.price)}${r.memo ? ' · ' + C.esc(r.memo) : ''}</small>`
    : r.kind === 'shop' ? `🛒 상점<small>${C.esc(r.memo ?? '')}</small>`
    : r.kind === 'liq' ? `💥 ${tk(r.ticker)?.name ?? r.ticker} 청산<small class="num">${sh(Math.abs(r.shares))}주가 사라졌어요</small>`
    : `관리자 ${r.amount >= 0 ? '지급' : '차감'}<small>${C.esc(r.memo ?? '')}</small>`;
  return `<div class="lrow"><span class="lw num">${when(r.ts)}</span><span class="lt">${who ? `<b>${C.esc(pname(r.pid))}</b> · ` : ''}${what}</span><b class="num ${r.amount >= 0 ? 'plus' : ''}">${sign(r.amount)}</b></div>`;
}

function viewHome() {
  const cfg = bpConfig(G.state.config), st = G.state.status;
  return `${isOpen() ? '' : `<section class="card gopen"><b>🔔 ${openText()} 개장</b><span>그때부터 24시간 언제든 사고팔 수 있어요. 지금은 구경만 돼요.</span></section>`}${myCard()}
  <section class="card"><div class="row between"><h2>붐스닥</h2><span class="small muted">${st ? `${when(st.ts)} 확인${st.ok ? '' : ' · 가격을 받아오지 못했어요'}` : ''}</span></div>
    <p class="sub">솔로 랭크 점수(아이언 IV 0LP = 0, 한 단계 100, 한 티어 400)가 움직이면 가격은 그 ${bpConfig(G.state.config).lev}배로 움직여요. 가격이 0이 되면 청산돼서 모두의 주식이 사라져요. 거래는 ${bpConfig(G.state.config).minSh}주부터, 1주 단위로 해요.</p>
    <div class="glist">${TICKERS.map((t) => { const p = G.state.prices[t.id];
      return `<a class="grow" href="#/gspi/${t.id}">${logo(t)}<span class="gname"><b>${t.name}${live(t.id) ? ` <em class="glive ${live(t.id).stop ? 'stop' : ''}">${live(t.id).tag}</em>` : ''}</b><small>${C.esc(t.riotId)}${p ? ' · ' + C.esc(p.info.split(' · ')[0]) : ''}</small></span><span class="gpr"><b class="num">${p ? n(p.price) : '-'}</b>${p ? chg(change(t.id)) : '<small>가격 없음</small>'}</span></a>`; }).join('')}</div>
  </section>
  ${dashboard()}
    <section class="card"><h2>최근 거래</h2><p class="sub">누가 무엇을 사고팔았는지</p>
      ${G.state.trades.length ? G.state.trades.slice(0, 10).map((r) => ledgerRow(r, true)).join('') : '<p class="empty">아직 거래가 없어요</p>'}
    </section>
  <section class="card"><h2>BP 얻는 법</h2><p class="sub">BOOMSPERS POINT — 내전에 참가하면 자동으로 쌓여요. 전적 화면에서 경기마다 받은 포인트를 볼 수 있어요.</p>
    <div class="grules">${Object.entries(BP_KO).filter(([k]) => cfg[k]).map(([k, label]) => `<span><em>${label}</em><b class="num">+${n(cfg[k])}</b></span>`).join('')}</div>
    <p class="small muted" style="margin-top:10px">경기 종류별 배수: 협곡 ×${cfg.mult.sr} · 칼바람 ×${cfg.mult.aram} · 통계 제외 룰 ×${cfg.mult.none}${cfg.fee ? ` · 거래 수수료 ${(cfg.fee * 100).toFixed(1)}%` : ''}</p>
  </section>
  ${G.me?.pid ? `<section class="card"><h2>내 포인트 내역</h2><p class="sub">최근 100건</p>${G.me.ledger.length ? G.me.ledger.map((r) => ledgerRow(r)).join('') : '<p class="empty">아직 내역이 없어요</p>'}</section>` : ''}`;
}

function viewTicker(id) {
  const t = tk(id), p = G.state.prices[id];
  if (!t) return '<p class="empty">없는 종목이에요</p>';
  const c = change(id, RANGES[G.range][1] ? Date.now() - RANGES[G.range][1] : 0), h = G.me?.holdings?.[id], val = h ? Math.floor((h.sh * price(id)) / SHARE) : 0;
  const trades = G.state.trades.filter((r) => r.ticker === id).slice(0, 8);
  return `<a class="small muted" href="#/gspi">‹ 붐스닥</a>
  <section class="card">
    <div class="row" style="gap:10px">${logo(t)}<div><h2 style="margin:0">${t.name}</h2><p class="small muted">${C.esc(t.riotId)}</p></div></div>
    <p class="gtotal num">${p ? n(p.price) : '-'} <small>BP</small></p>
    <p>${p ? `${chg(c)} <span class="small muted">${RANGES[G.range][0]} 동안</span>` : ''}</p>
    ${p ? `<p class="small muted" style="margin-top:4px">${C.esc(p.info)}</p>` : ''}
    ${chart(id)}
    ${liq(id) ? `<p class="gliq small num">${liq(id).inv ? '인버스 · ' : ''}레버리지 <b>${liq(id).lev}배</b> · 솔랭 점수가 <b>${n(Math.max(0, liq(id).left))}점</b> 더 ${liq(id).inv ? '오르면' : '떨어지면'} 청산 (지금 ${n(liq(id).now)}점 → ${n(liq(id).at)}점)</p>` : ''}
    <div class="chips gr">${Object.entries(RANGES).map(([k, [label]]) => C.chip(G.range === k, 'grange', k, label)).join('')}</div>
    ${live(id) ? `<p class="gliq glv small ${live(id).stop ? 'stop' : ''}">${live(id).text}</p>` : ''}
    ${G.me?.pid ? `<div class="gbtns"><button class="gbuy" data-act="gbuy" data-id="${id}" ${p?.price ? '' : 'disabled'}>${live(id)?.stop ? '예약 사기' : '사기'}</button><button class="gsell" data-act="gsell" data-id="${id}" ${h ? '' : 'disabled'}>${live(id)?.stop ? '예약 팔기' : '팔기'}</button></div>
      ${live(id)?.stop ? '<p class="small muted" style="margin-top:8px">예약해 두면 게임이 끝나 가격이 바뀐 뒤 <b>그 새 가격</b>으로 자동으로 사고팔아요.</p>' : ''}${orders(id)}
      <p class="small muted" style="margin-top:8px">쓸 수 있는 BP <b class="num">${n(G.me.bal)}</b>${isOpen() ? '' : ` · ${openText()} 개장`}</p>` : `<div class="ghero" style="margin-top:14px"><span class="small muted">거래하려면 로그인해 주세요</span>${G.me ? '' : loginBtn()}</div>`}
  </section>
  ${h ? `<section class="card"><h2>내 주식</h2><div class="gsplit num" style="margin-top:8px"><span>가진 수량 <b>${sh(h.sh)}주</b></span><span>지금 가치 <b>${n(val)}</b></span><span>산 금액 <b>${n(h.cost)}</b></span><span>손익 <b class="${tone(val - h.cost)}">${sign(val - h.cost)} (${h.cost ? (((val - h.cost) / h.cost) * 100).toFixed(1) : '0.0'}%)</b></span></div></section>` : ''}
  ${board(id)}
  <section class="card"><h2>최근 거래</h2>${trades.length ? trades.map((r) => ledgerRow(r, true)).join('') : '<p class="empty">아직 거래가 없어요</p>'}</section>`;
}

// 내 예약: 기다리는 것(취소 가능)과 최근에 끝난 것
function orders(id) {
  const list = (G.me?.orders ?? []).filter((o) => o.ticker === id);
  if (!list.length) return '';
  const what = (o) => `${o.side === 'buy' ? '사기' : '팔기'} ${o.al ? '전부' : sh(o.shares) + '주'}`;
  const cond = (o) => (o.cmp ? `1주 ${n(o.lim)} BP ${o.cmp === 'ge' ? '이상' : '이하'}일 때만` : '');
  return `<div class="gord">${list.map((o) => o.st === 'wait'
    ? `<div class="gor"><span>⏰ <b>예약 ${what(o)}</b><small>${cond(o) ? `게임이 끝났을 때 가격이 ${cond(o)} 체결돼요 · 오늘 밤 12시 마감` : '게임이 끝나면 새 가격으로 체결돼요'}</small></span><button class="${C.btn('neutralWeak', 'small')}" data-act="gocancel" data-id="${o.id}">취소</button></div>`
    : o.st === 'done' ? `<div class="gor done"><span>✅ <b>예약 ${what(o)} 체결</b><small class="num">1주 ${n(o.price)} BP · ${when(o.dts)}</small></span></div>`
    : o.st === 'miss' ? `<div class="gor done"><span>➖ <b>예약 ${what(o)} 마감</b><small class="num">${cond(o) ? `조건(${cond(o)})이 안 맞은 채 ` : ''}밤 12시가 지나 끝났어요 · ${when(o.dts)}</small></span></div>`
    : `<div class="gor fail"><span>❌ <b>예약 ${what(o)} 실패</b><small>${C.esc(o.msg ?? '')} · ${when(o.dts)}</small></span></div>`).join('')}</div>`;
}

/* ---------- 종목토론방 ---------- */
const BD = {}; // 종목별 { at, posts, err }
async function loadBoard(id, force = false) {
  const b = (BD[id] ??= { at: 0, posts: null });
  if (!force && Date.now() - b.at < 20000) return;
  b.at = Date.now();
  try { b.posts = (await call('/gspi/board?ticker=' + id)).posts; b.err = ''; } catch (e) { b.err = e.message; b.posts ??= []; }
  if (location.hash.startsWith('#/gspi/' + id) && document.activeElement?.id !== 'bd-text') C.render();
  else if (C.$('#bd-list')) C.$('#bd-list').innerHTML = boardList(id);
}
function boardList(id) {
  const b = BD[id];
  if (!b?.posts) return '<p class="empty">불러오는 중…</p>';
  if (b.err && !b.posts.length) return '<p class="empty">토론방을 불러오지 못했어요</p>';
  const held = Object.fromEntries(G.state.holdings.filter((r) => r[1] === id).map((r) => [r[0], r[2]]));
  return b.posts.length ? b.posts.map((r) => `<div class="bd-row"><div class="bd-h"><b>${C.esc(pname(r.pid))}</b>${held[r.pid] ? `<span class="bd-own num">${sh(held[r.pid])}주 주주</span>` : ''}<span class="small muted num">${when(r.ts)}</span>${G.me && (G.me.admin || G.me.pid === r.pid) ? `<button class="bd-del" data-act="bdel" data-id="${id}|${r.id}" aria-label="지우기">지우기</button>` : ''}</div><p>${C.esc(r.text)}</p></div>`).join('') : '<p class="empty">아직 글이 없어요. 첫 글을 남겨보세요</p>';
}
function board(id) {
  loadBoard(id);
  return `<section class="card"><div class="row between"><h2>종목토론방</h2><button class="${C.btn('sm')}" data-act="bfresh" data-id="${id}">새로고침</button></div>
    ${G.me?.pid ? `<div class="bd-in"><input id="bd-text" data-id="${id}" maxlength="200" placeholder="${tk(id).name} 이야기를 남겨보세요 (200자)" value="${C.esc(G.draft ?? '')}" autocomplete="off"><button class="${C.btn('primary')}" data-act="bsend" data-id="${id}">올리기</button></div>` : `<p class="small muted" style="margin-top:6px">${G.me ? '내전 선수로 등록하면 글을 쓸 수 있어요' : '로그인하면 글을 쓸 수 있어요'}</p>`}
    <div id="bd-list">${boardList(id)}</div></section>`;
}
async function sendPost(id) {
  const text = (C.$('#bd-text')?.value ?? '').trim();
  if (!text) { C.toast('글을 적어주세요'); return; }
  if (G.busy) return; G.busy = true;
  try { BD[id] = { at: Date.now(), posts: (await call('/gspi/board', { ticker: id, text })).posts }; G.draft = ''; C.render(); }
  catch (e) { C.toast(e.message); }
  G.busy = false;
}
async function delPost(key) {
  const [id, pid] = key.split('|');
  try { BD[id] = { at: Date.now(), posts: (await call('/gspi/board', { del: +pid })).posts }; C.render(); C.toast('지웠어요'); } catch (e) { C.toast(e.message); }
}

export function view(sub) {
  if (!G.state) return `<p class="empty">${G.err ? `붐스닥을 불러오지 못했어요 (${C.esc(G.err)})` : '불러오는 중…'}</p>`;
  return sub ? viewTicker(sub) : viewHome();
}

/* ---------- 사고팔기 창 (1주 단위) ---------- */
const cfgNow = () => bpConfig(G.state?.config);
const isOpen = () => Date.now() >= cfgNow().open;
// 개장 시각은 어디서 보든 한국 시간으로 보여줘요
const openText = () => { const d = new Date(cfgNow().open + 9 * 3600e3); return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ${d.getUTCHours()}시${d.getUTCMinutes() ? ` ${d.getUTCMinutes()}분` : ''}`; };
const cost = (q, id) => { const c = Math.ceil(q * price(id)); return c + Math.round(c * cfgNow().fee); };
function maxQty() {
  const { id, side } = G.trade, p = price(id);
  if (side === 'sell') return Math.floor((G.me.holdings[id]?.sh ?? 0) / SHARE);
  let q = Math.floor(G.me.bal / (p * (1 + cfgNow().fee))); while (q > 0 && cost(q, id) > G.me.bal) q--;
  return q;
}
function tradeSheet() {
  const { id, side, reserve } = G.trade, t = tk(id), p = price(id), h = G.me.holdings[id], max = maxQty(), min = cfgNow().minSh;
  return `<h2>${t.name} ${reserve ? '예약 ' : ''}${side === 'buy' ? '사기' : '팔기'}</h2>
    ${reserve ? '<p class="gliq glv small" style="margin:8px 0 0;text-align:left">⏰ 지금은 게임 중이라 예약만 돼요. 게임이 끝나 가격이 바뀌면 <b>그 새 가격</b>으로 체결돼요 (아래 금액은 지금 가격 기준이라 달라질 수 있어요). 가격 조건을 적으면 게임이 끝났을 때 가격이 조건에 맞아야 체결되고, 안 맞으면 다음 게임이 끝날 때 다시 봐요 (오늘 밤 12시에 마감). 체결할 때 BP가 모자라면 예약은 실패해요.</p>' : ''}
    <p class="small muted" style="margin-top:4px">1주 <b class="num">${n(p)} BP</b> · ${side === 'buy' ? `쓸 수 있는 BP ${n(G.me.bal)} (최대 ${n(max)}주)` : `가진 주식 ${sh(h?.sh ?? 0)}주`}</p>
    <label class="gin"><input id="gamt" class="num" type="number" inputmode="numeric" min="${min}" max="${max}" step="1" placeholder="몇 주 ${side === 'buy' ? '살까요' : '팔까요'}?" autocomplete="off"><span>주</span></label>
    <div class="chips">${[1, 5, 10].map((k) => `<button class="gq" data-act="gadd" data-id="${k}">+${k}주</button>`).join('')}<button class="gq" data-act="gadd" data-id="max">${side === 'buy' ? '최대' : '전부'}</button></div>
    ${reserve ? `<div class="glim"><span class="small">가격 조건 <small class="muted">(비워 두면 무조건)</small></span><label class="gin"><input id="glim" class="num" type="number" inputmode="numeric" min="1" step="1" placeholder="예: ${n(p).replace(/,/g, '')}" autocomplete="off"><span>BP</span></label><select id="gcmp"><option value="le">이하일 때만</option><option value="ge">이상일 때만</option></select></div>` : ''}
    <p class="small muted num" id="gest" style="margin:10px 0 14px">최소 ${min}주부터, 1주 단위로 거래해요</p>
    <button class="${side === 'buy' ? 'gbuy' : 'gsell'} wide" data-act="gsend" id="gsend">${reserve ? '예약 ' : ''}${side === 'buy' ? '사기' : '팔기'}</button>`;
}
function estimate() {
  const el = C.$('#gamt'), out = C.$('#gest');
  if (!el || !G.trade) return;
  const q = Math.floor(+el.value || 0), { id, side } = G.trade, min = cfgNow().minSh;
  if (q < 1) out.textContent = `최소 ${min}주부터, 1주 단위로 거래해요`;
  else if (side === 'buy') out.innerHTML = `${n(q)}주 = <b>${n(cost(q, id))} BP</b>${cost(q, id) > G.me.bal ? ' · BP가 모자라요' : ` · 사고 나면 ${n(G.me.bal - cost(q, id))} BP 남아요`}`;
  else { const g = Math.floor(q * price(id)); out.innerHTML = `${n(q)}주 = <b>${n(g - Math.round(g * cfgNow().fee))} BP</b> 받아요`; }
}
function openTrade(id, side) {
  if (!isOpen()) { C.toast(`아직 개장 전이에요. ${openText()}에 열려요`); return false; }
  G.trade = { id, side, all: false, reserve: !!live(id)?.stop }; C.$('#sheet-content').innerHTML = tradeSheet(); C.$('#sheet').hidden = false; C.$('#gamt').focus(); return false;
}
async function sendTrade() {
  const q = Math.floor(+C.$('#gamt').value || 0), { id, side, all, reserve } = G.trade;
  if (!(side === 'sell' && all) && q < cfgNow().minSh) { C.toast(`최소 ${cfgNow().minSh}주부터 거래할 수 있어요`); return; }
  const lim = reserve ? Math.floor(+C.$('#glim')?.value || 0) : 0, cmp = C.$('#gcmp')?.value;
  if (lim < 0) { C.toast('가격 조건을 확인해 주세요'); return; }
  if (G.busy) return; G.busy = true; C.$('#gsend').disabled = true;
  try {
    const r = await call('/gspi/trade', { ticker: id, side, ...(reserve ? { reserve: true, ...(lim > 0 ? { cmp, lim } : {}) } : {}), ...(side === 'sell' && all ? { all: true } : { qty: q }) });
    Object.assign(G.me, { bal: r.bal, holdings: r.holdings, ledger: r.ledger, orders: r.orders ?? [] });
    C.$('#sheet').hidden = true; C.toast(r.reserved ? '예약했어요! 게임이 끝나면 새 가격으로 체결돼요' : side === 'buy' ? '샀어요!' : '팔았어요!');
    await load(true);
  } catch (e) { C.toast(e.message); if (C.$('#gsend')) C.$('#gsend').disabled = false; }
  G.busy = false;
}

/* ---------- 화면: 관리자 ---------- */
const localDT = (ts) => { const d = new Date(ts); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const field = (id, label, value, step = 1) => `<label class="afield"><span>${label}</span><input class="num" id="${id}" type="number" step="${step}" min="0" value="${value}"></label>`;
export function viewAdmin() {
  if (!G.state) return view();
  if (!G.me?.admin) return `<section class="card ghero"><div><h2>관리자 페이지</h2><p class="sub" style="margin:4px 0 0">정해 둔 디스코드 계정만 들어올 수 있어요. 디스코드에서 <code>/관리자</code> 를 치거나, 관리자 계정으로 로그인해 주세요.</p></div>${G.me ? `<button class="${C.btn('sm')}" data-act="glogout">다른 계정으로</button>` : loginBtn()}</section>`;
  const cfg = bpConfig(G.state.config), st = G.state.status, mc = mmrConfig(G.state.mmr), tab = G.atab ?? 'mmr';
  const people = [...C.S.players].sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  const head = `<section class="card ahead"><div><h2>🛠️ 관리자</h2><p class="sub" style="margin:2px 0 0">${C.esc(G.me.name ?? '')} 님으로 로그인했어요</p></div>
    <div class="chips">${[['mmr', '레이팅'], ['bp', '포인트'], ['price', '붐스닥 가격'], ['log', '전체 기록']].map(([k, label]) => C.chip(tab === k, 'atab', k, label)).join('')}</div></section>`;

  if (tab === 'price') return head + `<section class="card"><div class="row between"><h2>가격 (솔랭 점수)</h2><button class="${C.btn('sm')}" data-act="arefresh">지금 새로 받아오기</button></div>
    <p class="sub">1분마다 자동으로 받아와요. ${st ? `마지막 확인 ${when(st.ts)} · ${st.ok ? '정상' : '<b class="down">실패</b>'}` : '아직 확인한 적이 없어요'}</p>
    ${st && !st.ok ? `<p class="small" style="margin-bottom:10px">${Object.entries(st.errors).map(([k, v]) => `${C.esc(tk(k)?.name ?? '전체')}: ${C.esc(v)}`).join('<br>')}</p>` : ''}
    ${TICKERS.map((t) => `<div class="arow"><span>${logo(t)}<b>${t.name}</b><small class="muted">${C.esc(G.state.prices[t.id]?.info ?? '가격 없음')}${liq(t.id) ? ` · 청산까지 ${n(Math.max(0, liq(t.id).left))}점` : ''}</small></span><span class="row"><input class="num" id="ap-${t.id}" type="number" min="0" value="${price(t.id)}"><button class="${C.btn('sm')}" data-act="aprice" data-id="${t.id}">직접 정하기</button></span></div>`).join('')}
    <p class="small muted" style="margin-top:8px">가격을 직접 정하면 그 가격이 새 기준점이 되고, 그 뒤로는 솔랭 점수가 움직인 만큼만 (레버리지 배수로) 바뀌어요.</p>
  </section>
  <section class="card"><h2>거래 규칙</h2>
    <div class="agrid">${field('ac-fee', '거래 수수료 (%)', +(cfg.fee * 100).toFixed(2), 0.1)}${field('ac-lev', '붐스닥 레버리지 (배)', cfg.lev, 0.5)}${field('ac-min', '최소 거래 수량 (주)', cfg.minSh)}
      <label class="afield"><span>개장 시각</span><input id="ac-open" type="datetime-local" value="${localDT(cfg.open)}" style="width:auto"></label></div>
    <div class="row" style="margin-top:14px"><button class="${C.btn('primary')}" data-act="aconfig">저장</button></div>
  </section>`;

  if (tab === 'bp') return head + `<section class="card"><h2>사람별 포인트</h2><p class="sub">✏️ 를 누르면 그 사람에게 포인트를 주거나 뺄 수 있어요 (이벤트 상금 · 벌점).</p>
    <div class="atable">${people.filter((p) => !p.guest || G.state.balances[p.id]).sort((a, b) => (G.state.balances[b.id] ?? 0) - (G.state.balances[a.id] ?? 0)).map((p) => { const x = G.state.sums?.[p.id] ?? {};
      return `<div class="aline"><span class="an"><b>${C.esc(p.name)}</b><small>${p.guest ? '미등록' : C.esc(p.tier ?? '')}</small></span><span class="small muted num">내전 ${n(x.earn ?? 0)}${x.start ? ` · 시작 ${n(x.start)}` : ''}${x.admin ? ` · 관리자 ${sign(x.admin)}` : ''}</span><b class="num">${n(G.state.balances[p.id] ?? 0)} BP</b><button class="apen" data-act="abpedit" data-id="${p.id}" aria-label="${C.esc(p.name)} 포인트 고치기">✏️</button></div>`; }).join('')}</div>
  </section>
  <section class="card"><h2>포인트 규칙</h2><p class="sub">저장하면 지금까지의 모든 경기 포인트를 새 규칙으로 다시 계산해요.</p>
    <div class="agrid">${Object.entries(BP_KO).map(([k, label]) => field('ac-' + k, label, cfg[k])).join('')}
      ${field('ac-m-sr', '협곡 배수', cfg.mult.sr, 0.1)}${field('ac-m-aram', '칼바람 배수', cfg.mult.aram, 0.1)}${field('ac-m-none', '통계 제외 룰 배수', cfg.mult.none, 0.1)}${field('ac-start', '시작 포인트 (등록한 사람)', cfg.start, 100)}
      <label class="afield"><span>이 날부터 한 경기만 포인트</span><input id="ac-since" type="date" value="${new Date(cfg.since + 9 * 3600e3).toISOString().slice(0, 10)}" style="width:auto"></label></div>
    <div class="row" style="margin-top:14px"><button class="${C.btn('primary')}" data-act="aconfig">규칙 저장</button><button class="${C.btn()}" data-act="aresync">포인트만 다시 계산</button></div>
  </section>`;

  if (tab === 'log') return head + `<section class="card"><div class="row between"><h2>전체 기록</h2><button class="${C.btn('sm')}" data-act="aledger">${G.ledger ? '새로 고침' : '불러오기'}</button></div>
    ${G.ledger ? G.ledger.map((r) => ledgerRow(r, true)).join('') || '<p class="empty">기록이 없어요</p>' : '<p class="sub" style="margin:4px 0 0">모든 사람의 포인트 · 거래 기록 최근 300건</p>'}
  </section>`;

  // 레이팅: 사람 × 라인 표. 칸마다 지금 점수와 ✏️ (시작 점수 = 자체 티어 정하기)
  const cell = (p, pos) => { const x = C.S.mmr?.lane[pos][p.id], own = mc.seeds[p.id + '|' + pos] != null, v = x?.r ?? mmrSeed(p, pos, mc);
    return `<button class="acell ${own ? 'own' : ''} ${p.main === pos ? 'main' : p.sub === pos ? 'sub' : 'off'}" data-act="aseedit" data-id="${p.id}|${pos}" aria-label="${C.esc(p.name)} ${POS_KO[pos]} 고치기"><b class="num">${v}</b><small>${own ? '자체' : p.main === pos ? '주' : p.sub === pos ? '부' : ''}${x?.g ? ` ${x.g}판` : ''}</small><i>✏️</i></button>`; };
  return head + `<section class="card"><h2>사람별 레이팅</h2><p class="sub"><b>이름</b>을 누르면 그 사람의 <b>자체 티어</b>를 정할 수 있어요 (예: 에메랄드 → 다이아, 모든 라인 시작 점수가 같이 바뀌어요). 칸을 누르면 그 사람 · 그 라인의 <b>시작 점수</b>를 직접 정할 수 있어요. 직접 정한 칸은 <b class="own-tier">자체</b>로 표시되고, 레이팅 화면에도 "자체 티어"로 나와요. 숫자는 지금 점수예요 (경기를 하면 시작 점수에서 오르내려요).</p>
    <div class="mtable"><div class="mhead"><span>선수</span>${POS.map((k) => `<span>${POS_KO[k]}</span>`).join('')}</div>
      ${people.filter((p) => !p.guest).sort((a, b) => mmrSeed(b, b.main, mc) - mmrSeed(a, a.main, mc)).map((p) => `<div class="mline"><button class="an atier" data-act="atieredit" data-id="${p.id}" aria-label="${C.esc(p.name)} 자체 티어 고치기"><b>${C.esc(p.name)}</b><small>${mc.tiers[p.id] ? `<b class="own-tier">자체</b> ${C.esc(tierLabel(ownTier(p, mc)))}` : C.esc(p.tier ? tierLabel(p) : '티어 없음')} ✏️</small></button>${POS.map((k) => cell(p, k)).join('')}</div>`).join('')}</div>
  </section>
  <section class="card"><h2>레이팅 규칙</h2><p class="sub">저장하면 바로 모든 사람 화면에 새 규칙으로 다시 계산돼요 (기록은 그대로).</p>
    <div class="agrid">${Object.entries(MMR_KO).map(([k, label]) => `<label class="afield"><span>${label}</span><input class="num" id="am-${k}" type="number" value="${mc[k]}"></label>`).join('')}
      ${field('am-perf', '맞라인 지표 반영 (최대 %)', Math.round(mc.perf * 100))}
      <label class="afield"><span>이 날부터 한 경기만 반영</span><input id="am-since" type="date" value="${new Date(mc.since + 9 * 3600e3).toISOString().slice(0, 10)}" style="width:auto"></label>
      <label class="afield"><span>등급 기준 (상위 %, S+ S A B C)</span><input id="am-grades" value="${mc.grades.join(' ')}" style="width:150px"></label></div>
    <div class="row" style="margin-top:14px"><button class="${C.btn('primary')}" data-act="ammr">레이팅 규칙 저장</button></div>
  </section>`;
}
// ✏️ 로 여는 작은 창: 시작 점수(자체 티어) 정하기 / 포인트 주기 · 빼기
function openSheet(html, focus) { C.$('#sheet-content').innerHTML = html; C.$('#sheet').hidden = false; C.$(focus)?.focus(); return false; }
function seedSheet(key) {
  const [pid, pos] = key.split('|'), p = C.S.P[pid], mc = mmrConfig(G.state.mmr), own = mc.seeds[key] != null, base = mmrSeed(p, pos, { ...mc, seeds: {} });
  return openSheet(`<h2>${C.esc(p.name)} · ${POS_KO[pos]}</h2>
    <p class="small muted" style="margin-top:4px">솔랭 티어 기준 시작 점수 <b class="num">${base}</b>${own ? ` · 지금은 자체 티어 <b class="num">${mc.seeds[key]}</b>` : ''}</p>
    <label class="gin"><input id="as-val" class="num" type="number" inputmode="numeric" min="0" max="5000" value="${own ? mc.seeds[key] : base}" autocomplete="off"><span>점</span></label>
    <p class="small muted" style="margin:8px 0 12px">참고: 골드 1250 · 플래티넘 1400 안팎 · 에메랄드 1550~1660 · 다이아 1740~1810 · 마스터 1900 · 그랜드마스터 2050</p>
    ${C.S.mmr?.lane[pos]?.[pid]?.g ? `<p class="small muted" style="margin:0 0 12px">이 라인은 이미 ${C.S.mmr.lane[pos][pid].g}판을 했어요. 저장하면 <b>지금 점수</b>가 이 숫자가 되고, 다음 경기부터 다시 오르내려요.</p>` : ''}
    <button class="gbuy wide" data-act="aseed" data-id="${key}">자체 티어로 저장</button>
    ${own ? `<button class="${C.btn()} wide" style="margin-top:8px;width:100%" data-act="aseedoff" data-id="${key}">솔랭 티어 기준으로 되돌리기</button>` : ''}`, '#as-val');
}
function tierSheet(pid) {
  const p = C.S.P[pid], mc = mmrConfig(G.state.mmr), own = mc.tiers[pid], cur = ownTier(p, mc);
  const opt = (list, sel) => list.map((v) => `<option ${v === sel ? 'selected' : ''}>${v}</option>`).join('');
  return openSheet(`<h2>${C.esc(p.name)} 자체 티어</h2>
    <p class="small muted" style="margin-top:4px">솔랭 티어 <b>${C.esc(p.tier ? tierLabel(p) : '없음')}</b>${own ? ` · 지금은 자체 티어 <b>${C.esc(tierLabel(cur))}</b>` : ''}</p>
    <div class="row" style="margin:12px 0;gap:8px"><select id="at-tier" class="asel">${opt(Object.keys(TIER_SEED), cur.tier ?? '골드')}</select><select id="at-div" class="asel">${opt(['IV', 'III', 'II', 'I'], cur.division ?? 'IV')}</select></div>
    <p class="small muted" style="margin:0 0 12px">이 사람의 모든 라인 시작 점수가 이 티어 기준으로 바뀌어요 (부 포지션 · 그 밖 감점은 그대로 붙어요). 마스터 이상은 단계가 없어요. 라인 칸에서 숫자로 직접 정한 값이 있으면 그 칸은 그 숫자가 먼저예요.</p>
    <button class="gbuy wide" data-act="atier" data-id="${pid}">자체 티어로 저장</button>
    ${own ? `<button class="${C.btn()} wide" style="margin-top:8px;width:100%" data-act="atieroff" data-id="${pid}">솔랭 티어로 되돌리기</button>` : ''}`, '#at-tier');
}
function bpSheet(pid) {
  const p = C.S.P[pid];
  return openSheet(`<h2>${C.esc(p.name)} 포인트</h2><p class="small muted" style="margin-top:4px">지금 <b class="num">${n(G.state.balances[pid] ?? 0)} BP</b> · 빼려면 숫자 앞에 - 를 붙여요</p>
    <label class="gin"><input id="aa-amt" class="num" type="number" inputmode="numeric" placeholder="예: 1000 또는 -500" autocomplete="off"><span>BP</span></label>
    <input id="aa-memo" placeholder="이유 (예: 이벤트 상금)" maxlength="80" style="width:100%;margin:10px 0 12px">
    <button class="gbuy wide" data-act="aadjust" data-id="${pid}">적용</button>`, '#aa-amt');
}
async function admin(body, done) {
  if (G.busy) return; G.busy = true;
  try { const r = await call('/gspi/admin', body); if (body.action === 'ledger') G.ledger = r.rows; C.toast(done(r)); await load(true); }
  catch (e) { C.toast(e.message); }
  G.busy = false;
}
const val = (id) => C.$('#' + id).value;

export const ACT = {
  grange: (id) => { G.range = id; },
  gsort: (id) => { G.sort = id; },
  glogout: () => { G.token = ''; G.me = null; localStorage.removeItem(SKEY); },
  gbuy: (id) => openTrade(id, 'buy'),
  gsell: (id) => openTrade(id, 'sell'),
  gadd: (k) => { const el = C.$('#gamt'), max = maxQty(); el.value = k === 'max' ? max : Math.min(Math.max(max, 1), Math.floor(+el.value || 0) + +k);
    G.trade.all = G.trade.side === 'sell' && k === 'max'; estimate(); return false; },
  gsend: () => { sendTrade(); return false; },
  gocancel: (id) => { call('/gspi/order', { del: +id }).then((r) => { G.me.orders = r.orders ?? []; C.toast('예약을 취소했어요'); return load(true); }).catch((e) => C.toast(e.message)).finally(() => C.render()); return false; },
  bsend: (id) => { sendPost(id); return false; },
  bdel: (key) => { delPost(key); return false; },
  bfresh: (id) => { loadBoard(id, true); return false; },
  arefresh: () => { admin({ action: 'refresh' }, (r) => (r.ok ? '가격을 새로 받아왔어요' : '받아오지 못했어요: ' + Object.values(r.errors)[0])); return false; },
  aprice: (id) => { admin({ action: 'price', ticker: id, price: +val('ap-' + id) }, () => '가격을 바꿨어요'); return false; },
  aresync: () => { admin({ action: 'resync' }, (r) => `경기 포인트 ${r.rows}건을 다시 계산했어요`); return false; },
  aconfig: () => {
    const cur = bpConfig(G.state.config), has = (id) => !!C.$('#' + id); // 탭에 보이는 칸만 읽고, 나머지는 지금 값 그대로
    const config = { ...cur, mult: { ...cur.mult } };
    if (has('ac-m-sr')) { config.mult = { sr: +val('ac-m-sr'), aram: +val('ac-m-aram'), none: +val('ac-m-none') }; for (const k of Object.keys(BP_KO)) config[k] = +val('ac-' + k); config.start = +val('ac-start'); config.since = Date.parse(val('ac-since') + 'T00:00:00+09:00'); }
    if (has('ac-fee')) Object.assign(config, { fee: +val('ac-fee') / 100, lev: +val('ac-lev'), minSh: +val('ac-min'), open: new Date(val('ac-open')).getTime() || 0 });
    admin({ action: 'config', config }, (r) => `저장했어요 · 경기 포인트 ${r.rows}건 다시 계산`); return false;
  },
  ammr: () => {
    const mmr = { perf: +val('am-perf') / 100, since: Date.parse(val('am-since') + 'T00:00:00+09:00'), grades: val('am-grades').trim().split(/[\s,·]+/).map(Number) };
    for (const k of Object.keys(MMR_KO)) mmr[k] = +val('am-' + k);
    admin({ action: 'mmr', mmr }, () => '레이팅 규칙을 저장했어요'); return false;
  },
  atab: (id) => { G.atab = id; },
  aseedit: (key) => seedSheet(key),
  abpedit: (pid) => bpSheet(pid),
  atieredit: (pid) => tierSheet(pid),
  atier: (pid) => { const tier = val('at-tier'), division = val('at-div'); C.$('#sheet').hidden = true; admin({ action: 'mmrTier', pid, tier, division }, () => '자체 티어로 저장했어요'); return false; },
  atieroff: (pid) => { C.$('#sheet').hidden = true; admin({ action: 'mmrTier', pid, tier: null }, () => '솔랭 티어로 돌렸어요'); return false; },
  aseed: (key) => { const v = val('as-val'), [pid, pos] = key.split('|'); if (v === '') { C.toast('점수를 넣어주세요'); return false; }
    C.$('#sheet').hidden = true; admin({ action: 'mmrSeed', pid, pos, value: +v, g: C.S.mmr?.lane[pos]?.[pid]?.g ?? 0 }, () => '자체 티어로 저장했어요'); return false; },
  aseedoff: (key) => { const [pid, pos] = key.split('|'); C.$('#sheet').hidden = true; admin({ action: 'mmrSeed', pid, pos, value: null }, () => '솔랭 티어 기준으로 돌렸어요'); return false; },
  aadjust: (pid) => { const amount = +val('aa-amt'), memo = val('aa-memo'); if (!amount) { C.toast('포인트를 넣어주세요'); return false; }
    C.$('#sheet').hidden = true; admin({ action: 'adjust', pid, amount, memo }, (r) => `적용했어요 · 지금 ${n(r.bal)} BP`); return false; },
  aledger: () => { admin({ action: 'ledger' }, () => '불러왔어요'); return false; },
};

document.addEventListener('input', (ev) => { if (ev.target.id === 'gamt') { if (G.trade) G.trade.all = false; estimate(); } });
document.addEventListener('pointermove', hover);
document.addEventListener('pointerdown', hover);
