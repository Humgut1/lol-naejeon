// 지각비: 제보 받기 · 장부 · 인증 사진. 기록은 bank.js(Durable Object)의 late 표에 있어요.
// 보기는 누구나, 제보는 로그인한 등록 선수, 확정 · 봐주기 · 거절 · 납부 확인은 관리자만.
import { LATE_RULES, lateFee } from '../../js/core.js';
import { bank, hasBank, isAdmin, checkSession } from './gspi.js';

const IMG_MAX = 1_400_000; // base64 글자 수 (사진 약 1MB). 사이트가 줄여서 보내요.

export async function handleLate(request, env, deps) {
  const url = new URL(request.url), path = url.pathname;
  const site = new URL(env.SITE_URL).origin, from = request.headers.get('origin') ?? '';
  const cors = { 'access-control-allow-origin': from === site || /^http:\/\/localhost(:\d+)?$/.test(from) ? from : site, 'access-control-allow-headers': 'content-type, authorization', 'access-control-allow-methods': 'GET, POST, OPTIONS', vary: 'origin' };
  const reply = (status, o) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors } });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (!hasBank(env)) return reply(503, { error: '저장소가 아직 준비되지 않았어요' });
  try {
    if (path === '/late/list') return reply(200, await bank(env, 'lateList'));
    const uid = await checkSession(env, (request.headers.get('authorization') ?? '').replace(/^Bearer /, ''));
    if (!uid) return reply(401, { error: '로그인이 필요해요' });
    const admin = isAdmin(env, uid);
    const players = (await deps.read(env, 'players')).data;
    const me = players.find((p) => p.discordId === uid) ?? null;
    // 인증 사진: 등록 선수나 관리자만 볼 수 있어요
    if (path === '/late/img') {
      if (!me && !admin) return reply(403, { error: '내전 선수로 등록한 사람만 볼 수 있어요' });
      const r = await bank(env, 'lateImg', { id: +url.searchParams.get('id') || 0 });
      return new Response(Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0)), { headers: { 'content-type': r.mime, 'cache-control': 'private, max-age=86400', ...cors } });
    }
    if (request.method !== 'POST') return reply(405, { error: 'POST 만 받아요' });
    const b = await request.json().catch(() => ({}));
    if (path === '/late/report') {
      if (!me) return reply(403, { error: '내전 선수로 등록한 사람만 제보할 수 있어요. 디스코드에서 /등록 을 먼저 해주세요.' });
      const who = players.find((p) => p.id === b.pid);
      if (!who) return reply(400, { error: '늦은 사람을 골라주세요' });
      if (!['match', 'meet'].includes(b.kind)) return reply(400, { error: '내전인지 모임인지 골라주세요' });
      if (!LATE_RULES[b.mode]) return reply(400, { error: '온라인인지 오프라인인지 골라주세요' });
      const min = Math.round(+b.min);
      if (!(min >= 1 && min <= 600)) return reply(400, { error: '늦은 시간을 1~600분으로 적어주세요' });
      let ref = null, title = String(b.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 40), day = String(b.day ?? '');
      if (b.kind === 'match' && b.ref) {
        const m = (await deps.read(env, 'matches')).data.find((x) => x.id === b.ref);
        if (!m) return reply(400, { error: '전적에서 그 경기를 찾지 못했어요' });
        ref = m.id; day = new Date(Date.parse(m.date) + 9 * 3600e3).toISOString().slice(0, 10);
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return reply(400, { error: '날짜를 골라주세요' });
      if (b.kind === 'meet' && !title) return reply(400, { error: '어떤 모임인지 적어주세요' });
      let img = null;
      if (b.img) {
        const mm = String(b.img).match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
        if (!mm) return reply(400, { error: '사진 형식을 읽지 못했어요' });
        if (mm[2].length > IMG_MAX) return reply(400, { error: '사진이 너무 커요' });
        img = { mime: mm[1], data: mm[2] };
      }
      return reply(200, await bank(env, 'lateAdd', { by: me.id, pid: who.id, kind: b.kind, ref, title, day, mode: b.mode, min, fee: lateFee(b.mode, min), memo: String(b.memo ?? '').replace(/\s+/g, ' ').trim().slice(0, 120), img }));
    }
    if (path === '/late/del') return reply(200, await bank(env, 'lateDel', { id: +b.id || 0, pid: me?.id ?? '', admin }));
    if (path === '/late/admin') {
      if (!admin) return reply(403, { error: '관리자만 할 수 있어요' });
      const id = +b.id || 0;
      if (b.action === 'judge') {
        if (!['ok', 'waived', 'rejected', 'pending'].includes(b.status)) return reply(400, { error: '처리 방법을 골라주세요' });
        const fee = b.fee == null ? null : Math.round(+b.fee);
        if (fee != null && !(fee >= 0 && fee <= 1e6)) return reply(400, { error: '금액을 확인해 주세요' });
        return reply(200, await bank(env, 'lateJudge', { id, status: b.status, fee, judge: uid }));
      }
      if (b.action === 'paid') return reply(200, await bank(env, 'latePaid', { id, paid: !!b.paid }));
      return reply(400, { error: '모르는 요청이에요' });
    }
    return reply(404, { error: '없는 주소예요' });
  } catch (e) { return reply(String(e.message).startsWith('GitHub') ? 502 : 400, { error: e.message }); }
}
