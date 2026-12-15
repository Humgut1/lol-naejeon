// 내전 도우미 디스코드 봇 — Cloudflare Worker (상시 서버 없이 명령어·버튼 요청에만 반응)
// 데이터는 GitHub 저장소의 data/*.json 이 원본이고, 봇은 거기에 커밋만 해요.
import { verifyKey } from 'discord-interactions';
import { buildCommands } from './commands.js';
import { POS, POS_KO, tierLabel, computeStats, balance } from '../../js/core.js';

const EPHEMERAL = 64;
const json = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
const say = (content, extra = {}) => json({ type: 4, data: { content, allowed_mentions: { parse: [] }, ...extra } });
const whisper = (content) => say(content, { flags: EPHEMERAL });

/* ---------- GitHub 저장소 읽기 · 쓰기 ---------- */
const b64decode = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
const b64encode = (s) => { const b = new TextEncoder().encode(s); let out = ''; for (let i = 0; i < b.length; i += 0x8000) out += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(out); };

async function gh(env, file, init = {}) {
  const url = `https://api.github.com/repos/${env.GITHUB_REPO}/contents/data/${file}.json` + (init.method ? '' : `?ref=${env.GITHUB_BRANCH}`);
  const r = await fetch(url, { ...init, headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'naejeon-bot' } });
  if (!r.ok) throw new Error(`GitHub ${init.method ?? 'GET'} ${file}: ${r.status}`);
  return r.json();
}
async function read(env, file) { const j = await gh(env, file); return { data: JSON.parse(b64decode(j.content)), sha: j.sha }; }
async function write(env, file, text, sha, message) {
  await gh(env, file, { method: 'PUT', body: JSON.stringify({ message, content: b64encode(text), sha, branch: env.GITHUB_BRANCH }) });
}
const matchesText = (ms) => '[\n' + ms.map((m) => '  ' + JSON.stringify(m)).join(',\n') + '\n]\n';

async function loadAll(env) {
  const [players, matches, rulesets] = await Promise.all([read(env, 'players'), read(env, 'matches'), read(env, 'rulesets')]);
  const R = Object.fromEntries(rulesets.data.map((r) => [r.id, r]));
  return { players: players.data, matches: matches.data, rulesets: rulesets.data, R, st: computeStats(players.data, matches.data, R) };
}

/* ---------- 메시지 만들기 ---------- */
// 버튼 custom_id 에 팀 구성을 그대로 담아요 (서버에 따로 저장하는 상태가 없어요).
//   w|<blue·red>|<룰>|<포지션 1·0>|<블루 id들,레드 id들>     re|<룰>|<몇 번째 안>|<참가자 id들>     undo|<경기 id>
const btn = (label, custom_id, style = 2) => ({ type: 2, style, label, custom_id });
const row = (...components) => ({ type: 1, components });

function teamMessage(rule, option, optIndex, ids) {
  const withPos = option.blue.members.some((m) => m.pos);
  const line = (t) => t.members.map((m) => `${m.pos ? `\`${POS_KO[m.pos]}\` ` : ''}**${m.p.name}** (${tierLabel(m.p)})`).join(withPos ? '\n' : ' · ');
  const order = [...option.blue.members, ...option.red.members].map((m) => m.p.id).join(',');
  return {
    content: `${rule.emoji} **${rule.name}** · ${optIndex + 1}안\n\n🟦 **블루**\n${line(option.blue)}\n\n🟥 **레드**\n${line(option.red)}`,
    components: [row(
      btn('블루 승', `w|blue|${rule.id}|${withPos ? 1 : 0}|${order}`, 1),
      btn('레드 승', `w|red|${rule.id}|${withPos ? 1 : 0}|${order}`, 4),
      btn('다시 짜기', `re|${rule.id}|${(optIndex + 1) % 3}|${ids.join(',')}`),
    )],
    allowed_mentions: { parse: [] },
  };
}

function captainMessage(rule, res) {
  const [c1, c2] = res.captains;
  return {
    content: `${rule.emoji} **${rule.name}**\n🟦 팀장 **${c1.name}** · 🟥 팀장 **${c2.name}**\n\n**픽 순서** ${res.order.map((c, i) => `${i + 1}. ${c.name}`).join(' → ')}\n**남은 사람** ${res.rest.map((p) => `${p.name} (${POS_KO[p.main]})`).join(', ')}\n\n-# 팀장 드래프트는 팀이 정해진 뒤의 승패 버튼을 아직 지원하지 않아요.`,
    components: [], allowed_mentions: { parse: [] },
  };
}

function makeTeams(all, ruleId, ids, optIndex) {
  const rule = all.R[ruleId];
  const P = Object.fromEntries(all.players.map((p) => [p.id, p]));
  const res = balance(ids.map((id) => P[id]), rule, all.st);
  if (res.kind === 'captain') return captainMessage(rule, res);
  const i = Math.min(optIndex, res.options.length - 1);
  return teamMessage(rule, res.options[i], i, ids);
}

/* ---------- 명령어 ---------- */
const opt = (i, name) => i.data.options?.find((o) => o.name === name)?.value;

async function cmdNaejeon(i, env) {
  const ruleId = opt(i, '룰') ?? 'standard';
  return json({ type: 4, data: { flags: EPHEMERAL, content: '오늘 참가하는 사람을 골라주세요 (짝수, 최대 10명)',
    components: [row({ type: 5, custom_id: `pick|${ruleId}`, placeholder: '참가자 선택', min_values: 2, max_values: 10 })] } });
}

async function cmdRank(i, env) {
  const all = await loadAll(env);
  const pool = opt(i, '종류') ?? 'sr';
  const rows = all.players.filter((p) => all.st[p.id].pg[pool].g).sort((a, b) => all.st[b.id].pg[pool].w - all.st[a.id].pg[pool].w || all.st[a.id].pg[pool].g - all.st[b.id].pg[pool].g).slice(0, 10)
    .map((p, n) => { const g = all.st[p.id].pg[pool]; return `${['🥇', '🥈', '🥉'][n] ?? `${n + 1}.`} **${p.name}** ${g.w}승 ${g.g - g.w}패 (${Math.round((g.w / g.g) * 100)}%)`; });
  return say(`🏆 **${pool === 'aram' ? '칼바람' : '협곡'} 전적 순위**\n${rows.join('\n') || '아직 기록이 없어요'}\n\n${env.SITE_URL}#/rank`);
}

async function doRegister(i, env) {
  const target = opt(i, '대상') ?? (i.member?.user ?? i.user).id;
  const member = i.data.resolved?.members?.[target] ?? (target === i.member?.user?.id ? i.member : null);
  const user = i.data.resolved?.users?.[target] ?? i.member?.user ?? i.user;
  const name = (opt(i, '이름') ?? member?.nick ?? user.global_name ?? user.username).slice(0, 20);
  const main = opt(i, '주포지션'), sub = opt(i, '부포지션'), riotId = opt(i, '롤닉네임');
  if (main === sub) return '주 포지션과 부 포지션은 서로 달라야 해요.';
  // 롤닉네임이 있으면 Riot API 로 티어와 주 챔피언을 불러오고, 직접 고른 티어가 있으면 그게 우선이에요.
  let riot = null, note = '';
  if (riotId && env.RIOT_API_KEY) {
    try { riot = await riotLookup(env, riotId); } catch (e) { note = `\n-# 자동 조회 실패: ${e.message}`; }
  }
  const tier = opt(i, '티어') ?? riot?.tier;
  if (!tier) return `티어를 알 수 없어요. \`티어\` 칸을 직접 골라주세요.${riot ? ' (이번 시즌 랭크 기록이 없어요)' : ''}${note}`;
  const division = opt(i, '티어') ? null : riot?.division ?? null;
  const { data: players, sha } = await read(env, 'players');
  let p = players.find((x) => x.discordId === target);
  const isNew = !p;
  if (isNew) {
    const next = Math.max(0, ...players.map((x) => +String(x.id).replace(/\D/g, '') || 0)) + 1;
    p = { id: 'p' + String(next).padStart(2, '0'), discordId: target };
    players.push(p);
  }
  Object.assign(p, { name, tier, main, sub, ...(riotId ? { riotId: riot?.riotId ?? riotId } : {}), ...(riot?.champs.length ? { champs: riot.champs } : {}) });
  if (division) p.division = division; else delete p.division;
  await write(env, 'players', JSON.stringify(players, null, 2) + '\n', sha, `봇: ${name} ${isNew ? '등록' : '정보 수정'}`);
  return `✅ **${name}** ${isNew ? '등록 완료!' : '정보를 수정했어요'} · ${tierLabel(p)} · 주 ${POS_KO[main]} / 부 ${POS_KO[sub]}${p.champs?.length ? ` · 주챔 ${p.champs.join(', ')}` : ''}${note}`;
}

/* ---------- Riot API (등록할 때 티어·주 챔피언 조회용으로만 써요) ---------- */
const TIER_KO = { IRON: '아이언', BRONZE: '브론즈', SILVER: '실버', GOLD: '골드', PLATINUM: '플래티넘', EMERALD: '에메랄드', DIAMOND: '다이아', MASTER: '마스터', GRANDMASTER: '그랜드마스터', CHALLENGER: '챌린저' };

async function riotLookup(env, riotId) {
  const [gameName, tagLine] = riotId.split('#').map((x) => x.trim());
  if (!gameName || !tagLine) throw new Error('롤닉네임은 `이름#태그` 형식으로 적어주세요');
  const get = async (url) => {
    const r = await fetch(url, { headers: { 'X-Riot-Token': env.RIOT_API_KEY } });
    if (!r.ok) throw new Error(r.status === 404 ? '그 롤닉네임을 찾지 못했어요' : `Riot API 응답 ${r.status}`);
    return r.json();
  };
  const acc = await get(`https://asia.api.riotgames.com/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}`);
  const kr = 'https://kr.api.riotgames.com/lol';
  const [entries, mastery, names] = await Promise.all([
    get(`${kr}/league/v4/entries/by-puuid/${acc.puuid}`),
    get(`${kr}/champion-mastery/v4/champion-masteries/by-puuid/${acc.puuid}/top?count=3`),
    championNames(),
  ]);
  const e = entries.find((q) => q.queueType === 'RANKED_SOLO_5x5') ?? entries.find((q) => q.queueType === 'RANKED_FLEX_SR');
  const apex = e && ['MASTER', 'GRANDMASTER', 'CHALLENGER'].includes(e.tier);
  return { riotId: `${acc.gameName}#${acc.tagLine}`, tier: e ? TIER_KO[e.tier] ?? null : null, division: e && !apex ? e.rank : null,
    champs: mastery.map((x) => names[x.championId]).filter(Boolean) };
}
// 챔피언 번호 → 한글 이름 (Data Dragon, 키 필요 없음)
async function championNames() {
  const dd = 'https://ddragon.leagueoflegends.com';
  const [ver] = await fetch(`${dd}/api/versions.json`).then((r) => r.json());
  const { data } = await fetch(`${dd}/cdn/${ver}/data/ko_KR/champion.json`).then((r) => r.json());
  return Object.fromEntries(Object.values(data).map((c) => [c.key, c.name]));
}

/* ---------- 버튼 · 선택 ---------- */
async function onPick(i, env, ruleId) {
  const picked = i.data.values;
  if (picked.length % 2) return whisper(`짝수 인원이 필요해요 (지금 ${picked.length}명).`);
  const all = await loadAll(env);
  const rule = all.R[ruleId];
  if (!rule) return whisper('없는 룰이에요.');
  if (rule.method === 'captain' && picked.length < 4) return whisper('팀장 드래프트는 4명 이상이어야 해요.');
  const byDiscord = Object.fromEntries(all.players.filter((p) => p.discordId).map((p) => [p.discordId, p]));
  const missing = picked.filter((d) => !byDiscord[d]);
  if (missing.length) return whisper(`아직 등록하지 않은 사람이 있어요: ${missing.map((d) => `<@${d}>`).join(' ')}\n\`/등록\` 을 먼저 해주세요.`);
  return json({ type: 4, data: makeTeams(all, ruleId, picked.map((d) => byDiscord[d].id), 0) });
}

async function onReroll(i, env, ruleId, optIndex, ids) {
  const all = await loadAll(env);
  return json({ type: 7, data: makeTeams(all, ruleId, ids.split(','), +optIndex) });
}

const kstNow = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 19) + '+09:00';
const base = (i) => i.message.content.split('\n\n✅')[0].split('\n\n⏳')[0].split('\n\n↩️')[0].split('\n\n⚠️')[0];

async function doWin(i, env, side, ruleId, withPos, order) {
  const id = 'd' + i.message.id;
  const { data: matches, sha } = await read(env, 'matches');
  if (matches.some((m) => m.id === id)) return { content: `${base(i)}\n\n⚠️ 이미 기록된 경기예요.`, components: [] };
  const ids = order.split(','), half = ids.length / 2;
  const team = (list) => list.map((player, n) => ({ player, ...(withPos === '1' ? { pos: POS[n] } : {}) }));
  matches.push({ id, date: kstNow(), ruleset: ruleId, winner: side, teams: { blue: team(ids.slice(0, half)), red: team(ids.slice(half)) }, source: 'discord' });
  await write(env, 'matches', matchesText(matches), sha, `봇: 경기 기록 ${id} (${side} 승)`);
  const who = (i.member?.user ?? i.user).id;
  return { content: `${base(i)}\n\n✅ **${side === 'blue' ? '🟦 블루' : '🟥 레드'} 승리**로 기록했어요 (<@${who}>) · 사이트에는 1~2분 뒤 반영돼요`,
    components: [row(btn('기록 취소', `undo|${id}`), { type: 2, style: 5, label: '전적 보기', url: `${env.SITE_URL}#/matches` })] };
}

async function doUndo(i, env, id) {
  const { data: matches, sha } = await read(env, 'matches');
  const m = matches.find((x) => x.id === id);
  if (!m) return { content: `${base(i)}\n\n⚠️ 이미 취소된 기록이에요.`, components: [] };
  await write(env, 'matches', matchesText(matches.filter((x) => x.id !== id)), sha, `봇: 경기 기록 취소 ${id}`);
  const order = [...m.teams.blue, ...m.teams.red].map((e) => e.player).join(','), wp = m.teams.blue[0].pos ? 1 : 0;
  return { content: `${base(i)}\n\n↩️ 기록을 취소했어요. 다시 눌러서 기록할 수 있어요.`,
    components: [row(btn('블루 승', `w|blue|${m.ruleset}|${wp}|${order}`, 1), btn('레드 승', `w|red|${m.ruleset}|${wp}|${order}`, 4))] };
}

// GitHub 커밋은 3초를 넘길 수 있어서, 먼저 응답하고 끝나면 메시지를 고쳐요.
function later(i, ctx, first, work) {
  ctx.waitUntil((async () => {
    let body;
    try { body = await work(); if (typeof body === 'string') body = { content: body }; }
    catch (e) { body = { content: `${i.message ? base(i) + '\n\n' : ''}⚠️ 실패했어요: ${e.message}. 잠시 뒤 다시 시도해 주세요.` }; }
    await fetch(`https://discord.com/api/v10/webhooks/${i.application_id}/${i.token}/messages/@original`, {
      method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ allowed_mentions: { parse: [] }, ...body }) });
  })());
  return json(first);
}

/* ---------- 진입점 ---------- */
export default {
  async fetch(request, env, ctx) {
    if (new URL(request.url).pathname === '/register') {
      // 슬래시 명령어를 디스코드에 (다시) 등록해요. 정해진 목록으로 덮어쓰기만 해서 누가 호출해도 결과는 같아요.
      if (!env.DISCORD_TOKEN || !env.GITHUB_TOKEN) return new Response('DISCORD_TOKEN, GITHUB_TOKEN 시크릿이 아직 없어요.', { status: 503 });
      const commands = buildCommands((await read(env, 'rulesets')).data);
      const r = await fetch(`https://discord.com/api/v10/applications/${env.DISCORD_APP_ID}/commands`, {
        method: 'PUT', headers: { authorization: `Bot ${env.DISCORD_TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify(commands) });
      return new Response(r.ok ? `명령어 ${commands.length}개 등록 완료` : `등록 실패 (${r.status})`, { status: r.ok ? 200 : 502 });
    }
    if (request.method !== 'POST') return new Response('내전 도우미 봇이 동작 중이에요.');
    const body = await request.text();
    const ok = await verifyKey(body, request.headers.get('x-signature-ed25519') ?? '', request.headers.get('x-signature-timestamp') ?? '', env.DISCORD_PUBLIC_KEY);
    if (!ok) return new Response('bad signature', { status: 401 });
    const i = JSON.parse(body);
    try {
      if (i.type === 1) return json({ type: 1 });
      if (i.type === 2) {
        if (i.data.name === '내전') return await cmdNaejeon(i, env);
        if (i.data.name === '랭킹') return await cmdRank(i, env);
        if (i.data.name === '등록') return later(i, ctx, { type: 5, data: { flags: EPHEMERAL } }, () => doRegister(i, env));
      }
      if (i.type === 3) {
        const [kind, ...a] = i.data.custom_id.split('|');
        if (kind === 'pick') return await onPick(i, env, a[0]);
        if (kind === 're') return await onReroll(i, env, ...a);
        const wait = { type: 7, data: { content: `${base(i)}\n\n⏳ 처리 중…`, components: [], allowed_mentions: { parse: [] } } };
        if (kind === 'w') return later(i, ctx, wait, () => doWin(i, env, ...a));
        if (kind === 'undo') return later(i, ctx, wait, () => doUndo(i, env, a[0]));
      }
      return whisper('알 수 없는 요청이에요.');
    } catch (e) {
      return whisper(`⚠️ 오류가 났어요: ${e.message}`);
    }
  },
};
