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

// 결과표(선수별 항목 배열) → 우리가 쓰는 선수 기록. 사이트(파일에서 읽을 때)와 봇(보관해 둔 원본에서 다시 뽑을 때)이 같이 써요.
export function statPlayers(stats) {
  const n = (v) => Math.max(0, Math.round(+v || 0));
  // 패치마다 항목 이름이 조금씩 달라서, 후보 이름 중 처음 있는 것을 써요. 없으면 null.
  const first = (s, ...keys) => { for (const k of keys) if (s[k] != null && s[k] !== '') return n(s[k]); return null; };
  const list = (...v) => (v.every((x) => x == null) ? null : v.map((x) => x ?? 0));
  // 핑: ..._PINGS 로 끝나는 항목을 전부 모아요 (0번은 빼요). 예: ENEMY_MISSING_PINGS → enemy_missing
  const pings = (s) => { const o = {}; let any = false; for (const [k, v] of Object.entries(s)) if (k.endsWith('_PINGS')) { any = true; if (n(v)) o[k.slice(0, -6).toLowerCase()] = n(v); } return any ? o : null; };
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
    // 아래는 나중에 추가한 항목이라, 파일에 없으면 null 로 두고 저장하지 않아요
    lv: first(s, 'LEVEL'),
    items: list(...[0, 1, 2, 3, 4, 5, 6].map((i) => first(s, 'ITEM' + i))),
    runes: list(first(s, 'KEYSTONE_ID', 'PERK0'), first(s, 'PERK_PRIMARY_STYLE'), first(s, 'PERK_SUB_STYLE')),
    spells: list(first(s, 'SUMMONER_SPELL_1', 'SUMMON_SPELL_1', 'SUMMONER_SPELL1', 'SPELL1_ID'), first(s, 'SUMMONER_SPELL_2', 'SUMMON_SPELL_2', 'SUMMONER_SPELL2', 'SPELL2_ID')),
    dbl: first(s, 'DOUBLE_KILLS'), tri: first(s, 'TRIPLE_KILLS'), quad: first(s, 'QUADRA_KILLS'), penta: first(s, 'PENTA_KILLS'),
    spree: first(s, 'LARGEST_KILLING_SPREE'),
    wards: first(s, 'WARD_PLACED'), wkill: first(s, 'WARD_KILLED'), cwards: first(s, 'VISION_WARDS_BOUGHT_IN_GAME', 'WARD_PLACED_DETECTOR'),
    tdmg: first(s, 'TOTAL_DAMAGE_DEALT_TO_TURRETS', 'TOTAL_DAMAGE_DEALT_TO_BUILDINGS'), towers: first(s, 'TURRET_TAKEDOWNS', 'TURRETS_KILLED'),
    steal: first(s, 'OBJECTIVES_STOLEN'),
    dead: first(s, 'TOTAL_TIME_SPENT_DEAD'), plate: first(s, 'Missions_GoldFromTurretPlatesTaken'), early: first(s, 'Missions_TakedownsBefore15Min'),
    jm: first(s, 'NEUTRAL_MINIONS_KILLED'), epic: first(s, 'Missions_TakedownEpicMonsters'), // 정글 몬스터 처치 · 큰 몬스터(드래곤 · 바론 · 전령 · 유충) 관여
    augs: list(...[1, 2, 3, 4, 5, 6].map((i) => first(s, 'PLAYER_AUGMENT_' + i))), // 증바람 증강 (협곡은 전부 0)
    pings: pings(s),
  }));
  // 포지션은 양 팀 모두 다섯 자리가 겹치지 않게 채워졌을 때만 믿어요 (칼바람에는 포지션이 없어요)
  const okPos = ['blue', 'red'].every((side) => { const t = players.filter((p) => p.side === side); return t.length === 5 && new Set(t.map((p) => p.pos)).size === 5 && t.every((p) => p.pos); });
  if (!okPos) for (const p of players) p.pos = null;
  return players;
}

// file: File 또는 Blob, name: 파일 이름 (경기 번호를 여기서 얻어요)
export async function readRofl(file, name = file.name ?? '') {
  const meta = await readMeta(file);
  const stats = typeof meta.statsJson === 'string' ? JSON.parse(meta.statsJson) : meta.statsJson;
  if (!Array.isArray(stats) || !stats.length) throw new Error('선수 기록이 없는 리플레이예요');
  const players = statPlayers(stats);
  return { gameId: (name.match(/(\d{6,12})/) ?? [])[1] ?? null, duration: Math.round((+meta.gameLength || 0) / 1000), players, keys: Object.keys(stats[0]).sort(), raw: stats }; // raw = 결과표 원본 (모든 항목). 봇이 그대로 보관해요
}
