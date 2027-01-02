// 내전 도우미 디스코드 봇 — Cloudflare Worker (상시 서버 없이 명령어·버튼 요청에만 반응)
// 데이터는 GitHub 저장소의 data/*.json 이 원본이고, 봇은 거기에 커밋만 해요.
import { verifyKey } from 'discord-interactions';
import { buildCommands } from './commands.js';
import { Bank } from './bank.js';
import { hasBank, bank, syncEarn, handleGspi, onCron, sessionToken, isAdmin } from './gspi.js';
import { handleLate } from './late.js';
import { answer, askUsage, handleAsk } from './ask.js';
import { statPlayers } from '../../js/rofl.js';
import { POS, POS_KO, MVP_KO, tierLabel, computeStats, balance, mvp, riotNorm, findByRiot, computeMMR, mmrConfig, laneRater } from '../../js/core.js';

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
  // 팀 짜기에 쓰는 라인별 레이팅 (규칙 · 자체 티어는 관리자 페이지에서 정한 값)
  let cfg = mmrConfig(null);
  try { if (hasBank(env)) cfg = mmrConfig((await bank(env, 'kvGet', { k: 'mmr' })).v); } catch (e) { console.log('레이팅 설정 읽기 실패', e.message); }
  const lr = laneRater(computeMMR(players.data, matches.data, R, cfg), cfg);
  return { players: players.data, matches: matches.data, rulesets: rulesets.data, R, st: computeStats(players.data, matches.data, R), lr };
}

// 경기가 생기거나 바뀌면 그 경기의 포인트(BP)를 다시 맞춰요. 포인트 쪽이 실패해도 경기 기록은 그대로 둬요.
async function earn(env, matches, R, mids) {
  if (!hasBank(env)) return;
  try { await syncEarn(env, matches, R ?? Object.fromEntries((await read(env, 'rulesets')).data.map((r) => [r.id, r])), { mids }); } catch (e) { console.log('BP 반영 실패', e.message); }
}
export { Bank };

/* ---------- 메시지 만들기 ---------- */
// 버튼 custom_id 에 팀 구성을 그대로 담아요 (서버에 따로 저장하는 상태가 없어요).
//   w|<blue·red>|<룰>|<포지션 1·0>|<블루 id들,레드 id들>     re|<룰>|<몇 번째 안>|<참가자 id들>     undo|<경기 id>
const btn = (label, custom_id, style = 2) => ({ type: 2, style, label, custom_id });
const row = (...components) => ({ type: 1, components });

function teamMessage(rule, option, optIndex, ids) {
  const withPos = option.blue.members.some((m) => m.pos);
  const line = (t) => t.members.map((m) => `${m.pos ? `\`${POS_KO[m.pos]}\` ` : ''}**${m.p.name}** (${option.lanes ? `${m.score} · ` : ''}${tierLabel(m.p)})`).join(withPos ? '\n' : ' · ');
  const g = option.gaps, gapLine = g ? `\n\n-# 레이팅 차 — 팀 평균 ${Math.round(g.total)} · 미드+정글 ${Math.round(g.midjgl)} · 원딜+서폿 ${Math.round(g.bot)} · 탑 ${Math.round(g.top)}` : '';
  const order = [...option.blue.members, ...option.red.members].map((m) => m.p.id).join(',');
  return {
    content: `${rule.emoji} **${rule.name}** · ${optIndex + 1}안\n\n🟦 **블루**\n${line(option.blue)}\n\n🟥 **레드**\n${line(option.red)}${gapLine}\n\n-# 경기가 끝나면 \`/리플레이\` 로 리플레이를 올려주세요. 리플레이로만 기록돼요.`,
    // 승패 버튼은 없앴어요. 전적 · 통계 · BP · 레이팅은 리플레이로 올라온 경기만 넣어요 (사용자 결정 2026-12-16).
    components: [row(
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
  const res = balance(ids.map((id) => P[id]), rule, all.st, all.lr);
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
  // 리플레이로 먼저 만들어진 임시 선수(미등록)가 같은 롤닉네임이면 그 기록을 그대로 이어받아요.
  const rid = riotNorm(riot?.riotId ?? riotId);
  let p = players.find((x) => x.discordId === target) ?? (rid ? players.find((x) => x.guest && riotNorm(x.riotId) === rid) : undefined);
  // 한 롤 계정은 한 사람만 쓸 수 있어요 (리플레이에서 선수를 롤닉네임으로 찾기 때문이에요).
  const owner = (id) => players.find((x) => !x.guest && x.discordId !== target && (riotNorm(x.riotId) === id || x.alts?.some((a) => riotNorm(a) === id)));
  const taken = rid ? owner(rid) : null;
  if (taken) return `그 롤닉네임은 이미 **${taken.name}** 님이 등록했어요. 본인 롤닉네임을 넣어주세요.`;
  // 부캐: 칸마다 따로 바꿔요. 안 적은 칸은 그대로 두고, "없음" 이라고 적으면 그 칸을 지워요.
  const slots = [p?.alts?.[0] ?? null, p?.alts?.[1] ?? null];
  for (const [n, raw] of [opt(i, '부캐1'), opt(i, '부캐2')].entries()) {
    if (raw === undefined) continue;
    const text = String(raw).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40);
    if (['없음', '삭제', '-', 'x', 'X'].includes(text)) { slots[n] = null; continue; }
    if (!/^[^#]+#[^#]+$/.test(text)) return `부캐${n + 1} 은 \`이름#태그\` 형식으로 적어주세요. 지우려면 \`없음\` 이라고 적어요.`;
    let fixed = text;
    if (env.RIOT_API_KEY) { // 오타를 막으려고 실제로 있는 계정인지 확인하고, 대소문자도 원래대로 맞춰요
      try { fixed = await riotAccount(env, text); } catch (e) { if (/찾지 못했어요/.test(e.message)) return `부캐${n + 1} (${text}) 을 찾지 못했어요. 닉네임과 태그를 다시 확인해 주세요.`; note += `\n-# 부캐${n + 1} 확인 실패: ${e.message} (적은 그대로 저장했어요)`; }
    }
    const who = owner(riotNorm(fixed));
    if (who) return `부캐${n + 1} (${fixed}) 은 이미 **${who.name}** 님이 등록했어요.`;
    slots[n] = fixed;
  }
  const mainNow = riotNorm(riotId ? riot?.riotId ?? riotId : p?.riotId);
  const alts = slots.filter((a, n) => a && riotNorm(a) !== mainNow && slots.findIndex((b) => b && riotNorm(b) === riotNorm(a)) === n);
  const isNew = !p || !!p.guest;
  if (p?.guest) { p.discordId = target; delete p.guest; }
  if (!p) {
    const next = Math.max(0, ...players.map((x) => +String(x.id).replace(/\D/g, '') || 0)) + 1;
    p = { id: 'p' + String(next).padStart(2, '0'), discordId: target };
    players.push(p);
  }
  if (riotId && p.riotId && riotNorm(p.riotId) !== rid) delete p.rpuuid; // 롤 계정을 바꾸면 예전 계정과의 연결은 끊어요
  Object.assign(p, { name, tier, main, sub, ...(riotId ? { riotId: riot?.riotId ?? riotId } : {}), ...(riot?.champs.length ? { champs: riot.champs } : {}) });
  if (division) p.division = division; else delete p.division;
  if (alts.length) p.alts = alts; else delete p.alts;
  if (p.altPuuids && !alts.length) delete p.altPuuids;
  // 내 롤닉네임(본캐 · 부캐)으로 리플레이에만 기록돼 있던 미등록 선수가 있으면 그 경기들을 내 기록으로 합쳐요.
  const mine = [riotNorm(p.riotId), ...alts.map(riotNorm)].filter(Boolean);
  const guests = players.filter((x) => x.guest && x !== p && mine.includes(riotNorm(x.riotId)));
  let moved = 0;
  if (guests.length) {
    const ma = await read(env, 'matches');
    const has = (m, id) => [...m.teams.blue, ...m.teams.red].some((e) => e.player === id);
    for (const g of guests) {
      if (ma.data.some((m) => has(m, g.id) && has(m, p.id))) { note += `\n-# ${g.riotId} 기록은 같은 경기에 내 기록이 이미 있어서 합치지 못했어요.`; continue; }
      for (const m of ma.data) for (const e of [...m.teams.blue, ...m.teams.red]) if (e.player === g.id) { e.player = p.id; moved++; }
      if (g.rpuuid) { if (riotNorm(g.riotId) === riotNorm(p.riotId)) p.rpuuid ??= g.rpuuid; else if (!p.altPuuids?.includes(g.rpuuid)) (p.altPuuids ??= []).push(g.rpuuid); }
      players.splice(players.indexOf(g), 1);
      if (hasBank(env)) await bank(env, 'move', { from: g.id, to: p.id }).catch(() => {}); // 포인트도 같이 옮겨요
    }
    if (moved) await write(env, 'matches', matchesText(ma.data), ma.sha, `봇: ${name} 미등록 기록 ${moved}판 합치기`);
  }
  await write(env, 'players', JSON.stringify(players, null, 2) + '\n', sha, `봇: ${name} ${isNew ? '등록' : '정보 수정'}`);
  return `✅ **${name}** ${isNew ? '등록 완료!' : '정보를 수정했어요'} · ${tierLabel(p)} · 주 ${POS_KO[main]} / 부 ${POS_KO[sub]}${p.champs?.length ? ` · 주챔 ${p.champs.join(', ')}` : ''}${alts.length ? ` · 부캐 ${alts.join(', ')}` : ''}${moved ? `\n🔗 미등록으로 남아 있던 기록 ${moved}판을 내 기록으로 합쳤어요.` : ''}${note}`;
}

/* ---------- Riot API (등록할 때 티어·주 챔피언 조회용으로만 써요) ---------- */
const TIER_KO = { IRON: '아이언', BRONZE: '브론즈', SILVER: '실버', GOLD: '골드', PLATINUM: '플래티넘', EMERALD: '에메랄드', DIAMOND: '다이아', MASTER: '마스터', GRANDMASTER: '그랜드마스터', CHALLENGER: '챌린저' };

// 롤닉네임이 실제로 있는 계정인지 확인하고, 원래 대소문자대로 돌려줘요 (부캐 확인용)
async function riotAccount(env, riotId) {
  const [gameName, tagLine] = riotId.split('#').map((x) => x.trim());
  const r = await fetch(`https://asia.api.riotgames.com/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}`, { headers: { 'X-Riot-Token': env.RIOT_API_KEY } });
  if (!r.ok) throw new Error(r.status === 404 ? '그 롤닉네임을 찾지 못했어요' : `Riot API 응답 ${r.status}`);
  const acc = await r.json();
  return `${acc.gameName}#${acc.tagLine}`;
}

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

/* ---------- 모집: 참가 · 취소 · 대기 명단 ---------- */
// 명단은 모집 메시지 본문에 <@아이디> 순서대로 적혀 있고, 버튼을 누를 때마다 그걸 읽어서 다시 써요 (따로 저장하는 곳이 없어요).
const CAP = 10;
const recruitIds = (i) => [...i.message.content.split('\n\n**참가')[1]?.matchAll(/<@(\d+)>/g) ?? []].map((m) => m[1]);
const recruitHead = (i) => i.message.content.split('\n\n**참가')[0];

function recruitMessage(head, ruleId, ids) {
  const main = ids.slice(0, CAP), wait = ids.slice(CAP);
  const list = (a, from) => a.map((d, n) => `${from + n}. <@${d}>`).join('\n');
  return {
    content: `${head}\n\n**참가 ${main.length}/${CAP}**\n${list(main, 1) || '아직 아무도 없어요'}${wait.length ? `\n\n**대기 ${wait.length}명**\n${list(wait, 1)}` : ''}`,
    // 마감 전: 참가 · 취소 · 마감. 마감 뒤: 모집한 사람만 노쇼를 빼거나 다시 열 수 있어요.
    components: head.includes(CLOSED)
      ? [row(btn('취소', `l|${ruleId}`), btn('다시 열기', `op|${ruleId}`), btn('팀 짜기', `go|${ruleId}`, 1)),
        row({ type: 5, custom_id: `k|${ruleId}`, placeholder: '안 온 사람 빼기 (노쇼) · 모집한 사람만', min_values: 1, max_values: 5 })]
      : [row(btn('참가', `j|${ruleId}`, 3), btn('취소', `l|${ruleId}`), btn('마감', `cl|${ruleId}`, 4), btn('팀 짜기', `go|${ruleId}`, 1))],
    allowed_mentions: { parse: [] },
  };
}
const CLOSED = ' · 🔒 마감';
// 모집한 사람: 모집 글 첫머리에 적어 둬요. 마감 · 다시 열기 · 노쇼 빼기는 이 사람(과 관리자)만 할 수 있어요.
const recruitOwner = (i) => recruitHead(i).match(/모집한 사람 <@(\d+)>/)?.[1] ?? null;
const canManage = (i, env) => { const o = recruitOwner(i); return !o || o === actor(i) || String(env.ADMIN_IDS ?? '').split(',').map((x) => x.trim()).includes(actor(i)); };
function onClose(i, env, ruleId, close) {
  if (!canManage(i, env)) return whisper('모집한 사람만 할 수 있어요.');
  const head = recruitHead(i).replace(CLOSED, '');
  return json({ type: 7, data: recruitMessage(close ? head.replace('\n', CLOSED + '\n') : head, ruleId, recruitIds(i)) });
}
function onKick(i, env, ctx, ruleId) {
  if (!canManage(i, env)) return whisper('안 온 사람 빼기는 모집한 사람만 할 수 있어요.');
  if (recruitOwner(i) && !recruitHead(i).includes(CLOSED)) return whisper('마감한 뒤에 뺄 수 있어요.');
  return onLeave(i, ctx, ruleId, i.data.values);
}
const registered = async (env) => new Set((await read(env, 'players')).data.map((p) => p.discordId).filter(Boolean));
const actor = (i) => (i.member?.user ?? i.user).id;

async function cmdRecruit(i, env) {
  const ruleId = opt(i, '룰') ?? 'standard';
  const [reg, rules] = await Promise.all([registered(env), read(env, 'rulesets')]);
  const rule = rules.data.find((r) => r.id === ruleId);
  if (!rule) return whisper('없는 룰이에요.');
  const when = String(opt(i, '시간') ?? '').replace(/[<>@\n*`]/g, '').trim().slice(0, 30);
  const head = `📣 **내전 모집**${when ? ` · ${when}` : ''} · ${rule.emoji} ${rule.name}\n모집한 사람 <@${actor(i)}>`;
  return json({ type: 4, data: recruitMessage(head, ruleId, reg.has(actor(i)) ? [actor(i)] : []) });
}

// 대기에서 참가로 올라온 사람에게는 알림(멘션)을 보내요.
function notifyPromoted(i, ctx, before, after) {
  const up = after.slice(0, CAP).filter((d) => before.indexOf(d) >= CAP);
  if (!up.length) return;
  ctx.waitUntil((async () => {
    await new Promise((r) => setTimeout(r, 800)); // 먼저 보낸 응답이 도착한 뒤에
    await fetch(`https://discord.com/api/v10/webhooks/${i.application_id}/${i.token}`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: `${up.map((d) => `<@${d}>`).join(' ')} 자리가 나서 참가 명단으로 올라왔어요!`, allowed_mentions: { users: up } }) });
  })());
}

async function onJoin(i, env, ruleId) {
  const who = actor(i), ids = recruitIds(i);
  if (recruitHead(i).includes(CLOSED)) return whisper('마감된 모집이에요.');
  if (ids.includes(who)) return whisper(ids.indexOf(who) < CAP ? '이미 참가 명단에 있어요.' : '이미 대기 명단에 있어요.');
  if (!(await registered(env)).has(who)) return whisper('아직 등록하지 않았어요. `/등록` 을 먼저 하고 다시 눌러주세요.');
  return json({ type: 7, data: recruitMessage(recruitHead(i), ruleId, [...ids, who]) });
}

function onLeave(i, ctx, ruleId, gone) {
  const ids = recruitIds(i), next = ids.filter((d) => !gone.includes(d));
  if (next.length === ids.length) return whisper('명단에 없는 사람이에요.');
  notifyPromoted(i, ctx, ids, next);
  return json({ type: 7, data: recruitMessage(recruitHead(i), ruleId, next) });
}

async function onGo(i, env, ruleId) {
  const ids = recruitIds(i).slice(0, CAP);
  if (ids.length < 2 || ids.length % 2) return whisper(`짝수 인원이 필요해요 (지금 ${ids.length}명).`);
  const all = await loadAll(env);
  if (all.R[ruleId]?.method === 'captain' && ids.length < 4) return whisper('팀장 드래프트는 4명 이상이어야 해요.');
  const byDiscord = Object.fromEntries(all.players.filter((p) => p.discordId).map((p) => [p.discordId, p]));
  const missing = ids.filter((d) => !byDiscord[d]);
  if (missing.length) return whisper(`등록 정보를 찾지 못한 사람이 있어요: ${missing.map((d) => `<@${d}>`).join(' ')}`);
  return json({ type: 4, data: makeTeams(all, ruleId, ids.map((d) => byDiscord[d].id), 0) });
}

/* ---------- 리플레이 올리기 링크 (/리플레이) ---------- */
// 서버 멤버가 /리플레이 를 치면 12시간짜리 올리기 링크를 줘요. 링크 끝의 표식은 봇만 만들 수 있는 서명이라 위조할 수 없어요.
const LINK_HOURS = 12;
async function sign(env, text) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('replay-link:' + env.DISCORD_TOKEN), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 40);
}
const makeTicket = async (env, uid) => { const body = `${uid}.${Math.floor(Date.now() / 1000) + LINK_HOURS * 3600}`; return `${body}.${await sign(env, body)}`; };
async function checkTicket(env, ticket) {
  const [uid, exp, sig] = String(ticket ?? '').split('.');
  if (!/^\d{1,25}$/.test(uid ?? '') || !/^\d{9,11}$/.test(exp ?? '') || !sig || !env.DISCORD_TOKEN) return null;
  if (+exp < Date.now() / 1000) return 'expired';
  const good = await sign(env, `${uid}.${exp}`);
  let diff = good.length ^ sig.length; for (let n = 0; n < good.length; n++) diff |= good.charCodeAt(n) ^ (sig.charCodeAt(n) || 0);
  return diff ? null : { uid };
}
async function cmdAdmin(i, env) {
  if (!isAdmin(env, actor(i))) return whisper('관리자만 쓸 수 있어요.');
  return json({ type: 4, data: { flags: EPHEMERAL, content: '🛠️ 관리자 페이지예요. 이 링크는 나에게만 보이고, 누르면 이 브라우저에 로그인돼요.' + await askUsage(env),
    components: [row({ type: 2, style: 5, label: '관리자 페이지 열기', url: `${env.SITE_URL}#/admin?s=${await sessionToken(env, actor(i))}` })] } });
}
// /질문: 말로 물으면 Claude 가 기록을 찾아보고 답해요 (ask.js). 답이 3초를 넘기니 먼저 "생각 중"을 띄워요.
function cmdAsk(i, env, ctx) {
  const q = String(opt(i, '내용') ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!q) return whisper('궁금한 걸 적어주세요.');
  if (!env.ANTHROPIC_API_KEY || !hasBank(env)) return whisper('질문 기능은 아직 준비 중이에요. (관리자: Cloudflare 시크릿 ANTHROPIC_API_KEY 가 필요해요)');
  return later(i, ctx, { type: 5 }, async () => `💬 **${q.replace(/([*_`~|\\])/g, '\\$1')}**\n${await answer(env, { uid: actor(i), q, load: () => loadAll(env) })}`);
}
// /설명서: 사이트의 사용 설명서 페이지로 가는 버튼을 채널에 올려요
function cmdGuide(i, env) {
  return json({ type: 4, data: { content: '📖 **내전 도우미 사용 설명서**\n등록부터 내전 · 리플레이 · 전적, 그리고 BP와 붐스닥까지 그림과 함께 정리해 뒀어요.', allowed_mentions: { parse: [] },
    components: [row({ type: 2, style: 5, label: '설명서 보기', url: `${env.SITE_URL}#/guide` }, { type: 2, style: 5, label: '붐스닥', url: `${env.SITE_URL}#/gspi` })] } });
}
async function cmdReplay(i, env) {
  const url = `${env.SITE_URL}#/matches?t=${await makeTicket(env, actor(i))}`;
  return json({ type: 4, data: { flags: EPHEMERAL, content: `🎬 아래 버튼으로 사이트를 열고 리플레이 파일(.rofl)을 골라주세요.\n-# 이 링크는 ${LINK_HOURS}시간 동안 쓸 수 있고, 나에게만 보여요. 파일은 보통 \`문서\\League of Legends\\Replays\` 폴더에 있어요.`,
    components: [row({ type: 2, style: 5, label: '리플레이 올리기', url })] } });
}

/* ---------- 리플레이 등록 (사이트에서 결과 요약만 보내요) ---------- */
const toKst = (ms) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 19) + '+09:00';

function cleanReplay(m, R) {
  const bad = (why) => { throw new Error(why); };
  if (!m || typeof m !== 'object' || !Array.isArray(m.players)) bad('형식이 맞지 않아요');
  if (!R[m.ruleset]) bad('없는 룰이에요');
  if (!/^\d{6,12}$/.test(String(m.gameId ?? ''))) bad('파일 이름에서 경기 번호를 찾지 못했어요 (KR-숫자.rofl 이름 그대로 올려주세요)');
  const num = (v, max) => { const x = Math.round(+v); return Number.isFinite(x) && x >= 0 && x <= max ? x : bad('수치가 이상해요'); };
  const str = (v, max) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max);
  // 나중에 추가한 항목(레벨 · 아이템 · 핑 등)은 없어도 돼요. 있으면 검사해서 넣어요.
  const opt = (v, max) => (v == null ? undefined : num(v, max));
  const ids = (a, len) => (Array.isArray(a) && a.length === len ? a.map((v) => num(v, 999999)) : undefined);
  const pings = (o) => { if (!o || typeof o !== 'object' || Array.isArray(o)) return undefined;
    return Object.fromEntries(Object.entries(o).filter(([k]) => /^[a-z_]{2,24}$/.test(k)).slice(0, 24).map(([k, v]) => [k, num(v, 9999)]).filter(([, v]) => v)); };
  const extra = (p) => Object.fromEntries(Object.entries({ lv: opt(p.lv, 30), items: ids(p.items, 7), runes: ids(p.runes, 3), spells: ids(p.spells, 2),
    dbl: opt(p.dbl, 200), tri: opt(p.tri, 200), quad: opt(p.quad, 200), penta: opt(p.penta, 200), spree: opt(p.spree, 200),
    wards: opt(p.wards, 2000), wkill: opt(p.wkill, 2000), cwards: opt(p.cwards, 2000), tdmg: opt(p.tdmg, 5e6), towers: opt(p.towers, 50), steal: opt(p.steal, 50),
    dead: opt(p.dead, 1e5), plate: opt(p.plate, 1e5), early: opt(p.early, 300), jm: opt(p.jm, 2000), epic: opt(p.epic, 100), augs: Array.isArray(p.augs) && p.augs.some((v) => +v) ? ids(p.augs, 6) : undefined,
    pings: pings(p.pings) }).filter(([, v]) => v !== undefined));
  const players = m.players.map((p) => ({
    side: p.side === 'blue' || p.side === 'red' ? p.side : bad('팀 정보가 없어요'), win: p.win === true,
    pos: POS.includes(p.pos) ? p.pos : null, champion: str(p.champion, 24), riotId: str(p.riotId, 40) || bad('닉네임이 없는 선수가 있어요'),
    puuid: /^[0-9a-f-]{36}$/.test(p.puuid ?? '') ? p.puuid : null,
    k: num(p.k, 200), d: num(p.d, 200), a: num(p.a, 300), dmg: num(p.dmg, 5e6), taken: num(p.taken, 5e6), heal: num(p.heal, 5e6),
    cs: num(p.cs, 5000), gold: num(p.gold, 5e5), vision: num(p.vision, 1000), multi: num(p.multi, 5), extra: extra(p),
  }));
  const blue = players.filter((p) => p.side === 'blue'), red = players.filter((p) => p.side === 'red');
  if (players.length < 2 || players.length > 10 || blue.length !== red.length) bad('양 팀 인원이 같아야 해요');
  const bw = blue.every((p) => p.win), rw = red.every((p) => p.win);
  if (bw === rw || blue.some((p) => p.win !== bw) || red.some((p) => p.win !== rw)) bad('승패 정보가 이상해요');
  if (new Set(players.map((p) => riotNorm(p.riotId))).size !== players.length) bad('같은 선수가 두 번 들어 있어요');
  const t = Date.parse(m.date), now = Date.now();
  return { gameId: String(m.gameId), again: m.again === true, ruleset: m.ruleset, winner: bw ? 'blue' : 'red', duration: num(m.duration, 4 * 3600),
    date: toKst(Number.isFinite(t) && t < now + 864e5 && t > now - 5 * 365 * 864e5 ? t : now), players };
}

function resultCard(env, rule, m, P) {
  const best = mvp(m), tag = (id) => Object.entries(best).filter(([, v]) => v === id).map(([k]) => ` · ${{ dmg: '🗡️', tank: '🛡️', care: '💚' }[k]}${MVP_KO[k]}`).join('');
  const line = (side) => m.teams[side].map((e) => `${e.pos ? `\`${POS_KO[e.pos]}\` ` : ''}**${P[e.player]?.name ?? e.player}** ${e.champion} ${e.k}/${e.d}/${e.a}${tag(e.player)}`).join('\n');
  const won = (side) => (m.winner === side ? ' 승리 🎉' : '');
  return `🏆 **${rule.emoji} ${rule.name}** 결과 · ${Math.round(m.duration / 60)}분\n\n🟦 **블루${won('blue')}**\n${line('blue')}\n\n🟥 **레드${won('red')}**\n${line('red')}\n\n${env.SITE_URL}#/matches`;
}

async function saveReplay(env, input, by) {
  const [pl, ma, ru] = await Promise.all([read(env, 'players'), read(env, 'matches'), read(env, 'rulesets')]);
  const R = Object.fromEntries(ru.data.map((r) => [r.id, r]));
  const c = cleanReplay(input, R);
  const players = pl.data, matches = ma.data;
  const stat = (e) => ({ k: e.k, d: e.d, a: e.a, dmg: e.dmg, taken: e.taken, heal: e.heal, cs: e.cs, gold: e.gold, vision: e.vision, multi: e.multi, ...e.extra });
  const dup = matches.find((m) => m.id === 'r' + c.gameId || m.replayId === c.gameId);
  if (dup) {
    const no = (why) => { const e = new Error(why); e.status = 409; throw e; };
    if (!c.again) no('이미 등록된 경기예요.');
    // 다시 올리기: 날짜 · 룰 · 선수는 그대로 두고 수치만 새로 채워요. 같은 선수(없으면 같은 팀의 같은 챔피언)끼리 짝지어요.
    const who = (e) => findByRiot(players, e)?.p.id;
    for (const side of ['blue', 'red']) {
      const fresh = c.players.filter((e) => e.side === side);
      for (const old of dup.teams[side]) {
        const byPlayer = fresh.filter((e) => who(e) === old.player), byChamp = fresh.filter((e) => e.champion && e.champion === old.champion);
        const e = byPlayer.length === 1 ? byPlayer[0] : byChamp.length === 1 ? byChamp[0] : no('이미 등록된 경기와 선수 구성이 달라서 갱신하지 못했어요.');
        Object.assign(old, stat(e));
      }
    }
    await write(env, 'matches', matchesText(matches), ma.sha, `봇: 리플레이 갱신 ${c.gameId}`);
    await earn(env, matches, R, [dup.id]);
    return { match: dup, merged: false, refreshed: true, added: [], players: [...dup.teams.blue, ...dup.teams.red].map((e) => players.find((p) => p.id === e.player)).filter(Boolean), rule: R[dup.ruleset] };
  }

  // 선수 찾기: 리플레이의 계정 고유 ID → 롤닉네임 순서. 없으면 임시 선수(미등록)로 만들어 둬요.
  let nextId = Math.max(0, ...players.map((x) => +String(x.id).replace(/\D/g, '') || 0)) + 1, touched = false;
  const added = [];
  const entries = c.players.map((e) => {
    const hit = findByRiot(players, e); // 계정 고유 ID → 본캐 닉네임 → 부캐 닉네임
    let p = hit?.p;
    if (!p) { p = { id: 'p' + String(nextId++).padStart(2, '0'), name: e.riotId.split('#')[0].slice(0, 20), riotId: e.riotId, guest: true }; players.push(p); added.push(p); touched = true; }
    // 닉네임으로 찾았으면 다음부터는 닉네임이 바뀌어도 알아보게 계정 고유 ID를 적어둬요 (부캐는 따로)
    if (e.puuid && hit?.via !== 'puuid') { if (hit?.via === 'alt') (p.altPuuids ??= []).push(e.puuid); else p.rpuuid = e.puuid; touched = true; }
    return { side: e.side, entry: { player: p.id, ...(e.pos ? { pos: e.pos } : {}), ...(e.champion ? { champion: e.champion } : {}),
      ...stat(e) } };
  });
  const order = (side) => entries.filter((x) => x.side === side).map((x) => x.entry).sort((a, b) => POS.indexOf(a.pos) - POS.indexOf(b.pos));
  const teams = { blue: order('blue'), red: order('red') };

  // 승패 버튼으로 이미 기록한 같은 10명의 경기가 있으면 거기에 상세 기록을 채워요.
  const key = (t) => [...t.blue, ...t.red].map((e) => e.player).sort().join(',');
  const old = matches.filter((m) => m.source === 'discord' && !m.replayId && key(m.teams) === key(teams) && Math.abs(Date.parse(m.date) - Date.parse(c.date)) < 3 * 864e5).at(-1);
  const match = old ?? { id: 'r' + c.gameId, date: c.date, ruleset: c.ruleset, source: 'replay' };
  Object.assign(match, { winner: c.winner, duration: c.duration, teams, by }, old ? { replayId: c.gameId } : {});
  if (!old) matches.push(match);

  if (touched) await write(env, 'players', JSON.stringify(players, null, 2) + '\n', pl.sha, `봇: 리플레이 ${c.gameId} 선수 정보`);
  await write(env, 'matches', matchesText(matches), ma.sha, `봇: 리플레이 등록 ${c.gameId}`);
  await earn(env, matches, R, [match.id]);
  return { match, merged: !!old, added, players: [...teams.blue, ...teams.red].map((e) => players.find((p) => p.id === e.player)), rule: R[match.ruleset] };
}

// 보관해 둔 결과표 원본에서 수치를 다시 뽑아 전적에 채워요 (새 통계 항목을 추가했을 때, 다시 올리지 않아도 되게).
// 날짜 · 룰 · 선수 · 승패는 건드리지 않고, 다시 올리기와 같은 방식으로 수치만 바꿔요. 한 번에 한 번만 저장해요.
export async function refill(env) {
  const [pl, ma, ru] = await Promise.all([read(env, 'players'), read(env, 'matches'), read(env, 'rulesets')]);
  const R = Object.fromEntries(ru.data.map((r) => [r.id, r])), players = pl.data, matches = ma.data, before = JSON.stringify(matches), done = [], skipped = [];
  for (const { gid, json } of (await bank(env, 'rawAll')).raws) {
    const dup = matches.find((m) => m.id === 'r' + gid || m.replayId === gid);
    try {
      if (!dup) throw new Error('전적에 없는 경기');
      const c = cleanReplay({ gameId: gid, again: true, ruleset: dup.ruleset, date: dup.date, duration: dup.duration, players: statPlayers(JSON.parse(json)).map((p) => ({ ...p, champion: '' })) }, R);
      const who = (e) => findByRiot(players, e)?.p.id, pairs = [];
      for (const side of ['blue', 'red']) for (const old of dup.teams[side]) {
        const hit = c.players.filter((e) => e.side === side && who(e) === old.player);
        if (hit.length !== 1) throw new Error('선수 구성이 달라요');
        pairs.push([old, hit[0]]);
      }
      for (const [old, e] of pairs) Object.assign(old, { k: e.k, d: e.d, a: e.a, dmg: e.dmg, taken: e.taken, heal: e.heal, cs: e.cs, gold: e.gold, vision: e.vision, multi: e.multi, ...e.extra });
      done.push(dup.id);
    } catch (e) { skipped.push(`${gid}: ${e.message}`); }
  }
  const changed = JSON.stringify(matches) !== before;
  if (changed) { await write(env, 'matches', matchesText(matches), ma.sha, `봇: 보관한 결과표로 새 항목 채우기 (${done.length}판)`); await earn(env, matches, R, done); }
  return { done: done.length, changed, skipped };
}

// 결과표 원본 보관: 선수 10명 이하, 글자 수 제한 안에서 그대로 넣어요. 실패해도 경기 등록은 그대로 돼요.
const RAW_MAX = 900000;
async function keepRaw(env, gid, raw) {
  if (!hasBank(env) || !Array.isArray(raw) || !raw.length || raw.length > 10 || raw.some((o) => !o || typeof o !== 'object' || Array.isArray(o))) return false;
  const json = JSON.stringify(raw);
  if (json.length > RAW_MAX) return false;
  return bank(env, 'rawPut', { gid: String(gid), json }).then(() => true).catch(() => false);
}
// 보관된 원본 보기 (누구나): ?list=1 = 보관된 경기 번호, 그 밖 = 항목 이름과 선수별 값 (닉네임 · 계정 ID 같은 항목은 빼요)
const RAW_HIDE = /NAME|PUUID|RIOT_ID|SUMMONER_ID|ACCOUNT|^ID$/i;
async function rawKeys(request, env) {
  const u = new URL(request.url), head = { 'content-type': 'application/json', 'access-control-allow-origin': '*' };
  if (!hasBank(env)) return new Response('{"gids":[]}', { headers: head });
  if (u.searchParams.get('list')) return new Response(JSON.stringify(await bank(env, 'rawList')), { headers: head });
  const gid = u.searchParams.get('gid'), { raw } = await bank(env, 'rawGet', { gid: gid && /^\d{6,12}$/.test(gid) ? gid : null });
  if (!raw) return new Response(JSON.stringify({ error: '보관된 결과표가 없어요' }), { status: 404, headers: head });
  const rows = JSON.parse(raw.json), keys = {};
  for (const k of [...new Set(rows.flatMap((o) => Object.keys(o)))].sort()) if (!RAW_HIDE.test(k)) keys[k] = rows.map((o) => o[k] ?? null);
  return new Response(JSON.stringify({ gid: raw.gid, ts: raw.ts, players: rows.length, keys }), { headers: head });
}

// 확인용: 우리 내전 경기가 Riot 공식 기록(match-v5)에서 조회되는지. 전적에 있는 경기 번호만 물어봐요.
async function riotCheck(request, env) {
  const head = { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, out = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: head });
  const gid = new URL(request.url).searchParams.get('gid') ?? '';
  if (!env.RIOT_API_KEY) return out({ error: 'RIOT_API_KEY 가 없어요' }, 500);
  const matches = (await read(env, 'matches')).data;
  if (!matches.some((m) => m.id === 'r' + gid || m.replayId === gid)) return out({ error: '전적에 있는 경기 번호만 확인할 수 있어요' }, 400);
  const get = async (url) => { const r = await fetch(url, { headers: { 'X-Riot-Token': env.RIOT_API_KEY } }); return { status: r.status, body: await r.json().catch(() => null) }; };
  const m = await get(`https://asia.api.riotgames.com/lol/match/v5/matches/KR_${gid}`), t = await get(`https://asia.api.riotgames.com/lol/match/v5/matches/KR_${gid}/timeline`);
  const info = m.body?.info, p0 = info?.participants?.[0];
  return out({ gid, match: m.status, timeline: t.status, message: m.body?.status?.message ?? null,
    info: info ? { gameType: info.gameType, gameMode: info.gameMode, queueId: info.queueId, participants: info.participants?.length, hasChallenges: !!p0?.challenges, soloKills: info.participants?.map((p) => p.challenges?.soloKills ?? null) } : null,
    kills: t.body?.info?.frames ? t.body.info.frames.flatMap((f) => f.events ?? []).filter((e) => e.type === 'CHAMPION_KILL').length : null });
}

async function handleReplay(request, env, ctx) {
  const site = new URL(env.SITE_URL).origin, from = request.headers.get('origin') ?? '';
  const cors = { 'access-control-allow-origin': from === site || /^http:\/\/localhost(:\d+)?$/.test(from) ? from : site, 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST, OPTIONS', vary: 'origin' };
  const reply = (status, o) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', ...cors } });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (request.method !== 'POST') return reply(405, { error: 'POST 만 받아요' });
  const body = await request.json().catch(() => null);
  const ticket = await checkTicket(env, body?.ticket);
  if (ticket === 'expired') return reply(401, { error: '올리기 링크가 만료됐어요. 디스코드에서 /리플레이 를 다시 쳐주세요.' });
  if (!ticket) return reply(401, { error: '올리기 링크가 필요해요. 디스코드에서 /리플레이 를 쳐주세요.' });
  try {
    const res = await saveReplay(env, body.match, ticket.uid);
    await keepRaw(env, body.match.gameId, body.raw);
    if (env.RESULT_WEBHOOK && !res.refreshed) ctx.waitUntil(fetch(env.RESULT_WEBHOOK, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: resultCard(env, res.rule, res.match, Object.fromEntries(res.players.map((p) => [p.id, p]))), allowed_mentions: { parse: [] } }) }).catch(() => {}));
    return reply(200, { ok: true, merged: res.merged, refreshed: !!res.refreshed, match: res.match, players: res.players, added: res.added.map((p) => p.name) });
  } catch (e) {
    return reply(e.status ?? (String(e.message).startsWith('GitHub') ? 502 : 400), { error: e.message });
  }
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
  await earn(env, matches, null, [id]);
  const who = (i.member?.user ?? i.user).id;
  return { content: `${base(i)}\n\n✅ **${side === 'blue' ? '🟦 블루' : '🟥 레드'} 승리**로 기록했어요 (<@${who}>) · 사이트에는 1~2분 뒤 반영돼요`,
    components: [row(btn('기록 취소', `undo|${id}`), { type: 2, style: 5, label: '전적 보기', url: `${env.SITE_URL}#/matches` })] };
}

async function doUndo(i, env, id) {
  const { data: matches, sha } = await read(env, 'matches');
  const m = matches.find((x) => x.id === id);
  if (!m) return { content: `${base(i)}\n\n⚠️ 이미 취소된 기록이에요.`, components: [] };
  await write(env, 'matches', matchesText(matches.filter((x) => x.id !== id)), sha, `봇: 경기 기록 취소 ${id}`);
  await earn(env, [], {}, [id]);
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
  async scheduled(event, env, ctx) { ctx.waitUntil(onCron(env, { read, loadAll, refill }, event?.scheduledTime)); },
  async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname;
    if (path === '/replay/keys' && request.method === 'GET') return rawKeys(request, env);
    if (path === '/replay/riot' && request.method === 'GET') return riotCheck(request, env);
    if (path === '/replay') return handleReplay(request, env, ctx);
    if (path.startsWith('/gspi/') || path.startsWith('/auth/')) return handleGspi(request, env, { read, loadAll });
    if (path === '/ask') return handleAsk(request, env, { loadAll });
    if (path.startsWith('/late/')) return handleLate(request, env, { read });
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
        if (i.data.name === '모집') return await cmdRecruit(i, env);
        if (i.data.name === '리플레이') return await cmdReplay(i, env);
        if (i.data.name === '관리자') return await cmdAdmin(i, env);
        if (i.data.name === '설명서') return cmdGuide(i, env);
        if (i.data.name === '질문') return cmdAsk(i, env, ctx);
        if (i.data.name === '등록') return later(i, ctx, { type: 5, data: { flags: EPHEMERAL } }, () => doRegister(i, env));
      }
      if (i.type === 3) {
        const [kind, ...a] = i.data.custom_id.split('|');
        if (kind === 'pick') return await onPick(i, env, a[0]);
        if (kind === 're') return await onReroll(i, env, ...a);
        if (kind === 'j') return await onJoin(i, env, a[0]);
        if (kind === 'l') return onLeave(i, ctx, a[0], [actor(i)]);
        if (kind === 'k') return onKick(i, env, ctx, a[0]);
        if (kind === 'cl') return onClose(i, env, a[0], true);
        if (kind === 'op') return onClose(i, env, a[0], false);
        if (kind === 'go') return await onGo(i, env, a[0]);
        const wait = { type: 7, data: { content: `${base(i)}\n\n⏳ 처리 중…`, components: [], allowed_mentions: { parse: [] } } };
        if (kind === 'w') return whisper('이제 승패 버튼으로는 기록하지 않아요. 경기가 끝나면 `/리플레이` 로 리플레이를 올려주세요.');
        if (kind === 'undo') return later(i, ctx, wait, () => doUndo(i, env, a[0]));
      }
      return whisper('알 수 없는 요청이에요.');
    } catch (e) {
      return whisper(`⚠️ 오류가 났어요: ${e.message}`);
    }
  },
};
