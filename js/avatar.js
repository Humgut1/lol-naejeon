// 챗봇 탭에 세우는 2D 캐릭터 (Live2D). 산 캐릭터를 세웠을 때만 그리는 프로그램을 내려받아요.
import { CHARS } from './core.js';
import { api, botUrl } from './gspi.js';

const LIB = ['https://cubism.live2d.com/sdk-web/cubismcore/live2dcubismcore.min.js', 'https://cdn.jsdelivr.net/npm/pixi.js@6.5.10/dist/browser/pixi.min.js', 'https://cdn.jsdelivr.net/npm/pixi-live2d-display@0.4.0/dist/cubism4.min.js'];
const A = { app: null, model: null, id: null, want: null, el: null, full: false, mouth: 0, talk: false, t: 0, fit: {}, face: {}, rest: 'calm', back: 0, sets: new Map(), ro: null };
let libs = null;
const script = (src) => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('캐릭터를 불러오지 못했어요')); document.head.append(s); });
const loadLibs = () => (libs ??= LIB.reduce((p, u) => p.then(() => script(u)), Promise.resolve()).catch((e) => { libs = null; throw e; }));
export const charOf = (id) => CHARS.find((c) => c.id === id) ?? null;

// 자리 크기에 맞춰요. view = 모델 키에서 위쪽 얼마까지 보일지 (1 = 전신), top = 머리 위 빈 곳
function fit() {
  const { app, model, el } = A, c = charOf(A.id);
  if (!model || !el.clientHeight) return;
  app.renderer.resize(el.clientWidth, el.clientHeight);
  const H = model.internalModel.originalHeight, W = model.internalModel.originalWidth;
  /* 상점은 전신, 좁은 화면의 챗봇은 얼굴이 크게 */ const view = A.full ? 1 : c.view * (innerWidth <= 860 ? 0.68 : 1), k = Math.min(el.clientHeight / (H * view), (el.clientWidth * 1.15) / (W * c.wide));
  model.scale.set(k); model.x = (el.clientWidth - W * k) / 2; model.y = Math.max(0, el.clientHeight - H * view * k) - H * c.top * k;
}
// 말하는 동안 입: 글자가 나오는 빠르기로 열렸다 닫혀요. 말이 끝나면 부드럽게 다물어요.
function onFrame() {
  const im = A.model.internalModel, now = performance.now(), dt = Math.min(50, now - A.t); A.t = now;
  const goal = A.talk ? 0.15 + 0.85 * Math.abs(Math.sin(now / 95) * Math.sin(now / 233 + 1)) : 0;
  A.mouth += (goal - A.mouth) * Math.min(1, dt / 45);
  // 옷 · 표정 값: 천천히 바뀌었다가, 빠지면 원래 움직임으로 돌아가요
  const want = { ...A.face, ...A.fit };
  if (A.talk) for (const k of charOf(A.id).hush ?? []) delete want[k];
  for (const [id, v] of Object.entries(want)) { const x = A.sets.get(id); if (id in A.fit) A.sets.set(id, { v, w: 1, fit: 1 }); else if (x) x.v += (v - x.v) * Math.min(1, dt / 90); else A.sets.set(id, { v, w: 0 }); }
  for (const [id, x] of A.sets) {
    if (x.fit && !(id in want)) { A.sets.delete(id); continue; } // 옷은 한 번에 갈아입어요
    x.w += ((id in want ? 1 : 0) - x.w) * Math.min(1, dt / 90);
    if (!(id in want) && x.w < 0.01) A.sets.delete(id); else im.coreModel.setParameterValueById(id, x.v, x.w);
  }
  if (A.mouth > 0.01) im.coreModel.setParameterValueById(charOf(A.id).mouth, A.mouth);
}
// el 안에 캐릭터 id 를 세워요. null 이면 치워요. fit = 입을 옷, full = 전신으로 (상점). 그림판은 하나라서 챗봇과 상점이 돌려 써요
export async function stand(el, id, { fit: wear = null, full = false } = {}) {
  A.want = id; A.fit = { ...charOf(id)?.base, ...charOf(id)?.fits?.find((f) => f.id === wear)?.set }; // base = 늘 켜 두는 값
  const moved = A.el !== el || A.full !== full || A.app?.view.parentNode !== el;
  A.el = el; A.full = full;
  const place = () => { if (!A.app || A.app.view.parentNode === A.el) return; A.el.append(A.app.view); A.ro.disconnect(); A.ro.observe(A.el); };
  if (A.id === id) { place(); if (moved) fit(); return; }
  A.face = {}; A.sets.clear();
  A.model?.destroy(); A.model = A.id = null;
  if (!id) return;
  await loadLibs();
  if (A.want !== id) return;
  const P = window.PIXI;
  if (!A.app) {
    A.app = new P.Application({ width: 10, height: 10, backgroundAlpha: 0, antialias: true, autoDensity: true, resolution: Math.min(2, devicePixelRatio) });
    A.ro = new ResizeObserver(fit);
    document.addEventListener('pointermove', (ev) => { if (!A.model || !A.el.clientHeight) return; const r = A.el.getBoundingClientRect(); A.model.focus(ev.clientX - r.left, ev.clientY - r.top); }); // 눈이 마우스를 따라와요
    A.app.view.addEventListener('click', () => { mood(['joy', 'shy', 'wow'][Math.floor(Math.random() * 3)], true); A.back = setTimeout(() => mood(A.rest), 3000); }); // 누르면 잠깐 반응하고 돌아와요
  }
  const c = charOf(id), src = c.priv ? botUrl((await api('/gspi/model', {})).base) + c.model : c.model; // priv = 로그인한 선수만 받는 모델
  const m = await P.live2d.Live2DModel.from(src, { autoInteract: false });
  if (A.want !== id || A.id === id) { m.destroy(); return; }
  A.model = m; A.id = id; A.app.stage.addChild(m);
  m.internalModel.on('beforeModelUpdate', onFrame);
  place(); fit();
}
export const now = () => A.id; // 지금 그려져 있는 캐릭터
export const show = (on) => { if (A.app) on ? A.app.start() : A.app.stop(); }; // 다른 탭에 있을 때는 그리지 않아요
// 표정. act = 몸짓도 같이
export function mood(name, act = false) {
  clearTimeout(A.back);
  const c = charOf(A.id); if (!A.model || !c) return;
  const e = c.moods?.[name] ?? c.moods?.calm; if (e) A.model.expression(e);
  A.face = c.faces?.[name] ?? {};
  const g = act ? c.acts?.[name] : null; if (g != null) A.model.motion(...(Array.isArray(g) ? g : ['TapBody', g]), 3);
}
export const rest = (name) => { A.rest = name; }; // 가만히 있을 때의 표정
export const talking = (on) => { A.talk = on; };
export const ready = () => !!A.model;
