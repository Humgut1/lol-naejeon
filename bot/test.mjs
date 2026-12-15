// 봇 스모크 테스트: 디스코드·GitHub 를 흉내 내서 요청 흐름 전체를 돌려봐요. `node test.mjs`
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import worker from './src/index.js';

const { publicKey, privateKey } = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']);
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const env = { GITHUB_REPO: 'o/r', GITHUB_BRANCH: 'main', GITHUB_TOKEN: 't', SITE_URL: 'https://example.test/', DISCORD_PUBLIC_KEY: hex(await crypto.subtle.exportKey('raw', publicKey)) };

// 가짜 GitHub: 메모리 안의 파일 세 개
const files = {};
for (const f of ['players', 'matches', 'rulesets']) files[f] = { text: readFileSync(new URL(`../data/${f}.json`, import.meta.url), 'utf8'), sha: 1 };
const players = JSON.parse(files.players.text);
players.slice(0, 10).forEach((p, n) => (p.discordId = String(1000 + n)));
files.players.text = JSON.stringify(players);
const patches = [];
globalThis.fetch = async (url, init = {}) => {
  url = String(url);
  if (url.startsWith('https://discord.com/')) { patches.push(JSON.parse(init.body)); return new Response('{}'); }
  if (url.includes('api.riotgames.com')) {
    assert.equal(init.headers['X-Riot-Token'], 'riot-key');
    if (url.includes('/accounts/by-riot-id/')) return url.includes(encodeURIComponent('없는사람')) ? new Response('{}', { status: 404 }) : new Response(JSON.stringify({ puuid: 'PU', gameName: 'Hide on bush', tagLine: 'KR1' }));
    if (url.includes('/league/v4/entries/by-puuid/PU')) return new Response(JSON.stringify([{ queueType: 'RANKED_FLEX_SR', tier: 'GOLD', rank: 'I' }, { queueType: 'RANKED_SOLO_5x5', tier: 'EMERALD', rank: 'II' }]));
    if (url.includes('/champion-masteries/by-puuid/PU/top')) return new Response(JSON.stringify([{ championId: 103 }, { championId: 64 }]));
  }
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
const [bw, rw, re] = r.data.components[0].components;
for (const b of [bw, rw, re]) assert.ok(b.custom_id.length <= 100, 'custom_id 길이');
const msg = { id: '555', content: r.data.content };

r = await send({ type: 3, message: msg, data: { custom_id: re.custom_id } });
assert.equal(r.type, 7); assert.match(r.data.content, /2안/);

r = await send({ type: 3, message: msg, data: { custom_id: rw.custom_id } });
assert.equal(r.type, 7); assert.equal(r.data.components.length, 0);
assert.equal(count(), before + 1);
const saved = JSON.parse(files.matches.text).at(-1);
assert.deepEqual([saved.id, saved.winner, saved.ruleset, saved.source, saved.teams.blue.length, saved.teams.red[4].pos], ['d555', 'red', 'standard', 'discord', 5, 'SUP']);
assert.ok(files.matches.text.split('\n').length === before + 4, '파일 형식 유지');
assert.match(patches.at(-1).content, /레드 승리/);
const undo = patches.at(-1).components[0].components[0].custom_id;

r = await send({ type: 3, message: msg, data: { custom_id: bw.custom_id } });
assert.match(patches.at(-1).content, /이미 기록된/); assert.equal(count(), before + 1);

r = await send({ type: 3, message: { ...msg, content: patches.at(-2).content }, data: { custom_id: undo } });
assert.equal(count(), before); assert.match(patches.at(-1).content, /취소했어요/);
assert.equal(patches.at(-1).components[0].components[0].custom_id, bw.custom_id);
assert.ok(!patches.at(-1).content.includes('레드 승리'));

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

r = await send({ type: 2, data: { name: '랭킹' } });
assert.match(r.data.content, /🥇/);
console.log('\n모든 테스트 통과');
