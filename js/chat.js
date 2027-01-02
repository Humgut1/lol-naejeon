// 사이트 대화창 (오른쪽 아래 💬). 디스코드 /질문 과 같은 봇 · 같은 하루 횟수를 써요. 로그인은 붐스닥과 같이 써요 (gspi.js).
import { api, me, token, publicState, loginBtn } from './gspi.js';

const KEY = 'naejeon.chat'; // 이 탭을 닫기 전까지만 기억해요 { open, uid, log: [{ me, t }] }
const EX = ['나 요즘 성적 어때?', '이번 주에 누가 제일 많이 이겼어?', '나랑 제일 잘 맞는 팀원 누구야?', '지각비 안 낸 사람 누구야?', '헌스피 지금 얼마야?'];
const H = { open: false, uid: null, log: [], busy: false, left: null, asked: false, shown: '' };
let C, fab, box; // C = app.js 가 넘겨주는 도구들

const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify({ open: H.open, uid: H.uid, log: H.log.slice(-40) })); } catch { /* 저장이 안 되는 브라우저 */ } };
// 답 꾸미기: 먼저 전부 글자로 바꾼 뒤(esc) 굵게 · 목록 · 우리 사이트 링크만 살려요
export function pretty(text, esc, home = location.origin + location.pathname) {
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/https?:\/\/[^\s<)]*?(#\/[a-z]+(?:\/[\w%/-]*)?)/g, (m, hash) => (m.startsWith(esc(home)) ? `<a href="${hash}">${{ '#/late': '지각비 탭', '#/gspi': '붐스닥 탭', '#/guide': '설명서' }[hash] ?? '열어 보기'}</a>` : m));
  let out = '', ul = false;
  for (const raw of text.split('\n')) {
    const li = raw.match(/^\s*(?:[-•]|(\d+)\.)\s+(.*)/);
    if (li) { if (!ul) { out += '<ul>'; ul = true; } out += `<li>${li[1] ? li[1] + '. ' : ''}${inline(li[2])}</li>`; continue; }
    if (ul) { out += '</ul>'; ul = false; }
    if (raw.trim()) out += `<p>${inline(raw.replace(/^#+\s*|^-#\s*/, ''))}</p>`;
  }
  return out + (ul ? '</ul>' : '');
}

function body() {
  if (!me()) return `<div class="ch-empty"><b>로그인하면 물어볼 수 있어요</b><p>전적 · 통계 · 매치업 · 붐스닥 · 지각비를 말로 물으면 AI가 기록을 찾아보고 답해요.</p>${loginBtn()}</div>`;
  if (!me().pid) return '<div class="ch-empty"><b>아직 내전 선수로 등록하지 않았어요</b><p>디스코드에서 <code>/등록</code> 을 먼저 하면 물어볼 수 있어요.</p></div>';
  if (!H.log.length && !H.busy) return `<div class="ch-empty"><b>${C.esc(me().name)} 님, 무엇이 궁금해요?</b><p>AI가 내전 기록을 찾아보고 답해요. 가끔 틀릴 수 있어요.</p><div class="ch-ex">${EX.map((q) => `<button data-q="${q}">${q}</button>`).join('')}</div></div>`;
  return H.log.map((m) => `<div class="ch-m ${m.me ? 'me' : m.err ? 'err' : ''}">${m.me ? `<p>${C.esc(m.t)}</p>` : pretty(m.t, C.esc)}</div>`).join('') + (H.busy ? '<div class="ch-m wait"><p>기록을 찾아보는 중이에요<i>.</i><i>.</i><i>.</i></p></div>' : '');
}
function draw() {
  const can = !!me()?.pid, out = H.left === 0;
  box.hidden = !H.open; fab.classList.toggle('open', H.open); fab.setAttribute('aria-expanded', H.open);
  const html = body(), log = C.$('.ch-log', box);
  if (html !== H.shown) { H.shown = html; log.innerHTML = html; log.scrollTop = log.scrollHeight; }
  C.$('form', box).hidden = !can; C.$('.ch-new', box).hidden = !can || !H.log.length;
  C.$('form button', box).disabled = H.busy || out;
  C.$('.ch-left', box).textContent = !can || H.left == null ? '' : out ? '오늘 질문을 다 썼어요. 밤 12시가 지나면 다시 물어볼 수 있어요.' : `오늘 남은 질문 ${H.left}번 (디스코드 /질문 과 합쳐서)`;
}
const count = (r) => { H.left = Math.max(0, r.perDay - r.used); };

async function ask(q) {
  q = q.replace(/\s+/g, ' ').trim();
  if (!q || H.busy || H.left === 0) return;
  const uid = H.uid;
  H.log.push({ me: 1, t: q }); H.busy = true; save(); draw();
  let m;
  try { const r = await api('/ask', { q }); count(r); m = { t: r.a }; } catch (e) { m = { t: `⚠️ ${e.message === 'Failed to fetch' ? '인터넷 연결을 확인해 주세요' : e.message}`, err: 1 }; }
  H.busy = false;
  if (H.uid === uid) H.log.push(m); // 그사이 로그아웃했으면 버려요
  save(); draw();
}
function toggle(on) {
  H.open = on; save();
  if (on && me()?.pid && !H.asked) { H.asked = true; api('/ask').then((r) => { count(r); draw(); }).catch(() => { H.asked = false; }); }
  draw();
  if (on && me()?.pid && matchMedia('(min-width: 641px)').matches) C.$('input', box).focus(); // 휴대폰에서는 자판이 바로 올라와 화면을 가리지 않게
}

// 화면을 다시 그릴 때마다 app.js 가 불러요: 봇에 기능이 켜져 있을 때만 버튼을 보여주고, 로그인이 바뀌면 대화를 비워요
export function sync() {
  if (!fab) return;
  const st = publicState(), uid = me()?.uid ?? null;
  if (st && (uid || !token()) && uid !== H.uid) { if (H.uid) H.log = []; H.uid = uid; H.left = null; H.asked = false; save(); if (H.open) toggle(true); }
  fab.hidden = !st?.ask; if (fab.hidden) { box.hidden = true; return; }
  draw();
}
export function init(ctx) {
  C = ctx;
  try { const o = JSON.parse(sessionStorage.getItem(KEY) ?? '{}'); H.open = !!o.open; H.uid = o.uid ?? null; H.log = Array.isArray(o.log) ? o.log : []; } catch { /* 깨진 값은 버려요 */ }
  document.body.insertAdjacentHTML('beforeend', `<section id="chat" class="chat" role="dialog" aria-label="내전 봇에게 물어보기" hidden>
      <div class="ch-top"><b>💬 내전 봇에게 물어보기</b><button class="ch-new">지우기</button><button class="ch-x" aria-label="닫기">✕</button></div>
      <div class="ch-log" aria-live="polite"></div>
      <form><input maxlength="200" placeholder="예: 나 정글로 승률 몇이야?" aria-label="질문" autocomplete="off" enterkeyhint="send"><button class="${C.btn('primary')}">보내기</button></form>
      <p class="ch-left"></p>
    </section><button id="chatfab" class="chatfab" aria-label="내전 봇에게 물어보기" aria-controls="chat" hidden>💬</button>`);
  fab = C.$('#chatfab'); box = C.$('#chat');
  fab.onclick = () => toggle(!H.open);
  C.$('.ch-x', box).onclick = () => { toggle(false); fab.focus(); };
  C.$('.ch-new', box).onclick = () => { if (!H.busy) { H.log = []; save(); draw(); } };
  C.$('form', box).onsubmit = (ev) => { ev.preventDefault(); const i = C.$('input', box); if (H.busy || H.left === 0) return; ask(i.value); i.value = ''; };
  box.addEventListener('click', (ev) => { const q = ev.target.closest('[data-q]'); if (q) ask(q.dataset.q); else if (ev.target.closest('.ch-log a[href^="#/"]') && innerWidth <= 640) toggle(false); });
  box.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { toggle(false); fab.focus(); } });
}
