// 건스피(모의 투자)와 BP(BOOMSPERS POINT): 디스코드 로그인, 거래, 관리자, 가격 갱신.
// 포인트와 거래 기록은 bank.js(Durable Object)에 있고, 여기서는 누가 무엇을 할 수 있는지만 따져요.
import { CHARS, shopItem, couponPrice, TICKERS, rankPrice, rankLabel, matchBP, bpConfig, BP_DEFAULT, BP_KO, MMR, MMR_KO, mmrConfig, POS, TIER_SEED } from '../../js/core.js';

export const hasBank = (env) => !!env.BANK;
export async function bank(env, op, args = {}) {
  const r = await env.BANK.get(env.BANK.idFromName('main')).fetch('https://bank/', { method: 'POST', body: JSON.stringify({ op, ...args }) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error ?? '저장소 오류');
  return j;
}

/* ---------- 로그인 표식 (봇만 만들 수 있는 서명) ---------- */
const DAYS = 30;
async function hmac(env, text) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('gspi-session:' + env.DISCORD_TOKEN), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 40);
}
const same = (a, b) => { let d = a.length ^ b.length; for (let n = 0; n < a.length; n++) d |= a.charCodeAt(n) ^ (b.charCodeAt(n) || 0); return !d; };
export async function sessionToken(env, uid, seconds = DAYS * 86400) { const body = `${uid}.${Math.floor(Date.now() / 1000) + seconds}`; return `${body}.${await hmac(env, body)}`; }
export async function checkSession(env, token) {
  const [uid, exp, sig] = String(token ?? '').split('.');
  if (!/^\d{1,25}$/.test(uid ?? '') || !/^\d{9,11}$/.test(exp ?? '') || !sig || !env.DISCORD_TOKEN || +exp < Date.now() / 1000) return null;
  return same(await hmac(env, `${uid}.${exp}`), sig) ? uid : null;
}
// 공개하면 안 되는 캐릭터 파일(core.js 의 priv)을 받는 주소. 주소에 로그인 표식을 그대로 넣지 않으려고 따로 서명해요. 이틀 안에 못 쓰게 되고, 하루 동안은 같은 주소라 브라우저가 기억해 둬요
const MODEL_MIME = { json: 'application/json', moc3: 'application/octet-stream', png: 'image/png', webp: 'image/webp' };
export async function modelBase(env, uid, now = Date.now()) { const body = `${uid}.${(Math.floor(now / 86400e3) + 2) * 86400}`; return `/gspi/model/${body}.${await hmac(env, 'model:' + body)}/`; }
async function modelFile(env, path, cors) {
  const no = (status) => new Response(null, { status, headers: cors });
  const m = path.match(/^\/gspi\/model\/(\d{1,25})\.(\d{9,11})\.(\w{40})\/(\w+)\/((?:[\w.-]+\/)?[\w.-]+\.(\w+))$/);
  if (!m || !env.DISCORD_TOKEN || +m[2] < Date.now() / 1000 || !same(await hmac(env, `model:${m[1]}.${m[2]}`), m[3])) return no(403);
  if (!env.MODELS || !MODEL_MIME[m[6]] || !CHARS.some((c) => c.id === m[4] && c.priv)) return no(404);
  const file = await env.MODELS.get(`${m[4]}/${m[5]}`, 'stream');
  return file ? new Response(file, { headers: { ...cors, 'content-type': MODEL_MIME[m[6]], 'cache-control': 'private, max-age=86400' } }) : no(404);
}
export const isAdmin = (env, uid) => String(env.ADMIN_IDS ?? '').split(',').map((s) => s.trim()).filter(Boolean).includes(String(uid));

/* ---------- 경기에서 받는 포인트 ---------- */
export const getConfig = async (env) => bpConfig((await bank(env, 'kvGet', { k: 'config' })).v);
// matches 에 든 경기들의 포인트를 다시 계산해서 넣어요. all 이면 전체를 지우고 다시, 아니면 mids 경기만.
// players 를 주면 등록한 사람(미등록 제외)에게 시작 포인트도 챙겨줘요.
export async function syncEarn(env, matches, R, { mids = null, all = false, players = null } = {}) {
  const cfg = await getConfig(env);
  const start = players && cfg.start > 0 ? { amount: cfg.start, ts: cfg.since, pids: players.filter((p) => !p.guest).map((p) => p.id) } : null;
  const list = all ? matches : matches.filter((m) => mids.includes(m.id));
  const rows = list.flatMap((m) => matchBP(m, R, cfg).map((r) => ({ ...r, ref: m.id, ts: Date.parse(m.date) || Date.now() })));
  return bank(env, 'syncEarn', { mids: mids ?? [], rows, all, start });
}

/* ---------- 가격: 솔랭 점수 ---------- */
export async function refreshPrices(env) {
  const errors = {}, seen = {};
  const { lev } = hasBank(env) ? await getConfig(env) : { lev: 1 };
  if (!env.RIOT_API_KEY) errors.all = 'RIOT_API_KEY 가 없어요';
  else for (const t of TICKERS) {
    try {
      const key = t.of ?? t.id; // 인버스는 원래 종목과 같은 계정을 봐요
      const get = async (url) => {
        const r = await fetch(url, { headers: { 'X-Riot-Token': env.RIOT_API_KEY } });
        if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? 'Riot 키가 만료됐거나 권한이 없어요' : r.status === 404 ? '계정을 찾지 못했어요' : `Riot API 응답 ${r.status}`);
        return r.json();
      };
      let puuid = (await bank(env, 'kvGet', { k: 'puuid:' + key })).v;
      if (!puuid) {
        const [name, tag] = t.riotId.split('#');
        puuid = (await get(`https://asia.api.riotgames.com/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(name)}/${encodeURIComponent(tag)}`)).puuid;
        await bank(env, 'kvSet', { k: 'puuid:' + key, v: puuid });
      }
      const e = (seen[puuid] ??= await get(`https://kr.api.riotgames.com/lol/league/v4/entries/by-puuid/${puuid}`)).find((q) => q.queueType === 'RANKED_SOLO_5x5');
      if (!e) throw new Error('이번 시즌 솔랭 기록이 없어요');
      const rank = { tier: e.tier, rank: e.rank, lp: e.leaguePoints };
      if (!t.inv) await bank(env, 'kvSet', { k: 'games:' + key, v: e.wins + e.losses }); // 판수가 바뀌면 게임이 끝나 전적에 반영된 거예요 (거래 정지 풀기용)
      await bank(env, 'quote', { ticker: t.id, score: rankPrice(rank), lev, dir: t.inv ? -1 : 1, info: `${rankLabel(rank)} · ${e.wins}승 ${e.losses}패` });
    } catch (err) { errors[t.id] = err.message; }
  }
  const status = { ts: Date.now(), ok: !Object.keys(errors).length, errors };
  await bank(env, 'kvSet', { k: 'status', v: status });
  return status;
}

/* ---------- 게임 중 거래 정지 ---------- */
// 솔랭 게임이 시작되고 grace(5분)가 지나면 그 계정의 종목(인버스 포함)을 잠그고, 게임이 끝나 판수(승 + 패)가 바뀌어 가격이 갱신되면 풀어요.
// 판수가 안 바뀌는 경우(다시하기 등)는 게임이 끝난 걸 본 뒤 wait(15분)가 지나면 풀어요. (사용자 결정 2026-12-20)
// 상태 st: open = 거래 가능, early = 게임 시작 5분 안(거래 가능), game = 게임 중(정지), wait = 게임은 끝났고 가격 갱신 대기(정지)
export const LIVE = { grace: 5 * 60e3, wait: 15 * 60e3, queue: 420 };
export async function checkLive(env, key, now = Date.now()) {
  const kv = async (k) => (await bank(env, 'kvGet', { k })).v;
  let cur = (await kv('live:' + key)) ?? { st: 'open' };
  const set = async (o) => { await bank(env, 'kvSet', { k: 'live:' + key, v: o }); return o; };
  const puuid = await kv('puuid:' + key);
  if (!puuid || !env.RIOT_API_KEY) return cur;
  let g = null, err = null;
  try {
    const r = await fetch(`https://kr.api.riotgames.com/lol/spectator/v5/active-games/by-summoner/${puuid}`, { headers: { 'X-Riot-Token': env.RIOT_API_KEY } });
    if (r.ok) g = await r.json(); else if (r.status !== 404) err = `게임 중인지 확인 실패 (Riot API 응답 ${r.status})`;
  } catch (e) { err = '게임 중인지 확인 실패: ' + e.message; }
  if (err) return set({ ...cur, err, ts: now }); // 확인을 못 하면 지금 상태를 그대로 둬요
  if (g && g.gameQueueConfigId === LIVE.queue) {
    if (cur.gid !== g.gameId) {
      if (cur.st === 'game' || cur.st === 'wait') await refreshPrices(env); // 앞 게임 결과부터 가격에 넣어요
      const games = await kv('games:' + key);
      if ((cur.st === 'game' || cur.st === 'wait') && games != null && cur.games != null && games !== cur.games) await runOrders(env, key); // 앞 게임 결과가 가격에 들어갔으면 예약을 체결해요
      cur = { gid: g.gameId, games };
    }
    if (cur.games == null) cur.games = await kv('games:' + key); // 게임 중에는 판수가 아직 그대로라, 비어 있으면 지금 채워도 돼요
    const start = g.gameStartTime || 0; // 로딩 화면에서는 0
    return set({ gid: cur.gid, games: cur.games, st: start && now - start > LIVE.grace ? 'game' : 'early', start, ts: now });
  }
  if (cur.st === 'game' || cur.st === 'wait') {
    await refreshPrices(env);
    const games = await kv('games:' + key), ended = cur.ended ?? now;
    if ((games != null && cur.games != null && games !== cur.games) || now - ended > LIVE.wait) { await runOrders(env, key); return set({ st: 'open', ts: now }); }
    return set({ gid: cur.gid, games: cur.games, start: cur.start, st: 'wait', ended, ts: now });
  }
  return set({ st: 'open', ts: now });
}
// 예약 주문 체결: 거래가 다시 열릴 때 그 계정의 종목(인버스 포함)에 걸린 예약을 새 가격으로 한꺼번에 처리해요.
const keyTickers = (key) => TICKERS.filter((t) => (t.of ?? t.id) === key).map((t) => t.id);
async function runOrders(env, key) {
  try { return await bank(env, 'orderRun', { tickers: keyTickers(key), fee: (await getConfig(env)).fee }); }
  catch (e) { console.log('예약 체결 실패', key, e.message); }
}
const liveKeys = () => TICKERS.filter((t) => !t.inv).map((t) => t.id);
export async function liveAll(env) { return Object.fromEntries(await Promise.all(liveKeys().map(async (k) => [k, (await bank(env, 'kvGet', { k: 'live:' + k })).v ?? { st: 'open' }]))); }

/* ---------- 디스코드 로그인 (OAuth) ---------- */
async function authLogin(request, env) {
  const exp = Math.floor(Date.now() / 1000) + 600;
  const q = new URLSearchParams({ client_id: env.DISCORD_APP_ID, response_type: 'code', scope: 'identify', redirect_uri: new URL('/auth/callback', request.url).href, state: `${exp}.${await hmac(env, 'state.' + exp)}`, prompt: 'none' });
  return Response.redirect('https://discord.com/oauth2/authorize?' + q, 302);
}
async function authCallback(request, env) {
  const url = new URL(request.url), back = (hash) => Response.redirect(env.SITE_URL + hash, 302);
  const [exp, sig] = (url.searchParams.get('state') ?? '').split('.');
  if (!url.searchParams.get('code') || !/^\d{9,11}$/.test(exp ?? '') || +exp < Date.now() / 1000 || !same(await hmac(env, 'state.' + exp), sig ?? '')) return back('#/gspi?e=' + encodeURIComponent('로그인을 다시 시도해 주세요'));
  if (!env.DISCORD_CLIENT_SECRET) return back('#/gspi?e=' + encodeURIComponent('로그인 설정이 아직 끝나지 않았어요 (DISCORD_CLIENT_SECRET)'));
  const tok = await fetch('https://discord.com/api/v10/oauth2/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.DISCORD_APP_ID, client_secret: env.DISCORD_CLIENT_SECRET, grant_type: 'authorization_code', code: url.searchParams.get('code'), redirect_uri: url.origin + '/auth/callback' }) });
  const access = tok.ok ? (await tok.json()).access_token : null;
  const me = access ? await fetch('https://discord.com/api/v10/users/@me', { headers: { authorization: `Bearer ${access}` } }) : null;
  if (!me?.ok) return back('#/gspi?e=' + encodeURIComponent('디스코드 로그인에 실패했어요'));
  return back('#/gspi?s=' + (await sessionToken(env, (await me.json()).id)));
}

/* ---------- 사이트가 부르는 주소 ---------- */
const num = (v, min, max, int = true) => { const x = int ? Math.round(+v) : +v; if (!Number.isFinite(x) || x < min || x > max) throw new Error('숫자를 확인해 주세요'); return x; };
function cleanConfig(c) {
  const out = { mult: {} };
  for (const k of Object.keys(BP_KO)) out[k] = num(c?.[k] ?? BP_DEFAULT[k], 0, 100000);
  for (const k of Object.keys(BP_DEFAULT.mult)) out.mult[k] = num(c?.mult?.[k] ?? BP_DEFAULT.mult[k], 0, 10, false);
  out.fee = num(c?.fee ?? 0, 0, 0.2, false);
  out.lev = num(c?.lev ?? BP_DEFAULT.lev, 1, 20, false);
  out.minSh = num(c?.minSh ?? BP_DEFAULT.minSh, 1, 1000);
  out.open = num(c?.open ?? BP_DEFAULT.open, 0, 4e12);
  out.start = num(c?.start ?? BP_DEFAULT.start, 0, 1e6);
  out.since = num(c?.since ?? BP_DEFAULT.since, 0, 4e12);
  return out;
}

// 레이팅 규칙 (관리자 페이지에서 바꿔요). 계산은 사이트가 하고, 봇은 값만 맡아 둬요.
function cleanMMR(c, cur) {
  const lim = { kNew: [1, 200], k: [1, 200], placement: [0, 100], sub: [-2000, 2000], off: [-2000, 2000], minGames: [1, 50] }, out = {};
  for (const k of Object.keys(MMR_KO)) out[k] = num(c?.[k] ?? MMR[k], ...lim[k]);
  out.perf = num(c?.perf ?? MMR.perf, 0, 1, false);
  out.since = num(c?.since ?? MMR.since, 0, 4e12);
  const g = (c?.grades ?? MMR.grades).map((v) => num(v, 0, 100, false));
  if (g.length !== 5 || g.some((v, i) => i && v <= g[i - 1])) throw new Error('등급 기준은 점점 커지는 숫자 5개로 적어주세요 (예: 5 15 35 65 90)');
  return { ...out, grades: g, seeds: cur.seeds, seedG: cur.seedG, tiers: cur.tiers };
}

// deps = { read, loadAll }: 저장소(GitHub)의 선수 · 경기를 읽는 함수 (index.js 에서 받아요)
export async function handleGspi(request, env, deps) {
  const url = new URL(request.url), path = url.pathname;
  if (path === '/auth/login') return authLogin(request, env);
  if (path === '/auth/callback') return authCallback(request, env);
  const site = new URL(env.SITE_URL).origin, from = request.headers.get('origin') ?? '';
  const cors = { 'access-control-allow-origin': from === site || /^http:\/\/localhost(:\d+)?$/.test(from) ? from : site, 'access-control-allow-headers': 'content-type, authorization', 'access-control-allow-methods': 'GET, POST, OPTIONS', vary: 'origin' };
  const reply = (status, o) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors } });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (path.startsWith('/gspi/model/')) return request.method === 'GET' ? modelFile(env, path, cors) : reply(405, { error: 'GET 만 받아요' });
  if (!hasBank(env)) return reply(503, { error: '포인트 저장소가 아직 준비되지 않았어요' });
  try {
    if (path === '/gspi/state') return reply(200, { ...(await bank(env, 'state')), config: await getConfig(env), mmr: mmrConfig((await bank(env, 'kvGet', { k: 'mmr' })).v), live: await liveAll(env), grace: LIVE.grace, login: !!env.DISCORD_CLIENT_SECRET, ask: !!env.ANTHROPIC_API_KEY });
    // 종목토론방: 읽기는 누구나
    if (path === '/gspi/board' && request.method === 'GET') {
      const ticker = url.searchParams.get('ticker');
      if (!TICKERS.some((t) => t.id === ticker)) return reply(400, { error: '없는 종목이에요' });
      return reply(200, await bank(env, 'posts', { ticker }));
    }
    const uid = await checkSession(env, (request.headers.get('authorization') ?? '').replace(/^Bearer /, ''));
    if (!uid) return reply(401, { error: '로그인이 필요해요' });
    const admin = isAdmin(env, uid);
    const player = async () => (await deps.read(env, 'players')).data.find((p) => p.discordId === uid) ?? null;
    if (path === '/gspi/me') {
      const p = await player();
      return reply(200, { uid, admin, pid: p?.id ?? null, name: p?.name ?? null, ...(p ? await bank(env, 'me', { pid: p.id }) : { bal: 0, holdings: {}, ledger: [], orders: [] }) });
    }
    if (request.method !== 'POST') return reply(405, { error: 'POST 만 받아요' });
    const body = await request.json().catch(() => ({}));
    if (path === '/gspi/trade') {
      const p = await player();
      if (!p) return reply(403, { error: '내전 선수로 등록한 사람만 거래할 수 있어요. 디스코드에서 /등록 을 먼저 해주세요.' });
      if (!TICKERS.some((t) => t.id === body.ticker)) return reply(400, { error: '없는 종목이에요' });
      const { fee, minSh, open } = await getConfig(env);
      if (Date.now() < open) return reply(403, { error: `아직 개장 전이에요. ${new Date(open + 9 * 3600e3).toISOString().slice(5, 16).replace('-', '월 ').replace('T', '일 ')} 에 열려요.` });
      // 솔랭 게임 중에는 거래를 멈춰요 (게임 시작 5분까지만 가능). 버튼을 누른 지금 Riot 에 물어봐요.
      const tkr = TICKERS.find((t) => t.id === body.ticker), lv = await checkLive(env, tkr.of ?? tkr.id);
      // 정지 중에는 예약만 받아요 (reserve). 게임이 끝나 가격이 바뀌면 그 새 가격으로 체결돼요. 정지가 아니면 예약도 바로 체결.
      if ((lv.st === 'game' || lv.st === 'wait') && body.reserve === true) {
        const all = body.side === 'sell' && body.all === true, qty = all ? null : num(body.qty, 1, 1e6);
        if (!all && qty < minSh) return reply(400, { error: `최소 ${minSh}주부터 거래할 수 있어요` });
        return reply(200, { reserved: true, live: lv, ...(await bank(env, 'orderPut', { pid: p.id, ticker: body.ticker, side: body.side, ...(all ? { all } : { shares: qty * 1e6 }),
          ...(body.cmp === 'ge' || body.cmp === 'le' ? { cmp: body.cmp, lim: num(body.lim, 1, 1e9) } : {}) })) });
      }
      if (lv.st === 'game') return reply(423, { error: '지금 솔랭 게임 중이라 거래가 멈췄어요. 게임 시작 5분까지만 거래할 수 있고, 게임이 끝나 가격이 바뀌면 다시 열려요.', live: lv });
      if (lv.st === 'wait') return reply(423, { error: '게임이 방금 끝났어요. 가격이 새로 바뀌면 다시 열려요. 잠시 뒤에 다시 해주세요.', live: lv });
      // 1주 단위로만 거래해요 (qty = 몇 주). 팔 때 all 은 가진 걸 전부.
      const all = body.side === 'sell' && body.all === true, qty = all ? null : num(body.qty, 1, 1e6);
      if (!all && qty < minSh) return reply(400, { error: `최소 ${minSh}주부터 거래할 수 있어요` });
      return reply(200, await bank(env, 'trade', { pid: p.id, ticker: body.ticker, side: body.side, ...(all ? { all } : { shares: qty * 1e6 }), fee }));
    }
    if (path === '/gspi/shop') { // 상점: 사기 { buy: '캐릭터' | '캐릭터/옷', price: 화면에 보인 값, coupon: 'half' = 첫 구매 쿠폰으로 반값 } · 세우기 { set: '캐릭터', wear: '옷' | null } (set: null = 치우기). 가격은 서버의 목록으로만 정해요
      const p = await player();
      if (!p) return reply(403, { error: '내전 선수로 등록한 사람만 쓸 수 있어요' });
      const it = shopItem(body.buy ?? body.set);
      const half = body.coupon === 'half', cost = it && (half ? couponPrice(it.price) : it.price);
      if (body.buy != null && it && body.price !== cost) return reply(409, { error: '가격이 바뀌었어요. 새로고침하고 다시 해주세요.' }); // 예전 화면에 보이던 값과 다르게 빠지지 않게
      if (body.buy != null) return it ? reply(200, await bank(env, 'shopBuy', { pid: p.id, id: it.id, name: it.fit ? `${it.char.name} · ${it.name}` : it.name, price: cost, coupon: half })) : reply(400, { error: '없는 상품이에요' });
      if (body.set != null && (!it || it.fit)) return reply(400, { error: '없는 캐릭터예요' });
      if (body.wear != null && !shopItem(`${body.set}/${body.wear}`)) return reply(400, { error: '없는 옷이에요' });
      return reply(200, await bank(env, 'shopSet', { pid: p.id, id: it?.id ?? null, wear: body.wear }));
    }
    if (path === '/gspi/model') return (await player()) ? reply(200, { base: await modelBase(env, uid) }) : reply(403, { error: '내전 선수로 등록한 사람만 볼 수 있어요' });
    if (path === '/gspi/order') { // 예약 취소
      const p = await player();
      if (!p) return reply(403, { error: '내전 선수로 등록한 사람만 쓸 수 있어요' });
      return reply(200, await bank(env, 'orderDel', { pid: p.id, id: num(body.del, 1, 1e12) }));
    }
    // 종목토론방: 쓰기는 등록한 선수만, 지우기는 쓴 사람이나 관리자
    if (path === '/gspi/board') {
      const p = await player();
      if (body.del != null) return reply(200, await bank(env, 'postDel', { id: num(body.del, 1, 1e12), pid: p?.id ?? '', admin }));
      if (!p) return reply(403, { error: '내전 선수로 등록한 사람만 글을 쓸 수 있어요. 디스코드에서 /등록 을 먼저 해주세요.' });
      if (!TICKERS.some((t) => t.id === body.ticker)) return reply(400, { error: '없는 종목이에요' });
      const text = String(body.text ?? '').replace(/\s+/g, ' ').trim();
      if (!text) return reply(400, { error: '글을 적어주세요' });
      if (text.length > 200) return reply(400, { error: '200자까지 쓸 수 있어요' });
      return reply(200, await bank(env, 'post', { ticker: body.ticker, pid: p.id, text }));
    }
    if (path === '/gspi/admin') {
      if (!admin) return reply(403, { error: '관리자만 쓸 수 있어요' });
      const a = body.action;
      const resync = async () => { const all = await deps.loadAll(env); return syncEarn(env, all.matches, all.R, { all: true, players: all.players }); };
      if (a === 'config') {
        const before = (await getConfig(env)).lev, next = cleanConfig(body.config);
        await bank(env, 'kvSet', { k: 'config', v: next });
        // 레버리지를 바꾸면 가격이 갑자기 튀지 않게 지금 가격을 새 기준점으로 삼아요
        if (next.lev !== before) for (const t of TICKERS) await bank(env, 'rebase', { ticker: t.id }).catch(() => {});
        return reply(200, { config: await getConfig(env), ...(await resync()) });
      }
      if (a === 'mmr' || a === 'mmrSeed' || a === 'mmrTier') {
        const cur = mmrConfig((await bank(env, 'kvGet', { k: 'mmr' })).v);
        let next;
        if (a === 'mmr') next = cleanMMR(body.mmr, cur);
        else if (a === 'mmrTier') { // 자체 기본 티어: 그 사람의 모든 라인 시작 점수가 이 티어 기준으로 바뀌어요
          if (!/^[\w-]{1,40}$/.test(String(body.pid ?? ''))) throw new Error('사람을 골라주세요');
          const tiers = { ...cur.tiers };
          if (body.tier == null) delete tiers[body.pid];
          else {
            if (!(body.tier in TIER_SEED)) throw new Error('티어를 골라주세요');
            const hasDiv = !['마스터', '그랜드마스터', '챌린저'].includes(body.tier);
            if (hasDiv && !['IV', 'III', 'II', 'I'].includes(body.division)) throw new Error('단계를 골라주세요');
            tiers[body.pid] = { tier: body.tier, division: hasDiv ? body.division : '' };
          }
          next = { ...cur, tiers };
        } else {
          if (!POS.includes(body.pos) || !/^[\w-]{1,40}$/.test(String(body.pid ?? ''))) throw new Error('사람과 라인을 골라주세요');
          const seeds = { ...cur.seeds }, key = body.pid + '|' + body.pos;
          const seedG = { ...cur.seedG }; delete seedG[key];
          if (body.value == null) delete seeds[key]; else { seeds[key] = num(body.value, 0, 5000); if (body.g > 0) seedG[key] = num(body.g, 0, 100000); }
          next = { ...cur, seeds, seedG };
        }
        await bank(env, 'kvSet', { k: 'mmr', v: next });
        return reply(200, { mmr: next });
      }
      if (a === 'resync') return reply(200, await resync());
      if (a === 'adjust') return reply(200, await bank(env, 'adjust', { pid: String(body.pid ?? ''), amount: num(body.amount, -1e7, 1e7), memo: body.memo, by: uid }));
      if (a === 'refresh') return reply(200, await refreshPrices(env));
      if (a === 'price') { if (!TICKERS.some((t) => t.id === body.ticker)) throw new Error('없는 종목이에요'); return reply(200, await bank(env, 'rebase', { ticker: body.ticker, price: num(body.price, 1, 1000000), info: '관리자가 직접 입력' })); }
      if (a === 'ledger') return reply(200, await bank(env, 'ledger', { limit: 300 }));
      return reply(400, { error: '모르는 요청이에요' });
    }
    return reply(404, { error: '없는 주소예요' });
  } catch (e) { return reply(String(e.message).startsWith('GitHub') ? 502 : 400, { error: e.message }); }
}

// 1분마다: 가격 갱신 · 게임 중 확인 (사용자 결정 2026-12-20). 포인트 챙기기 · 결과표 다시 채우기는 10분에 한 번만.
const FILL_VER = 2;
export async function onCron(env, deps, at) {
  if (!hasBank(env)) return;
  const slow = !at || new Date(at).getUTCMinutes() % 10 === 0;
  if (!(await bank(env, 'kvGet', { k: 'giftAdmin1' })).v) { // 한 번만: 관리자가 시험해 보게 상점 상품을 모두 줘요 (사용자 요청 2027-01-02)
    try {
      const items = CHARS.flatMap((c) => [c.id, ...(c.fits ?? []).map((f) => `${c.id}/${f.id}`)]);
      for (const p of (await deps.read(env, 'players')).data.filter((x) => x.discordId && isAdmin(env, x.discordId))) console.log('상품 주기', JSON.stringify(await bank(env, 'shopGift', { pid: p.id, items, memo: '관리자 시험용' })));
      await bank(env, 'kvSet', { k: 'giftAdmin1', v: Date.now() });
    } catch (e) { console.log('상품 주기 실패', e.message); }
  }
  if (!slow) { /* 빠른 갱신만 */ } else if (!(await bank(env, 'kvGet', { k: 'earnInit4' })).v) {
    const all = await deps.loadAll(env);
    await syncEarn(env, all.matches, all.R, { all: true, players: all.players });
    await bank(env, 'kvSet', { k: 'earnInit4', v: Date.now() });
  } else { // 새로 등록한 사람에게 시작 포인트 챙겨주기
    try { await syncEarn(env, [], {}, { mids: [], players: (await deps.read(env, 'players')).data }); } catch (e) { console.log('시작 포인트 반영 실패', e.message); }
  }
  // 새 통계 항목을 추가하면 FILL_VER 를 올려요. 그러면 보관한 결과표에서 한 번 다시 뽑아 전적에 채워요.
  if (slow && deps.refill && (await bank(env, 'kvGet', { k: 'rawFill' })).v !== FILL_VER) {
    try { const r = await deps.refill(env); await bank(env, 'kvSet', { k: 'rawFill', v: FILL_VER }); console.log('결과표 다시 채우기', JSON.stringify(r)); } catch (e) { console.log('결과표 다시 채우기 실패', e.message); }
  }
  await refreshPrices(env);
  for (const k of liveKeys()) { try { const lv = await checkLive(env, k); if (lv.st !== 'game' && lv.st !== 'wait') await bank(env, 'orderExpire', { tickers: keyTickers(k) }); } catch (e) { console.log('게임 중 확인 실패', k, e.message); } }
}
