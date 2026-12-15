// 샘플 데이터 생성기: node scripts/seed-sample.mjs
// 실제 운영을 시작하면 data/players.json, data/matches.json 을 실제 데이터로 교체하세요.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// 실제 데이터(data/)를 덮어쓰지 않게, 봇 테스트용 폴더에만 만들어요.
const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'bot', 'fixtures');

let s = 20261215;
const rnd = () => {
  s |= 0; s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = (a) => a[Math.floor(rnd() * a.length)];
const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

const POS = ['TOP', 'JGL', 'MID', 'ADC', 'SUP'];
const SEED = { 아이언: 800, 브론즈: 950, 실버: 1100, 골드: 1250, 플래티넘: 1400, 에메랄드: 1550, 다이아: 1700, 마스터: 1900 };

// [닉네임, 티어, 주, 부, 실제 실력(샘플 생성용, 저장 안 함)]
const raw = [
  ['감자튀김', '다이아', 'MID', 'TOP', 1720], ['새벽네시', '에메랄드', 'JGL', 'MID', 1600],
  ['당근주스', '플래티넘', 'ADC', 'MID', 1480], ['솜사탕', '골드', 'SUP', 'ADC', 1230],
  ['무지개떡', '에메랄드', 'TOP', 'JGL', 1500], ['콩나물', '실버', 'SUP', 'TOP', 1120],
  ['치즈볼', '플래티넘', 'MID', 'ADC', 1380], ['호빵맨', '골드', 'TOP', 'SUP', 1300],
  ['밤양갱', '다이아', 'ADC', 'SUP', 1680], ['누룽지', '브론즈', 'JGL', 'TOP', 1000],
  ['딸기우유', '골드', 'MID', 'SUP', 1210], ['고등어', '플래티넘', 'JGL', 'ADC', 1440],
  ['찹쌀떡', '실버', 'ADC', 'MID', 1060], ['옥수수', '에메랄드', 'SUP', 'JGL', 1570],
];
const players = raw.map(([name, tier, main, sub], i) => ({ id: 'p' + String(i + 1).padStart(2, '0'), name, tier, main, sub }));
const skill = Object.fromEntries(raw.map((r, i) => [players[i].id, r[4]]));

const CHAMPS = {
  TOP: ['가렌', '다리우스', '오른', '잭스', '카밀', '나르', '말파이트', '피오라'],
  JGL: ['리 신', '비에고', '세주아니', '녹턴', '바이', '카직스', '누누와 윌럼프'],
  MID: ['아리', '오리아나', '사일러스', '제드', '빅토르', '르블랑', '애니'],
  ADC: ['징크스', '카이사', '이즈리얼', '케이틀린', '애쉬', '진', '미스 포츈'],
  SUP: ['쓰레쉬', '룰루', '노틸러스', '레오나', '나미', '유미', '블리츠크랭크'],
};
const ALL = Object.values(CHAMPS).flat();
const fav = Object.fromEntries(players.map((p) => [p.id, Object.fromEntries(POS.map((q) => [q, shuffle(CHAMPS[q]).slice(0, 3)]))]));

const penalty = (p, pos) => (p.main === pos ? 0 : p.sub === pos ? 40 : 110);
function assign(team) {
  // 주/부 포지션을 탐욕적으로 배정
  const left = new Set(POS), out = new Map();
  for (const key of ['main', 'sub']) for (const p of shuffle(team)) if (!out.has(p.id) && left.has(p[key])) { out.set(p.id, p[key]); left.delete(p[key]); }
  for (const p of team) if (!out.has(p.id)) { const q = [...left][0]; out.set(p.id, q); left.delete(q); }
  return out;
}

const schedule = ['standard', 'standard', 'standard', 'aram', 'standard', 'captain', 'standard', 'aram', 'random-pos', 'standard', 'standard', 'offrole'];
const matches = [];
let day = new Date('2026-10-12T21:00:00+09:00').getTime();
for (let i = 0; i < 46; i++) {
  if (i % 3 === 0) day += (2 + Math.floor(rnd() * 3)) * 86400000;
  const ruleset = schedule[i % schedule.length];
  const ten = shuffle(players).slice(0, 10);
  const blue = ten.slice(0, 5), red = ten.slice(5);
  const sr = ruleset !== 'aram';
  const posOf = (team) => (ruleset === 'random-pos' ? new Map(shuffle(POS).map((q, k) => [team[k].id, q])) : assign(team));
  const bp = posOf(blue), rp = posOf(red);
  const power = (team, pm) => team.reduce((a, p) => a + skill[p.id] - (sr ? penalty(p, pm.get(p.id)) : 0), 0) / 5;
  const pBlue = 1 / (1 + 10 ** ((power(red, rp) - power(blue, bp)) / 400));
  const winner = rnd() < pBlue ? 'blue' : 'red';
  const duration = sr ? 1300 + Math.floor(rnd() * 1300) : 900 + Math.floor(rnd() * 700);
  const line = (team, pm, won) => {
    const kills = (won ? 26 : 15) + Math.floor(rnd() * 14) + (sr ? 0 : 20);
    const w = team.map((p) => { const q = pm.get(p.id); return (sr ? { TOP: 1, JGL: 1.1, MID: 1.3, ADC: 1.5, SUP: 0.3 }[q] : 1) * (0.5 + rnd()); });
    const ws = w.reduce((a, b) => a + b, 0);
    return team.map((p, k) => {
      const pos = sr ? pm.get(p.id) : null;
      const kk = Math.round((kills * w[k]) / ws);
      const d = Math.max(0, Math.round((won ? 3.5 : 6.5) + rnd() * 5 - 2 + (sr ? 0 : 3)));
      const a = Math.round((kills - kk) * (0.35 + rnd() * 0.4) * (pos === 'SUP' ? 1.4 : 1));
      const champion = sr ? (rnd() < 0.7 ? pick(fav[p.id][pos]) : pick(CHAMPS[pos])) : pick(ALL);
      return { player: p.id, ...(pos ? { pos } : {}), champion, k: kk, d, a };
    }).sort((x, y) => POS.indexOf(x.pos) - POS.indexOf(y.pos));
  };
  const date = new Date(day + (i % 3) * 45 * 60000);
  matches.push({
    id: 'm' + String(i + 1).padStart(4, '0'),
    date: new Date(date.getTime() + 9 * 3600000).toISOString().slice(0, 19) + '+09:00',
    ruleset, winner, duration,
    teams: { blue: line(blue, bp, winner === 'blue'), red: line(red, rp, winner === 'red') },
    source: 'sample',
  });
}

writeFileSync(join(root, 'players.json'), JSON.stringify(players, null, 2) + '\n');
writeFileSync(join(root, 'matches.json'), '[\n' + matches.map((m) => '  ' + JSON.stringify(m)).join(',\n') + '\n]\n');
console.log(`players ${players.length}, matches ${matches.length}`);
