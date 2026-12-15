// 슬래시 명령어 등록 (한 번만, 또는 룰을 추가했을 때):
//   DISCORD_APP_ID 와 DISCORD_TOKEN 환경 변수를 넣고 `node register.mjs`
import { readFileSync } from 'node:fs';
const { DISCORD_APP_ID, DISCORD_TOKEN } = process.env;
if (!DISCORD_APP_ID || !DISCORD_TOKEN) { console.error('DISCORD_APP_ID, DISCORD_TOKEN 환경 변수가 필요해요'); process.exit(1); }
import { buildCommands } from './src/commands.js';
const rulesets = JSON.parse(readFileSync(new URL('../data/rulesets.json', import.meta.url), 'utf8'));
const commands = buildCommands(rulesets);
const r = await fetch(`https://discord.com/api/v10/applications/${DISCORD_APP_ID}/commands`, {
  method: 'PUT', headers: { authorization: `Bot ${DISCORD_TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify(commands) });
console.log(r.status, r.ok ? `명령어 ${commands.length}개 등록 완료` : await r.text());
