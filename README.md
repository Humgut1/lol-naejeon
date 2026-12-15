# 🥕 내전 도우미

롤 내전용 팀 밸런싱 · 전적 · 랭킹 사이트. 빌드 과정 없이 GitHub Pages에서 그대로 돌아가는 정적 페이지입니다.

디자인은 당근 공식 [SEED Design](https://seed-design.io) 패키지(`@seed-design/css`)의 토큰과 컴포넌트 스타일을 사용합니다.

> 선수와 전적은 실제 내전 기록입니다. 봇 테스트용 샘플은 `bot/fixtures/` 에 따로 있어요 (`node scripts/seed-sample.mjs`로 다시 만들 수 있어요).

## 기능

- **팀 짜기** — 참가자를 고르면 모든 조합을 따져서 티어 점수 차이와 포지션 불일치가 가장 작은 팀 3안을 보여줍니다.
- **전적** — 경기별 팀, 챔피언, KDA.
- **통계** — 내전 전적(협곡/칼바람 분리), 승률, 최근 폼, 선수별 상세(포지션·챔피언·듀오).
- **룰** — 특이한 룰의 내전도 `data/rulesets.json`에 항목 하나만 추가하면 됩니다.

## 데이터

| 파일 | 내용 |
| --- | --- |
| `data/players.json` | `id`, `name`, `tier`, `division`(선택), `champs`(선택, 주 챔피언), `main`/`sub`(TOP·JGL·MID·ADC·SUP) |
| `data/matches.json` | `id`, `date`, `ruleset`, `winner`(blue·red), `duration`(초), `teams.blue/red[]` = `player`, `pos`, `champion`, `k`, `d`, `a` |
| `data/rulesets.json` | `pool`(sr·aram·null=통계 제외), `method`(tier·captain), `positions`(prefer·none·random·offrole) |

팀 밸런싱 점수는 티어로만 정합니다. 경기 결과로 오르내리는 점수(Elo/MMR)는 없습니다.

## 다음 단계 (디스코드 봇)

봇이 결과 스크린샷을 읽어 `data/matches.json`에 경기를 추가(커밋)하면 사이트는 자동으로 갱신됩니다.

## 로컬에서 보기

```
npx serve .
```

## 리플레이 등록 · 모집

- 사이트 전적 탭의 **리플레이 올리기**: 브라우저가 `.rofl` 파일에서 결과표만 읽어(`js/rofl.js`) 봇의 `/replay` 로 보내요. 파일 자체는 올라가지 않아요. 디스코드에서 `/리플레이` 를 치면 봇이 12시간짜리 올리기 링크를 주고, 그 링크로 연 브라우저에서만 올릴 수 있어요. `RESULT_WEBHOOK` 시크릿을 넣으면 그 채널에 결과 카드가 올라와요.
- 디스코드 `/모집`: 참가 · 취소 버튼으로 선착순 10명을 받고 나머지는 대기 명단으로 둬요. 명단은 모집 메시지 본문에 적혀 있어요.
