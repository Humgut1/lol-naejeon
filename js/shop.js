// 상점 탭 (#/shop, #/shop/<캐릭터>): BP로 챗봇 캐릭터와 옷을 사요. 상품 목록은 core.js 의 CHARS, 사고 입는 건 봇의 /gspi/shop.
import { api, me, token, publicState, loginBtn, load } from './gspi.js';
import { CHARS, MOODS, shopItem, couponPrice } from './core.js';
import * as AV from './avatar.js';

const P = { cat: 'char', sort: 'best', char: null, fit: undefined, cart: [], keep: {}, busy: false, ask: false }; // fit = 상품 화면에서 입혀 보는 옷 (null = 기본 옷), cart = 같이 살 옷, keep = 이번에는 아껴 둘 쿠폰 { char, fit }
let C; // app.js 가 넘겨주는 도구들 { $, esc, toast, render, btn, chip }

const n = (v) => Math.round(v).toLocaleString();
const mine = () => me()?.chars ?? { owned: [], on: null, wear: {} };
const has = (id) => mine().owned.includes(id);
// 첫 구매 쿠폰: 캐릭터 1명 · 옷이나 소품 1개가 반값. 가진 사람에게만 보여줘요
const ticket = (k) => !!me()?.pid && !!mine().free?.[k];
const cost = (c) => (ticket('char') ? couponPrice(c.price) : c.price); // 목록에서 보는 캐릭터 값
const KO = { char: '캐릭터 1명', fit: '옷 · 소품 1개' };
export const img = (it) => `img/char/${it.id.replace('/', '-')}.webp`;

// 목록에는 캐릭터만. 옷은 상품 화면에서 옵션으로 골라요
const card = (c) => `<a class="pd" href="#/shop/${c.id}"><span class="pd-img"><img src="${img(c)}" alt="" loading="lazy">${has(c.id) ? `<em class="${mine().on === c.id ? 'on' : ''}">${mine().on === c.id ? '대화 중' : '보유'}</em>` : ''}</span>
  <b>${C.esc(c.name)}</b><small>${C.esc(c.desc)}</small><span class="pd-price num">${n(c.price)}<i>BP</i></span><small>${c.fits?.length ? `옷 · 소품 ${c.fits.length}개 따로 판매` : '기본 모습'}</small>${!has(c.id) && ticket('char') ? `<small class="pd-free">🎟️ 쿠폰으로 ${n(couponPrice(c.price))} BP</small>` : ''}${!has(c.id) && me()?.pid && me().bal < cost(c) ? `<small class="pd-short">${n(cost(c) - me().bal)} BP 더 필요해요</small>` : ''}</a>`;

function list() {
  const cats = [['char', `🎭 챗봇 캐릭터 ${CHARS.length}`], ...(me()?.pid ? [['mine', `내 보관함 ${CHARS.filter((c) => has(c.id)).length}`]] : [])];
  let rows = CHARS.filter((c) => (P.cat === 'mine' && me()?.pid ? has(c.id) : true));
  if (P.sort !== 'best') rows = [...rows].sort((a, b) => (P.sort === 'low' ? a.price - b.price : b.price - a.price));
  return `<section class="card sh-top"><div><h1>🛒 BP 상점</h1><p class="sub">챗봇에서 나와 대화할 <b>움직이는 캐릭터</b>와 <b>옷 · 소품</b>을 팔아요. 내전으로 모은 BP로 살 수 있어요.</p></div>${me()?.pid ? `<div class="sh-bal"><small>내 BP</small><b class="num">${n(me().bal)}</b></div>` : ''}</section>
  ${coupons()}<ol class="sh-how"><li><b>고르기</b><span>움직이는 모습과 표정을 미리 봐요</span></li><li><b>챗봇에 세우기</b><span>산 캐릭터가 챗봇 화면에 서 있어요</span></li><li><b>대화하기</b><span>캐릭터 말투로 내전 기록을 알려줘요</span></li></ol>
  <div class="sh-bar"><div class="chips">${cats.map(([k, label]) => C.chip((me()?.pid ? P.cat : 'char') === k, 'shcat', k, label)).join('')}</div>
    <div class="sh-sort">${[['best', '추천순'], ['low', '낮은 가격순'], ['high', '높은 가격순']].map(([k, label]) => `<button data-act="shsort" data-id="${k}" class="${P.sort === k ? 'on' : ''}">${label}</button>`).join('')}</div></div>
  ${rows.length ? `<div class="pd-grid">${rows.map(card).join('')}</div>` : '<section class="card"><p class="empty">아직 데려온 캐릭터가 없어요</p></section>'}
  ${credit()}`;
}
const coupons = () => { const on = ['char', 'fit'].filter(ticket); return on.length && CHARS.some((c) => !has(c.id) || c.fits?.some((f) => !has(`${c.id}/${f.id}`))) ? `<section class="sh-ticket"><span>🎟️</span><div><b>첫 구매 반값 쿠폰 ${on.length}장이 있어요</b><small>${on.map((k) => KO[k]).join(', ')}${on.at(-1) === 'char' ? '을' : '를'} 절반 값에 살 수 있어요. 살 때 저절로 적용돼요.</small></div></section>` : ''; };
const credit = () => '<p class="sh-credit">루나 · 로제: Live2D Model by うさねこメモリー (Usaneko Memory)<br>니지이로 마오: This content uses sample data owned and copyrighted by Live2D Inc. The sample data are utilized in accordance with terms and conditions set by Live2D Inc. This content itself is created at the author’s sole discretion.</p>';

const fitId = (f) => `${P.char}/${f}`;
// 이번에 살 것: 캐릭터(아직 없으면) + 담은 옷. 마지막에 산 옷을 입으니까 지금 입혀 본 옷을 맨 뒤로 보내요
const lines = () => [...(has(P.char) ? [] : [P.char]), ...[...P.cart].sort((a, b) => (a === P.fit) - (b === P.fit)).map(fitId).filter((id) => !has(id))].map(shopItem);
// 쿠폰을 쓸 상품 번호: 캐릭터 한 명, 옷은 담은 것 중 가장 비싼 하나
const halfIds = (ls) => ['char', 'fit'].map((k) => (ticket(k) && !P.keep[k] ? ls.filter((l) => !!l.fit === (k === 'fit')).sort((a, b) => b.price - a.price)[0]?.id : null)).filter(Boolean);
const price = (ls) => { const half = halfIds(ls); return ls.reduce((a, l) => a + (half.includes(l.id) ? couponPrice(l.price) : l.price), 0); };
function buyBox(c) {
  const st = publicState(), ls = lines(), sum = price(ls), half = halfIds(ls), tks = ['char', 'fit'].filter((k) => ticket(k) && ls.some((l) => !!l.fit === (k === 'fit')));
  const order = ls.length ? `<div class="sh-order">${ls.map((l) => `<p><span>${C.esc(l.name)}<small>${l.fit ? '추가 선택' : '캐릭터'}</small></span><b class="num">${half.includes(l.id) ? `<s>${n(l.price)}</s> ${n(couponPrice(l.price))} BP` : `${n(l.price)} BP`}</b>${l.fit ? `<button data-act="shadd" data-id="${l.fit.id}" aria-label="${C.esc(l.name)} 빼기">✕</button>` : '<i></i>'}</p>`).join('')}${tks.map((k) => `<label class="tk"><input type="checkbox" data-act="shkeep" data-id="${k}" ${P.keep[k] ? '' : 'checked'}><span>🎟️ 첫 구매 쿠폰 (${KO[k]} 반값)</span></label>`).join('')}<p class="sum"><span>합계</span><b class="num">${n(sum)} BP</b></p></div>` : '';
  if (!me()) return !st || token() ? '<p class="sub">불러오는 중이에요…</p>' : `${order}<div class="sh-login">${loginBtn()}</div>`;
  if (!me().pid) return `${order}<p class="sub">디스코드에서 <code>/등록</code> 을 먼저 하면 살 수 있어요.</p>`;
  const off = P.busy ? 'disabled' : '';
  if (ls.length) {
    const left = me().bal - sum;
    if (left < 0) return `${order}<button class="${C.btn('primary')} sh-buy" disabled>${n(-left)} BP 더 필요해요</button><p class="sub">${ls.length > 1 ? '추가 선택을 빼거나, ' : ''}내전을 하고 리플레이를 올리면 BP가 쌓여요.</p>`;
    if (P.ask) return `${order}<div class="sh-ask"><p><b>${n(sum)} BP</b>를 쓸까요? <span>${half.length ? '쓴 쿠폰은 다시 쓸 수 없어요. ' : ''}사고 나면 ${n(left)} BP가 남아요.</span></p><div><button class="${C.btn()}" data-act="shask" data-id="">취소</button><button class="${C.btn('primary')}" data-act="shbuy" ${off}>${P.busy ? '잠깐만요…' : '살게요'}</button></div></div>`;
    return `${order}<button class="${C.btn('primary')} sh-buy" data-act="shask" data-id="1">구매하기</button>`;
  }
  if (P.fit && !has(fitId(P.fit))) return `<button class="${C.btn('primary')} sh-buy" data-act="shadd" data-id="${P.fit}">이것도 담기</button>`;
  const on = mine().on === c.id && (mine().wear?.[c.id] ?? null) === (P.fit ?? null);
  return on ? `<a class="${C.btn('primary')} sh-buy" href="#/chat">💬 대화하러 가기</a><button class="${C.btn()} sh-buy" data-act="shoff" ${off}>챗봇에서 치우기</button>`
    : `<button class="${C.btn('primary')} sh-buy" data-act="shuse" ${off}>${c.fits?.length ? '이 모습으로 챗봇에 세우기' : '챗봇에 세우기'}</button>`;
}
// 옷 한 칸: 그림을 누르면 입혀 보고, 아래 단추로 담아요
function option(c, f) {
  const fid = f?.id ?? null, got = f ? has(fitId(fid)) : true, inCart = P.cart.includes(fid);
  return `<div class="sh-opt ${(P.fit ?? null) === fid ? 'on' : ''}"><button data-act="shfit" data-id="${fid ?? ''}"><img src="${img(f ? shopItem(fitId(fid)) : c)}" alt=""><b>${C.esc(f?.name ?? '기본 모습')}</b><small class="num">${!f ? '캐릭터에 포함' : got ? '보유' : `+${n(f.price)} BP`}</small></button>${got ? '' : `<button class="add ${inCart ? 'in' : ''}" data-act="shadd" data-id="${fid}">${inCart ? '✓ 담음' : '＋ 담기'}</button>`}</div>`;
}
function detail() {
  const c = CHARS.find((x) => x.id === P.char), worn = c.fits?.find((f) => f.id === P.fit);
  return `<a class="sh-back" href="#/shop">‹ 상점</a>
  <section class="card sh-item"><div class="sh-view"><div class="av" id="sh-stage"><img src="${img(c)}" alt=""></div>
      <div class="sh-moods">${Object.entries(MOODS).map(([k, label]) => `<button data-act="shmood" data-id="${k}">${label}</button>`).join('')}</div></div>
    <div class="sh-info"><h1>${C.esc(c.name)}</h1><p class="sub">${C.esc(c.desc)}</p>
      <p class="pd-price big num">${has(c.id) ? '<em>보유 중</em>' : `${n(c.price)}<i>BP</i>`}</p>
      <blockquote>“${C.esc(c.hi)}”</blockquote>
      ${c.fits?.length ? `<h3>옷 · 소품 추가 선택</h3><p class="sub sh-hint">${worn ? `<b>${C.esc(worn.name)}</b> ${C.esc(worn.desc)}` : '그림을 누르면 입혀 볼 수 있어요.'}</p><div class="sh-fits">${[null, ...c.fits].map((f) => option(c, f)).join('')}</div>` : ''}
      <div class="sh-act">${buyBox(c)}</div>
      <ul class="sh-notes"><li>한 번 사면 계속 쓸 수 있어요.</li><li>첫 구매 반값 쿠폰은 한 사람에 두 장이에요: 캐릭터 1명, 옷 · 소품 1개.</li><li>챗봇에 세우면 이 캐릭터의 말투로 답해요. 표정은 챗봇 화면에서 직접 고를 수도 있어요.</li><li>여러 명을 데려오면 챗봇의 🎭 캐릭터 버튼으로 바로 바꿀 수 있어요.</li></ul></div></section>
  ${c.credit ? `<p class="sh-credit">${C.esc(c.credit)}</p>` : credit()}`;
}
export function view(sub = '') {
  const [cid, fid] = sub.split('/').map(decodeURIComponent), c = CHARS.find((x) => x.id === cid);
  const key = c ? sub : null;
  if (key !== P.key) { P.key = key; if (P.char !== (c?.id ?? null)) P.cart = []; P.char = c?.id ?? null; P.ask = false; P.fit = c ? (c.fits?.some((f) => f.id === fid) ? fid : undefined) : undefined; }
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
export const took = (r) => { me().chars = { owned: r.owned, on: r.on, wear: r.wear, free: r.free }; me().bal = r.bal; };
async function act(job, done) {
  if (P.busy) return; P.busy = true; C.render();
  try { await job(); C.toast(done); } catch (e) { C.toast(e.message); }
  P.busy = false; P.ask = false; C.render();
}
// 캐릭터 → 옷 차례로 사요. 중간에 안 되면 거기서 멈추고, 산 것까지만 내 것이 돼요
async function buyAll(cid) {
  const ls = lines(), half = halfIds(ls); // 쿠폰 쓸 것은 처음에 정해 둬요 (사는 동안 바뀌지 않게)
  try { for (const l of ls) took(await api('/gspi/shop', { buy: l.id, ...(half.includes(l.id) ? { coupon: 'half', price: couponPrice(l.price) } : { price: l.price }) })); }
  finally { if (P.char === cid) { P.cart = P.cart.filter((f) => !has(fitId(f))); P.fit = mine().wear?.[cid] ?? null; } load(true); }
  AV.mood('joy', true);
}
export const ACT = {
  shcat: (id) => { P.cat = id; }, shsort: (id) => { P.sort = id; },
  shmood: (id) => { AV.mood(id, true); return false; },
  shfit: (id) => { P.fit = id || null; P.ask = false; },
  shadd: (id) => { const on = !P.cart.includes(id); P.cart = on ? [...P.cart, id] : P.cart.filter((f) => f !== id); if (on) P.fit = id; P.ask = false; },
  shkeep: (id) => { P.keep = { ...P.keep, [id]: !P.keep[id] }; P.ask = false; },
  shask: (id) => { P.ask = !!id; },
  shbuy: () => { const c = P.char; act(() => buyAll(c), `${shopItem(c).name} — 챗봇에서 기다리고 있어요!`); return false; },
  shuse: () => { const set = P.char, wear = P.fit ?? null; act(async () => took(await api('/gspi/shop', { set, wear })), '챗봇에 세웠어요'); return false; },
  shoff: () => { act(async () => took(await api('/gspi/shop', { set: null })), '챗봇에서 치웠어요'); return false; },
};
export function init(ctx) {
  C = ctx;
  document.addEventListener('click', (ev) => { if (ev.target.closest('.sh-login a')) sessionStorage.setItem('naejeon.back', location.hash); }); // 로그인하고 오면 보던 상품으로
}
