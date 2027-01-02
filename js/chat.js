// 챗봇 탭 (#/chat, 전체 화면). 디스코드 /질문 과 같은 봇 · 같은 하루 횟수를 써요. 로그인은 붐스닥과 같이 써요 (gspi.js).
// 화면을 다시 그려도(render) 쓰던 글이 지워지지 않게 #app 밖에 따로 두고, 탭이 챗봇일 때만 보여줘요.
import { api, me, token, publicState, loginBtn } from './gspi.js';
import { CHARS, MOODS } from './core.js';
import * as AV from './avatar.js';
import { img, took } from './shop.js';

const KEY = 'naejeon.chat'; // 이 브라우저에 남는 대화 { uid, log: [{ me, t }], fresh }. 로그아웃하거나 다른 사람이 로그인하면 지워요
const EX = [['📊', '나 요즘 성적 어때?'], ['🏆', '이번 주에 누가 제일 많이 이겼어?'], ['🤝', '나랑 제일 잘 맞는 팀원 누구야?'], ['⚔️', '내 천적은 누구야?'], ['💸', '지각비 안 낸 사람 누구야?'], ['📈', '헌스피 지금 얼마야?']];
const FACE = 'naejeon.face'; // 직접 고른 표정 (없으면 자동: AI가 답할 때마다 정해요)
const MEM = 'naejeon.mem'; // 기억하기를 켠 사람 (디스코드 계정). 다른 사람이 로그인하면 꺼진 것으로 봐요
const H = { memFor: null, mine: false, mems: null, sure: false, pick: false, moving: false, face: null, uid: null, log: [], fresh: false, busy: false, left: null, asked: false, shown: '', on: false, typed: null };
const char = () => AV.charOf(me()?.chars?.on); // 지금 세워 둔 캐릭터
const feel = (name, act) => AV.mood(H.face ?? name, act); // 고른 표정이 있으면 그게 먼저예요
const remembering = () => !!H.uid && H.memFor === H.uid;
let C, box, input; // C = app.js 가 넘겨주는 도구들

const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ uid: H.uid, log: H.log.slice(-60), fresh: H.fresh })); } catch { /* 저장이 안 되는 브라우저 */ } };
// 답 꾸미기: 먼저 전부 글자로 바꾼 뒤(esc) 굵게 · 목록 · 우리 사이트 링크만 살려요
export function pretty(text, esc, home = location.origin + location.pathname) {
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/https?:\/\/[^\s<)]*?(#\/[a-z]+(?:\/[\w%/-]*)?)/g, (m, hash) => (m.startsWith(esc(home)) ? `<a href="${hash}">${{ '#/late': '지각비 탭', '#/gspi': '붐스닥 탭', '#/shop': '상점 탭', '#/guide': '설명서' }[hash] ?? '열어 보기'}</a>` : m));
  let out = '', ul = false;
  for (const raw of text.split('\n')) {
    const li = raw.match(/^\s*(?:[-•]|(\d+)\.)\s+(.*)/);
    if (li) { if (!ul) { out += '<ul>'; ul = true; } out += `<li${li[1] ? ` data-n="${li[1]}."` : ''}>${inline(li[2])}</li>`; continue; }
    if (ul) { out += '</ul>'; ul = false; }
    if (raw.trim()) out += `<p>${inline(raw.replace(/^#+\s*|^-#\s*/, ''))}</p>`;
  }
  return out + (ul ? '</ul>' : '');
}

const hello = (title, text, extra = '') => `<div class="ch-hello"><span class="ch-mark">🥕</span><h1>${title}</h1><p>${text}</p>${extra}</div>`;
// 말하는 도중의 글: 아직 안 닫힌 ** 와 막 시작한 목록 기호는 숨겨요
const soFar = (t) => { t = t.replace(/([^*]|^)\*$/, '$1').replace(/(^|\n)\s*[-•]?\s*$/, ''); return t.split('**').length % 2 ? t : t.replace(/\*\*(?![\s\S]*\*\*)/, ''); };
const WHAT = '전적 · 통계 · 매치업 · 레이팅 · 붐스닥 · 지각비를 말로 물으면 AI가 기록을 찾아보고 답해요.';
function body() {
  const st = publicState();
  if (st && !st.ask) return hello('아직 준비 중이에요', '챗봇은 곧 열려요.');
  if (!me()) return !st || token() ? hello('불러오는 중이에요', '잠깐만 기다려 주세요.') : hello('내전 챗봇', WHAT + ' 디스코드로 로그인하면 쓸 수 있어요.', `<div class="ch-login">${loginBtn()}</div>`);
  if (!me().pid) return hello('아직 내전 선수로 등록하지 않았어요', '디스코드에서 <code>/등록</code> 을 먼저 하면 물어볼 수 있어요.');
  const ex = `<div class="ch-ex">${EX.map(([e, q]) => `<button data-q="${q}"><span>${e}</span>${q}</button>`).join('')}</div>`;
  const face = char() ? '' : '<span class="ch-face">🥕</span>', name = (m) => (char() ? `<b class="ch-name">${C.esc((AV.charOf(m?.c) ?? char()).name)}</b>` : ''); // 캐릭터가 있으면 답이 캐릭터의 말풍선이 돼요
  if (!H.log.length && !H.busy) return char() ? `<div class="ch-m"><div>${name()}<p>${C.esc(char().hi)}</p></div></div>${ex}` : hello(`${C.esc(me().name)} 님, 무엇이 궁금해요?`, WHAT, ex);
  return H.log.map((m, k) => (m.me ? `<div class="ch-m me"><p>${C.esc(m.t)}</p></div>` : `<div class="ch-m ${m.err ? 'err' : ''}">${face}<div>${name(m)}${pretty(H.typed != null && k === H.log.length - 1 ? soFar(m.t.slice(0, H.typed)) : m.t, C.esc)}${H.typed != null && k === H.log.length - 1 ? '' : note(m)}</div></div>`)).join('')
    + (H.busy ? '<div class="ch-m wait">' + face + '<div>' + name() + '<p>기록을 찾아보는 중이에요<i>.</i><i>.</i><i>.</i></p></div></div>' : '');
}
// 새로 기억했거나 잊은 것이 있으면 답 아래에 보여줘요. 잘못 적었으면 그 자리에서 지울 수 있어요
const note = (m) => (m.saved ?? []).map((x) => `<div class="ch-note"><span>🧠 기억했어요: ${C.esc(x.text)}</span><button type="button" data-forget="${x.id}">지우기</button></div>`).join('') + (m.gone ?? []).map((x) => `<div class="ch-note"><span>🧠 잊었어요: ${C.esc(x.text)}</span></div>`).join('');
const grow = () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 160) + 'px'; C.$('.ch-send', box).disabled = H.busy || H.left === 0 || !input.value.trim(); };
function draw() {
  stage(); const can = !!me()?.pid && publicState()?.ask, out = H.left === 0, html = body(), log = C.$('.ch-log', box);
  if (html !== H.shown) { H.shown = html; C.$('.ch-in', log).innerHTML = html; log.scrollTop = log.scrollHeight; }
  C.$('form', box).hidden = !can; C.$('.ch-new', box).hidden = !can || !H.log.length; C.$('.ch-shop', box).hidden = !can;
  C.$('.ch-left', box).textContent = !can ? '' : out ? '오늘 질문을 다 썼어요. 밤 12시가 지나면 다시 물어볼 수 있어요.' : `${H.left == null ? '' : `오늘 ${H.left}번 남음 (디스코드 /질문 포함) · `}AI라서 틀릴 수 있어요`;
  const on = remembering(), sw = C.$('.ch-mem', box); sw.setAttribute('aria-checked', on); sw.classList.toggle('on', on);
  picker(can); mine(can); grow();
}
// 캐릭터가 있으면 글자가 말하는 빠르기로 나오고, 그동안 입이 움직여요. 누르면 한 번에 다 보여줘요.
function speak(m) {
  if (!char() || m.err || matchMedia('(prefers-reduced-motion: reduce)').matches) return Promise.resolve();
  feel(m.mood ?? 'calm', true); AV.talking(true); H.typed = 0;
  return new Promise((ok) => {
    const t0 = performance.now(), rate = Math.max(28, m.t.length / 7); // 길어도 7초 안에
    const step = () => {
      if (H.typed == null || (H.typed = Math.floor(((performance.now() - t0) / 1000) * rate)) >= m.t.length) { H.typed = null; AV.talking(false); draw(); setTimeout(() => { if (H.on && !H.busy && H.typed == null) feel('calm'); }, 6000); return ok(); }
      draw(); setTimeout(step, 33);
    };
    step();
  });
}
/* ---------- 캐릭터 바꾸기: 가지고 있는 캐릭터 · 옷만. 사는 건 상점 탭 (shop.js) ---------- */
const owns = (id) => !!me()?.chars?.owned?.includes(id);
const any = () => CHARS.some((c) => owns(c.id));
function picker(can) {
  const el = C.$('.ch-pick', box), open = H.pick && can && any(); el.hidden = !open; C.$('.ch-shop', box).setAttribute('aria-expanded', open);
  if (!open) { H.pickHtml = ''; return; }
  const on = char(), worn = me().chars.wear?.[on?.id] ?? null, fits = (on?.fits ?? []).filter((f) => owns(`${on.id}/${f.id}`)), off = H.moving || H.busy || H.typed != null ? 'disabled' : '';
  const one = (sel, attr, src, label) => `<button type="button" ${attr} class="${sel ? 'on' : ''}" aria-pressed="${sel}" ${off}>${src ? `<img src="${src}" alt="">` : '<span>🥕</span>'}<b>${C.esc(label)}</b></button>`;
  const html = `<div class="ch-pick-top"><b>캐릭터 바꾸기</b><button type="button" data-close-pick aria-label="닫기">✕</button></div>
    <div class="ch-pick-row">${CHARS.filter((c) => owns(c.id)).map((c) => one(on?.id === c.id, `data-set="${c.id}"`, img(c), c.name)).join('')}${one(!on, 'data-set=""', '', '캐릭터 없이')}</div>
    ${fits.length ? `<div class="ch-pick-top"><b>옷 · 소품</b></div><div class="ch-pick-row">${one(!worn, 'data-wear=""', img(on), '기본 모습')}${fits.map((f) => one(worn === f.id, `data-wear="${f.id}"`, img({ id: `${on.id}/${f.id}` }), f.name)).join('')}</div>` : ''}
    <a href="#/shop">상점에서 더 보기 ›</a>`;
  if (html !== H.pickHtml) { const y = el.scrollTop; H.pickHtml = html; el.innerHTML = html; el.scrollTop = y; }
}
async function change(body) {
  if (H.moving || H.busy || H.typed != null) return;
  H.moving = true; draw();
  try { took(await api('/gspi/shop', body)); } catch (e) { C.toast(e.message); }
  H.moving = false; draw();
}
/* ---------- 내 기억: 적힌 메모 보기 · 지우기 ---------- */
function mine(can) {
  const el = C.$('.ch-mine', box), open = H.mine && can; el.hidden = !open; C.$('.ch-mems', box).setAttribute('aria-expanded', open);
  if (!open) { H.mineHtml = ''; return; }
  const l = H.mems, off = H.moving ? 'disabled' : '';
  const html = `<div class="ch-pick-top"><b>🧠 내 기억${l ? ` <small class="num">${l.length}/${H.memMax}</small>` : ''}</b><button type="button" data-close-mine aria-label="닫기">✕</button></div>
    ${!l ? '<p>불러오는 중이에요…</p>' : l.length ? `<ul>${l.map((m) => `<li><span>${C.esc(m.text)}</span><button type="button" data-forget="${m.id}" aria-label="${C.esc(m.text)} 지우기" ${off}>✕</button></li>`).join('')}</ul>` : '<p>아직 기억한 것이 없어요. 기억하기를 켜고 "나를 형이라고 불러줘, 기억해 줘"처럼 말해 보세요.</p>'}
    <p class="ch-tip">켜 두면 하루 동안 나눈 대화 10개와 이 메모를 이어서 기억해요. 내가 챗봇에 물을 때만 쓰고, 디스코드 답에는 나오지 않아요.</p>
    ${l ? `<button type="button" class="ch-wipe ${H.sure ? 'sure' : ''}" data-wipe ${off}>${H.sure ? '정말 지울까요? 한 번 더 누르면 지워요' : '메모와 나눈 대화 모두 잊게 하기'}</button>` : ''}`;
  if (html !== H.mineHtml) { const y = el.scrollTop; H.mineHtml = html; el.innerHTML = html; el.scrollTop = y; }
}
async function openMine() {
  H.mine = !H.mine; H.pick = false; H.sure = false; H.mems = null; draw();
  if (!H.mine) return;
  try { const r = await api('/ask?mem=1'); H.mems = r.mem ?? []; H.memMax = r.max ?? 20; } catch (e) { H.mine = false; C.toast(e.message); }
  draw();
}
async function forget(id) {
  if (H.moving || H.busy) return;
  H.moving = true; draw();
  try {
    const r = await api('/ask', { forget: id }); H.mems = r.mem; H.sure = false;
    for (const m of H.log) if (m.saved) m.saved = id === 'all' ? [] : m.saved.filter((x) => x.id !== id);
    if (id === 'all') H.fresh = true;
    save(); C.toast(id === 'all' ? '모두 잊었어요' : '이 기억을 지웠어요');
  } catch (e) { C.toast(e.message); }
  H.moving = false; draw();
}
function setMem(on) {
  H.memFor = on ? H.uid : null;
  try { on ? localStorage.setItem(MEM, H.uid) : localStorage.removeItem(MEM); } catch { /* 저장이 안 되는 브라우저 */ }
  C.toast(on ? '이제부터 기억할게요' : '기억하기를 껐어요'); draw();
}
/* ---------- 캐릭터 자리 ---------- */
let last;
function stage() {
  const c = H.on ? char() : null, id = c?.id ?? null, fit = me()?.chars?.wear?.[id] ?? null, key = `${id}/${fit}`;
  box.classList.toggle('has-ch', !!c);
  if (!H.on || key === last) return;
  last = key; const el = C.$('.ch-stage', box); el.classList.toggle('loading', !!id && AV.now() !== id);
  AV.stand(el, id, { fit }).then(() => { if (!H.busy && H.typed == null) feel('calm'); }).catch((e) => C.toast(e.message)).finally(() => el.classList.remove('loading'));
}
// 표정 고르기: 고르면 그 표정으로 있고, 말투도 그 기분을 따라가요. 자동이면 답에 맞춰 바뀌어요
function setFace(k, act = true) {
  H.face = k && Object.hasOwn(MOODS, k) ? k : null; AV.rest(H.face ?? 'calm');
  try { H.face ? localStorage.setItem(FACE, H.face) : localStorage.removeItem(FACE); } catch { /* 저장이 안 되는 브라우저 */ }
  for (const b of box.querySelectorAll('.ch-moods button')) { const on = (b.dataset.face || null) === H.face; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
  if (act) feel('calm', true);
}
const count = (r) => { H.left = Math.max(0, r.perDay - r.used); };

async function ask(q) {
  q = q.replace(/\s+/g, ' ').trim();
  if (!q || H.busy || H.left === 0) return;
  const uid = H.uid, fresh = H.fresh, c = char()?.id; // c = 답한 캐릭터 (나중에 바꿔도 이름이 그대로 남게)
  H.pick = false; H.mine = false;
  H.log.push({ me: 1, t: q }); H.busy = true; H.fresh = false; H.typed = null; save(); draw(); feel('think');
  let m;
  try { const r = await api('/ask', { q, fresh, char: c, mood: H.face, mem: remembering() }); count(r); m = { t: r.a, mood: r.mood, c, ...(r.saved?.length ? { saved: r.saved } : {}), ...(r.gone?.length ? { gone: r.gone } : {}) };
    for (const g of r.gone ?? []) for (const o of H.log) if (o.saved) o.saved = o.saved.filter((x) => x.id !== g.id); } catch (e) { m = { t: `⚠️ ${e.message === 'Failed to fetch' ? '인터넷 연결을 확인해 주세요' : e.message}`, err: 1 }; if (fresh) H.fresh = true; }
  H.busy = false;
  if (H.uid === uid) H.log.push(m); // 그사이 로그아웃했으면 버려요
  save(); if (H.uid === uid && H.on) await speak(m); draw();
  if (H.on) focus();
}
const focus = () => { if (me()?.pid && matchMedia('(min-width: 641px)').matches) input.focus(); }; // 휴대폰에서는 자판이 저절로 올라오지 않게

// 화면을 다시 그릴 때마다 app.js 가 불러요 (on = 지금 챗봇 탭인지). 로그인이 바뀌면 대화를 비워요.
export function sync(on) {
  if (!box) return;
  const st = publicState(), uid = me()?.uid ?? null, opened = on && !H.on;
  if (st && (uid || !token()) && uid !== H.uid) { H.log = []; H.fresh = false; H.uid = uid; H.left = null; H.asked = false; save(); }
  if (!on) H.pick = H.mine = false;
  H.on = on; box.hidden = !on; document.body.classList.toggle('chatting', on);
  AV.show(on);
  if (!on) return;
  if (opened) last = undefined; // 상점에서 그림판을 쓰고 왔을 수 있어요
  if (me()?.pid && st?.ask && !H.asked) { H.asked = true; api('/ask').then((r) => { count(r); draw(); }).catch(() => { H.asked = false; }); }
  draw();
  if (opened) { const log = C.$('.ch-log', box); log.scrollTop = log.scrollHeight; focus(); }
}
export function init(ctx) {
  C = ctx;
  try { const o = JSON.parse(localStorage.getItem(KEY) ?? '{}'); H.uid = o.uid ?? null; H.log = Array.isArray(o.log) ? o.log : []; H.fresh = !!o.fresh; } catch { /* 깨진 값은 버려요 */ }
  C.$('.shell').insertAdjacentHTML('afterend', `<section id="chat" class="chat" aria-label="내전 챗봇" hidden>
      <div class="ch-stage av" aria-hidden="true"></div>
      <div class="ch-moods" role="group" aria-label="캐릭터 표정">${[['', '자동'], ...Object.entries(MOODS)].map(([k, label]) => `<button type="button" data-face="${k}"${k ? '' : ' title="답에 맞춰 저절로 바뀌어요"'}>${label}</button>`).join('')}</div><div class="ch-bar"><button class="ch-new">＋ 새 대화</button><a class="ch-shop" href="#/shop">🎭 캐릭터</a></div>
      <div class="ch-pick" role="dialog" aria-label="캐릭터 바꾸기" hidden></div>
      <div class="ch-log"><div class="ch-in" aria-live="polite"></div></div>
      <form><div class="ch-box"><textarea rows="1" maxlength="200" placeholder="내전에 대해 무엇이든 물어보세요" aria-label="질문" enterkeyhint="send"></textarea><button class="ch-send" aria-label="보내기">↑</button></div><div class="ch-foot"><button type="button" class="ch-mem" role="switch" aria-checked="false" title="켜면 하루 동안 나눈 이야기와 메모를 기억해요">🧠 기억하기<i></i></button><button type="button" class="ch-mems">내 기억</button><p class="ch-left"></p></div>
        <div class="ch-mine" role="dialog" aria-label="내 기억" hidden></div></form>
    </section>`);
  box = C.$('#chat'); input = C.$('textarea', box);
  let face = null; try { face = localStorage.getItem(FACE); } catch { /* 저장이 안 되는 브라우저 */ }
  try { H.memFor = localStorage.getItem(MEM); } catch { /* 저장이 안 되는 브라우저 */ }
  setFace(face, false);
  C.$('.ch-mem', box).onclick = () => setMem(!remembering());
  C.$('.ch-mems', box).onclick = openMine;
  C.$('.ch-mine', box).onclick = (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.closeMine != null) { H.mine = false; draw(); } else if (b.dataset.wipe != null) { if (H.sure) forget('all'); else { H.sure = true; draw(); } } else if (b.dataset.forget) forget(+b.dataset.forget);
  };
  C.$('.ch-moods', box).onclick = (ev) => { const b = ev.target.closest('button'); if (b) setFace(b.dataset.face); };
  C.$('.ch-shop', box).onclick = (ev) => { if (any()) { ev.preventDefault(); H.pick = !H.pick; H.mine = false; draw(); } }; // 가진 캐릭터가 없으면 상점으로
  C.$('.ch-pick', box).onclick = (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.closePick != null) { H.pick = false; draw(); } else if (b.dataset.set != null) { if ((char()?.id ?? '') !== b.dataset.set) change({ set: b.dataset.set || null }); } else change({ set: char().id, wear: b.dataset.wear || null });
  };
  document.addEventListener('pointerdown', (ev) => { if (H.pick && !ev.target.closest('.ch-pick, .ch-shop, .ch-stage, .ch-moods')) { H.pick = false; draw(); } if (H.mine && !ev.target.closest('.ch-mine, .ch-mems, .ch-mem')) { H.mine = false; draw(); } });
  document.addEventListener('keydown', (ev) => { if ((H.pick || H.mine) && ev.key === 'Escape') { H.pick = H.mine = false; draw(); } });
  C.$('.ch-new', box).onclick = () => { if (!H.busy) { H.log = []; H.fresh = true; save(); draw(); focus(); } };
  C.$('.ch-log', box).addEventListener('click', () => { if (H.typed != null) H.typed = null; });
  const send = () => { if (H.busy || H.left === 0 || !input.value.trim()) return; const q = input.value; input.value = ''; ask(q); };
  C.$('form', box).onsubmit = (ev) => { ev.preventDefault(); send(); };
  input.addEventListener('input', grow);
  input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); send(); } });
  box.addEventListener('click', (ev) => {
    const q = ev.target.closest('[data-q]'); if (q) return ask(q.dataset.q);
    const f = ev.target.closest('.ch-note [data-forget]'); if (f) return forget(+f.dataset.forget);
    if (ev.target.closest('.ch-login a')) sessionStorage.setItem('naejeon.back', '#/chat'); // 로그인하고 오면 다시 여기로 (gspi.js 의 grabSession)
  });
}
