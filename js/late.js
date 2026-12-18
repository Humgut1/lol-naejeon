// 지각비 탭: 지각 제보 · 장부 · 제보 내역. 데이터는 봇 서버(/late/*)에서 받아요.
// 로그인은 건스피와 같은 디스코드 로그인을 써요 (gspi.js).
import { LATE_RULES, lateFee, isReplay } from './core.js';
import * as GS from './gspi.js';

const L = { rows: null, err: '', at: 0, tab: 'book', who: null, busy: false, img: null, pics: {} };
let C; // app.js 가 넘겨주는 도구들 { S, $, esc, toast, render, btn, chip, badge, BOT }

const won = (v) => `${Math.round(v).toLocaleString()}원`;
const pname = (pid) => C.S.P[pid]?.name ?? '알 수 없는 사람';
const today = () => { const d = new Date(), p = (x) => String(x).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const kday = (iso) => new Date(Date.parse(iso) + 9 * 3600e3).toISOString().slice(0, 10); // 한국 날짜
const md = (day) => { const [, m, d] = day.split('-'); return `${+m}월 ${+d}일`; };

/* ---------- 서버 ---------- */
export async function load(force = false) {
  if (!force && Date.now() - L.at < 20000) return;
  L.at = Date.now();
  try { L.rows = (await GS.api('/late/list')).rows; L.err = ''; }
  catch (e) { L.err = e.message; L.at = 0; }
  C.render();
}
async function act(path, body, done) {
  if (L.busy) return; L.busy = true;
  try { const r = await GS.api(path, body); L.rows = r.rows; C.toast(done); C.render(); return r; }
  catch (e) { C.toast(e.message); }
  finally { L.busy = false; }
}

/* ---------- 경기 이름: "12월 17일 2판째 · ⚔️ 일반 내전" ---------- */
function matchList() {
  const ms = C.S.matches.filter(isReplay).sort((a, b) => Date.parse(a.date) - Date.parse(b.date) || String(a.id).localeCompare(String(b.id)));
  const nth = {}, out = ms.map((m) => { const day = kday(m.date); nth[day] = (nth[day] ?? 0) + 1; return { m, day, n: nth[day] }; });
  return out.reverse();
}
function matchLabel(id) {
  const x = matchList().find((v) => v.m.id === id);
  if (!x) return '지워진 경기';
  const r = C.S.R[x.m.ruleset];
  return `${md(x.day)} ${x.n}판째 · ${r ? `${r.emoji} ${C.esc(r.name)}` : '내전'}`;
}
const whereText = (r) => (r.kind === 'meet' ? `🍻 ${C.esc(r.title ?? '모임')}` : r.ref ? matchLabel(r.ref) : `⚔️ 내전 (전적에 없는 판)`);

/* ---------- 상태 ---------- */
const STATUS = {
  pending: ['확인 중', 'blue'],
  owe: ['내야 해요', 'red'],
  paid: ['냈어요', 'green'],
  waived: ['봐줬어요', ''],
  rejected: ['거절됨', ''],
};
const stateOf = (r) => (r.status === 'ok' ? (r.paid ? 'paid' : 'owe') : r.status);

// 사람별 장부: 내야 할 돈(확정 · 안 냄), 낸 돈, 확인 중인 돈, 지각 횟수(거절 빼고)
function book() {
  const by = {};
  for (const r of L.rows) {
    if (r.status === 'rejected') continue;
    const b = (by[r.pid] ??= { pid: r.pid, owe: 0, paid: 0, pend: 0, n: 0, min: 0 });
    b.n++; b.min += r.min;
    const s = stateOf(r);
    if (s === 'owe') b.owe += r.fee; else if (s === 'paid') b.paid += r.fee; else if (s === 'pending') b.pend += r.fee; else if (s === 'waived') b.waived = (b.waived ?? 0) + 1;
  }
  return Object.values(by).sort((a, b) => b.owe - a.owe || b.pend - a.pend || b.n - a.n || pname(a.pid).localeCompare(pname(b.pid), 'ko'));
}

/* ---------- 화면 ---------- */
export function view() {
  if (!L.rows) { load(); return `<p class="empty">${L.err ? `지각비 장부를 불러오지 못했어요 (${C.esc(L.err)})` : '불러오는 중…'}</p>`; }
  load(); // 20초마다 새로
  const b = book(), owe = b.reduce((a, x) => a + x.owe, 0), paid = b.reduce((a, x) => a + x.paid, 0), pend = L.rows.filter((r) => r.status === 'pending').length;
  return `<section class="card late-hero">
    <div><h2>💸 지각비</h2><p class="sub" style="margin:2px 0 0">늦으면 내기로 한 돈을 같이 기록해요. 누가 늦었는지 제보하면 관리자가 확인하고 장부에 올려요.</p></div>
    <button class="${C.btn('primary')}" data-act="lnew">🚨 지각 제보하기</button>
    <div class="late-sum"><span><em>아직 안 낸 돈</em><b class="num">${won(owe)}</b></span><span><em>모인 돈</em><b class="num">${won(paid)}</b></span><span><em>확인 중인 제보</em><b class="num">${pend}건</b></span></div>
  </section>
  <div class="chips">${C.chip(L.tab === 'book', 'ltab', 'book', '📒 장부')}${C.chip(L.tab === 'log', 'ltab', 'log', `🗂️ 제보 내역 ${L.rows.length}`)}</div>
  ${L.tab === 'book' ? viewBook(b) : viewLog()}
  ${rulesCard()}`;
}

function viewBook(b) {
  if (!b.length) return `<section class="card"><p class="empty">아직 지각한 사람이 없어요 👏</p></section>`;
  return `<section class="card"><h2>누가 얼마 내야 하나요?</h2><p class="sub">확정된 지각비만 "내야 해요"에 들어가요. 이름을 누르면 그 사람 내역을 볼 수 있어요.</p>
    ${b.map((x) => `<button class="late-book" data-act="lwho" data-id="${C.esc(x.pid)}">
      <span class="lb-name"><b>${C.esc(pname(x.pid))}</b><small>지각 ${x.n}번 · 모두 ${x.min}분${x.pend ? ` · 확인 중 ${won(x.pend)}` : ''}${x.paid ? ` · 낸 돈 ${won(x.paid)}` : ''}</small></span>
      ${x.owe ? `<span class="lb-owe num">${won(x.owe)}</span>` : `<span class="lb-ok">${x.pend ? '확인 중' : x.paid ? '다 냈어요 ✅' : x.waived ? '봐줬어요 🙏' : '-'}</span>`}
    </button>`).join('')}
  </section>`;
}

function viewLog() {
  const rows = L.who ? L.rows.filter((r) => r.pid === L.who) : L.rows;
  return `<section class="card"><div class="row between"><h2>${L.who ? `${C.esc(pname(L.who))} 님 내역` : '제보 내역'}</h2>${L.who ? `<button class="${C.btn('sm')}" data-act="lwho" data-id="">모두 보기</button>` : ''}</div>
    <p class="sub">최근 날짜부터 보여요${GS.isAdmin() ? ' · 관리자는 버튼으로 확정 · 봐주기 · 거절 · 납부를 표시해요' : ''}</p>
    ${rows.length ? rows.map(logRow).join('') : '<p class="empty">내역이 없어요</p>'}
  </section>`;
}

function logRow(r) {
  const s = stateOf(r), [label, tone] = STATUS[s], me = GS.me(), admin = GS.isAdmin(), rule = LATE_RULES[r.mode];
  const b = (a, text, extra = '') => `<button class="${C.btn('sm')}" data-act="${a}" data-id="${r.id}" ${extra}>${text}</button>`;
  const btns = [];
  if (r.img) btns.push(b('limg', '📷 인증'));
  if (admin) {
    if (r.status === 'pending') btns.push(b('lok', '확정'), b('lwaive', '봐주기'), b('lreject', '거절'));
    if (s === 'owe') btns.push(b('lpaid', '💰 냈어요'), b('lfee', '금액 바꾸기'));
    if (s === 'paid') btns.push(b('lunpaid', '납부 취소'));
    if (['waived', 'rejected'].includes(r.status) || s === 'owe') btns.push(b('lback', '확인 중으로'));
    btns.push(b('ldel', '지우기'));
  } else if (me?.pid && r.by === me.pid && r.status === 'pending') btns.push(b('ldel', '제보 취소'));
  return `<div class="late-row ${s}">
    <div class="lr-top"><b>${C.esc(pname(r.pid))}</b><span class="tag">${rule?.emoji ?? ''} ${rule?.label ?? ''} ${r.min}분</span>${C.badge(label, tone)}<b class="lr-fee num ${s}">${won(r.fee)}</b></div>
    <p class="small muted">${r.ref ? '' : `${md(r.day)} · `}${whereText(r)} · 제보 ${C.esc(pname(r.by))}${r.by === r.pid ? ' (자수 🙇)' : ''}</p>
    ${r.memo ? `<p class="lr-memo">“${C.esc(r.memo)}”</p>` : ''}
    ${btns.length ? `<div class="lr-act">${btns.join('')}</div>` : ''}
  </div>`;
}

function rulesCard() {
  return `<section class="card"><h2>요금표</h2><p class="sub">늦은 시간에 따라 자동으로 계산돼요. 최대 4,500원이에요.</p>
    <div class="late-rules">${Object.values(LATE_RULES).map((r) => `<div><b>${r.emoji} ${r.label}</b><ol>${r.text.map((t) => `<li>${t}</li>`).join('')}</ol><small class="num">→ 최대 ${won(r.steps.at(-1)[1])}</small></div>`).join('')}</div>
    <p class="small muted" style="margin-top:10px">예) 온라인 7분 → 3,000원 · 오프라인 20분 → 3,000원 · 오프라인 10분이지만 먼 곳(수원 → 홍대 등)에서 왔으면 관리자가 봐줄 수 있어요.</p>
  </section>`;
}

/* ---------- 제보 창 ---------- */
function openSheet(html) { C.$('#sheet-content').innerHTML = html; C.$('#sheet').hidden = false; return false; }
function reportSheet() {
  const me = GS.me();
  if (!me) return openSheet(`<h2>🚨 지각 제보</h2><p class="sub" style="margin:6px 0 16px">제보하려면 디스코드로 로그인해 주세요. 한 번 로그인하면 이 브라우저에서는 30일 동안 유지돼요.</p>${GS.loginBtn()}`);
  if (!me.pid) return openSheet(`<h2>🚨 지각 제보</h2><p class="sub" style="margin-top:6px">디스코드에서 <code>/등록</code> 을 먼저 한 사람만 제보할 수 있어요.</p>`);
  L.img = null;
  const ms = matchList().slice(0, 40);
  return openSheet(`<h2>🚨 지각 제보</h2>
    <form id="lf" class="late-form" onsubmit="return false">
      <div class="seg"><label><input type="radio" name="lf-kind" value="match" checked><span>⚔️ 내전</span></label><label><input type="radio" name="lf-kind" value="meet"><span>🍻 모임</span></label></div>
      <label class="lf-match"><span>어떤 판이었나요?</span><select id="lf-match" class="asel">
        <option value="">전적에 아직 없어요 (날짜만 고를게요)</option>
        ${ms.map((x) => `<option value="${C.esc(x.m.id)}">${matchLabel(x.m.id)} (${Math.round((x.m.duration || 0) / 60)}분)</option>`).join('')}
      </select></label>
      <label class="lf-meet" hidden><span>어떤 모임이었나요?</span><input id="lf-title" class="asel" maxlength="40" placeholder="예: 12월 송년회 · 홍대 정모"></label>
      <label class="lf-day"><span>날짜</span><input id="lf-day" class="asel" type="date" value="${today()}" max="${today()}"></label>
      <label><span>누가 늦었나요?</span><select id="lf-pid" class="asel">${pidOptions('')}</select></label>
      <div class="seg"><label><input type="radio" name="lf-mode" value="online" checked><span>💻 온라인</span></label><label><input type="radio" name="lf-mode" value="offline"><span>🚶 오프라인</span></label></div>
      <label><span>몇 분 늦었나요?</span><span class="gin" style="margin:0"><input id="lf-min" class="num" type="number" inputmode="numeric" min="1" max="600" placeholder="0" autocomplete="off"><span>분</span></span></label>
      <div class="chips">${[3, 5, 10, 15, 20, 30, 40].map((m) => `<button type="button" class="${C.btn('sm')}" data-act="lmin" data-id="${m}">${m}분</button>`).join('')}</div>
      <p id="lf-fee" class="late-fee">늦은 시간을 넣으면 지각비가 나와요</p>
      <label><span>인증 스크린샷 <small class="muted">(디스코드 접속 시각, 약속 시각 대화 등)</small></span><input id="lf-img" type="file" accept="image/*"></label>
      <img id="lf-prev" class="lf-prev" alt="" hidden>
      <label><span>한마디 <small class="muted">(선택)</small></span><input id="lf-memo" class="asel" maxlength="120" placeholder="예: 9시 약속인데 9시 12분에 들어옴"></label>
      <button type="button" class="gbuy wide" data-act="lsend">제보하기</button>
      <p class="small muted" style="margin-top:8px;text-align:center">관리자가 확인하면 장부에 올라가요. 확인 전에는 내가 한 제보를 취소할 수 있어요.</p>
    </form>`);
}
// 늦은 사람 고르기: 판을 골랐으면 그 판에 나온 사람을 먼저 보여줘요
function pidOptions(mid) {
  const m = mid && C.S.matches.find((x) => x.id === mid);
  const inGame = m ? new Set([...m.teams.blue, ...m.teams.red].map((e) => e.player)) : new Set();
  const all = C.S.players.filter((p) => !p.guest || inGame.has(p.id)).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  const opt = (p) => `<option value="${C.esc(p.id)}">${C.esc(p.name)}${p.guest ? ' (미등록)' : ''}</option>`;
  const first = all.filter((p) => inGame.has(p.id)), rest = all.filter((p) => !inGame.has(p.id));
  return `<option value="">사람을 골라주세요</option>${first.length ? `<optgroup label="이 판에 나온 사람">${first.map(opt).join('')}</optgroup><optgroup label="다른 사람">${rest.map(opt).join('')}</optgroup>` : rest.map(opt).join('')}`;
}
const fval = (sel) => C.$('#lf')?.querySelector(sel);
function refreshForm(what) {
  const f = C.$('#lf'); if (!f) return;
  const kind = fval('[name=lf-kind]:checked').value, mid = kind === 'match' ? fval('#lf-match').value : '';
  f.querySelector('.lf-match').hidden = kind !== 'match';
  f.querySelector('.lf-meet').hidden = kind !== 'meet';
  f.querySelector('.lf-day').hidden = !!mid;
  if (what === 'kind') fval(`[name=lf-mode][value=${kind === 'meet' ? 'offline' : 'online'}]`).checked = true; // 모임은 보통 오프라인
  if (what === 'kind' || what === 'match') { const cur = fval('#lf-pid').value; fval('#lf-pid').innerHTML = pidOptions(mid); fval('#lf-pid').value = cur; }
  const mode = fval('[name=lf-mode]:checked').value, min = Math.round(+fval('#lf-min').value), fee = lateFee(mode, min);
  const r = LATE_RULES[mode];
  fval('#lf-fee').innerHTML = min > 0 ? `${r.emoji} ${r.label} ${min}분 → <b class="num">${won(fee)}</b>${r.grace && min <= r.grace ? '<small>거리에 따라 관리자가 봐줄 수 있어요</small>' : ''}` : '늦은 시간을 넣으면 지각비가 나와요';
}
// 사진은 긴 쪽 1280px JPEG로 줄여서 보내요 (서버에 1MB 넘게 못 올려요)
async function shrink(file) {
  const bmp = await createImageBitmap(file);
  for (const [max, q] of [[1280, 0.8], [1024, 0.7], [800, 0.6]]) {
    const s = Math.min(1, max / Math.max(bmp.width, bmp.height)), cv = document.createElement('canvas');
    cv.width = Math.round(bmp.width * s); cv.height = Math.round(bmp.height * s);
    cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
    const url = cv.toDataURL('image/jpeg', q);
    if (url.length < 1_300_000) return url;
  }
  throw new Error('사진이 너무 커요');
}
async function sendReport() {
  const kind = fval('[name=lf-kind]:checked').value, body = {
    kind, mode: fval('[name=lf-mode]:checked').value, pid: fval('#lf-pid').value, min: +fval('#lf-min').value,
    ref: kind === 'match' ? fval('#lf-match').value || null : null, day: fval('#lf-day').value, title: kind === 'meet' ? fval('#lf-title').value : '', memo: fval('#lf-memo').value, img: L.img,
  };
  if (!body.pid) return C.toast('늦은 사람을 골라주세요');
  if (!(body.min > 0)) return C.toast('몇 분 늦었는지 넣어주세요');
  if (kind === 'meet' && !body.title.trim()) return C.toast('어떤 모임인지 적어주세요');
  const r = await act('/late/report', body, `${pname(body.pid)} 님 지각을 제보했어요`);
  if (r) { C.$('#sheet').hidden = true; L.tab = 'log'; L.who = null; C.render(); }
}
async function showImg(id) {
  openSheet('<h2>📷 인증 스크린샷</h2><p class="empty">불러오는 중…</p>');
  try {
    if (!L.pics[id]) {
      const res = await fetch(`${C.BOT}/late/img?id=${id}`, { headers: GS.token() ? { authorization: 'Bearer ' + GS.token() } : {} });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? '사진을 불러오지 못했어요');
      L.pics[id] = URL.createObjectURL(await res.blob());
    }
    const r = L.rows.find((x) => x.id === +id);
    openSheet(`<h2>📷 인증 스크린샷</h2><p class="small muted" style="margin:4px 0 12px">${r ? `${C.esc(pname(r.pid))} · ${md(r.day)} · ${r.min}분` : ''}</p><img class="lf-shot" src="${L.pics[id]}" alt="인증 스크린샷">`);
  } catch (e) {
    openSheet(`<h2>📷 인증 스크린샷</h2><p class="sub" style="margin:6px 0 16px">${C.esc(e.message)}</p>${GS.me() ? '' : GS.loginBtn()}`);
  }
}

export function init(ctx) {
  C = ctx;
  // 지각비 탭에서 로그인하러 갔으면, 돌아온 뒤(건스피 탭으로 와요) 다시 지각비 탭으로 보내요
  document.addEventListener('click', (ev) => { if (ev.target.closest?.('a[href$="/auth/login"]') && location.hash.startsWith('#/late')) sessionStorage.setItem('late.back', '1'); });
  setTimeout(() => { if (sessionStorage.getItem('late.back') && location.hash.startsWith('#/gspi')) { sessionStorage.removeItem('late.back'); location.hash = '#/late'; } }, 0);
  document.addEventListener('change', async (ev) => {
    const id = ev.target.id, name = ev.target.name;
    if (name === 'lf-kind') refreshForm('kind');
    else if (id === 'lf-match') refreshForm('match');
    else if (name === 'lf-mode') refreshForm();
    else if (id === 'lf-img') {
      const file = ev.target.files[0], prev = C.$('#lf-prev');
      L.img = null; prev.hidden = true;
      if (!file) return;
      try { L.img = await shrink(file); prev.src = L.img; prev.hidden = false; }
      catch (e) { ev.target.value = ''; C.toast(e.message === '사진이 너무 커요' ? e.message : '사진을 읽지 못했어요'); }
    }
  });
  document.addEventListener('input', (ev) => { if (ev.target.id === 'lf-min') refreshForm(); });
}

const sure = (msg) => confirm(msg);
export const ACT = {
  ltab: (id) => { L.tab = id; if (id === 'book') L.who = null; },
  lwho: (id) => { L.who = id || null; L.tab = 'log'; },
  lnew: () => reportSheet(),
  lmin: (m) => { fval('#lf-min').value = m; refreshForm(); return false; },
  lsend: () => { sendReport(); return false; },
  limg: (id) => { showImg(id); return false; },
  lok: (id) => { act('/late/admin', { action: 'judge', id, status: 'ok' }, '확정했어요. 장부에 올라갔어요'); return false; },
  lwaive: (id) => { act('/late/admin', { action: 'judge', id, status: 'waived' }, '봐줬어요 (0원)'); return false; },
  lreject: (id) => { if (sure('이 제보를 거절할까요? 장부에 들어가지 않아요.')) act('/late/admin', { action: 'judge', id, status: 'rejected' }, '거절했어요'); return false; },
  lback: (id) => { act('/late/admin', { action: 'judge', id, status: 'pending' }, '확인 중으로 돌렸어요'); return false; },
  lfee: (id) => {
    const r = L.rows.find((x) => x.id === +id), v = prompt('얼마로 바꿀까요? (원)', r?.fee ?? '');
    if (v != null && v.trim() !== '') act('/late/admin', { action: 'judge', id, status: 'ok', fee: +v.replace(/[^\d]/g, '') }, '금액을 바꿨어요');
    return false;
  },
  lpaid: (id) => { act('/late/admin', { action: 'paid', id, paid: true }, '냈다고 표시했어요 💰'); return false; },
  lunpaid: (id) => { act('/late/admin', { action: 'paid', id, paid: false }, '납부 표시를 풀었어요'); return false; },
  ldel: (id) => { if (sure('이 제보를 지울까요? 되돌릴 수 없어요.')) act('/late/del', { id }, '지웠어요'); return false; },
};
