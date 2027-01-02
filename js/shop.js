// 상점 탭 (#/shop, #/shop/<캐릭터>): BP로 챗봇 캐릭터와 옷을 사요. 상품 목록은 core.js 의 CHARS, 사고 입는 건 봇의 /gspi/shop.
import { api, me, token, publicState, loginBtn, load } from './gspi.js';
import { CHARS, MOODS, shopItem } from './core.js';
import * as AV from './avatar.js';

const P = { cat: 'all', sort: 'best', char: null, fit: undefined, busy: false, ask: null }; // fit = 상품 화면에서 입혀 보는 옷 (null = 기본 옷)
let C; // app.js 가 넘겨주는 도구들 { $, esc, toast, render, btn, chip }

const n = (v) => Math.round(v).toLocaleString();
const mine = () => me()?.chars ?? { owned: [], on: null, wear: {} };
const has = (id) => mine().owned.includes(id);
const using = (it) => mine().on === it.char.id && (it.fit ? mine().wear?.[it.char.id] === it.fit.id : true);
const img = (it) => `img/char/${it.id.replace('/', '-')}.webp`;
const ITEMS = () => CHARS.flatMap((c) => [shopItem(c.id), ...(c.fits ?? []).map((f) => shopItem(`${c.id}/${f.id}`))]);

const card = (it) => `<a class="pd" href="#/shop/${it.id}"><span class="pd-img"><img src="${img(it)}" alt="" loading="lazy">${has(it.id) ? `<em class="${using(it) ? 'on' : ''}">${using(it) ? (it.fit ? '입는 중' : '대화 중') : '보유'}</em>` : ''}</span>
  <small>${it.fit ? `옷 · ${C.esc(it.char.name)}` : '캐릭터'}</small><b>${C.esc(it.name)}</b><span class="pd-price num">${n(it.price)}<i>BP</i></span>${!has(it.id) && me()?.pid && me().bal < it.price ? `<small class="pd-short">${n(it.price - me().bal)} BP 더 필요해요</small>` : ''}</a>`;

function list() {
  const all = ITEMS(), cats = [['all', '전체'], ['char', '캐릭터'], ...(all.some((i) => i.fit) ? [['fit', '옷']] : []), ...(me()?.pid ? [['mine', '내 보관함']] : [])];
  let rows = all.filter((i) => (P.cat === 'char' ? !i.fit : P.cat === 'fit' ? i.fit : P.cat === 'mine' ? has(i.id) : true));
  if (P.sort !== 'best') rows = [...rows].sort((a, b) => (P.sort === 'low' ? a.price - b.price : b.price - a.price));
  return `<section class="card sh-top"><div><h1>🛒 BP 상점</h1><p class="sub">챗봇에서 같이 대화할 캐릭터를 데려오세요.</p></div>${me()?.pid ? `<div class="sh-bal"><small>내 BP</small><b class="num">${n(me().bal)}</b></div>` : ''}</section>
  <div class="sh-bar"><div class="chips">${cats.map(([k, label]) => C.chip(P.cat === k, 'shcat', k, label)).join('')}</div>
    <div class="sh-sort">${[['best', '추천순'], ['low', '낮은 가격순'], ['high', '높은 가격순']].map(([k, label]) => `<button data-act="shsort" data-id="${k}" class="${P.sort === k ? 'on' : ''}">${label}</button>`).join('')}</div></div>
  ${rows.length ? `<div class="pd-grid">${rows.map(card).join('')}</div>` : '<section class="card"><p class="empty">아직 산 상품이 없어요</p></section>'}
  ${credit()}`;
}
const credit = () => '<p class="sh-credit">루나 · 로제: Live2D Model by うさねこメモリー (Usaneko Memory)<br>니지이로 마오: This content uses sample data owned and copyrighted by Live2D Inc. The sample data are utilized in accordance with terms and conditions set by Live2D Inc. This content itself is created at the author’s sole discretion.</p>';

// 지금 고른 상품: 옷을 고르면 그 옷, 아니면 캐릭터
const picked = () => shopItem(P.fit ? `${P.char}/${P.fit}` : P.char);
function buyBox(it) {
  const st = publicState(), c = it.char;
  if (!me()) return !st || token() ? '<p class="sub">불러오는 중이에요…</p>' : `<div class="sh-login">${loginBtn()}</div>`;
  if (!me().pid) return '<p class="sub">디스코드에서 <code>/등록</code> 을 먼저 하면 살 수 있어요.</p>';
  const off = P.busy ? 'disabled' : '';
  if (!has(c.id) && it.fit) return `<button class="${C.btn('primary')} sh-buy" disabled>${C.esc(c.name)} 먼저 사야 해요</button>`;
  if (!has(it.id)) {
    const left = me().bal - it.price;
    if (left < 0) return `<button class="${C.btn('primary')} sh-buy" disabled>${n(-left)} BP 더 필요해요</button><p class="sub">내전을 하고 리플레이를 올리면 BP가 쌓여요.</p>`;
    if (P.ask === it.id) return `<div class="sh-ask"><p><b>${n(it.price)} BP</b>를 쓸까요? <span>사고 나면 ${n(left)} BP가 남아요.</span></p><div><button class="${C.btn()}" data-act="shask" data-id="">취소</button><button class="${C.btn('primary')}" data-act="shbuy" data-id="${it.id}" ${off}>${P.busy ? '잠깐만요…' : '살게요'}</button></div></div>`;
    return `<button class="${C.btn('primary')} sh-buy" data-act="shask" data-id="${it.id}">구매하기</button>`;
  }
  const on = mine().on === c.id && (mine().wear?.[c.id] ?? null) === (P.fit ?? null);
  return on ? `<a class="${C.btn('primary')} sh-buy" href="#/chat">💬 대화하러 가기</a><button class="${C.btn()} sh-buy" data-act="shoff" ${off}>챗봇에서 치우기</button>`
    : `<button class="${C.btn('primary')} sh-buy" data-act="shuse" data-id="${it.id}" ${off}>${c.fits?.length ? '이 모습으로 챗봇에 세우기' : '챗봇에 세우기'}</button>`;
}
function detail() {
  const it = picked(), c = it.char, fits = c.fits?.length ? [null, ...c.fits] : [];
  return `<a class="sh-back" href="#/shop">‹ 상점</a>
  <section class="card sh-item"><div class="sh-view"><div class="av" id="sh-stage"><img src="${img(shopItem(c.id))}" alt=""></div>
      <div class="sh-moods">${Object.entries(MOODS).map(([k, label]) => `<button data-act="shmood" data-id="${k}">${label}</button>`).join('')}</div></div>
    <div class="sh-info"><small>${it.fit ? `옷 · ${C.esc(c.name)}` : '캐릭터'}</small><h1>${C.esc(it.name)}</h1><p class="sub">${C.esc(it.fit?.desc ?? c.desc)}</p>
      <p class="pd-price big num">${has(it.id) ? '<em>보유 중</em>' : `${n(it.price)}<i>BP</i>`}</p>
      ${fits.length ? `<h3>옷 고르기</h3><div class="sh-fits">${fits.map((f) => { const fid = f?.id ?? null, on = (P.fit ?? null) === fid, x = f && shopItem(`${c.id}/${f.id}`); return `<button data-act="shfit" data-id="${fid ?? ''}" class="${on ? 'on' : ''}"><img src="${img(x ?? shopItem(c.id))}" alt=""><b>${C.esc(f?.name ?? '기본 옷')}</b><small class="num">${!f ? '캐릭터에 포함' : has(x.id) ? '보유' : `${n(f.price)} BP`}</small></button>`; }).join('')}</div>` : ''}
      <blockquote>“${C.esc(c.hi)}”</blockquote>
      <div class="sh-act">${buyBox(it)}</div>
      <ul class="sh-notes"><li>한 번 사면 계속 쓸 수 있어요.</li><li>챗봇에 세우면 표정을 짓고, 말투도 캐릭터를 따라가요.</li></ul></div></section>
  ${c.credit ? `<p class="sh-credit">${C.esc(c.credit)}</p>` : credit()}`;
}
export function view(sub = '') {
  const [cid, fid] = sub.split('/').map(decodeURIComponent), c = CHARS.find((x) => x.id === cid);
  const key = c ? sub : null;
  if (key !== P.key) { P.key = key; P.char = c?.id ?? null; P.ask = null; P.fit = c ? (c.fits?.some((f) => f.id === fid) ? fid : undefined) : undefined; }
  if (c && P.fit === undefined && me()) P.fit = mine().wear?.[c.id] ?? null; // 입고 있던 옷부터 보여줘요
  return c ? detail() : list();
}
// 화면을 다시 그린 뒤에 app.js 가 불러요: 움직이는 미리보기를 새 자리로 옮겨요
let failed = null;
export function sync(on) {
  const el = on && C?.$('#sh-stage'); if (!el) { failed = null; return; }
  AV.show(true); if (failed === P.char || (AV.charOf(P.char).priv && !me()?.pid)) return; // 못 불러왔거나 로그인 전이면 그림만 보여줘요
  el.classList.toggle('loading', AV.now() !== P.char);
  const id = P.char;
  AV.stand(el, id, { fit: P.fit, full: true }).catch((e) => { failed = id; C.toast(e.message); }).finally(() => C.$('#sh-stage')?.classList.remove('loading'));
}
async function act(body, done) {
  if (P.busy) return; P.busy = true; C.render();
  try { const r = await api('/gspi/shop', body); me().chars = { owned: r.owned, on: r.on, wear: r.wear }; me().bal = r.bal; P.ask = null; C.toast(done); if (body.buy) { load(true); AV.mood('joy', true); } }
  catch (e) { C.toast(e.message); }
  P.busy = false; C.render();
}
export const ACT = {
  shcat: (id) => { P.cat = id; }, shsort: (id) => { P.sort = id; },
  shmood: (id) => { AV.mood(id, true); return false; },
  shfit: (id) => { P.fit = id || null; P.ask = null; },
  shask: (id) => { P.ask = id || null; },
  shbuy: (id) => { act({ buy: id }, `${shopItem(id).name} — 챗봇에서 기다리고 있어요!`); return false; },
  shuse: (id) => { const it = shopItem(id); act({ set: it.char.id, wear: it.fit?.id ?? null }, '챗봇에 세웠어요'); return false; },
  shoff: () => { act({ set: null }, '챗봇에서 치웠어요'); return false; },
};
export function init(ctx) {
  C = ctx;
  document.addEventListener('click', (ev) => { if (ev.target.closest('.sh-login a')) sessionStorage.setItem('naejeon.back', location.hash); }); // 로그인하고 오면 보던 상품으로
}
