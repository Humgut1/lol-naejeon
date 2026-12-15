// 롤 리플레이(.rofl) 파일에서 경기 결과 요약만 꺼내요. 브라우저와 Node 둘 다에서 돌아가요.
// 파일 대부분은 게임 장면 데이터이고, 결과표(JSON)는 요즘 파일은 맨 끝에, 예전 파일은 맨 앞쪽에 있어요.
const POS_MAP = { TOP: 'TOP', JUNGLE: 'JGL', MIDDLE: 'MID', BOTTOM: 'ADC', UTILITY: 'SUP' };
const text = async (blob) => new TextDecoder().decode(await blob.arrayBuffer());

async function readMeta(file) {
  const size = file.size;
  if (size < 300) throw new Error('리플레이 파일이 아니에요');
  if ((await text(file.slice(0, 4))) !== 'RIOT') throw new Error('리플레이(.rofl) 파일이 아니에요');
  // 요즘 형식: 마지막 4바이트가 결과표 길이
  const len = new DataView(await file.slice(size - 4).arrayBuffer()).getUint32(0, true);
  if (len > 2 && len < 4e6 && len < size) {
    try { return JSON.parse(await text(file.slice(size - 4 - len, size - 4))); } catch { /* 예전 형식으로 다시 시도 */ }
  }
  // 예전 형식: 앞쪽에서 결과표 시작을 찾아 중괄호 짝이 맞는 곳까지
  const head = await text(file.slice(0, Math.min(size, 2e6)));
  const from = head.indexOf('{"gameLength"');
  if (from < 0) throw new Error('이 리플레이에서 경기 결과를 찾지 못했어요');
  let depth = 0, inStr = false, esc = false;
  for (let i = from; i < head.length; i++) {
    const c = head[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; }
    else if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return JSON.parse(head.slice(from, i + 1));
  }
  throw new Error('리플레이 결과표가 잘려 있어요');
}

// file: File 또는 Blob, name: 파일 이름 (경기 번호를 여기서 얻어요)
export async function readRofl(file, name = file.name ?? '') {
  const meta = await readMeta(file);
  const stats = typeof meta.statsJson === 'string' ? JSON.parse(meta.statsJson) : meta.statsJson;
  if (!Array.isArray(stats) || !stats.length) throw new Error('선수 기록이 없는 리플레이예요');
  const n = (v) => Math.max(0, Math.round(+v || 0));
  const players = stats.map((s) => ({
    side: String(s.TEAM) === '100' ? 'blue' : 'red',
    win: s.WIN === 'Win',
    pos: POS_MAP[s.TEAM_POSITION] ?? POS_MAP[s.INDIVIDUAL_POSITION] ?? null,
    champId: String(s.SKIN ?? ''),
    riotId: s.RIOT_ID_GAME_NAME ? `${s.RIOT_ID_GAME_NAME}#${s.RIOT_ID_TAG_LINE ?? ''}` : String(s.NAME ?? ''),
    puuid: s.PUUID ?? null,
    k: n(s.CHAMPIONS_KILLED), d: n(s.NUM_DEATHS), a: n(s.ASSISTS),
    dmg: n(s.TOTAL_DAMAGE_DEALT_TO_CHAMPIONS), taken: n(s.TOTAL_DAMAGE_TAKEN),
    heal: n(s.TOTAL_HEAL_ON_TEAMMATES) + n(s.TOTAL_DAMAGE_SHIELDED_ON_TEAMMATES),
    cs: n(s.MINIONS_KILLED) + n(s.NEUTRAL_MINIONS_KILLED), gold: n(s.GOLD_EARNED), vision: n(s.VISION_SCORE),
    multi: n(s.LARGEST_MULTI_KILL),
  }));
  // 포지션은 양 팀 모두 다섯 자리가 겹치지 않게 채워졌을 때만 믿어요 (칼바람에는 포지션이 없어요)
  const okPos = ['blue', 'red'].every((side) => { const t = players.filter((p) => p.side === side); return t.length === 5 && new Set(t.map((p) => p.pos)).size === 5 && t.every((p) => p.pos); });
  if (!okPos) for (const p of players) p.pos = null;
  return { gameId: (name.match(/(\d{6,12})/) ?? [])[1] ?? null, duration: Math.round((+meta.gameLength || 0) / 1000), players };
}
