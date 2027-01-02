// 챗봇 탭 (#/chat, 전체 화면). 디스코드 /질문 과 같은 봇 · 같은 하루 횟수를 써요. 로그인은 붐스닥과 같이 써요 (gspi.js).
// 화면을 다시 그려도(render) 쓰던 글이 지워지지 않게 #app 밖에 따로 두고, 탭이 챗봇일 때만 보여줘요.
import { api, me, token, publicState, loginBtn } from './gspi.js';
import { CHARS } from './core.js';
import * as AV from './avatar.js';

const KEY = 'naejeon.chat'; // 이 브라우저에 남는 대화 { uid, log: [{ me, t }], fresh }. 로그아웃하거나 다른 사람이 로그인하면 지워요
const EX = [['📊', '나 요즘 성적 어때?'], ['🏆', '이번 주에 누가 제일 많이 이겼어?'], ['🤝', '나랑 제일 잘 맞는 팀원 누구야?'], ['⚔️', '내 천적은 누구야?'], ['💸', '지각비 안 낸 사람 누구야?'], ['📈', '헌스피 지금 얼마야?']];
const H = { uid: null, log: [], fresh: false, busy: false, left: null, asked: false, shown: '', on: false, typed: null };
const char = () => AV.charOf(me()?.chars?.on); // 지금 세워 둔 캐릭터
let C, box, input; // C = app.js 가 넘겨주는 도구들

const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ uid: H.uid, log: H.log.slice(-60), fresh: H.fresh })); } catch { /* 저장이 안 되는 브라우저 */ } };
// 답 꾸미기: 먼저 전부 글자로 바꾼 뒤(esc) 굵게 · 목록 · 우리 사이트 링크만 살려요
export function pretty(text, esc, home = location.origin + location.pathname) {
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/https?:\/\/[^\s<)]*?(#\/[a-z]+(?:\/[\w%/-]*)?)/g, (m, hash) => (m.startsWith(esc(home)) ? `<a href="${hash}">${{ '#/late': '지각비 탭', '#/gspi': '붐스닥 탭', '#/guide': '설명서' }[hash] ?? '열어 보기'}</a>` : m));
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
  if (!H.log.length && !H.busy) return hello(char() ? C.esc(char().hi) : `${C.esc(me().name)} 님, 무엇이 궁금해요?`, char() ? '' : WHAT, `<div class="ch-ex">${EX.map(([e, q]) => `<button data-q="${q}"><span>${e}</span>${q}</button>`).join('')}</div>`);
  const face = char() ? '' : '<span class="ch-face">🥕</span>';
  return H.log.map((m, k) => (m.me ? `<div class="ch-m me"><p>${C.esc(m.t)}</p></div>` : `<div class="ch-m ${m.err ? 'err' : ''}">${face}<div>${pretty(H.typed != null && k === H.log.length - 1 ? soFar(m.t.slice(0, H.typed)) : m.t, C.esc)}</div></div>`)).join('')
    + (H.busy ? '<div class="ch-m wait">' + face + '<div><p>기록을 찾아보는 중이에요<i>.</i><i>.</i><i>.</i></p></div></div>' : '');
}
const grow = () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 160) + 'px'; C.$('.ch-send', box).disabled = H.busy || H.left === 0 || !input.value.trim(); };
function draw() {
  stage(); const can = !!me()?.pid && publicState()?.ask, out = H.left === 0, html = body(), log = C.$('.ch-log', box);
  if (html !== H.shown) { H.shown = html; C.$('.ch-in', log).innerHTML = html; log.scrollTop = log.scrollHeight; }
  C.$('form', box).hidden = !can; C.$('.ch-new', box).hidden = !can || !H.log.length; C.$('.ch-shop', box).hidden = !can;
  C.$('.ch-left', box).textContent = !can ? '' : out ? '오늘 질문을 다 썼어요. 밤 12시가 지나면 다시 물어볼 수 있어요.' : `${H.left == null ? '' : `오늘 ${H.left}번 남음 (디스코드 /질문 포함) · `}AI라서 틀릴 수 있어요`;
  grow();
}
// 캐릭터가 있으면 글자가 말하는 빠르기로 나오고, 그동안 입이 움직여요. 누르면 한 번에 다 보여줘요.
function speak(m) {
  if (!char() || m.err || matchMedia('(prefers-reduced-motion: reduce)').matches) return Promise.resolve();
  AV.mood(m.mood ?? 'calm', true); AV.talking(true); H.typed = 0;
  return new Promise((ok) => {
    const t0 = performance.now(), rate = Math.max(28, m.t.length / 7); // 길어도 7초 안에
    const step = () => {
      if (H.typed == null || (H.typed = Math.floor(((performance.now() - t0) / 1000) * rate)) >= m.t.length) { H.typed = null; AV.talking(false); draw(); setTimeout(() => { if (!H.busy) AV.mood('calm'); }, 6000); return ok(); }
      draw(); setTimeout(step, 33);
    };
    step();
  });
}
/* ---------- 캐릭터 자리와 상점 ---------- */
let last;
function stage() {
  const c = H.on ? char() : null, id = c?.id ?? null;
  box.classList.toggle('has-ch', !!c);
  if (!H.on || id === last) return;
  last = id; const el = C.$('.ch-stage', box); el.classList.add('loading');
  AV.stand(el, id).catch((e) => { last = undefined; C.toast(e.message); }).finally(() => el.classList.remove('loading'));
}
function shop(busy = '') {
  const own = me().chars?.owned ?? [], on = me().chars?.on;
  C.$('#sheet-content').innerHTML = `<h2>캐릭터 상점</h2><p class="sp-bal">쓸 수 있는 BP <b class="num">${me().bal.toLocaleString()}</b></p><div class="sp-list">${CHARS.map((c) => {
    const has = own.includes(c.id), act = on === c.id ? ['off', '세워 둠 ✓', ''] : has ? ['set', '세우기', ''] : ['buy', `${c.price.toLocaleString()} BP`, me().bal < c.price ? 'disabled' : ''];
    return `<div class="sp ${on === c.id ? 'on' : ''}"><img src="img/char/${c.id}.webp" alt="" loading="lazy"><b>${c.name}</b><small>${c.desc}</small><button data-sp="${act[0]}" data-id="${c.id}" ${busy || act[2] ? 'disabled' : ''} class="${act[0]}">${busy === c.id ? '잠깐만요…' : act[1]}</button></div>`;
  }).join('')}</div><p class="sp-note">한 번 사면 계속 쓸 수 있어요. 캐릭터가 서 있으면 말투도 바뀌어요.</p><p class="sp-note">This content uses sample data owned and copyrighted by Live2D Inc. The sample data are utilized in accordance with terms and conditions set by Live2D Inc. This content itself is created at the author’s sole discretion.</p>`;
  C.$('#sheet').hidden = false;
}
async function shopAct(kind, id) {
  const c = AV.charOf(id); shop(id);
  try {
    const r = await api('/gspi/shop', kind === 'buy' ? { buy: id } : { set: kind === 'set' ? id : null });
    me().chars = { owned: r.owned, on: r.on }; me().bal = r.bal;
    if (kind === 'off') shop(); else { C.$('#sheet').hidden = true; C.toast(kind === 'buy' ? `${c.name} 이(가) 왔어요!` : `${c.name} 을(를) 세웠어요`); }
    draw();
  } catch (e) { shop(); C.toast(e.message); }
}
const count = (r) => { H.left = Math.max(0, r.perDay - r.used); };

async function ask(q) {
  q = q.replace(/\s+/g, ' ').trim();
  if (!q || H.busy || H.left === 0) return;
  const uid = H.uid, fresh = H.fresh;
  H.log.push({ me: 1, t: q }); H.busy = true; H.fresh = false; H.typed = null; save(); draw(); AV.mood('think');
  let m;
  try { const r = await api('/ask', { q, fresh, char: char()?.id }); count(r); m = { t: r.a, mood: r.mood }; } catch (e) { m = { t: `⚠️ ${e.message === 'Failed to fetch' ? '인터넷 연결을 확인해 주세요' : e.message}`, err: 1 }; if (fresh) H.fresh = true; }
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
  H.on = on; box.hidden = !on; document.body.classList.toggle('chatting', on);
  AV.show(on);
  if (!on) return;
  if (me()?.pid && st?.ask && !H.asked) { H.asked = true; api('/ask').then((r) => { count(r); draw(); }).catch(() => { H.asked = false; }); }
  draw();
  if (opened) { const log = C.$('.ch-log', box); log.scrollTop = log.scrollHeight; focus(); }
}
export function init(ctx) {
  C = ctx;
  try { const o = JSON.parse(localStorage.getItem(KEY) ?? '{}'); H.uid = o.uid ?? null; H.log = Array.isArray(o.log) ? o.log : []; H.fresh = !!o.fresh; } catch { /* 깨진 값은 버려요 */ }
  C.$('#app').insertAdjacentHTML('afterend', `<section id="chat" class="chat" aria-label="내전 챗봇" hidden>
      <div class="ch-stage" aria-hidden="true"></div><div class="ch-bar"><button class="ch-new">＋ 새 대화</button><button class="ch-shop">🎭 캐릭터</button></div>
      <div class="ch-log"><div class="ch-in" aria-live="polite"></div></div>
      <form><div class="ch-box"><textarea rows="1" maxlength="200" placeholder="내전에 대해 무엇이든 물어보세요" aria-label="질문" enterkeyhint="send"></textarea><button class="ch-send" aria-label="보내기">↑</button></div><p class="ch-left"></p></form>
    </section>`);
  box = C.$('#chat'); input = C.$('textarea', box);
  C.$('.ch-new', box).onclick = () => { if (!H.busy) { H.log = []; H.fresh = true; save(); draw(); focus(); } };
  C.$('.ch-shop', box).onclick = () => shop();
  C.$('#sheet-content').addEventListener('click', (ev) => { const b = ev.target.closest('[data-sp]'); if (b) shopAct(b.dataset.sp, b.dataset.id); });
  C.$('.ch-log', box).addEventListener('click', () => { if (H.typed != null) H.typed = null; });
  const send = () => { if (H.busy || H.left === 0 || !input.value.trim()) return; const q = input.value; input.value = ''; ask(q); };
  C.$('form', box).onsubmit = (ev) => { ev.preventDefault(); send(); };
  input.addEventListener('input', grow);
  input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); send(); } });
  box.addEventListener('click', (ev) => {
    const q = ev.target.closest('[data-q]'); if (q) return ask(q.dataset.q);
    if (ev.target.closest('.ch-login a')) sessionStorage.setItem('naejeon.back', '#/chat'); // 로그인하고 오면 다시 여기로 (gspi.js 의 grabSession)
  });
}
