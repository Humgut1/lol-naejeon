# 🥕 내전 도우미

롤 내전용 팀 밸런싱 · 전적 · 랭킹 사이트. 빌드 과정 없이 GitHub Pages에서 그대로 돌아가는 정적 페이지입니다.

디자인은 당근 공식 [SEED Design](https://seed-design.io) 패키지(`@seed-design/css`)의 토큰과 컴포넌트 스타일을 사용합니다.

> 지금 들어 있는 선수와 전적은 모두 **샘플 데이터**입니다 (`node scripts/seed-sample.mjs`로 생성).

## 기능

- **팀 짜기** — 참가자를 고르면 모든 조합을 따져서 레이팅 차이와 포지션 불일치가 가장 작은 팀 3안을 보여줍니다.
- **전적** — 경기별 팀, 챔피언, KDA, 레이팅 변동.
- **랭킹** — Elo 방식 레이팅(협곡/칼바람 분리), 승률, 최근 폼, 선수별 상세(포지션·챔피언·듀오).
- **룰** — 특이한 룰의 내전도 `data/rulesets.json`에 항목 하나만 추가하면 됩니다.

## 데이터

| 파일 | 내용 |
| --- | --- |
| `data/players.json` | `id`, `name`, `tier`, `seed`(시작 레이팅), `main`/`sub`(TOP·JGL·MID·ADC·SUP) |
| `data/matches.json` | `id`, `date`, `ruleset`, `winner`(blue·red), `duration`(초), `teams.blue/red[]` = `player`, `pos`, `champion`, `k`, `d`, `a` |
| `data/rulesets.json` | `pool`(sr·aram·null=레이팅 미반영), `method`(mmr·captain), `positions`(prefer·none·random·offrole) |

레이팅은 저장하지 않고 `matches.json`을 처음부터 다시 계산해서 구합니다. 경기를 고치거나 지워도 랭킹이 알아서 맞춰집니다.

## 다음 단계 (디스코드 봇)

봇이 결과 스크린샷을 읽어 `data/matches.json`에 경기를 추가(커밋)하면 사이트는 자동으로 갱신됩니다.

## 로컬에서 보기

```
npx serve .
```
