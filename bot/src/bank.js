// 포인트(BP)와 건스피 거래 기록을 맡는 저장소 — Cloudflare Durable Object (SQLite).
// 요청을 한 번에 하나씩만 처리해서, 여러 사람이 동시에 눌러도 잔액이 꼬이지 않아요.
// 모든 변화는 ledger 한 표에 한 줄씩 쌓여요. 잔액 = amount 합계, 보유 주식 = shares 합계.
import { lateFee } from '../../js/core.js';
export const SHARE = 1e6; // 주식 수는 100만분의 1 단위 정수로 저장해요 (소수점 거래)

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS ledger (id INTEGER PRIMARY KEY AUTOINCREMENT, pid TEXT NOT NULL, ts INTEGER NOT NULL, kind TEXT NOT NULL,
     amount INTEGER NOT NULL, ticker TEXT, shares INTEGER NOT NULL DEFAULT 0, price INTEGER, ref TEXT, memo TEXT, by TEXT)`,
  'CREATE INDEX IF NOT EXISTS ledger_pid ON ledger (pid)',
  'CREATE INDEX IF NOT EXISTS ledger_ref ON ledger (ref)',
  'CREATE TABLE IF NOT EXISTS ticks (id INTEGER PRIMARY KEY AUTOINCREMENT, ticker TEXT NOT NULL, ts INTEGER NOT NULL, price INTEGER NOT NULL, info TEXT)',
  'CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)',
  // 예약 주문: 게임 중(거래 정지)에 넣어 두면 게임이 끝나 가격이 바뀐 뒤 그 새 가격으로 체결돼요. st: wait(대기) · done(체결) · fail(실패) · miss(조건이 안 맞은 채 밤 12시 마감) · cancel(취소). cmp · lim = 조건(ge: 새 가격이 lim 이상일 때만, le: 이하일 때만, 없으면 무조건)
  'CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY AUTOINCREMENT, pid TEXT NOT NULL, ticker TEXT NOT NULL, side TEXT NOT NULL, shares INTEGER, al INTEGER NOT NULL DEFAULT 0, ts INTEGER NOT NULL, st TEXT NOT NULL, dts INTEGER, price INTEGER, msg TEXT, cmp TEXT, lim INTEGER)',
  'CREATE TABLE IF NOT EXISTS raws (gid TEXT PRIMARY KEY, ts INTEGER NOT NULL, json TEXT NOT NULL)',
  // 지각비: 제보 한 건 = 한 줄. status: pending(확인 중) · ok(확정) · waived(봐줌, 0원) · rejected(거절). paid: 냈으면 낸 시각
  `CREATE TABLE IF NOT EXISTS late (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, by TEXT NOT NULL, pid TEXT NOT NULL, kind TEXT NOT NULL, ref TEXT, title TEXT, day TEXT NOT NULL,
     mode TEXT NOT NULL, min INTEGER NOT NULL, fee INTEGER NOT NULL, memo TEXT, status TEXT NOT NULL DEFAULT 'pending', paid INTEGER, judge TEXT, img INTEGER NOT NULL DEFAULT 0)`,
  'CREATE TABLE IF NOT EXISTS late_img (id INTEGER PRIMARY KEY, mime TEXT NOT NULL, data TEXT NOT NULL)',
  // 디스코드 /질문: 한 줄 = 질문 하나. 쓴 토큰(tin · cr 캐시 읽기 · cw 캐시 쓰기 · tout)과 비용(usd). q · a 는 이어서 물을 때만 쓰고 하루 뒤 지워요.
  `CREATE TABLE IF NOT EXISTS asks (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, uid TEXT NOT NULL, q TEXT, a TEXT, calls INTEGER NOT NULL DEFAULT 0,
     tin INTEGER NOT NULL DEFAULT 0, cr INTEGER NOT NULL DEFAULT 0, cw INTEGER NOT NULL DEFAULT 0, tout INTEGER NOT NULL DEFAULT 0, usd REAL NOT NULL DEFAULT 0)`,
  // 챗봇의 "기억하기": 사람마다 짧은 메모 (ask = 그 메모가 나온 질문). ask_mem = 기억하기를 켜고 물은 질문 번호 (디스코드 답에 섞이지 않게)
  'CREATE TABLE IF NOT EXISTS mem (id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL, ts INTEGER NOT NULL, text TEXT NOT NULL, ask INTEGER)',
  'CREATE INDEX IF NOT EXISTS mem_uid ON mem (uid)',
  'CREATE TABLE IF NOT EXISTS ask_mem (id INTEGER PRIMARY KEY)',
  'CREATE TABLE IF NOT EXISTS posts (id INTEGER PRIMARY KEY AUTOINCREMENT, ticker TEXT NOT NULL, pid TEXT NOT NULL, ts INTEGER NOT NULL, text TEXT NOT NULL, del INTEGER NOT NULL DEFAULT 0)',
];
const bad = (msg) => { throw new Error(msg); };
const int = (v) => (Number.isSafeInteger(Math.round(+v)) ? Math.round(+v) : bad('숫자가 이상해요'));

export class Bank {
  constructor(ctx) { this.sql = ctx.storage.sql; this.ready = false; }
  all(q, ...b) { return this.sql.exec(q, ...b).toArray(); }
  run(q, ...b) { this.sql.exec(q, ...b); }

  async fetch(request) {
    if (!this.ready) { for (const q of SCHEMA) this.run(q); this.ready = true; }
    try {
      const a = await request.json();
      const fn = this['op_' + a.op];
      if (!fn) bad('모르는 요청이에요');
      return Response.json(fn.call(this, a) ?? { ok: true });
    } catch (e) { return Response.json({ error: e.message }, { status: 400 }); }
  }

  /* ---------- 설정 등 작은 값 ---------- */
  kv(k) { const r = this.all('SELECT v FROM kv WHERE k = ?', k)[0]; return r ? JSON.parse(r.v) : null; }
  op_kvGet({ k }) { return { v: this.kv(k) }; }
  op_kvSet({ k, v }) { this.run('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v', k, JSON.stringify(v)); }

  /* ---------- 가격 ---------- */
  last(ticker) { return this.all('SELECT ts, price, info FROM ticks WHERE ticker = ? ORDER BY id DESC LIMIT 1', ticker)[0] ?? null; }
  // 가격이 바뀌었을 때만 한 줄 추가해요 (차트가 계단 모양이 돼요).
  op_tick({ ticker, price, info = '', ts = Date.now() }) {
    price = int(price);
    const l = this.last(ticker), changed = !l || l.price !== price || l.info !== info;
    if (changed) this.run('INSERT INTO ticks (ticker, ts, price, info) VALUES (?, ?, ?, ?)', ticker, ts, price, info);
    return { changed };
  }

  // 레버리지 가격: 기준점(base)에서 솔랭 점수가 움직인 만큼을 lev 배로 키워요. 가격 = base.price + lev × (점수 − base.score)
  // 가격이 0 이하가 되면 청산: 모두의 주식이 사라지고, 그 점수를 새 기준점(가격 = 점수)으로 다시 상장해요.
  op_quote({ ticker, score, lev = 1, dir = 1, info = '', ts = Date.now() }) { // dir −1 = 인버스 (점수가 오르면 가격이 내려가요)
    score = int(score);
    let base = this.kv('base:' + ticker);
    if (!base) { base = { score, price: this.last(ticker)?.price || score }; this.op_kvSet({ k: 'base:' + ticker, v: base }); }
    this.op_kvSet({ k: 'score:' + ticker, v: score });
    const price = Math.round(base.price + (dir < 0 ? -1 : 1) * lev * (score - base.score));
    if (price > 0) return { price, ...this.op_tick({ ticker, price, info, ts }) };
    const holders = this.all('SELECT pid, SUM(shares) AS s FROM ledger WHERE ticker = ? GROUP BY pid HAVING s > 0', ticker);
    for (const h of holders) this.run('INSERT INTO ledger (pid, ts, kind, amount, ticker, shares, price, memo) VALUES (?, ?, ?, 0, ?, ?, 0, ?)', h.pid, ts, 'liq', ticker, -h.s, '청산');
    this.op_tick({ ticker, price: 0, info: '청산', ts });
    this.op_kvSet({ k: 'base:' + ticker, v: { score, price: score } });
    this.op_tick({ ticker, price: score, info: `${info} · 청산 후 다시 상장`, ts: ts + 1 });
    return { price: score, liquidated: holders.length, changed: true };
  }
  // 기준점을 지금 자리로 옮겨요 (레버리지를 바꾸거나 관리자가 가격을 직접 정할 때). price 를 주면 그 가격으로.
  op_rebase({ ticker, price, info }) {
    const base = this.kv('base:' + ticker), l = this.last(ticker);
    const score = this.kv('score:' + ticker) ?? base?.score;
    if (score == null) bad('아직 솔랭 점수를 받아온 적이 없어요');
    const p = price != null ? int(price) : l?.price ?? score;
    this.op_kvSet({ k: 'base:' + ticker, v: { score, price: p } });
    return price != null ? this.op_tick({ ticker, price: p, info: info ?? l?.info ?? '' }) : { changed: false };
  }

  /* ---------- 잔액 · 보유 ---------- */
  bal(pid) { return this.all('SELECT COALESCE(SUM(amount), 0) AS b FROM ledger WHERE pid = ?', pid)[0].b; }
  held(pid, ticker) { return this.all('SELECT COALESCE(SUM(shares), 0) AS s FROM ledger WHERE pid = ? AND ticker = ?', pid, ticker)[0].s; }
  // 보유 수량과 평균 매수 금액: 그 사람의 거래를 처음부터 다시 따라가며 계산해요.
  holdings(pid) {
    const out = {};
    for (const r of this.all('SELECT ticker, amount, shares FROM ledger WHERE pid = ? AND ticker IS NOT NULL ORDER BY id', pid)) {
      const h = (out[r.ticker] ??= { sh: 0, cost: 0 });
      if (r.shares > 0) { h.sh += r.shares; h.cost += -r.amount; }
      else if (h.sh > 0) { h.cost -= Math.round(h.cost * (-r.shares / h.sh)); h.sh += r.shares; }
    }
    for (const k of Object.keys(out)) if (out[k].sh <= 0) delete out[k];
    return out;
  }
  myOrders(pid) { // 기다리는 예약 전부 + 사흘 안에 끝난 것 10개
    return [...this.all("SELECT id, ticker, side, shares, al, ts, st, dts, price, msg, cmp, lim FROM orders WHERE pid = ? AND st = 'wait' ORDER BY id DESC", pid),
      ...this.all("SELECT id, ticker, side, shares, al, ts, st, dts, price, msg, cmp, lim FROM orders WHERE pid = ? AND st IN ('done', 'fail', 'miss') AND dts > ? ORDER BY dts DESC, id DESC LIMIT 10", pid, Date.now() - 3 * 86400e3)];
  }
  op_me({ pid }) {
    return { bal: this.bal(pid), chars: this.chars(pid), holdings: this.holdings(pid), orders: this.myOrders(pid),
      ledger: this.all('SELECT id, ts, kind, amount, ticker, shares, price, ref, memo FROM ledger WHERE pid = ? ORDER BY ts DESC, id DESC LIMIT 100', pid) };
  }

  // 누구나 볼 수 있는 현황: 가격 기록, 사람별 잔액 · 보유, 최근 거래, 경기별로 받은 포인트
  op_state() {
    const prices = {};
    for (const r of this.all('SELECT ticker, ts, price, info FROM ticks WHERE id IN (SELECT MAX(id) FROM ticks GROUP BY ticker)')) prices[r.ticker] = { ts: r.ts, price: r.price, info: r.info };
    return {
      prices,
      ticks: this.all('SELECT ticker, ts, price FROM ticks ORDER BY id').map((r) => [r.ticker, r.ts, r.price]),
      balances: Object.fromEntries(this.all('SELECT pid, SUM(amount) AS b FROM ledger GROUP BY pid').map((r) => [r.pid, r.b])),
      holdings: this.all('SELECT pid, ticker, SUM(shares) AS s FROM ledger WHERE ticker IS NOT NULL GROUP BY pid, ticker HAVING s > 0').map((r) => [r.pid, r.ticker, r.s]),
      trades: this.all("SELECT ts, pid, kind, amount, ticker, shares, price FROM ledger WHERE kind IN ('buy', 'sell', 'liq') ORDER BY id DESC LIMIT 30"),
      earn: this.all("SELECT ref, pid, amount, memo FROM ledger WHERE kind = 'earn'").map((r) => [r.ref, r.pid, r.amount, r.memo]),
      // 사람별로 어디서 얼마가 생겼는지: 내전(earn) · 거래(trade = 판 돈 − 산 돈) · 관리자(admin) · 거래 횟수(n)
      sums: Object.fromEntries(this.all("SELECT pid, SUM(CASE WHEN kind = 'earn' AND ref != 'start' THEN amount ELSE 0 END) AS earn, SUM(CASE WHEN kind = 'earn' AND ref = 'start' THEN amount ELSE 0 END) AS start, SUM(CASE WHEN kind IN ('buy', 'sell', 'liq') THEN amount ELSE 0 END) AS trade, SUM(CASE WHEN kind = 'admin' THEN amount ELSE 0 END) AS admin, SUM(CASE WHEN kind IN ('buy', 'sell') THEN 1 ELSE 0 END) AS n FROM ledger GROUP BY pid").map((r) => [r.pid, { earn: r.earn, start: r.start, trade: r.trade, admin: r.admin, n: r.n }])),
      status: this.kv('status'),
      bases: Object.fromEntries(Object.keys(prices).map((t) => [t, { ...(this.kv('base:' + t) ?? {}), now: this.kv('score:' + t) }])),
    };
  }

  /* ---------- 리플레이 결과표 원본 (모든 항목. 나중에 새 통계를 뽑을 때 써요) ---------- */
  op_rawPut({ gid, json }) { this.run('INSERT INTO raws (gid, ts, json) VALUES (?, ?, ?) ON CONFLICT(gid) DO UPDATE SET ts = excluded.ts, json = excluded.json', gid, Date.now(), json); }
  op_rawGet({ gid }) { const r = gid ? this.all('SELECT gid, ts, json FROM raws WHERE gid = ?', gid)[0] : this.all('SELECT gid, ts, json FROM raws ORDER BY ts DESC LIMIT 1')[0]; return { raw: r ?? null }; }
  op_rawAll() { return { raws: this.all('SELECT gid, json FROM raws ORDER BY gid') }; }
  op_rawList() { return { gids: this.all('SELECT gid FROM raws ORDER BY gid').map((r) => r.gid) }; }

  /* ---------- 종목토론방 ---------- */
  op_posts({ ticker }) { return { posts: this.all('SELECT id, pid, ts, text FROM posts WHERE ticker = ? AND del = 0 ORDER BY id DESC LIMIT 100', ticker) }; }
  op_post({ ticker, pid, text }) {
    const now = Date.now(), lastTs = this.all('SELECT MAX(ts) AS t FROM posts WHERE pid = ?', pid)[0].t ?? 0;
    if (now - lastTs < 3000) bad('너무 빨라요. 잠깐 뒤에 다시 올려주세요');
    this.run('INSERT INTO posts (ticker, pid, ts, text) VALUES (?, ?, ?, ?)', ticker, pid, now, text);
    return this.op_posts({ ticker });
  }
  // 글 지우기: 쓴 사람이나 관리자만
  op_postDel({ id, pid, admin }) {
    const r = this.all('SELECT ticker, pid FROM posts WHERE id = ? AND del = 0', int(id))[0];
    if (!r) bad('없는 글이에요');
    if (!admin && r.pid !== pid) bad('내가 쓴 글만 지울 수 있어요');
    this.run('UPDATE posts SET del = 1 WHERE id = ?', int(id));
    return this.op_posts({ ticker: r.ticker });
  }

  /* ---------- 지각비 ---------- */
  op_lateList() { return { rows: this.all('SELECT id, ts, by, pid, kind, ref, title, day, mode, min, fee, memo, status, paid, img FROM late ORDER BY day DESC, id DESC') }; }
  op_lateAdd({ by, pid, kind, ref, title, day, mode, min, fee, memo, img }) {
    // 같은 사람 · 같은 경기(또는 같은 날 같은 모임)는 한 번만
    const dup = ref
      ? this.all("SELECT id FROM late WHERE pid = ? AND status != 'rejected' AND ref = ?", pid, ref)[0]
      : this.all("SELECT id FROM late WHERE pid = ? AND status != 'rejected' AND ref IS NULL AND kind = ? AND day = ? AND COALESCE(title, '') = ?", pid, kind, day, title ?? '')[0];
    if (dup) bad('이미 제보된 지각이에요');
    this.run('INSERT INTO late (ts, by, pid, kind, ref, title, day, mode, min, fee, memo, img) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', Date.now(), by, pid, kind, ref, title || null, day, mode, int(min), int(fee), memo || null, img ? 1 : 0);
    const id = this.all('SELECT MAX(id) AS id FROM late')[0].id;
    if (img) this.run('INSERT INTO late_img (id, mime, data) VALUES (?, ?, ?)', id, img.mime, img.data);
    return { id, ...this.op_lateList() };
  }
  op_lateImg({ id }) { return this.all('SELECT mime, data FROM late_img WHERE id = ?', int(id))[0] ?? bad('사진이 없어요'); }
  lateRow(id) { return this.all('SELECT * FROM late WHERE id = ?', int(id))[0] ?? bad('없는 제보예요'); }
  // 확정 · 봐주기 · 거절 (관리자). fee 를 주면 그 금액으로, 봐주면 0원.
  op_lateJudge({ id, status, fee = null, judge }) {
    const r = this.lateRow(id);
    if (r.paid && status !== 'ok') bad('이미 낸 지각비예요. 납부 표시를 먼저 풀어주세요');
    this.run('UPDATE late SET status = ?, fee = ?, judge = ? WHERE id = ?', status, status === 'waived' ? 0 : fee ?? (r.status === 'waived' ? lateFee(r.mode, r.min) : r.fee), judge, r.id);
    return this.op_lateList();
  }
  op_latePaid({ id, paid }) {
    const r = this.lateRow(id);
    if (paid && r.status !== 'ok') bad('확정된 지각비만 냈다고 표시할 수 있어요');
    this.run('UPDATE late SET paid = ? WHERE id = ?', paid ? Date.now() : null, r.id);
    return this.op_lateList();
  }
  // 지우기: 제보한 사람은 확인 중일 때만, 관리자는 언제든
  op_lateDel({ id, pid, admin }) {
    const r = this.lateRow(id);
    if (!admin && (r.by !== pid || r.status !== 'pending')) bad('확인 중인 내 제보만 지울 수 있어요');
    this.run('DELETE FROM late WHERE id = ?', r.id); this.run('DELETE FROM late_img WHERE id = ?', r.id);
    return this.op_lateList();
  }

  /* ---------- 디스코드 /질문 ---------- */
  // 오늘 쓴 만큼을 보고 받을지 정해요. perDay = 한 사람 하루 횟수, usdDay = 모두 합쳐 하루 비용 한도, day = 오늘 0시, keep = 이어 묻기로 치는 시간, turns = 같이 보낼 앞 질문 수
  // mem = 기억하기를 켜고 물음, pub = 여럿이 보는 디스코드 답 (기억하기를 켜고 나눈 대화는 빼요)
  op_askStart({ uid, q, perDay, usdDay, day, keep, turns = 3, fresh = false, mem = false, pub = false, now = Date.now() }) {
    if (fresh) this.run('UPDATE asks SET q = NULL, a = NULL WHERE uid = ?', uid); // 새 대화: 앞 이야기를 잊어요
    this.run('UPDATE asks SET q = NULL, a = NULL WHERE q IS NOT NULL AND ts < ?', now - 86400e3);
    const used = this.all('SELECT COUNT(*) AS n FROM asks WHERE uid = ? AND ts >= ?', uid, day)[0].n;
    if (used >= perDay) return { stop: 'person' };
    if (this.all('SELECT COALESCE(SUM(usd), 0) AS s FROM asks WHERE ts >= ?', day)[0].s >= usdDay) return { stop: 'all' };
    const prev = this.all('SELECT q, a FROM asks WHERE uid = ? AND ts >= ? AND a IS NOT NULL' + (pub ? ' AND id NOT IN (SELECT id FROM ask_mem)' : '') + ' ORDER BY id DESC LIMIT ?', uid, now - keep, turns).reverse(); // 이어 묻기
    this.run('INSERT INTO asks (ts, uid, q) VALUES (?, ?, ?)', now, uid, q);
    const id = this.all('SELECT MAX(id) AS id FROM asks')[0].id;
    if (mem) this.run('INSERT OR IGNORE INTO ask_mem (id) VALUES (?)', id);
    return { id, used: used + 1, prev, mems: mem ? this.op_memList({ uid }).mem : [] };
  }
  // 비용은 실패한 질문도 적어요. 답을 못 한 질문(a 없음, 비용 0)은 횟수에서 빼요.
  op_askDone({ id, a = null, calls, tin, cr, cw, tout, usd }) {
    if (!a && !(usd > 0)) this.run('DELETE FROM asks WHERE id = ?', id);
    else this.run('UPDATE asks SET a = ?, calls = ?, tin = ?, cr = ?, cw = ?, tout = ?, usd = ? WHERE id = ?', a, calls, tin, cr, cw, tout, usd, id);
  }
  op_memList({ uid }) { return { mem: this.all('SELECT id, text FROM mem WHERE uid = ? ORDER BY id', uid) }; }
  // 답에서 나온 메모 적기 · 잊기. 같은 글은 한 번만, max 줄이 넘으면 오래된 것부터 빠져요
  op_memSave({ uid, ask, add = [], del = [], max, now = Date.now() }) {
    const gone = this.op_memList({ uid }).mem.filter((m) => del.includes(m.id)), saved = [];
    for (const m of gone) this.run('DELETE FROM mem WHERE uid = ? AND id = ?', uid, m.id);
    for (const text of add) {
      if (this.all('SELECT 1 AS x FROM mem WHERE uid = ? AND text = ?', uid, text).length) continue;
      this.run('INSERT INTO mem (uid, ts, text, ask) VALUES (?, ?, ?, ?)', uid, now, text, ask);
      saved.push(this.all('SELECT id, text FROM mem WHERE uid = ? ORDER BY id DESC LIMIT 1', uid)[0]);
    }
    this.run('DELETE FROM mem WHERE uid = ? AND id NOT IN (SELECT id FROM mem WHERE uid = ? ORDER BY id DESC LIMIT ?)', uid, uid, max);
    return { saved, gone };
  }
  // 사람이 직접 지우기: 메모가 나온 대화도 같이 잊어요. id 가 없으면 메모와 나눈 대화를 모두 지워요
  op_memDel({ uid, id = null }) {
    if (id == null) { this.run('DELETE FROM mem WHERE uid = ?', uid); this.run('UPDATE asks SET q = NULL, a = NULL WHERE uid = ?', uid); } else {
      this.run('UPDATE asks SET q = NULL, a = NULL WHERE uid = ? AND id IN (SELECT ask FROM mem WHERE uid = ? AND id = ?)', uid, uid, int(id));
      this.run('DELETE FROM mem WHERE uid = ? AND id = ?', uid, int(id));
    }
    return this.op_memList({ uid });
  }
  op_askUsed({ uid, day }) { return { used: this.all('SELECT COUNT(*) AS n FROM asks WHERE uid = ? AND ts >= ?', uid, day)[0].n }; }
  op_askStats({ since }) { return this.all('SELECT COUNT(*) AS n, COUNT(DISTINCT uid) AS people, COALESCE(SUM(usd), 0) AS usd, COALESCE(SUM(calls), 0) AS calls, COALESCE(SUM(tin + cr + cw), 0) AS tin, COALESCE(SUM(tout), 0) AS tout FROM asks WHERE ts >= ? AND usd > 0', since)[0]; }

  /* ---------- 거래 ---------- */
  // 사기: amount(BP)만큼. 팔기: shares(100만분의 1주 단위) 또는 amount(BP어치) 또는 all(전부).
  op_trade({ pid, ticker, side, amount, shares, all, fee = 0 }) {
    const l = this.last(ticker);
    if (!l || l.price <= 0) bad('지금은 이 종목을 거래할 수 없어요 (가격 정보가 없어요)');
    const price = l.price, now = Date.now();
    if (side === 'buy' && shares != null) { // 몇 주 살지 정해서 사기: 값 = 주식 수 × 가격 (+ 수수료)
      const sh = int(shares);
      if (sh < 1) bad('1주 이상부터 살 수 있어요');
      const cost = Math.ceil((sh * price) / SHARE), cut = Math.round(cost * fee);
      if (this.bal(pid) < cost + cut) bad(`BP가 모자라요 (${(cost + cut).toLocaleString()} BP 필요)`);
      this.run('INSERT INTO ledger (pid, ts, kind, amount, ticker, shares, price, memo) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', pid, now, 'buy', -(cost + cut), ticker, sh, price, cut ? `수수료 ${cut}` : null);
    } else if (side === 'buy') {
      const a = int(amount);
      if (a < 1) bad('1 BP 이상부터 살 수 있어요');
      if (this.bal(pid) < a) bad('BP가 모자라요');
      const cut = Math.round(a * fee), sh = Math.floor(((a - cut) * SHARE) / price);
      if (sh < 1) bad('금액이 너무 작아요');
      this.run('INSERT INTO ledger (pid, ts, kind, amount, ticker, shares, price, memo) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', pid, now, 'buy', -a, ticker, sh, price, cut ? `수수료 ${cut}` : null);
    } else if (side === 'sell') {
      const have = this.held(pid, ticker);
      const s = all ? have : shares != null ? int(shares) : Math.min(have, Math.ceil((int(amount) * SHARE) / price));
      if (s < 1) bad('팔 주식이 없어요');
      if (s > have) bad('가진 것보다 많이 팔 수 없어요');
      const gross = Math.floor((s * price) / SHARE), cut = Math.round(gross * fee);
      this.run('INSERT INTO ledger (pid, ts, kind, amount, ticker, shares, price, memo) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', pid, now, 'sell', gross - cut, ticker, -s, price, cut ? `수수료 ${cut}` : null);
    } else bad('사기 또는 팔기만 돼요');
    return { price, ...this.op_me({ pid }) };
  }

  /* ---------- 예약 주문 ---------- */
  // 한 사람이 한 종목에 예약은 하나만: 새로 넣으면 앞의 것을 바꿔요.
  op_orderPut({ pid, ticker, side, shares, all, cmp = null, lim = null }) {
    if (cmp != null && cmp !== 'ge' && cmp !== 'le') bad('조건은 이상 또는 이하만 돼요');
    if (cmp && int(lim) < 1) bad('가격을 1 BP 이상으로 적어주세요');
    if (side !== 'buy' && side !== 'sell') bad('사기 또는 팔기만 돼요');
    const sh = all ? null : int(shares);
    if (!all && sh < 1) bad('1주 이상부터 예약할 수 있어요');
    if (side === 'sell') { const have = this.held(pid, ticker); if (have < 1) bad('팔 주식이 없어요'); if (!all && sh > have) bad('가진 것보다 많이 팔 수 없어요'); }
    const now = Date.now();
    this.run("UPDATE orders SET st = 'cancel', dts = ? WHERE pid = ? AND ticker = ? AND st = 'wait'", now, pid, ticker);
    this.run("INSERT INTO orders (pid, ticker, side, shares, al, ts, st, cmp, lim) VALUES (?, ?, ?, ?, ?, ?, 'wait', ?, ?)", pid, ticker, side, sh, all ? 1 : 0, now, cmp, cmp ? int(lim) : null);
    return this.op_me({ pid });
  }
  op_orderDel({ pid, id }) {
    const r = this.all("SELECT id FROM orders WHERE id = ? AND pid = ? AND st = 'wait'", int(id), pid)[0];
    if (!r) bad('취소할 예약이 없어요 (이미 체결됐을 수 있어요)');
    this.run("UPDATE orders SET st = 'cancel', dts = ? WHERE id = ?", Date.now(), r.id);
    return this.op_me({ pid });
  }
  // 거래가 다시 열릴 때: 그 종목들의 예약을 넣은 순서대로 지금 가격에 체결해요. 안 되는 건(BP 부족 등) 이유를 적어 둬요.
  op_orderRun({ tickers = [], fee = 0 }) {
    let done = 0, fail = 0;
    for (const ticker of tickers) for (const o of this.all("SELECT * FROM orders WHERE ticker = ? AND st = 'wait' ORDER BY id", ticker)) {
      const now = this.last(ticker)?.price ?? 0;
      // 가격 조건이 안 맞으면 그대로 두고 다음 게임이 끝날 때 다시 봐요. 예약한 날 밤 12시(KST)에 마감 (op_orderExpire)
      if (o.cmp && !(o.cmp === 'ge' ? now >= o.lim : now <= o.lim)) continue;
      try {
        const r = this.op_trade({ pid: o.pid, ticker, side: o.side, ...(o.al ? { all: true } : { shares: o.shares }), fee });
        this.run("UPDATE ledger SET memo = COALESCE('예약 · ' || memo, '예약') WHERE id = (SELECT MAX(id) FROM ledger WHERE pid = ?)", o.pid);
        this.run("UPDATE orders SET st = 'done', dts = ?, price = ? WHERE id = ?", Date.now(), r.price, o.id); done++;
      } catch (e) { this.run("UPDATE orders SET st = 'fail', dts = ?, msg = ? WHERE id = ?", Date.now(), e.message, o.id); fail++; }
    }
    return { done, fail, ...this.op_orderExpire({ tickers }) };
  }
  // 예약은 넣은 날 밤 12시(KST)에 끝나요. 거래가 열려 있는 종목만 불러요 (게임 중에 자정을 넘긴 예약은 그 게임이 끝날 때 한 번 본 뒤에 마감).
  op_orderExpire({ tickers = [], now = Date.now() }) {
    const dayEnd = (ts) => (Math.floor((ts + 9 * 3600e3) / 86400e3) + 1) * 86400e3 - 9 * 3600e3;
    let expired = 0;
    for (const ticker of tickers) for (const o of this.all("SELECT id, ts FROM orders WHERE ticker = ? AND st = 'wait'", ticker)) if (dayEnd(o.ts) <= now) {
      this.run("UPDATE orders SET st = 'miss', dts = ?, price = ? WHERE id = ?", now, this.last(ticker)?.price ?? null, o.id); expired++;
    }
    return { expired };
  }

  /* ---------- 포인트 지급 ---------- */
  // 경기에서 받은 포인트를 다시 맞춰요: 그 경기(mids)의 예전 줄을 지우고 새로 넣어요. all 이면 전체를 다시.
  // start = { amount, pids, ts }: 등록한 사람마다 시작 포인트 한 줄(ref 'start'). 아직 없는 사람에게만 넣어요 (all 이면 전부 지우고 다시).
  op_syncEarn({ mids = [], rows = [], all = false, start = null }) {
    if (all) this.run("DELETE FROM ledger WHERE kind = 'earn'");
    else for (const id of mids) this.run("DELETE FROM ledger WHERE kind = 'earn' AND ref = ?", id);
    for (const r of rows) this.run('INSERT INTO ledger (pid, ts, kind, amount, ref, memo) VALUES (?, ?, ?, ?, ?, ?)', r.pid, int(r.ts), 'earn', int(r.amount), r.ref, r.memo ?? null);
    if (start && int(start.amount) > 0) {
      const has = new Set(this.all("SELECT pid FROM ledger WHERE kind = 'earn' AND ref = 'start'").map((r) => r.pid));
      for (const pid of start.pids ?? []) if (!has.has(pid)) this.run('INSERT INTO ledger (pid, ts, kind, amount, ref, memo) VALUES (?, ?, ?, ?, ?, ?)', pid, int(start.ts), 'earn', int(start.amount), 'start', '시작 포인트');
    }
    return { rows: rows.length };
  }
  op_adjust({ pid, amount, memo = '', by = '' }) {
    if (!pid || !int(amount)) bad('대상과 포인트를 확인해 주세요');
    this.run('INSERT INTO ledger (pid, ts, kind, amount, memo, by) VALUES (?, ?, ?, ?, ?, ?)', pid, Date.now(), 'admin', int(amount), String(memo).slice(0, 80), by);
    return { bal: this.bal(pid) };
  }
  /* ---------- 챗봇 캐릭터: 산 것은 ledger 의 shop 줄 (ref = 캐릭터), 세워 둔 것은 kv char:<선수> ---------- */
  // owned = 산 상품 번호들('캐릭터', '캐릭터/옷'), on = 챗봇에 세운 캐릭터, wear = 캐릭터마다 입은 옷 (없으면 기본 옷)
  chars(pid) { return { owned: this.all("SELECT DISTINCT ref FROM ledger WHERE pid = ? AND kind = 'shop'", pid).map((r) => r.ref), on: this.kv('char:' + pid), wear: this.kv('wear:' + pid) ?? {}, free: this.free(pid) }; }
  // 첫 구매 쿠폰: 한 사람에 캐릭터 1장(char) · 옷이나 소품 1장(fit). kv coupon:<선수> 에는 쓴 것만 적어요
  free(pid) { const used = this.kv('coupon:' + pid) ?? {}; return { char: !used.char, fit: !used.fit }; }
  op_shopBuy({ pid, id, name, price, coupon = false }) {
    const { owned } = this.chars(pid), [char, fit] = id.split('/');
    if (owned.includes(id)) bad('이미 가지고 있는 상품이에요');
    if (fit && !owned.includes(char)) bad('캐릭터를 먼저 사야 해요');
    const kind = fit ? 'fit' : 'char';
    if (coupon && !this.free(pid)[kind]) bad('이미 쓴 쿠폰이에요');
    const p = int(price), b = this.bal(pid);
    if (p < 0) bad('가격이 이상해요');
    if (b < p) bad(`BP가 ${(p - b).toLocaleString()} 모자라요`);
    this.run('INSERT INTO ledger (pid, ts, kind, amount, ref, memo) VALUES (?, ?, ?, ?, ?, ?)', pid, Date.now(), 'shop', -p, id, coupon ? `${name} · 첫 구매 반값 쿠폰` : name);
    if (coupon) this.op_kvSet({ k: 'coupon:' + pid, v: { ...this.kv('coupon:' + pid), [kind]: id } });
    return this.op_shopSet({ pid, id: char, wear: fit ?? null });
  }
  op_shopSet({ pid, id, wear }) {
    const c = this.chars(pid);
    if (id && !c.owned.includes(id)) bad('아직 사지 않은 캐릭터예요');
    if (id && wear && !c.owned.includes(`${id}/${wear}`)) bad('아직 사지 않은 옷이에요');
    this.op_kvSet({ k: 'char:' + pid, v: id || null });
    if (id && wear !== undefined) this.op_kvSet({ k: 'wear:' + pid, v: { ...c.wear, [id]: wear || null } });
    return { ...this.chars(pid), bal: this.bal(pid) };
  }
  op_chars({ pid }) { return this.chars(pid); }
  // 관리자가 상품을 그냥 줄 때: 안 가진 것만 0 BP 로 넣어요
  op_shopGift({ pid, items, memo }) {
    const { owned } = this.chars(pid), add = items.filter((id) => !owned.includes(id));
    for (const id of add) this.run('INSERT INTO ledger (pid, ts, kind, amount, ref, memo) VALUES (?, ?, ?, 0, ?, ?)', pid, Date.now(), 'shop', id, memo);
    return { n: add.length };
  }
  // 미등록 선수 기록을 본인 기록으로 합칠 때 포인트도 같이 옮겨요.
  op_move({ from, to }) { this.run('UPDATE ledger SET pid = ? WHERE pid = ?', to, from); }
  op_ledger({ limit = 200 }) { return { rows: this.all('SELECT id, pid, ts, kind, amount, ticker, shares, price, ref, memo, by FROM ledger ORDER BY ts DESC, id DESC LIMIT ?', Math.min(500, int(limit))) }; }
}
