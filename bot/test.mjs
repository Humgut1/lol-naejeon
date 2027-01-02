// 봇 스모크 테스트: 디스코드·GitHub 를 흉내 내서 요청 흐름 전체를 돌려봐요. `node test.mjs`
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import worker from './src/index.js';
import { Bank } from './src/bank.js';
import { DatabaseSync } from 'node:sqlite';
import { rankPrice, matchBP } from '../js/core.js';
import { POS, riotNorm } from '../js/core.js';

const { publicKey, privateKey } = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']);
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const env = { GITHUB_REPO: 'o/r', GITHUB_BRANCH: 'main', GITHUB_TOKEN: 't', SITE_URL: 'https://example.test/', DISCORD_PUBLIC_KEY: hex(await crypto.subtle.exportKey('raw', publicKey)) };

// 가짜 GitHub: 메모리 안의 파일 세 개
const files = {};
// 선수·경기는 테스트용 샘플(fixtures), 룰은 실제 파일을 써요
for (const f of ['players', 'matches', 'rulesets']) files[f] = { text: readFileSync(new URL(f === 'rulesets' ? '../data/rulesets.json' : `./fixtures/${f}.json`, import.meta.url), 'utf8'), sha: 1 };
const players = JSON.parse(files.players.text);
players.slice(0, 10).forEach((p, n) => (p.discordId = String(1000 + n)));
files.players.text = JSON.stringify(players);
const patches = [];
let claude = () => { throw new Error('Claude 를 부르면 안 되는 곳이에요'); }; // /질문 테스트에서 바꿔 끼워요
globalThis.fetch = async (url, init = {}) => {
  url = String(url);
  if (url.startsWith('https://discord.com/')) { patches.push(JSON.parse(init.body)); return new Response('{}'); }
  if (url.includes('api.riotgames.com')) {
    assert.equal(init.headers['X-Riot-Token'], 'riot-key');
    if (url.includes('/accounts/by-riot-id/')) return url.includes(encodeURIComponent('없는사람')) ? new Response('{}', { status: 404 }) : new Response(JSON.stringify({ puuid: 'PU', gameName: 'Hide on bush', tagLine: 'KR1' }));
    if (url.includes('/league/v4/entries/by-puuid/PU')) return new Response(JSON.stringify([{ queueType: 'RANKED_FLEX_SR', tier: 'GOLD', rank: 'I' }, { queueType: 'RANKED_SOLO_5x5', tier: 'EMERALD', rank: 'II' }]));
    if (url.includes('/champion-masteries/by-puuid/PU/top')) return new Response(JSON.stringify([{ championId: 103 }, { championId: 64 }]));
  }
  if (url.startsWith('https://api.anthropic.com/')) return claude(JSON.parse(init.body), new Headers(init.headers));
  if (url.includes('ddragon')) return new Response(JSON.stringify(url.endsWith('versions.json') ? ['1.0.0'] : { data: { Ahri: { key: '103', name: '아리' }, LeeSin: { key: '64', name: '리 신' } } }));
  const f = files[url.match(/data\/(\w+)\.json/)[1]];
  if (init.method === 'PUT') {
    const b = JSON.parse(init.body);
    if (b.sha !== f.sha) return new Response('{}', { status: 409 });
    f.text = Buffer.from(b.content, 'base64').toString('utf8'); f.sha++;
    return new Response('{}');
  }
  return new Response(JSON.stringify({ sha: f.sha, content: Buffer.from(f.text).toString('base64').replace(/(.{60})/g, '$1\n') }));
};

// 가짜 포인트 저장소: Durable Object 대신 메모리 SQLite
const db = new DatabaseSync(':memory:');
const bankObj = new Bank({ storage: { sql: { exec: (q, ...b) => { const rows = db.prepare(q).all(...b).map((r) => ({ ...r })); return { toArray: () => rows }; } } } });
env.BANK = { idFromName: () => 'main', get: () => ({ fetch: (u, init) => bankObj.fetch(new Request(u, init)) }) };
const bankOp = async (op, a = {}) => (await env.BANK.get().fetch('https://bank/', { method: 'POST', body: JSON.stringify({ op, ...a }) })).json();

const pending = [];
const ctx = { waitUntil: (p) => pending.push(p) };
async function send(i, sign = true) {
  const body = JSON.stringify({ application_id: 'app', token: 'tok', member: { user: { id: '1000', username: 'tester' } }, ...i });
  const ts = String(Date.now());
  const sig = sign ? hex(await crypto.subtle.sign('Ed25519', privateKey, new TextEncoder().encode(ts + body))) : '00'.repeat(64);
  const r = await worker.fetch(new Request('https://bot.test/', { method: 'POST', body, headers: { 'x-signature-ed25519': sig, 'x-signature-timestamp': ts } }), env, ctx);
  const out = r.status === 200 ? await r.json() : { status: r.status };
  await Promise.all(pending.splice(0));
  return out;
}
const count = () => JSON.parse(files.matches.text).length;
const before = count();

assert.equal((await send({ type: 1 }, false)).status, 401);
assert.equal((await send({ type: 1 })).type, 1);

let r = await send({ type: 2, data: { name: '내전', options: [{ name: '룰', value: 'standard' }] } });
assert.equal(r.data.components[0].components[0].custom_id, 'pick|standard');

r = await send({ type: 3, data: { custom_id: 'pick|standard', values: ['1000', '1001', '9999', '1003'] } });
assert.match(r.data.content, /등록하지 않은.*<@9999>/s);
r = await send({ type: 3, data: { custom_id: 'pick|standard', values: ['1000', '1001', '1002'] } });
assert.match(r.data.content, /짝수/);

const ten = players.slice(0, 10).map((p) => p.discordId);
r = await send({ type: 3, data: { custom_id: 'pick|standard', values: ten } });
assert.equal(r.type, 4);
console.log(r.data.content, '\n');
// 승패 버튼은 없어요 (리플레이로만 기록). 다시 짜기만 남아요.
const [re] = r.data.components[0].components;
assert.equal(r.data.components[0].components.length, 1); assert.ok(re.custom_id.startsWith('re|') && re.custom_id.length <= 100, 'custom_id 길이');
assert.match(r.data.content, /리플레이로만 기록/);
assert.match(r.data.content, /레이팅 차 — 팀 평균 \d+ · 미드\+정글 \d+ · 원딜\+서폿 \d+ · 탑 \d+/, '라인별 레이팅으로 팀을 짜요');
const msg = { id: '555', content: r.data.content };

r = await send({ type: 3, message: msg, data: { custom_id: re.custom_id } });
assert.equal(r.type, 7); assert.match(r.data.content, /2안/);

// 예전 글에 남아 있는 승패 버튼을 눌러도 기록하지 않아요
r = await send({ type: 3, message: msg, data: { custom_id: `w|red|standard|1|${ten.join(',')}` } });
assert.match(r.data.content, /리플레이/); assert.equal(count(), before);

for (const rule of ['aram', 'random-pos', 'offrole', 'captain']) {
  r = await send({ type: 3, data: { custom_id: `pick|${rule}`, values: ten } });
  assert.equal(r.type, 4, rule);
  if (rule === 'captain') console.log(r.data.content, '\n');
}

r = await send({ type: 2, data: { name: '등록', options: [{ name: '티어', value: '골드' }, { name: '주포지션', value: 'MID' }, { name: '부포지션', value: 'TOP' }] }, member: { nick: '새친구', user: { id: '7777', username: 'newbie' } } });
assert.equal(r.type, 5);
const added = JSON.parse(files.players.text).at(-1);
assert.deepEqual([added.id, added.name, added.tier, added.discordId, added.main], ['p' + String(players.length + 1).padStart(2, '0'), '새친구', '골드', '7777', 'MID']);
console.log(patches.at(-1).content);
r = await send({ type: 2, data: { name: '등록', options: [{ name: '티어', value: '다이아' }, { name: '주포지션', value: 'ADC' }, { name: '부포지션', value: 'SUP' }] }, member: { nick: '새친구', user: { id: '7777', username: 'newbie' } } });
const upd = JSON.parse(files.players.text).at(-1);
assert.deepEqual([JSON.parse(files.players.text).length, upd.tier, upd.main], [players.length + 1, '다이아', 'ADC']);

// Riot 자동 조회
env.RIOT_API_KEY = 'riot-key';
const reg = (options, id) => send({ type: 2, data: { name: '등록', options: [{ name: '주포지션', value: 'MID' }, { name: '부포지션', value: 'TOP' }, ...options] }, member: { nick: '자동', user: { id, username: 'auto' } } });
await reg([{ name: '롤닉네임', value: 'hide on bush#kr1' }], '8888');
let auto = JSON.parse(files.players.text).at(-1);
assert.deepEqual([auto.tier, auto.division, auto.champs, auto.riotId], ['에메랄드', 'II', ['아리', '리 신'], 'Hide on bush#KR1']);
console.log(patches.at(-1).content);
await reg([{ name: '롤닉네임', value: 'hide on bush#kr1' }, { name: '티어', value: '골드' }], '8888');
auto = JSON.parse(files.players.text).at(-1);
assert.deepEqual([auto.tier, auto.division, auto.champs.length], ['골드', undefined, 2]);
await reg([{ name: '롤닉네임', value: '없는사람#KR1' }], '9990');
assert.match(patches.at(-1).content, /티어를 알 수 없어요[\s\S]*찾지 못했어요/);
await reg([{ name: '롤닉네임', value: '태그없음' }, { name: '티어', value: '실버' }], '9991');
assert.match(patches.at(-1).content, /등록 완료[\s\S]*자동 조회 실패/);
await reg([], '9992');
assert.match(patches.at(-1).content, /티어를 알 수 없어요/);

// 모집: 참가 · 대기 · 취소 · 노쇼 빼기 · 팀 짜기
const press = (custom_id, message, uid, values) => send({ type: 3, data: { custom_id, ...(values ? { values } : {}) }, message, member: { user: { id: uid, username: 'u' + uid } } });
r = await send({ type: 2, data: { name: '모집', options: [{ name: '시간', value: '오늘 <@1> 10시' }] } });
assert.match(r.data.content, /내전 모집\*\* · 오늘 1 10시 · ⚔️ 일반 내전\n모집한 사람 <@1000>\n\n\*\*참가 1\/10\*\*\n1\. <@1000>/);
let board = { id: '777', content: r.data.content };
for (let n = 1; n < 10; n++) { r = await press('j|standard', board, String(1000 + n)); assert.equal(r.type, 7); board = { id: '777', content: r.data.content }; }
assert.match(board.content, /참가 10\/10/);
r = await press('j|standard', board, '1003'); assert.match(r.data.content, /이미 참가/);
r = await press('j|standard', board, '4242'); assert.match(r.data.content, /등록/);
r = await press('j|standard', board, '8888'); assert.match(r.data.content, /대기 1명\*\*\n1\. <@8888>/); board = { id: '777', content: r.data.content };
const nPatch = patches.length;
// 노쇼 빼기는 마감한 뒤에, 모집한 사람만
r = await press('k|standard', board, '1000', ['1002']); assert.match(r.data.content, /마감한 뒤/);
r = await press('cl|standard', board, '1003'); assert.match(r.data.content, /모집한 사람만/);
r = await press('cl|standard', board, '1000'); assert.equal(r.type, 7); assert.match(r.data.content, /🔒 마감\n모집한 사람 <@1000>/); assert.equal(r.data.components[1].components[0].custom_id, 'k|standard'); board = { id: '777', content: r.data.content };
r = await press('j|standard', board, '1002'); assert.match(r.data.content, /마감된/);
r = await press('k|standard', board, '1003', ['1002']); assert.match(r.data.content, /모집한 사람만/);
r = await press('k|standard', board, '1000', ['1002']); board = { id: '777', content: r.data.content };
r = await press('op|standard', board, '1000'); assert.doesNotMatch(r.data.content, /마감/); assert.equal(r.data.components.length, 1); board = { id: '777', content: r.data.content };
assert.match(board.content, /참가 10\/10/); assert.doesNotMatch(board.content, /1002|대기/);
await Promise.all(pending.splice(0));
assert.deepEqual(patches.at(-1).allowed_mentions, { users: ['8888'] }); assert.equal(patches.length, nPatch + 1);
r = await press('l|standard', board, '1002'); assert.match(r.data.content, /명단에 없는/);
r = await press('l|standard', board, '1001'); board = { id: '777', content: r.data.content }; assert.match(board.content, /참가 9\/10/);
r = await press('go|standard', board, '1000'); assert.match(r.data.content, /짝수/);
r = await press('j|standard', board, '1001'); board = { id: '777', content: r.data.content };
r = await press('go|standard', board, '1000'); assert.equal(r.type, 4); assert.match(r.data.content, /🟦 \*\*블루/); assert.match(r.data.content, /자동/);
console.log(board.content);

// 리플레이 등록
const post = async (body, e = env) => { const res = await worker.fetch(new Request('https://bot.test/replay', { method: 'POST', headers: { origin: 'http://localhost:4173', 'content-type': 'application/json' }, body: JSON.stringify(body) }), e, ctx); return { status: res.status, cors: res.headers.get('access-control-allow-origin'), ...(await res.json()) }; };
const roster = JSON.parse(files.players.text);
const nine = roster.filter((p) => p.discordId).slice(0, 9).map((p, n) => ({ ...p, riotId: p.riotId ?? `테스트${n}#KR1` }));
files.players.text = JSON.stringify(roster.map((p) => nine.find((t) => t.id === p.id) ?? p));
const replayPlayers = [...nine.map((p) => p.riotId.toUpperCase()), '처음 온 사람#KR1'].map((riotId, n) => ({ side: n < 5 ? 'blue' : 'red', win: n >= 5, pos: POS[n % 5], champion: '아리', riotId, puuid: `00000000-0000-0000-0000-00000000000${n}`,
  k: n, d: 2, a: 3, dmg: 10000 + n * 1000, taken: 30000 - n * 1000, heal: n === 4 ? 5000 : 0, cs: 100, gold: 9000, vision: 20, multi: n === 9 ? 5 : 1 }));
const replayM = { gameId: '8504026696', date: new Date().toISOString(), duration: 1740, ruleset: 'standard', players: replayPlayers };
env.DISCORD_TOKEN = 'bot-token';
r = await send({ type: 2, data: { name: '리플레이' } });
assert.equal(r.data.flags, 64);
const ticket = r.data.components[0].components[0].url.split('?t=')[1];
assert.match(ticket, /^1000\.\d+\.[0-9a-f]{40}$/);
assert.equal((await post({ match: replayM })).status, 401);
assert.equal((await post({ ticket: ticket.replace(/^1000/, '2000'), match: replayM })).status, 401);
assert.equal((await post({ ticket: ticket.slice(0, -1) + (ticket.endsWith('0') ? '1' : '0'), match: replayM })).status, 401);
const oldBody = `1000.${Math.floor(Date.now() / 1000) - 60}`;
assert.match((await post({ ticket: oldBody + '.' + 'a'.repeat(40), match: replayM })).error, /만료/);
env.RESULT_WEBHOOK = 'https://discord.com/api/webhooks/1/x';
assert.equal((await post({ ticket, match: { ...replayM, players: replayPlayers.slice(1) } })).status, 400);
assert.equal((await post({ ticket, match: { ...replayM, players: replayPlayers.map((p) => ({ ...p, win: true })) } })).status, 400);
const nBefore = JSON.parse(files.matches.text).length;
const rawRows = replayPlayers.map((p, n) => ({ NAME: 'n' + n, PUUID: 'secret' + n, RIOT_ID_GAME_NAME: 'g' + n, CHAMPIONS_KILLED: String(n), SOLO_THING: n }));
let upRes = await post({ ticket, match: replayM, raw: rawRows });
{ // 보관한 원본에서 새 항목 다시 채우기: 수치만 바뀌고 날짜 · 선수는 그대로
  const { refill } = await import('./src/index.js');
  const full = replayPlayers.map((p) => ({ TEAM: p.side === 'blue' ? '100' : '200', WIN: p.win ? 'Win' : 'Fail', RIOT_ID_GAME_NAME: p.riotId.split('#')[0], RIOT_ID_TAG_LINE: p.riotId.split('#')[1] ?? '', PUUID: p.puuid,
    CHAMPIONS_KILLED: p.k, NUM_DEATHS: p.d, ASSISTS: p.a, TOTAL_DAMAGE_DEALT_TO_CHAMPIONS: p.dmg, TOTAL_TIME_SPENT_DEAD: '123', Missions_GoldFromTurretPlatesTaken: '450', Missions_TakedownsBefore15Min: '3', NEUTRAL_MINIONS_KILLED: '7', Missions_TakedownEpicMonsters: '2', PLAYER_AUGMENT_1: '0' }));
  await bankOp('rawPut', { gid: replayM.gameId, json: JSON.stringify(full) });
  const keepText = files.matches.text;
  const beforeM = JSON.parse(files.matches.text).find((m) => m.id === 'r' + replayM.gameId);
  const r = await refill(env); assert.deepEqual([r.done, r.changed, r.skipped], [1, true, []]);
  const afterM = JSON.parse(files.matches.text).find((m) => m.id === 'r' + replayM.gameId), e0 = afterM.teams.blue[0];
  assert.deepEqual([e0.dead, e0.plate, e0.early, e0.augs], [123, 450, 3, undefined]);
  assert.deepEqual([afterM.date, afterM.winner, afterM.teams.blue.map((e) => e.player)], [beforeM.date, beforeM.winner, beforeM.teams.blue.map((e) => e.player)]);
  assert.equal((await refill(env)).changed, false, '두 번 돌려도 그대로');
  await bankOp('rawPut', { gid: replayM.gameId, json: JSON.stringify(rawRows) }); files.matches.text = keepText; // 가짜 원본이라 되돌려 둬요
}
{ // 결과표 원본 보관: 목록과 항목 보기 (닉네임 · 계정 ID는 안 보여요)
  const get = async (q) => { const r = await worker.fetch(new Request('https://bot.test/replay/keys' + q), env, ctx); return { status: r.status, ...(await r.json()) }; };
  assert.deepEqual((await get('?list=1')).gids, [replayM.gameId]);
  const k = await get('?gid=' + replayM.gameId);
  assert.deepEqual(Object.keys(k.keys), ['CHAMPIONS_KILLED', 'SOLO_THING']); assert.equal(k.keys.SOLO_THING[3], 3); assert.equal(k.players, replayPlayers.length);
  assert.equal((await get('')).gid, replayM.gameId); assert.equal((await get('?gid=999999')).status, 404);
  assert.ok(!JSON.stringify(k).includes('secret'));
}
assert.equal(upRes.status, 200, upRes.error); assert.equal(upRes.cors, 'http://localhost:4173'); assert.deepEqual(upRes.added, ['처음 온 사람']);
await Promise.all(pending.splice(0));
console.log(patches.at(-1).content);
assert.match(patches.at(-1).content, /레드 승리 🎉[\s\S]*처음 온 사람\*\* 아리 9\/2\/3 · 🗡️딜량/);
let savedM = JSON.parse(files.matches.text), lastM = savedM.at(-1), guestP = JSON.parse(files.players.text).at(-1);
assert.equal(savedM.length, nBefore + 1); assert.deepEqual([lastM.id, lastM.winner, lastM.source, lastM.teams.red[4].multi], ['r8504026696', 'red', 'replay', 5]); assert.equal(lastM.by, '1000');
assert.deepEqual([guestP.guest, guestP.riotId, guestP.rpuuid.at(-1)], [true, '처음 온 사람#KR1', '9']);
assert.equal((await post({ ticket, match: replayM })).status, 409);
// 다시 올리기(again): 날짜 · 룰 · 선수는 그대로 두고 새 항목만 채워요
{
  const more = replayPlayers.map((p, n) => ({ ...p, lv: 10 + n, items: [1001, 0, 0, 0, 0, 0, 3340], runes: [8010, 8000, 8400], spells: [4, 14], dbl: 2, tri: 1, quad: 0, penta: 0, spree: n, wards: 9, wkill: 3, cwards: 1, tdmg: 1234, towers: 2, steal: 1, pings: { enemy_missing: 5, basic: 0, 'BAD KEY': 3 } }));
  const cnt = JSON.parse(files.matches.text).length;
  const again = await post({ ticket, match: { ...replayM, again: true, ruleset: 'aram', date: '2020-01-01T00:00:00Z', players: more } });
  assert.equal(again.status, 200); assert.equal(again.refreshed, true);
  const ms = JSON.parse(files.matches.text), mm = ms.find((x) => x.id === 'r8504026696');
  assert.equal(ms.length, cnt); assert.equal(mm.ruleset, 'standard'); assert.equal(mm.date, lastM.date);
  assert.deepEqual(mm.teams.blue.map((e) => e.player), lastM.teams.blue.map((e) => e.player));
  const e9 = mm.teams.red[4];
  assert.deepEqual([e9.lv, e9.items[6], e9.runes[0], e9.spells[1], e9.dbl, e9.spree, e9.tdmg, e9.steal, e9.pings], [19, 3340, 8010, 14, 2, 9, 1234, 1, { enemy_missing: 5 }]);
  assert.equal((await post({ ticket, match: { ...replayM, again: true, players: more.map((p, n) => ({ ...p, riotId: 'x' + n + '#1', puuid: null })) } })).status, 409);
}
// 미등록으로 들어온 사람이 나중에 /등록 하면 같은 기록을 이어받아요
env.RIOT_API_KEY = ''; await reg([{ name: '롤닉네임', value: '처음 온 사람#kr1' }, { name: '티어', value: '골드' }], '6161'); env.RIOT_API_KEY = 'riot-key';
const merged = JSON.parse(files.players.text);
assert.deepEqual([merged.at(-1).id, merged.at(-1).discordId, merged.at(-1).guest, merged.at(-1).tier], [guestP.id, '6161', undefined, '골드']);

// 같은 10명으로 승패 버튼을 먼저 눌러둔 경기가 있으면 리플레이가 거기에 합쳐져요
const ms2 = JSON.parse(files.matches.text), ids2 = [...lastM.teams.red, ...lastM.teams.blue].map((e) => ({ player: e.player }));
ms2.push({ id: 'd555', date: new Date().toISOString(), ruleset: 'offrole', winner: 'blue', teams: { blue: ids2.slice(0, 5), red: ids2.slice(5) }, source: 'discord' });
files.matches.text = JSON.stringify(ms2);
upRes = await post({ ticket, match: { ...replayM, gameId: '8504026697' } });
assert.equal(upRes.status, 200, upRes.error); assert.equal(upRes.merged, true);
const mergedM = JSON.parse(files.matches.text).at(-1);
assert.deepEqual([mergedM.id, mergedM.ruleset, mergedM.winner, mergedM.replayId, mergedM.teams.blue[0].dmg, JSON.parse(files.matches.text).length], ['d555', 'offrole', 'red', '8504026697', 10000, ms2.length]);
assert.equal((await post({ ticket, match: { ...replayM, gameId: '8504026697' } })).status, 409);
await Promise.all(pending.splice(0));

// 다른 사람이 이미 쓰는 롤닉네임으로는 등록할 수 없어요
env.RIOT_API_KEY = ''; await reg([{ name: '롤닉네임', value: '처음 온 사람 #KR1' }, { name: '티어', value: '골드' }], '6262'); env.RIOT_API_KEY = 'riot-key';
assert.match(patches.at(-1).content, /이미 \*\*자동\*\* 님이 등록/);

// 부캐: 본캐 + 부캐 2개까지. 부캐로 한 경기도 내 기록으로 들어가고, 미등록으로 남아 있던 부캐 기록은 등록할 때 합쳐져요
{
  env.RIOT_API_KEY = '';
  // 부캐 계정으로 먼저 리플레이가 올라와 미등록 선수가 생긴 상황
  const altPlayers = replayPlayers.map((p, n) => (n === 0 ? { ...p, riotId: 'My Smurf#KR2', puuid: '11111111-0000-0000-0000-000000000000' } : p));
  const before = JSON.parse(files.players.text), main0 = before.find((x) => riotNorm(x.riotId) === riotNorm(replayPlayers[0].riotId));
  let res = await post({ ticket, match: { ...replayM, gameId: '8504026700', players: altPlayers } });
  assert.equal(res.status, 200, res.error); assert.deepEqual(res.added, ['My Smurf']);
  const guest = JSON.parse(files.players.text).find((x) => x.riotId === 'My Smurf#KR2');
  // 형식이 틀리면 거절, 남의 닉네임도 거절
  await reg([{ name: '티어', value: '골드' }, { name: '부캐1', value: '태그없음' }], main0.discordId); assert.match(patches.at(-1).content, /이름#태그/);
  await reg([{ name: '티어', value: '골드' }, { name: '부캐1', value: '처음 온 사람#KR1' }], main0.discordId); assert.match(patches.at(-1).content, /이미 \*\*자동\*\* 님이 등록/);
  // 부캐 두 개 등록 → 미등록 기록이 본캐로 합쳐져요
  await reg([{ name: '티어', value: '골드' }, { name: '부캐1', value: 'my smurf#kr2' }, { name: '부캐2', value: 'Second One#JP1' }], main0.discordId);
  assert.match(patches.at(-1).content, /부캐 my smurf#kr2, Second One#JP1[\s\S]*1판을 내 기록으로 합쳤어요/);
  const ps = JSON.parse(files.players.text), me = ps.find((x) => x.id === main0.id);
  assert.equal(ps.some((x) => x.id === guest.id), false);
  assert.deepEqual([me.alts, me.altPuuids], [['my smurf#kr2', 'Second One#JP1'], ['11111111-0000-0000-0000-000000000000']]);
  const mAlt = JSON.parse(files.matches.text).find((x) => x.id === 'r8504026700');
  assert.equal([...mAlt.teams.blue, ...mAlt.teams.red].filter((e) => e.player === me.id).length, 1);
  // 그 뒤로는 부캐(닉네임을 바꿨어도 계정 ID로, 두 번째 부캐는 닉네임으로)로 올려도 본캐 기록이고, 본캐 계정 연결은 그대로예요
  const again2 = replayPlayers.map((p, n) => (n === 0 ? { ...p, riotId: 'Renamed#KR9', puuid: '11111111-0000-0000-0000-000000000000' } : p));
  res = await post({ ticket, match: { ...replayM, gameId: '8504026701', players: again2 } }); assert.equal(res.status, 200, res.error); assert.deepEqual(res.added, []);
  const third = replayPlayers.map((p, n) => (n === 0 ? { ...p, riotId: 'second one#jp1', puuid: '22222222-0000-0000-0000-000000000000' } : p));
  res = await post({ ticket, match: { ...replayM, gameId: '8504026702', players: third } }); assert.equal(res.status, 200, res.error); assert.deepEqual(res.added, []);
  const me2 = JSON.parse(files.players.text).find((x) => x.id === main0.id);
  assert.deepEqual([me2.rpuuid, me2.altPuuids], [main0.rpuuid, ['11111111-0000-0000-0000-000000000000', '22222222-0000-0000-0000-000000000000']]);
  // 안 적은 칸은 그대로, "없음" 은 그 칸만 지워요
  await reg([{ name: '티어', value: '골드' }, { name: '부캐1', value: '없음' }], main0.discordId);
  assert.deepEqual(JSON.parse(files.players.text).find((x) => x.id === main0.id).alts, ['Second One#JP1']);
  // 키가 있으면 실제 계정인지 확인해요
  env.RIOT_API_KEY = 'riot-key';
  await reg([{ name: '티어', value: '골드' }, { name: '부캐2', value: '없는사람#KR1' }], main0.discordId); assert.match(patches.at(-1).content, /부캐2 .*찾지 못했어요/);
  await Promise.all(pending.splice(0));
}

r = await send({ type: 2, data: { name: '랭킹' } });
assert.match(r.data.content, /🥇/);

/* ---------- 건스피 · BP ---------- */
{
  // 가격: 아이언 IV 0LP = 0, 한 단계 100, 한 티어 400, 마스터 이상은 2800 + LP
  assert.deepEqual([rankPrice({ tier: 'IRON', rank: 'IV', lp: 0 }), rankPrice({ tier: 'IRON', rank: 'III', lp: 5 }), rankPrice({ tier: 'BRONZE', rank: 'IV', lp: 0 }), rankPrice({ tier: 'DIAMOND', rank: 'I', lp: 99 }), rankPrice({ tier: 'MASTER', rank: 'I', lp: 321 })], [0, 105, 400, 2799, 3121]);
  const R = Object.fromEntries(JSON.parse(files.rulesets.text).map((x) => [x.id, x]));
  assert.deepEqual(matchBP({ source: 'discord', ruleset: 'standard', winner: 'blue', teams: { blue: [{ player: 'a' }], red: [{ player: 'b' }] } }, R), [], '리플레이가 없는 경기는 포인트가 없어요');
  const one = matchBP({ source: 'replay', ruleset: 'standard', winner: 'blue', teams: { blue: [{ player: 'a', dmg: 9, taken: 1, penta: 1 }], red: [{ player: 'b', dmg: 1, taken: 5 }] } }, R);
  assert.deepEqual(one.map((x) => [x.pid, x.amount]), [['a', 1000 + 500 + 200 + 1000], ['b', 1000 + 200]]);

  // 지금까지의 테스트에서 경기를 등록할 때마다 포인트가 들어갔어요 (승패 버튼 · 리플레이)
  const st0 = await bankOp('state');
  assert.ok(st0.earn.length > 0);
  const matchesNow = JSON.parse(files.matches.text);
  assert.ok(st0.earn.every(([ref]) => matchesNow.some((m) => m.id === ref)), '취소한 경기의 포인트는 남지 않아요');

  const api = async (path, { token, body, method } = {}) => { const res = await worker.fetch(new Request('https://bot.test' + path, { method: method ?? (body ? 'POST' : 'GET'), headers: { origin: 'http://localhost:4173', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' }), env, ctx); return res; };
  const J = async (...a) => { const res = await api(...a); return { status: res.status, ...(await res.json()) }; };

  // 로그인: 디스코드로 보냈다가, 돌아오면 사이트로 표식을 넘겨요
  env.DISCORD_APP_ID = 'app'; env.DISCORD_CLIENT_SECRET = 'shh'; env.ADMIN_IDS = '1001';
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    url = String(url);
    if (url.endsWith('/oauth2/token')) { assert.equal(new URLSearchParams(init.body).get('client_secret'), 'shh'); return new Response(JSON.stringify({ access_token: 'acc-' + new URLSearchParams(init.body).get('code') })); }
    if (url.endsWith('/users/@me')) return new Response(JSON.stringify({ id: init.headers.authorization.replace('Bearer acc-', '') }));
    if (url.includes('/league/v4/entries/by-puuid/')) return new Response(JSON.stringify([{ queueType: 'RANKED_SOLO_5x5', tier: 'DIAMOND', rank: 'II', leaguePoints: 45, wins: 10, losses: 5 }]));
    return realFetch(url, init);
  };
  let res = await api('/auth/login');
  const state = new URL(res.headers.get('location')).searchParams.get('state');
  assert.match(res.headers.get('location'), /discord\.com\/oauth2\/authorize\?client_id=app.*scope=identify/);
  assert.match((await api('/auth/callback?code=1000&state=bad.sig')).headers.get('location'), /#\/gspi\?e=/);
  const login = async (uid) => (await api(`/auth/callback?code=${uid}&state=${state}`)).headers.get('location').split('?s=')[1];
  const tok = await login('1000'), adminTok = await login('1001'), strangerTok = await login('99999');
  assert.ok(tok && adminTok);

  // 가격 갱신 (다이아 II 45LP = 2400 + 200 + 45)
  await worker.scheduled({}, env, ctx); await Promise.all(pending.splice(0));
  let pub = await J('/gspi/state');
  assert.equal(pub.prices.GSPA.price, 2645); assert.equal(pub.prices.GSPC.price, 2645); assert.equal(pub.status.ok, true);
  assert.match(pub.prices.GSPA.info, /다이아 II 45LP · 10승 5패/);

  // 내 정보 · 거래
  assert.equal((await J('/gspi/me')).status, 401);
  assert.equal((await J('/gspi/me', { token: tok + 'x' })).status, 401);
  const me = await J('/gspi/me', { token: tok });
  const meP = JSON.parse(files.players.text).find((p) => p.discordId === '1000');
  assert.equal(me.pid, meP.id); assert.equal(me.admin, false);
  assert.equal(me.bal, pub.earn.filter(([, pid]) => pid === meP.id).reduce((a, [, , n]) => a + n, 0));
  assert.ok(me.bal >= 100, '테스트 선수에게 포인트가 있어야 해요');
  // 개장 전에는 거래할 수 없어요
  await J('/gspi/admin', { token: adminTok, body: { action: 'config', config: { open: Date.now() + 3600e3 } } });
  assert.match((await J('/gspi/trade', { token: tok, body: { ticker: 'GSPA', side: 'buy', qty: 1 } })).error, /개장 전/);
  await J('/gspi/admin', { token: adminTok, body: { action: 'config', config: { open: Date.now() - 1000 } } });
  assert.equal((await J('/gspi/trade', { token: strangerTok, body: { ticker: 'GSPA', side: 'buy', qty: 1 } })).status, 403);
  assert.match((await J('/gspi/trade', { token: tok, body: { ticker: 'NOPE', side: 'buy', qty: 1 } })).error, /없는 종목/);
  // 1주 단위로만: 소수점 · 0주는 거절, 돈이 모자라도 거절
  assert.equal((await J('/gspi/trade', { token: tok, body: { ticker: 'GSPA', side: 'buy', qty: 0 } })).status, 400);
  assert.equal((await J('/gspi/trade', { token: tok, body: { ticker: 'GSPA', side: 'buy', amount: 100 } })).status, 400);
  assert.match((await J('/gspi/trade', { token: tok, body: { ticker: 'GSPA', side: 'buy', qty: 100000 } })).error, /모자라요/);
  await J('/gspi/admin', { token: adminTok, body: { action: 'adjust', pid: meP.id, amount: 10000, memo: '테스트 자금' } });
  let t = await J('/gspi/trade', { token: tok, body: { ticker: 'GSPA', side: 'buy', qty: 2 } });
  assert.equal(t.status, 200, t.error); assert.equal(t.bal, me.bal + 10000 - 5290);
  assert.deepEqual(t.holdings.GSPA, { sh: 2e6, cost: 5290 });
  assert.match((await J('/gspi/trade', { token: tok, body: { ticker: 'GSPA', side: 'sell', qty: 3 } })).error, /많이 팔 수 없어요/);
  // 가격이 오르면 팔 때 이익이 나요
  assert.equal((await J('/gspi/admin', { token: tok, body: { action: 'price', ticker: 'GSPA', price: 5290 } })).status, 403);
  assert.equal((await J('/gspi/admin', { token: adminTok, body: { action: 'price', ticker: 'GSPA', price: 5290 } })).changed, true);
  t = await J('/gspi/trade', { token: tok, body: { ticker: 'GSPA', side: 'sell', qty: 1 } });
  assert.equal(t.bal, me.bal + 10000 - 5290 + 5290); assert.equal(t.holdings.GSPA.sh, 1e6);
  t = await J('/gspi/trade', { token: tok, body: { ticker: 'GSPA', side: 'sell', all: true } });
  assert.equal(t.bal, me.bal + 10000 + 5290); assert.deepEqual(t.holdings, {});

  // 대시보드용 합계: 2주를 5290에 사서 1주 5290 + 1주 5290 에 팔았으니 투자 이익 5290
  pub = await J('/gspi/state');
  assert.deepEqual([pub.sums[meP.id].trade, pub.sums[meP.id].admin, pub.sums[meP.id].n, pub.sums[meP.id].earn + pub.sums[meP.id].start], [5290, 10000, 3, me.bal]);
  assert.equal(pub.sums[meP.id].start, 5000, '등록한 사람은 시작 포인트 5000'); assert.equal(pub.earn.filter(([ref, pid]) => ref === 'start' && pid === meP.id).length, 1);
  assert.deepEqual(matchBP({ source: 'replay', date: '2026-12-15T12:00:00+09:00', ruleset: 'standard', winner: 'blue', teams: { blue: [{ player: 'a' }], red: [{ player: 'b' }] } }, R), [], '시작 날짜 전 경기는 포인트가 없어요');

  // 관리자: 지급 · 설정 변경(전체 다시 계산) · 원장
  assert.equal((await J('/gspi/admin', { token: adminTok, body: { action: 'adjust', pid: meP.id, amount: 500, memo: '이벤트' } })).bal, t.bal + 500);
  const cfg = await J('/gspi/admin', { token: adminTok, body: { action: 'config', config: { join: 2000, open: 1 } } });
  assert.equal(cfg.config.join, 2000); assert.equal(cfg.config.win, 500);
  const me2 = await J('/gspi/me', { token: tok });
  assert.ok(me2.bal > t.bal + 500, '참가 점수를 올리면 잔액도 늘어요');
  assert.equal((await J('/gspi/admin', { token: adminTok, body: { action: 'config', config: { join: -5 } } })).status, 400);
  assert.ok((await J('/gspi/admin', { token: adminTok, body: { action: 'ledger' } })).rows.some((x) => x.kind === 'admin' && x.memo === '이벤트'));
  // 레이팅 규칙: 관리자만 바꾸고, 누구나 볼 수 있어요
  assert.equal((await J('/gspi/state')).mmr.kNew, 40);
  assert.equal((await J('/gspi/admin', { token: tok, body: { action: 'mmr', mmr: { k: 30 } } })).status, 403);
  assert.equal((await J('/gspi/admin', { token: adminTok, body: { action: 'mmr', mmr: { k: 30, grades: [10, 5, 35, 65, 90] } } })).status, 400);
  assert.equal((await J('/gspi/admin', { token: adminTok, body: { action: 'mmr', mmr: { k: 30, perf: 0.5, grades: [10, 20, 40, 70, 90] } } })).mmr.k, 30);
  assert.equal((await J('/gspi/admin', { token: adminTok, body: { action: 'mmrSeed', pid: meP.id, pos: 'TOP', value: 1777 } })).mmr.seeds[meP.id + '|TOP'], 1777);
  { const mm = (await J('/gspi/state')).mmr; assert.deepEqual([mm.k, mm.kNew, mm.perf, mm.grades[0], mm.seeds[meP.id + '|TOP']], [30, 40, 0.5, 10, 1777]);
    const { computeMMR, mmrConfig } = await import('../js/core.js');
    assert.equal(computeMMR([{ id: meP.id, tier: '골드', main: 'TOP', sub: 'MID' }], [], {}, mmrConfig(mm)).lane.TOP[meP.id].r, 1777); }
  assert.deepEqual((await J('/gspi/admin', { token: adminTok, body: { action: 'mmrSeed', pid: meP.id, pos: 'TOP', value: null } })).mmr.seeds, {});
  assert.equal((await J('/gspi/admin', { token: adminTok, body: { action: 'mmrSeed', pid: meP.id, pos: 'XXX', value: 1 } })).status, 400);
  { // 이미 뛴 라인에 숫자를 정하면 지금 점수가 그 숫자가 돼요
    const core = await import('../js/core.js');
    const r0 = await J('/gspi/admin', { token: adminTok, body: { action: 'mmrSeed', pid: 'a', pos: 'TOP', value: 1500, g: 1 } });
    assert.equal(r0.mmr.seedG['a|TOP'], 1);
    const ps = [{ id: 'a', tier: '골드', main: 'TOP' }, { id: 'b', tier: '골드', main: 'TOP' }];
    const mk = (id, date, w) => ({ id, date, ruleset: 'x', source: 'replay', winner: w, teams: { blue: [{ player: 'a', pos: 'TOP' }], red: [{ player: 'b', pos: 'TOP' }] } });
    const cf = core.mmrConfig({ ...r0.mmr, since: 0 }), RR = { x: { pool: 'sr' } };
    assert.equal(core.computeMMR(ps, [mk('m1', '2026-12-17', 'blue')], RR, cf).lane.TOP.a.r, 1500);
    const two = core.computeMMR(ps, [mk('m1', '2026-12-17', 'blue'), mk('m2', '2026-12-18', 'blue')], RR, cf).lane.TOP.a;
    assert.ok(two.r > 1500 && two.g === 2, '그 뒤 경기부터 다시 올라요');
    assert.equal(core.computeMMR(ps, [], RR, cf).lane.TOP.a.r, 1500);
    const off = await J('/gspi/admin', { token: adminTok, body: { action: 'mmrSeed', pid: 'a', pos: 'TOP', value: null } });
    assert.deepEqual([off.mmr.seeds, off.mmr.seedG], [{}, {}]);
  }
  { // 자체 기본 티어: 모든 라인 시작 점수가 그 티어 기준으로
    const core = await import('../js/core.js');
    const r1 = await J('/gspi/admin', { token: adminTok, body: { action: 'mmrTier', pid: meP.id, tier: '다이아', division: 'II' } });
    assert.deepEqual(r1.mmr.tiers[meP.id], { tier: '다이아', division: 'II' });
    const c1 = core.mmrConfig(r1.mmr), fake = { id: meP.id, tier: '에메랄드', division: 'I', main: 'TOP', sub: 'MID' };
    assert.equal(core.mmrSeed(fake, 'TOP', c1), 1775); assert.equal(core.mmrSeed(fake, 'MID', c1), 1725); assert.equal(core.mmrSeed(fake, 'SUP', c1), 1625); // 자체 티어에도 부 · 그 밖 감점은 그대로
    assert.equal((await J('/gspi/admin', { token: adminTok, body: { action: 'mmrTier', pid: meP.id, tier: '마스터', division: 'II' } })).mmr.tiers[meP.id].division, '');
    assert.equal((await J('/gspi/admin', { token: adminTok, body: { action: 'mmrTier', pid: meP.id, tier: '다이아' } })).status, 400);
    assert.equal((await J('/gspi/admin', { token: adminTok, body: { action: 'mmrTier', pid: meP.id, tier: '없는티어', division: 'I' } })).status, 400);
    assert.deepEqual((await J('/gspi/admin', { token: adminTok, body: { action: 'mmrTier', pid: meP.id, tier: null } })).mmr.tiers, {});
  }
  // 종목토론방: 읽기는 누구나, 쓰기는 등록한 선수, 지우기는 쓴 사람이나 관리자
  assert.deepEqual((await J('/gspi/board?ticker=GSPA')).posts, []);
  assert.equal((await J('/gspi/board?ticker=NOPE')).status, 400);
  assert.equal((await J('/gspi/board', { body: { ticker: 'GSPA', text: 'x' } })).status, 401);
  assert.equal((await J('/gspi/board', { token: strangerTok, body: { ticker: 'GSPA', text: 'x' } })).status, 403);
  assert.equal((await J('/gspi/board', { token: tok, body: { ticker: 'GSPA', text: '   ' } })).status, 400);
  assert.equal((await J('/gspi/board', { token: tok, body: { ticker: 'GSPA', text: 'x'.repeat(201) } })).status, 400);
  const bd = await J('/gspi/board', { token: tok, body: { ticker: 'GSPA', text: '  가즈아 <b>  ' } });
  assert.equal(bd.posts[0].text, '가즈아 <b>'); assert.equal(bd.posts[0].pid, meP.id);
  assert.match((await J('/gspi/board', { token: tok, body: { ticker: 'GSPA', text: '도배' } })).error, /너무 빨라요/);
  assert.deepEqual((await J('/gspi/board?ticker=GSPC')).posts, []);
  assert.equal((await J('/gspi/board', { token: strangerTok, body: { del: bd.posts[0].id } })).status, 400);
  assert.deepEqual((await J('/gspi/board', { token: adminTok, body: { del: bd.posts[0].id } })).posts, []);

  // 레버리지 5배와 청산: 기준 2645점 · 5290 BP (위에서 직접 정한 가격)
  const rankNow = { tier: 'DIAMOND', rank: 'II', leaguePoints: 45 };
  const prevFetch = globalThis.fetch;
  let liveGame = null, wins = 1; // liveGame = 지금 하는 게임 (없으면 404)
  globalThis.fetch = async (url, init = {}) => (String(url).includes('/spectator/v5/active-games/') ? (liveGame ? new Response(JSON.stringify(liveGame)) : new Response('{}', { status: 404 }))
    : String(url).includes('/league/v4/entries/by-puuid/') ? new Response(JSON.stringify([{ queueType: 'RANKED_SOLO_5x5', wins, losses: 1, ...rankNow }])) : prevFetch(url, init));
  const cron = async () => { await worker.scheduled({}, env, ctx); await Promise.all(pending.splice(0)); return J('/gspi/state'); };
  rankNow.leaguePoints = 65; pub = await cron();
  assert.equal(pub.prices.GSPA.price, 5290 + 5 * 20); assert.equal(pub.prices.GSPC.price, 2645 + 5 * 20);
  assert.deepEqual(pub.bases.GSPA, { score: 2645, price: 5290, now: 2665 });
  t = await J('/gspi/trade', { token: tok, body: { ticker: 'GSPC', side: 'buy', qty: 1 } }); assert.ok(t.holdings.GSPC.sh > 0);
  const balBefore = t.bal;
  // 레버리지를 바꿔도 가격은 그 자리에서 이어져요
  await J('/gspi/admin', { token: adminTok, body: { action: 'config', config: { join: 2000, lev: 10, open: 1 } } });
  rankNow.leaguePoints = 75; pub = await cron(); assert.equal(pub.prices.GSPC.price, 2745 + 10 * 10);
  // GSPC: 기준 2665점 · 2745 BP · 10배 → 275점 떨어지면 0. 에메랄드 I 80LP(2380점)면 청산
  rankNow.tier = 'EMERALD'; rankNow.rank = 'I'; rankNow.leaguePoints = 80; pub = await cron();
  assert.equal(pub.prices.GSPC.price, 2380); assert.match(pub.prices.GSPC.info, /청산 후 다시 상장/);
  assert.deepEqual(pub.bases.GSPC, { score: 2380, price: 2380, now: 2380 });
  const after = await J('/gspi/me', { token: tok });
  assert.equal(after.holdings.GSPC, undefined); assert.equal(after.bal, balBefore);
  assert.ok(after.ledger.some((x) => x.kind === 'liq' && x.ticker === 'GSPC' && x.amount === 0));
  assert.ok(pub.ticks.some(([id, , p]) => id === 'GSPC' && p === 0));
  assert.ok(pub.prices.GSPA.price > 0, '기준 가격이 높은 종목은 아직 살아 있어요');
  // 인버스: 2645점에 2645 BP 로 상장 → 2665점(5배) 2545 → 10배로 바꾼 뒤 2675점 2445 → 2380점이면 2545 + 10 × 285
  assert.equal(pub.prices.GSPAI.price, 2545 + 10 * 285); assert.equal(pub.prices.GSPCI.price, 2545 + 10 * 285);
  t = await J('/gspi/trade', { token: tok, body: { ticker: 'GSPAI', side: 'buy', qty: 1 } }); assert.ok(t.holdings.GSPAI.sh > 0);
  // 인버스는 점수가 오르면 청산: 기준 2665점 · 2545 BP · 10배 → 255점 오르면 0. 마스터 200LP(3000점)면 청산
  rankNow.tier = 'MASTER'; rankNow.leaguePoints = 200; pub = await cron();
  assert.equal(pub.prices.GSPAI.price, 3000); assert.match(pub.prices.GSPAI.info, /청산 후 다시 상장/);
  assert.equal((await J('/gspi/me', { token: tok })).holdings.GSPAI, undefined);
  assert.ok(pub.prices.GSPA.price > 0 && pub.prices.GSPC.price === 2380 + 10 * 620);
  // 게임 중 거래 정지: 시작 5분까지는 거래 가능, 그 뒤로는 정지, 게임이 끝나 판수가 바뀌면 다시 열려요
  const buyA = () => J('/gspi/trade', { token: tok, body: { ticker: 'GSPA', side: 'buy', qty: 1 } });
  await J('/gspi/admin', { token: adminTok, body: { action: 'adjust', pid: (await J('/gspi/me', { token: tok })).pid, amount: 100000, memo: '테스트' } });
  liveGame = { gameId: 77, gameQueueConfigId: 420, gameStartTime: Date.now() - 60e3 };
  t = await buyA(); assert.ok(t.holdings.GSPA.sh > 0, '시작 1분: 살 수 있어요');
  assert.equal((await J('/gspi/state')).live.GSPA.st, 'early');
  liveGame.gameStartTime = Date.now() - 6 * 60e3;
  t = await buyA(); assert.equal(t.status, 423); assert.match(t.error, /게임 중/);
  t = await J('/gspi/trade', { token: tok, body: { ticker: 'GSPAI', side: 'buy', qty: 1 } }); assert.equal(t.status, 423, '인버스도 같이 멈춰요');
  t = await J('/gspi/trade', { token: tok, body: { ticker: 'GSPA', side: 'sell', all: true } }); assert.equal(t.status, 423, '팔기도 멈춰요');
  t = await J('/gspi/trade', { token: tok, body: { ticker: 'GSPC', side: 'buy', qty: 1 } }); assert.equal(t.status, 423, '테스트에서는 두 종목이 같은 게임 응답을 받아요');
  liveGame = null; // 게임은 끝났지만 전적(판수)은 아직 그대로 → 계속 정지
  t = await buyA(); assert.equal(t.status, 423); assert.match(t.error, /방금 끝났어요/);
  assert.equal((await J('/gspi/state')).live.GSPA.st, 'wait');
  wins = 2; rankNow.leaguePoints = 220; // 전적에 반영됨 → 가격부터 바뀌고 거래가 열려요
  const before = (await J('/gspi/state')).prices.GSPA.price;
  t = await buyA(); assert.ok(t.holdings.GSPA.sh > 0);
  pub = await J('/gspi/state'); assert.equal(pub.live.GSPA.st, 'open'); assert.equal(pub.prices.GSPA.price, before + 10 * 20);
  liveGame = { gameId: 78, gameQueueConfigId: 450, gameStartTime: Date.now() - 20 * 60e3 }; // 솔랭이 아닌 게임(칼바람)은 안 막아요
  t = await buyA(); assert.ok(t.holdings.GSPA.sh > 0);
  // 예약 주문: 정지 중에 넣어 두면 게임이 끝나 가격이 바뀐 뒤 그 새 가격으로 체결돼요
  const resv = (body) => J('/gspi/trade', { token: tok, body: { reserve: true, ...body } });
  liveGame = { gameId: 79, gameQueueConfigId: 420, gameStartTime: Date.now() - 6 * 60e3 };
  const held0 = (await J('/gspi/me', { token: tok })).holdings.GSPA.sh;
  t = await resv({ ticker: 'GSPA', side: 'buy', qty: 5 }); assert.equal(t.reserved, true); assert.equal(t.orders.filter((o) => o.st === 'wait').length, 1);
  t = await resv({ ticker: 'GSPA', side: 'buy', qty: 2 }); assert.equal(t.orders.filter((o) => o.st === 'wait').length, 1, '같은 종목 예약은 하나만 (새 걸로 바뀜)');
  assert.equal(t.holdings.GSPA.sh, held0, '예약만으로는 아무 것도 안 사져요');
  t = await resv({ ticker: 'GSPAI', side: 'sell', all: true }); assert.equal(t.status, 400); assert.match(t.error, /팔 주식이 없어요/);
  t = await resv({ ticker: 'GSPAI', side: 'buy', qty: 1 }); const delId = t.orders.find((o) => o.ticker === 'GSPAI').id;
  t = await J('/gspi/order', { token: tok, body: { del: delId } }); assert.ok(!t.orders.some((o) => o.id === delId), '취소한 예약은 사라져요');
  t = await J('/gspi/order', { token: tok, body: { del: delId } }); assert.equal(t.status, 400);
  t = await resv({ ticker: 'GSPC', side: 'buy', qty: 100000 }); assert.equal(t.reserved, true);
  t = await resv({ ticker: 'GSPA', side: 'buy', qty: 1, cmp: 'le' }); assert.equal(t.status, 400, '조건에는 가격이 있어야 해요');
  t = await resv({ ticker: 'GSPAI', side: 'buy', qty: 1, cmp: 'ge', lim: 1e8 }); assert.equal(t.orders.find((o) => o.ticker === 'GSPAI').lim, 1e8); // 조건 예약: 새 가격이 1억 이상일 때만 → 안 맞음
  t = await resv({ ticker: 'GSPA', side: 'buy', qty: 2, cmp: 'ge', lim: before + 10 * 40 }); // 새 가격이 딱 그 값 → 이상이라 체결
  liveGame = null; wins = 3; rankNow.leaguePoints = 240;
  t = await J('/gspi/trade', { token: tok, body: { ticker: 'GSPA', side: 'sell', qty: 1 } }); // 버튼을 누르면 정지가 풀리면서 예약부터 체결돼요
  pub = await J('/gspi/state'); assert.equal(pub.prices.GSPA.price, before + 10 * 40);
  let od = t.orders.find((o) => o.ticker === 'GSPA'); assert.equal(od.st, 'done'); assert.equal(od.price, pub.prices.GSPA.price, '게임이 끝난 뒤의 새 가격으로 체결');
  assert.equal(t.holdings.GSPA.sh, held0 + 2e6 - 1e6);
  assert.ok(t.ledger.some((l) => l.kind === 'buy' && /예약/.test(l.memo ?? '')));
  assert.equal(t.orders.find((o) => o.ticker === 'GSPAI').st, 'wait', '조건이 안 맞으면 그대로 기다려요'); assert.equal(t.holdings.GSPAI, undefined);
  await cron(); assert.equal((await J('/gspi/me', { token: tok })).orders.find((o) => o.ticker === 'GSPAI').st, 'wait', '밤 12시 전에는 남아 있어요');
  assert.equal((await bankOp('orderExpire', { tickers: ['GSPAI'], now: Date.now() + 86400e3 })).expired, 1);
  assert.equal((await J('/gspi/me', { token: tok })).orders.find((o) => o.ticker === 'GSPAI').st, 'miss', '밤 12시가 지나면 마감');
  t = await J('/gspi/trade', { token: tok, body: { ticker: 'GSPC', side: 'buy', qty: 1 } });
  od = t.orders.find((o) => o.ticker === 'GSPC'); assert.equal(od.st, 'fail'); assert.match(od.msg, /BP가 모자라요/);
  t = await resv({ ticker: 'GSPA', side: 'buy', qty: 1 }); assert.equal(t.reserved, undefined, '정지가 아니면 예약도 바로 체결'); assert.equal(t.holdings.GSPA.sh, held0 + 2e6);
  liveGame = null;
  globalThis.fetch = prevFetch;

  // /관리자 명령은 관리자에게만 링크를 줘요
  r = await send({ type: 2, data: { name: '관리자' } }); assert.match(r.data.content, /관리자만/);
  r = await send({ type: 2, data: { name: '관리자' }, member: { user: { id: '1001' } } });
  const link = r.data.components[0].components[0].url; assert.match(link, /#\/admin\?s=1001\./);
  assert.equal((await J('/gspi/me', { token: link.split('?s=')[1] })).admin, true);
  // /설명서: 사이트의 설명서 페이지 링크를 올려요
  globalThis.fetch = realFetch;
  r = await send({ type: 2, data: { name: '설명서' } });
  assert.equal(r.data.components[0].components[0].url, 'https://example.test/#/guide');

  // 지각비: 요금표
  const { lateFee } = await import('../js/core.js');
  assert.deepEqual([1, 5, 6, 10, 11, 90].map((m) => lateFee('online', m)), [2000, 2000, 3000, 3000, 4500, 4500]);
  assert.deepEqual([1, 15, 16, 30, 31].map((m) => lateFee('offline', m)), [1000, 1000, 3000, 3000, 4500]);
  assert.equal(lateFee('online', 0), 0);
  // 지각비: 제보 · 장부
  const lateP = JSON.parse(files.players.text), mid = JSON.parse(files.matches.text)[0].id;
  assert.equal((await J('/late/list')).rows.length, 0);
  assert.equal((await J('/late/report', { body: { pid: lateP[1].id } })).status, 401);
  assert.equal((await J('/late/report', { token: strangerTok, body: { pid: lateP[1].id, kind: 'match', mode: 'online', min: 3, day: '2026-12-17' } })).status, 403);
  assert.match((await J('/late/report', { token: tok, body: { pid: 'nope', kind: 'match', mode: 'online', min: 3, day: '2026-12-17' } })).error, /늦은 사람/);
  assert.match((await J('/late/report', { token: tok, body: { pid: lateP[1].id, kind: 'meet', mode: 'offline', min: 3, day: '2026-12-17' } })).error, /어떤 모임/);
  assert.match((await J('/late/report', { token: tok, body: { pid: lateP[1].id, kind: 'match', mode: 'online', min: 0, day: '2026-12-17' } })).error, /1~600분/);
  assert.match((await J('/late/report', { token: tok, body: { pid: lateP[1].id, kind: 'match', mode: 'online', min: 3, ref: 'r-none' } })).error, /찾지 못했어요/);
  const png = 'data:image/png;base64,' + Buffer.from('fakeimage').toString('base64');
  let lr = await J('/late/report', { token: tok, body: { pid: lateP[1].id, kind: 'match', mode: 'online', min: 7, ref: mid, memo: '  롤 켜는 중 ', img: png } });
  assert.equal(lr.status, 200);
  const r1 = lr.rows.find((x) => x.id === lr.id);
  assert.equal(r1.fee, 3000); assert.equal(r1.status, 'pending'); assert.equal(r1.img, 1); assert.equal(r1.memo, '롤 켜는 중'); assert.match(r1.day, /^\d{4}-\d{2}-\d{2}$/);
  assert.match((await J('/late/report', { token: tok, body: { pid: lateP[1].id, kind: 'match', mode: 'online', min: 2, ref: mid } })).error, /이미 제보된/);
  lr = await J('/late/report', { token: tok, body: { pid: lateP[2].id, kind: 'meet', title: '송년회', mode: 'offline', min: 12, day: '2026-12-20' } });
  const r2 = lr.id;
  assert.equal(lr.rows.find((x) => x.id === r2).fee, 1000);
  // 사진은 로그인한 등록 선수만
  assert.equal((await api('/late/img?id=' + r1.id)).status, 401);
  assert.equal((await api('/late/img?id=' + r1.id, { token: strangerTok })).status, 403);
  const imgRes = await api('/late/img?id=' + r1.id, { token: tok });
  assert.equal(imgRes.headers.get('content-type'), 'image/png'); assert.equal(Buffer.from(await imgRes.arrayBuffer()).toString(), 'fakeimage');
  // 관리자만 확정 · 봐주기 · 납부
  assert.equal((await J('/late/admin', { token: tok, body: { action: 'judge', id: r1.id, status: 'ok' } })).status, 403);
  assert.match((await J('/late/admin', { token: adminTok, body: { action: 'paid', id: r1.id, paid: true } })).error, /확정된/);
  lr = await J('/late/admin', { token: adminTok, body: { action: 'judge', id: r2, status: 'waived' } });
  assert.equal(lr.rows.find((x) => x.id === r2).fee, 0);
  lr = await J('/late/admin', { token: adminTok, body: { action: 'judge', id: r2, status: 'ok' } });
  assert.equal(lr.rows.find((x) => x.id === r2).fee, 1000, '봐줬다가 확정하면 요금표대로 돌아와요');
  await J('/late/admin', { token: adminTok, body: { action: 'judge', id: r1.id, status: 'ok' } });
  lr = await J('/late/admin', { token: adminTok, body: { action: 'paid', id: r1.id, paid: true } });
  assert.ok(lr.rows.find((x) => x.id === r1.id).paid > 0);
  assert.match((await J('/late/admin', { token: adminTok, body: { action: 'judge', id: r1.id, status: 'rejected' } })).error, /이미 낸/);
  // 지우기: 확인 중인 내 제보만 (확정된 건 관리자만)
  assert.match((await J('/late/del', { token: tok, body: { id: r2 } })).error, /확인 중인 내 제보만/);
  lr = await J('/late/report', { token: tok, body: { pid: lateP[3].id, kind: 'match', mode: 'online', min: 1, day: '2026-12-18' } });
  assert.equal((await J('/late/del', { token: tok, body: { id: lr.id } })).rows.length, 2);
  assert.equal((await J('/late/del', { token: adminTok, body: { id: r2 } })).rows.length, 1);
  assert.equal((await api('/late/list', { method: 'OPTIONS' })).status, 204);
}

// /질문: Claude 가 도구로 기록을 찾아보고 답하기 (가짜 Claude)
{
  const ask = (q, id = '1000') => send({ type: 2, data: { name: '질문', options: [{ name: '내용', value: q }] }, member: { user: { id, username: 'u' } } });
  const lastMsg = () => patches.at(-1).content, asks = () => db.prepare('SELECT * FROM asks ORDER BY id').all();
  const res = (content, stop_reason, usage = {}) => Response.json({ id: 'msg', type: 'message', role: 'assistant', model: 'm', content, stop_reason, usage: { input_tokens: 1000, output_tokens: 200, cache_creation_input_tokens: 0, cache_read_input_tokens: 4000, ...usage } });
  const think = { type: 'thinking', thinking: '', signature: 'sig' };
  // 키가 없으면 나에게만 안내
  r = await ask('누가 제일 잘해?'); assert.equal(r.type, 4); assert.equal(r.data.flags, 64); assert.match(r.data.content, /준비 중/);
  env.ANTHROPIC_API_KEY = 'sk-test';
  const reqs = [], who = JSON.parse(files.players.text).find((p) => p.discordId === '1000');
  claude = (b, h) => { reqs.push(b); assert.equal(h.get('authorization'), 'Bearer sk-test');
    return reqs.length === 1
      ? res([think, { type: 'tool_use', id: 't1', name: 'ranking', input: { metric: 'KDA', min_games: 1 } }, { type: 'tool_use', id: 't2', name: 'player', input: { name: '없는 사람' } }], 'tool_use')
      : res([think, { type: 'text', text: '**누구**예요 @everyone' }], 'end_turn'); };
  r = await ask('KDA *제일* 높은 사람?'); assert.equal(r.type, 5, '3초 안에 먼저 응답해요');
  assert.equal(lastMsg(), '💬 **KDA \\*제일\\* 높은 사람?**\n**누구**예요 @everyone'); assert.deepEqual(patches.at(-1).allowed_mentions, { parse: [] });
  assert.equal(reqs.length, 2); assert.match(reqs[0].messages[0].content, new RegExp(`질문한 사람: ${who.name}`));
  for (const t of reqs[0].tools) for (const k of Object.keys(t.input_schema.properties)) assert.match(k, /^[a-zA-Z0-9_.-]{1,64}$/, '도구 입력 이름은 영문만 돼요');
  assert.deepEqual(reqs[0].system, reqs[1].system); assert.deepEqual(reqs[0].tools, reqs[1].tools);
  assert.deepEqual(reqs[1].messages[1].content[0], think, '생각 블록은 받은 그대로 돌려보내요');
  const [ok1, no1] = reqs[1].messages[2].content;
  assert.ok(!ok1.is_error && JSON.parse(ok1.content).순위, ok1.content); assert.ok(no1.is_error); assert.match(no1.content, /찾지 못했어요/);
  const a1 = asks().at(-1); assert.deepEqual([a1.calls, a1.tin, a1.cr, a1.tout], [2, 2000, 8000, 400]); assert.ok(Math.abs(a1.usd - 0.00048) < 1e-9);
  // 이어서 묻기: 방금 묻고 답한 글이 같이 가요. 다른 사람에게는 안 가요
  reqs.length = 1; await ask('그럼 꼴등은?'); assert.deepEqual(reqs[1].messages.slice(0, 2).map((m) => m.role), ['user', 'assistant']); assert.match(reqs[1].messages[2].content, /꼴등/);
  reqs.length = 1; await ask('안녕', '1001'); assert.equal(reqs[1].messages.length, 1);
  // 도구만 계속 부르면 마지막에는 도구를 막아요
  let n = 0; claude = (b) => (b.tool_choice.type === 'none' ? res([{ type: 'text', text: '여기까지' }], 'end_turn') : res([{ type: 'tool_use', id: 't' + ++n, name: 'late', input: {} }], 'tool_use'));
  await ask('계속'); assert.match(lastMsg(), /여기까지$/); assert.equal(n, 4);
  // 거절 · 오류 · 크레딧 소진
  claude = () => res([], 'refusal'); await ask('이상한 질문'); assert.match(lastMsg(), /답할 수 없어요/);
  const before2 = asks().length;
  claude = () => Response.json({ type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' } }, { status: 400 });
  await ask('크레딧?'); assert.match(lastMsg(), /크레딧을 다 썼거나/); assert.equal(asks().length, before2, '답을 못 하고 비용도 없으면 횟수에서 빼요');
  claude = () => Response.json({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }, { status: 401 });
  await ask('키?'); assert.match(lastMsg(), /API 키가 맞지 않아요/); assert.ok(!lastMsg().includes('sk-test'));
  // 등록 안 한 사람 · 하루 횟수 · 하루 비용 한도에서는 Claude 를 부르지 않아요
  claude = () => { throw new Error('부르면 안 돼요'); };
  await ask('나 누구야', '424242'); assert.match(lastMsg(), /등록한 사람만/);
  for (let k = 0; k < 30; k++) db.prepare("INSERT INTO asks (ts, uid, usd) VALUES (?, '1002', 0.001)").run(Date.now());
  await ask('또', '1002'); assert.match(lastMsg(), /30번을 다 썼어요/);
  // 관리자에게 이번 달 사용량
  env.ADMIN_IDS = [env.ADMIN_IDS, '1000'].filter(Boolean).join(',');
  r = await send({ type: 2, data: { name: '관리자' } }); assert.match(r.data.content, /이번 달 질문\(디스코드 \+ 사이트\) \d+번 \(\d명\) · 약 \$0\.\d+/);
  // 사이트 대화창: 로그인한 등록 선수만, 횟수 · 이어 묻기는 디스코드와 합쳐져요
  const { sessionToken: stok } = await import('./src/gspi.js');
  const web = async (token, body, method) => { const x = await worker.fetch(new Request('https://bot.test/ask', { method: method ?? (body ? 'POST' : 'GET'), headers: { origin: 'https://example.test', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined }), env, ctx); return { status: x.status, cors: x.headers.get('access-control-allow-origin'), ...(x.status === 204 ? {} : await x.json()) }; };
  const t3 = await stok(env, '1003'), t2 = await stok(env, '1002'), tx = await stok(env, '424242');
  assert.equal((await web(null, null, 'OPTIONS')).status, 204); assert.equal((await web(null, { q: '안녕' })).status, 401); assert.equal((await web('1003.9999999999.aaaa', { q: '안녕' })).status, 401);
  assert.deepEqual(await web(t3), { status: 200, cors: 'https://example.test', used: 0, perDay: 30 });
  assert.equal((await web(t3, { q: '  ' })).status, 400); assert.equal((await web(t3, { q: 'ㄱ'.repeat(201) })).status, 400);
  assert.match((await web(tx, { q: '나 누구' })).a, /등록한 사람만/);
  const got = []; claude = (b) => { got.push(b); return res([{ type: 'text', text: '사이트 답' }], 'end_turn'); };
  await ask('디스코드에서 먼저', '1003');
  const w1 = await web(t3, { q: '사이트에서 이어서' }); assert.deepEqual([w1.a, w1.used], ['사이트 답', 2]);
  assert.match(got[1].messages[0].content, /디스코드에서 먼저/); assert.equal(got[1].messages.length, 3);
  await web(t3, { q: '셋' }); await web(t3, { q: '넷' }); await web(t3, { q: '다섯' }); assert.equal(got.at(-1).messages.length, 7, '앞 질문은 3개까지만 같이 보내요');
  await web(t3, { q: '새로', fresh: true }); assert.equal(got.at(-1).messages.length, 1, '새 대화는 앞 이야기를 안 보내요');
  await web(t3, { q: '이어서' }); assert.equal(got.at(-1).messages.length, 3);
  // 기억하기: 켜면 메모를 적고 꺼내 보고, 앞 대화를 하루 · 10개까지 이어요. 끄거나 디스코드면 쓰지 않아요
  { const { takeMemo, MEM } = await import('./src/ask.js'), t4 = await stok(env, '1004'), t5 = await stok(env, '1005'); let say = '';
    const list = async (t) => { const x = await worker.fetch(new Request('https://bot.test/ask?mem=1', { headers: { authorization: 'Bearer ' + t } }), env, ctx); return (await x.json()).mem; };
    assert.deepEqual(takeMemo('답\n- [기억] **형**이라고  불러 달라고 함\n[잊기] 2번, 3\n[기억] ' + 'ㄱ'.repeat(99) + '\n[기억] 셋째'), { a: '답', add: ['형이라고 불러 달라고 함', 'ㄱ'.repeat(MEM.len)], del: [2, 3] });
    assert.deepEqual(takeMemo('[기억]\n[17판] 그대로'), { a: '[17판] 그대로', add: [], del: [] });
    claude = (b) => { got.push(b); return res([{ type: 'text', text: say }], 'end_turn'); };
    const last = () => got.at(-1), q1 = () => last().messages.at(-1).content, memo = () => /기억하기가 켜져/.test(last().system.at(-1).text);
    say = '네 형!\n[기억] 형이라고 불러 달라고 함'; let m = await web(t4, { q: '형이라고 불러줘', mem: true });
    assert.deepEqual([m.a, m.saved.map((x) => x.text), m.gone], ['네 형!', ['형이라고 불러 달라고 함'], []]); assert.ok(memo()); assert.match(q1(), /기억 메모: 아직 없음/);
    assert.equal(asks().at(-1).a, '네 형!', '메모 줄은 대화에 남기지 않아요');
    say = '[기억] 정글 연습 중'; m = await web(t4, { q: '정글 연습 중이야', mem: true }); assert.equal(m.a, '기억해 둘게요!'); assert.match(q1(), /1\. 형이라고 불러 달라고 함\n질문/);
    say = '네\n[기억] 정글 연습 중'; m = await web(t4, { q: '또', mem: true }); assert.deepEqual(m.saved, [], '같은 메모는 한 번만'); assert.equal((await list(t4)).length, 2);
    assert.deepEqual(await list(t5), [], '다른 사람 메모는 안 보여요'); await web(t5, { q: '나는?', mem: true }); assert.doesNotMatch(JSON.stringify(last().messages), /형이라고|정글 연습/);
    // 끄면 메모를 안 보내고, 답에 [기억]이 있어도 적지 않아요. 디스코드에는 켜고 나눈 대화도 안 섞여요
    const count0 = (await list(t4)).length; await web(t4, { q: '끄고 물음' }); assert.ok(!memo()); assert.doesNotMatch(q1(), /기억 메모/); assert.equal((await list(t4)).length, count0);
    say = '네'; await ask('디스코드에서', '1004'); assert.equal(last().messages.length, 3); assert.match(last().messages[0].content, /끄고 물음/); assert.ok(!memo());
    // 15분이 지난 대화: 켰을 때만 이어져요. 하루가 지나면 메모만 남아요. 오래된 답은 줄여 보내요
    db.prepare("UPDATE asks SET ts = ts - 3600000, a = ? WHERE uid = '1004'").run('긴'.repeat(900)); await web(t4, { q: '끄고' }); assert.equal(last().messages.length, 1);
    await web(t4, { q: '켜고', mem: true }); assert.equal(last().messages.length, 13); assert.ok(last().messages[1].content.length < 310); assert.equal(last().messages[5].content.length < 310, true); assert.equal(last().messages[9].content.length, 900);
    db.prepare("UPDATE asks SET ts = ts - 90000000 WHERE uid = '1004'").run(); await web(t4, { q: '다음 날', mem: true }); assert.equal(last().messages.length, 1); assert.match(q1(), /2\. 정글 연습 중/);
    // 잊기: AI가 번호로, 사람이 직접. 남의 메모는 못 지워요
    say = '알겠어요\n[잊기] 1, 99'; m = await web(t4, { q: '형이라고 하지 마', mem: true }); assert.deepEqual(m.gone.map((x) => x.text), ['형이라고 불러 달라고 함']);
    const left = await list(t4); assert.deepEqual(left.map((x) => x.text), ['정글 연습 중']); await web(t5, { forget: left[0].id }); assert.equal((await list(t4)).length, 1);
    assert.equal((await web(t4, { forget: 'x' })).status, 400); assert.equal((await web(null, { forget: 'all' })).status, 401); assert.deepEqual((await web(t4, { forget: left[0].id })).mem, []);
    say = '네\n[기억] 비밀 메모'; m = await web(t4, { q: '이거 기억해', mem: true }); await web(t4, { forget: m.saved[0].id }); say = '네'; await web(t4, { q: '뭐였지', mem: true }); assert.doesNotMatch(JSON.stringify(last().messages), /이거 기억해|비밀/, '지운 메모가 나온 대화도 잊어요');
    // 20줄까지: 오래된 것부터 빠져요. 모두 지우면 대화도 잊어요
    for (let k = 1; k <= 25; k++) db.prepare("INSERT INTO mem (uid, ts, text) VALUES ('1004', 1, ?)").run('메모' + k); say = '네\n[기억] 새 것'; await web(t4, { q: '하나 더', mem: true });
    const full = await list(t4); assert.equal(full.length, MEM.max); assert.deepEqual([full[0].text, full.at(-1).text], ['메모7', '새 것']);
    assert.deepEqual((await web(t4, { forget: 'all' })).mem, []); say = '네'; await web(t4, { q: '처음', mem: true }); assert.equal(last().messages.length, 1); }
  claude = () => { throw new Error('부르면 안 돼요'); };
  const w2 = await web(t2, { q: '더' }); assert.match(w2.a, /30번을 다 썼어요/); assert.equal(w2.used, 30);
  assert.equal((await (await worker.fetch(new Request('https://bot.test/gspi/state'), env, ctx)).json()).ask, true);
  db.prepare("INSERT INTO asks (ts, uid, usd) VALUES (?, 'x', 3)").run(Date.now());
  await ask('또', '1003'); assert.match(lastMsg(), /질문 비용을 모두 썼어요/);
}
// 상점: 캐릭터 · 옷 사기와 입히기, 산 캐릭터의 말투
{
  const { CHARS, shopItem } = await import('../js/core.js'), { takeMood } = await import('./src/ask.js'), { Bank } = await import('./src/bank.js');
  const { DatabaseSync } = await import('node:sqlite'), { sessionToken } = await import('./src/gspi.js');
  const db = new DatabaseSync(':memory:'), bank = new Bank({ storage: { sql: { exec: (q, ...b) => { const r = db.prepare(q).all(...b).map((x) => ({ ...x })); return { toArray: () => r }; } } } });
  const env2 = { ...env, BANK: { idFromName: () => 1, get: () => ({ fetch: (u, i) => bank.fetch(new Request(u, i)) }) } };
  await bank.fetch(new Request('http://x', { method: 'POST', body: '{"op":"state"}' }));
  CHARS.push({ id: 'tst', name: '시험', price: 100, tone: '시험 말투', fits: [{ id: 'maid', name: '메이드', price: 50, set: {} }, { id: 'rich', name: '비싼 옷', price: 999, set: {} }] });
  const tok = await sessionToken(env2, '1003'), shop = async (b, t = tok) => { const it = shopItem(b.buy), body = it ? { price: b.coupon === 'half' ? Math.floor(it.price / 2) : it.price, ...b } : b, r = await worker.fetch(new Request('https://bot.test/gspi/shop', { method: 'POST', headers: { authorization: 'Bearer ' + t }, body: JSON.stringify(body) }), env2, ctx); return { status: r.status, ...(await r.json()) }; };
  assert.equal(shopItem('tst/maid').price, 50); assert.equal(shopItem('tst/none'), null); assert.equal(shopItem('none'), null); assert.equal(shopItem('tst/'), null); assert.equal(shopItem(null), null);
  assert.equal((await shop({ buy: 'tst' }, await sessionToken(env2, '424242'))).status, 403);
  assert.match((await shop({ buy: 'tst' })).error, /100 모자라요/);
  const me3 = JSON.parse(JSON.stringify(await (await worker.fetch(new Request('https://bot.test/gspi/me', { headers: { authorization: 'Bearer ' + tok } }), env2, ctx)).json()));
  db.prepare("INSERT INTO ledger (pid, ts, kind, amount) VALUES (?, 1, 'admin', 200)").run(me3.pid);
  assert.match((await shop({ buy: 'nope' })).error, /없는 상품/); assert.match((await shop({ buy: 'tst/maid' })).error, /캐릭터를 먼저/); assert.match((await shop({ set: 'tst' })).error, /아직 사지 않은/);
  for (const price of [1, 99, '100', null]) { const x = await shop({ buy: 'tst', price }); assert.equal(x.status, 409); assert.match(x.error, /가격이 바뀌었어요/); }
  let r = await shop({ buy: 'tst' }); assert.deepEqual([r.owned, r.on, r.wear, r.bal], [['tst'], 'tst', { tst: null }, 100], '가격은 서버 목록으로만');
  assert.match((await shop({ buy: 'tst' })).error, /이미/); assert.match((await shop({ buy: 'tst/rich' })).error, /모자라요/); assert.match((await shop({ set: 'tst', wear: 'maid' })).error, /사지 않은 옷/);
  r = await shop({ buy: 'tst/maid' }); assert.deepEqual([r.on, r.wear.tst, r.bal], ['tst', 'maid', 50]);
  r = await shop({ set: null }); assert.deepEqual([r.on, r.wear.tst], [null, 'maid']); r = await shop({ set: 'tst', wear: null }); assert.deepEqual([r.on, r.wear.tst], ['tst', null]);
  assert.equal((await shop({ set: 'tst/maid' })).status, 400); assert.equal((await shop({ set: 'tst', wear: 'zzz' })).status, 400);
  assert.deepEqual(takeMood('[기쁨] 이겼어요'), { mood: 'joy', a: '이겼어요' }); assert.deepEqual(takeMood('[17판] 그대로'), { mood: 'calm', a: '[17판] 그대로' });
  // 사람이 고른 기분: 목록에 있는 것만 말투 안내에 들어가요
  const said = []; claude = (b) => { said.push(b.system.at(-1).text); return Response.json({ id: 'm', type: 'message', role: 'assistant', content: [{ type: 'text', text: '[기쁨] 네' }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } }); };
  const feel = async (mood) => (await worker.fetch(new Request('https://bot.test/ask', { method: 'POST', headers: { authorization: 'Bearer ' + tok }, body: JSON.stringify({ q: '안녕', char: 'tst', mood }) }), { ...env2, ANTHROPIC_API_KEY: 'sk-test' }, ctx)).json();
  assert.deepEqual([(await feel('angry')).a, (await feel(null)).mood], ['네', 'joy']); await feel('constructor'); await feel({ x: 1 });
  assert.match(said[0], /지금 기분은 "분함"으로/); for (const x of said.slice(1)) { assert.match(x, /시험 말투/); assert.doesNotMatch(x, /지금 기분은/); }
  await feel('joy'); await worker.fetch(new Request('https://bot.test/ask', { method: 'POST', headers: { authorization: 'Bearer ' + tok }, body: JSON.stringify({ q: '캐릭터 없이', mood: 'angry' }) }), { ...env2, ANTHROPIC_API_KEY: 'sk-test' }, ctx);
  assert.match(said.at(-1), /평소의 말투로/); assert.doesNotMatch(said.at(-1), /시험 말투|지금 기분은/);
  // 디스코드도 세워 둔 캐릭터가 이름을 달고 답하고, 사이트 대화와 이어져요. 치우면 원래대로
  { const { answer } = await import('./src/ask.js'), e3 = { ...env2, ANTHROPIC_API_KEY: 'sk-test' }, load = async () => ({ players: JSON.parse(files.players.text), matches: [], rulesets: [], R: {} }), turns = [], was = claude;
    claude = (b) => { turns.push(b.messages.length); return was(b); };
    await shop({ set: 'tst' }); assert.equal(await answer(e3, { uid: '1003', q: '디스코드에서', load }), '🎭 **시험**\n네'); assert.match(said.at(-1), /시험 말투/); assert.ok(turns.at(-1) > 1, '사이트 대화에 이어서 답해요');
    await shop({ set: null }); assert.equal(await answer(e3, { uid: '1003', q: '혼자', load }), '[기쁨] 네'); assert.match(said.at(-1), /평소의 말투로/);
    assert.match(await answer(e3, { uid: '424242', q: '나', load }), /^내전 선수로 등록한/); await shop({ set: 'tst' }); }
  // 첫 구매 쿠폰: 캐릭터 1장 · 옷 1장, 한 번씩만. 절반 값만 내고, 다른 사람 것과 섞이지 않아요
  { const t2 = await sessionToken(env2, '1002'), p2 = JSON.parse(files.players.text).find((p) => p.discordId === '1002').id, spent = () => db.prepare("SELECT COALESCE(SUM(amount), 0) AS s, COUNT(*) AS n FROM ledger WHERE pid = ? AND kind = 'shop'").get(p2);
    db.prepare("INSERT INTO ledger (pid, ts, kind, amount) VALUES (?, 1, 'admin', 560)").run(p2); const old = await shop({ buy: 'tst', coupon: true, price: undefined }, t2); assert.equal(old.status, 409); assert.match(old.error, /새로고침/);
    assert.match((await shop({ buy: 'tst/maid', coupon: 'half' }, t2)).error, /캐릭터를 먼저/);
    let c = await shop({ buy: 'tst', coupon: 'half' }, t2); assert.deepEqual([c.owned, c.on, c.free], [['tst'], 'tst', { char: false, fit: true }]);
    assert.match((await shop({ buy: 'mao', coupon: 'half' }, t2)).error, /이미 쓴 쿠폰/); assert.match((await shop({ buy: 'tst', coupon: 'half' }, t2)).error, /이미 가지고/);
    c = await shop({ buy: 'tst/rich', coupon: 'half' }, t2); assert.deepEqual([c.wear.tst, c.free], ['rich', { char: false, fit: false }]);
    assert.match((await shop({ buy: 'tst/maid', coupon: 'half' }, t2)).error, /이미 쓴 쿠폰/); assert.deepEqual({ ...spent() }, { s: -549, n: 2 }, '100 → 50, 999 → 499');
    assert.match((await shop({ buy: 'mao', coupon: 'half' })).error, /모자라요/); assert.deepEqual((await shop({ set: 'tst' })).free, { char: true, fit: true }, '이미 BP로 산 사람도 쿠폰은 그대로'); db.prepare("DELETE FROM ledger WHERE pid = ?").run(p2); }
  // 관리자에게 상품 모두 주기: 안 가진 것만, BP는 그대로, 한 번만
  { const { onCron } = await import('./src/gspi.js'), me3 = JSON.parse(files.players.text).find((p) => p.discordId === '1003'), other = JSON.parse(files.players.text).find((p) => p.discordId === '1002');
    const e4 = { ...env2, ADMIN_IDS: '1003' }, deps = { read: async () => ({ data: JSON.parse(files.players.text) }), loadAll: async () => ({ players: [], matches: [], R: {} }) }, one = Date.UTC(2027, 0, 2, 0, 1);
    const op = async (o) => (await bank.fetch(new Request('http://x', { method: 'POST', body: JSON.stringify(o) }))).json(), sum = () => db.prepare('SELECT SUM(amount) AS s FROM ledger WHERE pid = ?').get(me3.id).s, b0 = sum(), on0 = (await op({ op: 'chars', pid: me3.id })).on;
    await onCron(e4, deps, one); const all = CHARS.flatMap((c) => [c.id, ...(c.fits ?? []).map((f) => `${c.id}/${f.id}`)]), c3 = await op({ op: 'chars', pid: me3.id });
    assert.deepEqual([...c3.owned].sort(), [...all].sort()); assert.equal(sum(), b0); assert.equal(c3.on, on0); assert.deepEqual((await op({ op: 'chars', pid: other.id })).owned, []);
    const rows = () => db.prepare("SELECT COUNT(*) AS n FROM ledger WHERE kind = 'shop'").get().n, n0 = rows(); await onCron(e4, deps, one); assert.equal(rows(), n0); }
  // 공개하면 안 되는 모델: 등록한 선수가 받은 주소로만, 정해진 파일만
  Object.assign(CHARS.at(-1), { priv: true, model: 'tst/a.model3.json' });
  const blobs = { 'tst/a.model3.json': '{}', 'tst/tex/t_0.png': 'PNG', 'mao/x.json': '{}', 'tst/note.txt': 'x' };
  env2.MODELS = { get: async (k) => (k in blobs ? new Blob([blobs[k]]).stream() : null) };
  const get = async (p) => { const x = await worker.fetch(new Request('https://bot.test' + p, { headers: { origin: 'https://example.test' } }), env2, ctx); return { status: x.status, text: await x.text(), h: x.headers }; };
  const askBase = async (t) => { const x = await worker.fetch(new Request('https://bot.test/gspi/model', { method: 'POST', headers: { authorization: 'Bearer ' + t }, body: '{}' }), env2, ctx); return { status: x.status, ...(await x.json()) }; };
  const { base } = await askBase(tok); assert.match(base, /^\/gspi\/model\/1003\.\d+\.\w{40}\/$/);
  assert.equal((await askBase(await sessionToken(env2, '424242'))).status, 403); assert.equal((await askBase('x')).status, 401);
  const ok = await get(base + 'tst/a.model3.json'); assert.deepEqual([ok.status, ok.text, ok.h.get('content-type'), ok.h.get('access-control-allow-origin')], [200, '{}', 'application/json', 'https://example.test']);
  assert.equal((await get(base + 'tst/tex/t_0.png')).text, 'PNG');
  for (const p of ['mao/x.json', 'tst/note.txt', 'tst/none.png']) assert.equal((await get(base + p)).status, 404, p);
  assert.equal((await get(`/gspi/model/${tok}/tst/a.model3.json`)).status, 403, '로그인 표식으로는 못 받아요');
  assert.equal((await get(base.replace('1003', '1002') + 'tst/a.model3.json')).status, 403); assert.equal((await get('/gspi/model/1003.1700000000.' + '0'.repeat(40) + '/tst/a.model3.json')).status, 403);
  const { checkSession, modelBase } = await import('./src/gspi.js'); assert.equal(await checkSession(env2, base.split('/')[3]), null, '모델 주소로는 로그인 못 해요');
  assert.equal((await get((await modelBase(env2, '1003', Date.now() - 3 * 86400e3)) + 'tst/a.model3.json')).status, 403, '기한이 지난 주소');
  CHARS.pop();
}
console.log('\n모든 테스트 통과');
