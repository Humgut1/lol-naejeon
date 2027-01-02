// 챗봇 탭에 세우는 2D 캐릭터 (Live2D). 산 캐릭터를 세웠을 때만 그리는 프로그램을 내려받아요.
import { CHARS } from './core.js';

const LIB = ['https://cubism.live2d.com/sdk-web/cubismcore/live2dcubismcore.min.js', 'https://cdn.jsdelivr.net/npm/pixi.js@6.5.10/dist/browser/pixi.min.js', 'https://cdn.jsdelivr.net/npm/pixi-live2d-display@0.4.0/dist/cubism4.min.js'];
const A = { app: null, model: null, id: null, want: null, el: null, mouth: 0, talk: false, t: 0 };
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
  /* 좁은 화면은 얼굴이 크게 */ const view = c.view * (innerWidth <= 860 ? 0.68 : 1), k = Math.min(el.clientHeight / (H * view), (el.clientWidth * 1.15) / (W * c.wide));
  model.scale.set(k); model.x = (el.clientWidth - W * k) / 2; model.y = Math.max(0, el.clientHeight - H * view * k) - H * c.top * k;
}
// 말하는 동안 입: 글자가 나오는 빠르기로 열렸다 닫혀요. 말이 끝나면 부드럽게 다물어요.
function onFrame() {
  const im = A.model.internalModel, now = performance.now(), dt = Math.min(50, now - A.t); A.t = now;
  const goal = A.talk ? 0.15 + 0.85 * Math.abs(Math.sin(now / 95) * Math.sin(now / 233 + 1)) : 0;
  A.mouth += (goal - A.mouth) * Math.min(1, dt / 45);
  if (A.mouth > 0.01) im.coreModel.setParameterValueById(charOf(A.id).mouth, A.mouth);
}
// el 안에 캐릭터 id 를 세워요. null 이면 치워요.
export async function stand(el, id) {
  A.el = el; A.want = id;
  if (A.id === id) { fit(); return; }
  if (!id) { A.model?.destroy(); A.model = A.id = null; return; }
  await loadLibs();
  if (A.want !== id) return;
  const P = window.PIXI;
  if (!A.app) {
    A.app = new P.Application({ width: 10, height: 10, backgroundAlpha: 0, antialias: true, autoDensity: true, resolution: Math.min(2, devicePixelRatio) });
    el.append(A.app.view);
    new ResizeObserver(fit).observe(el);
    document.addEventListener('pointermove', (ev) => { if (!A.model || !el.clientHeight) return; const r = el.getBoundingClientRect(); A.model.focus(ev.clientX - r.left, ev.clientY - r.top); }); // 눈이 마우스를 따라와요
    el.addEventListener('click', () => mood(['joy', 'shy', 'wow'][Math.floor(Math.random() * 3)], true));
  }
  const m = await P.live2d.Live2DModel.from(charOf(id).model, { autoInteract: false });
  if (A.want !== id) { m.destroy(); return; }
  A.model?.destroy(); A.model = m; A.id = id; A.app.stage.addChild(m);
  m.internalModel.on('beforeModelUpdate', onFrame);
  fit();
}
export const show = (on) => { if (A.app) on ? A.app.start() : A.app.stop(); }; // 다른 탭에 있을 때는 그리지 않아요
// 표정. act = 몸짓도 같이
export function mood(name, act = false) {
  const c = charOf(A.id); if (!A.model || !c) return;
  const e = c.moods?.[name] ?? c.moods?.calm; if (e) A.model.expression(e);
  const g = act && c.acts?.[name]; if (g != null && g !== false) A.model.motion('TapBody', g, 3);
}
export const talking = (on) => { A.talk = on; };
export const ready = () => !!A.model;
