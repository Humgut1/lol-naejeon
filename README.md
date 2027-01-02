# 🥕 내전 도우미

롤 내전용 팀 밸런싱 · 전적 · 랭킹 사이트. 빌드 과정 없이 GitHub Pages에서 그대로 돌아가는 정적 페이지입니다.

디자인은 당근 공식 [SEED Design](https://seed-design.io) 패키지(`@seed-design/css`)의 토큰과 컴포넌트 스타일을 사용합니다.

> 선수와 전적은 실제 내전 기록이고, 봇이 `main` 브랜치에 자동으로 커밋합니다. 직접 고칠 때는 먼저 최신 내용을 받으세요. 봇 테스트용 샘플은 `bot/fixtures/` 에 따로 있어요 (`node scripts/seed-sample.mjs`로 다시 만들 수 있어요).

## 기능

- **팀 짜기** — 참가자를 고르면 모든 조합을 따져서 티어 점수 차이와 포지션 불일치가 가장 작은 팀 3안을 보여줍니다.
- **전적** — 날짜별 경기 카드. 팀별 표로 챔피언, KDA, 킬 관여율, 피해량, 받은 피해, CS, 골드를 보여줍니다.
- **전적검색** — 전적 탭 맨 위에서 이름이나 롤닉네임으로 검색하면 개인 전적(요약, 칭호, 경기별 KDA · 빌드)을 볼 수 있습니다.
- **통계** — 내전 전적(협곡/칼바람 분리), 명예의 전당, 스탯 랭킹(KDA·딜량·분당 CS 등 항목별 순위), 챔피언 통계, 선수별 상세(포지션·챔피언·듀오).
- **룰** — 특이한 룰의 내전도 `data/rulesets.json`에 항목 하나만 추가하면 됩니다.

## 데이터

| 파일 | 내용 |
| --- | --- |
| `data/players.json` | `id`, `name`, `tier`, `division`(선택), `champs`(선택, 주 챔피언), `main`/`sub`(TOP·JGL·MID·ADC·SUP), `discordId`, `riotId`, `alts`(부캐 닉네임, 최대 2개). 리플레이로만 기록된 미등록 선수는 `guest: true` |
| `data/matches.json` | `id`, `date`, `ruleset`, `winner`(blue·red), `duration`(초), `teams.blue/red[]` = `player`, `pos`, `champion`, `k`, `d`, `a` (리플레이로 등록하면 `dmg`, `taken`, `heal`, `cs`, `gold`, `vision`, `multi`, 그리고 파일에 있으면 `lv`, `items`, `runes`, `spells`, `dbl`·`tri`·`quad`·`penta`, `spree`, `wards`, `wkill`, `cwards`, `tdmg`, `towers`, `steal`, `pings` 도) |
| `data/rulesets.json` | `pool`(sr·aram·null=통계 제외), `method`(tier·captain), `positions`(prefer·none·random·offrole) |

팀 밸런싱 점수는 티어로만 정합니다. 경기 결과로 오르내리는 점수(Elo/MMR)는 없습니다.

## 디스코드 봇

`bot/` 폴더의 Cloudflare Worker예요. 상시 서버 없이 명령어·버튼 요청에만 반응하고, 기록은 이 저장소의 `data/*.json`에 커밋해요. 커밋되면 사이트는 1~2분 뒤 자동으로 갱신돼요.

| 명령어 | 하는 일 |
| --- | --- |
| `/등록` | 선수 등록·수정. 롤닉네임(`이름#태그`)을 넣으면 티어와 주 챔피언을 자동으로 불러와요. `부캐1`·`부캐2` 칸에 부캐 닉네임을 넣으면 그 계정으로 한 내전도 같은 사람 기록으로 들어가요 (지우려면 `없음`) |
| `/내전` | 참가자를 골라 팀을 짜고, 승패 버튼으로 기록(취소 가능) |
| `/모집` | 참가·취소 버튼으로 선착순 10명, 나머지는 대기 |
| `/리플레이` | 리플레이 올리기 링크 받기 (12시간, 나에게만 보임) |
| `/랭킹` | 협곡/칼바람 승수 상위 10명 |
| `/질문` | 전적 · 통계 · 레이팅 · 매치업 · 붐스닥 · 지각비를 말로 물으면 Claude가 기록을 찾아보고 답해요 (등록 선수만, 하루 30번. 사이트의 챗봇 탭도 같은 횟수를 써요. 상점 탭에서 BP로 산 캐릭터를 챗봇에 세울 수 있어요. 시크릿 `ANTHROPIC_API_KEY` 필요) |

### 봇 배포

```
cd bot
npm install
npm test          # 디스코드·GitHub를 흉내 낸 테스트
npm run deploy    # Cloudflare에 배포
```

- 비밀 값은 파일에 적지 말고 `npx wrangler secret put <이름>` 이나 Cloudflare 대시보드로 넣어요: `GITHUB_TOKEN`, `DISCORD_TOKEN`, `RIOT_API_KEY`, `ANTHROPIC_API_KEY`(`/질문`용), `RESULT_WEBHOOK`(선택).
- 비밀이 아닌 설정(저장소, 브랜치, 사이트 주소, 디스코드 앱 ID·공개 키)은 `bot/wrangler.toml`에 있어요.
- 룰을 추가했거나 명령어를 바꿨으면 봇 주소 뒤에 `/register` 를 붙여 한 번 열거나 `npm run register` 로 슬래시 명령어를 다시 등록해요.
- 사이트가 리플레이를 보내는 봇 주소는 `js/app.js` 맨 위 `BOT` 에 있어요.

## 로컬에서 보기

```
npx serve .
```

## 리플레이 등록 · 모집

- 사이트 전적 탭의 **리플레이 올리기**: 브라우저가 `.rofl` 파일에서 결과표만 읽어(`js/rofl.js`) 봇의 `/replay` 로 보내요. 파일 자체는 올라가지 않아요. 리플레이 파일에는 경기 날짜가 없어서, 올릴 때 언제 한 경기인지(오늘 · 어제 · 다른 날) 골라야 등록돼요. 디스코드에서 `/리플레이` 를 치면 봇이 12시간짜리 올리기 링크를 주고, 그 링크로 연 브라우저에서만 올릴 수 있어요. `RESULT_WEBHOOK` 시크릿을 넣으면 그 채널에 결과 카드가 올라와요.
- 디스코드 `/모집`: 참가 · 취소 버튼으로 선착순 10명을 받고 나머지는 대기 명단으로 둬요. 명단은 모집 메시지 본문에 적혀 있어요.

## 건스피 · BP

- 내전에 참가하면 BP(BOOMSPERS POINT)가 쌓이고, 전적 화면에 경기마다 받은 포인트가 보여요.
- 건스피 탭에서 디스코드로 로그인하면 BP로 종목(건스피 A · C · 헌스피와 각각의 인버스, 가격 = 솔로 랭크 점수)를 사고팔 수 있어요.
- 관리자(정해 둔 디스코드 계정)는 디스코드에서 `/관리자` 로 관리자 페이지를 열어 포인트 규칙 · 직접 지급 · 가격을 관리해요.
- 준비물: Cloudflare 시크릿 `DISCORD_CLIENT_SECRET`, 디스코드 개발자 포털 OAuth2 Redirect에 `<봇 주소>/auth/callback`, `bot/wrangler.toml`의 `ADMIN_IDS`.
