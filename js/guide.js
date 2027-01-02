// 사용 설명서 화면 (#/guide). 포인트 숫자와 건스피 가격은 지금 실제 값을 보여줘요.
import { TICKERS, BP_KO, bpConfig, mmrConfig, LANE_W, CAMP_W } from './core.js';

const SECTIONS = [['start', '🚀 시작하기'], ['play', '⚔️ 내전 하기'], ['replay', '🎬 리플레이'], ['stats', '📒 전적 · 통계'], ['bp', '💰 BP'], ['gspi', '📈 붐스닥'], ['late', '💸 지각비']];
const cmd = (name, desc) => `<div class="gd-cmd"><code>${name}</code><span>${desc}</span></div>`;
const shot = (file, alt) => `<figure class="gd-shot"><img src="img/guide/${file}.png" alt="${alt}" loading="lazy"><figcaption>${alt}</figcaption></figure>`;
const step = (n, title, body) => `<li><b class="gd-n">${n}</b><div><h3>${title}</h3>${body}</div></li>`;

// C = app.js 가 넘겨주는 도구 { esc, btn, state } (state = 건스피 서버에서 받은 지금 값, 없을 수 있음)
export function view(C) {
  const MMR = mmrConfig(C.state?.mmr), since = new Date(MMR.since + 9 * 3600e3);
  const cfg = bpConfig(C.state?.config), n = (v) => Math.round(v).toLocaleString();
  const open = cfg.open > Date.now() ? (() => { const d = new Date(cfg.open + 9 * 3600e3); return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ${d.getUTCHours()}시 개장`; })() : '지금 거래 중';
  return `<section class="card gd-hero">
    <h1>🥕 내전 도우미 사용 설명서</h1>
    <p>팀 짜기부터 전적 · 통계, 그리고 BP로 하는 모의 투자 <b>붐스닥</b>까지. 처음이면 위에서부터 차례로 따라 하면 돼요.</p>
    <div class="chips">${SECTIONS.map(([id, label]) => `<button class="gd-jump" data-act="gdjump" data-id="${id}">${label}</button>`).join('')}</div>
  </section>

  <section class="card gd" id="gd-start"><h2>🚀 1. 시작하기 — 선수 등록</h2>
    <p class="sub">디스코드 서버에서 명령어 한 번이면 끝나요.</p>
    ${cmd('/등록', '주 포지션 · 부 포지션을 고르고, 롤닉네임을 넣어요')}
    <ul class="gd-list">
      <li><b>롤닉네임</b>에 <code>이름#태그</code> 를 넣으면 티어와 주 챔피언을 자동으로 불러와요.</li>
      <li>부캐가 있으면 <b>부캐1 · 부캐2</b> 에 넣어요. 그 계정으로 한 내전도 내 기록이 돼요.</li>
      <li>정보를 바꾸고 싶으면 <code>/등록</code> 을 다시 치면 돼요.</li>
    </ul>
  </section>

  <section class="card gd" id="gd-play"><h2>⚔️ 2. 내전 하기</h2>
    <p class="sub">모으고 → 팀 짜고 → 끝나면 리플레이 올리기.</p>
    <ol class="gd-steps">
      ${step(1, '사람 모으기', `${cmd('/모집', '참가 버튼으로 선착순 10명, 나머지는 대기 명단')}<p>자리가 나면 대기 1번이 자동으로 올라오고 알림이 가요. 모집한 사람이 <b>마감</b>을 누르면 참가가 닫히고, 그 뒤에 <b>안 온 사람 빼기</b>(노쇼)를 모집한 사람만 쓸 수 있어요. <b>다시 열기</b>로 풀 수 있어요.</p>`)}
      ${step(2, '팀 짜기', `<p>모집 글의 <b>팀 짜기</b> 버튼을 누르거나, 모집 없이 바로 ${'<code>/내전</code>'} 으로 참가자를 골라요. <b>라인별 레이팅</b>(자체 티어 포함)으로 가장 팽팽하게 나눠 줘요. 팀 전체뿐 아니라 <b>미드+정글</b>, <b>원딜+서폿</b>, 탑끼리의 차이까지 줄이고, 마음에 안 들면 <b>다시 짜기</b>. 사이트의 팀 짜기에서는 사람을 <b>끌어다 놓아서</b> 팀과 라인을 마음대로 바꿀 수 있어요.</p>`)}
      ${step(3, '결과 기록', '<p>경기가 끝나면 아래 3번처럼 <b>리플레이를 올려요</b>. 전적 · 통계 · BP · 레이팅은 리플레이로 올라온 경기만 들어가요.</p>')}
    </ol>
    ${shot('team', '사이트의 팀 짜기 화면 — 디스코드 없이도 팀을 나눠볼 수 있어요')}
    <a class="${C.btn()}" href="#/team">팀 짜기 해보기</a> <a class="${C.btn()}" href="#/rules">룰 보기</a>
  </section>

  <section class="card gd" id="gd-replay"><h2>🎬 3. 리플레이 올리기</h2>
    <p class="sub">KDA · 딜량 · 아이템 같은 상세 기록은 리플레이 파일로 채워요.</p>
    <ol class="gd-steps">
      ${step(1, '링크 받기', cmd('/리플레이', '나에게만 보이는 올리기 버튼이 나와요 (12시간 동안 사용)'))}
      ${step(2, '파일 고르기', '<p>사이트가 열리면 <code>.rofl</code> 파일을 골라요. 보통 <code>문서\\League of Legends\\Replays</code> 폴더에 있어요. 여러 판을 한 번에 골라도 돼요.</p>')}
      ${step(3, '날짜 고르고 등록', '<p><b>언제 한 경기인지</b>(오늘 · 어제 · 다른 날)를 고르면 등록 버튼이 켜져요.</p>')}
    </ol>
    <p class="gd-note">파일 자체는 어디에도 올라가지 않고 결과표만 읽어요. 파일 이름(<code>KR-숫자.rofl</code>)은 바꾸지 마세요.</p>
    ${shot('matches', '리플레이를 올리면 이렇게 팀별 표로 보여요')}
  </section>

  <section class="card gd" id="gd-stats"><h2>📒 4. 전적 · 통계 보기</h2>
    <div class="gd-grid">
      <div><h3>전적</h3><p>날짜별 경기 표. 검색창에 이름이나 롤닉네임을 치면 개인 전적으로 가요. <b>임세준 vs 김동현</b>처럼 치면 두 사람이 적으로 만난 판의 승률 · 지표 · 경기 목록(<b>매치업</b>)이 나와요.</p></div>
      <div><h3>개인 전적</h3><p>승률 · KDA · 자주 한 챔피언 · 잘 맞는 사람 · <b>맞라인 상대 전적</b>(같은 라인에서 만난 사람별 승률), 그리고 내 <b>칭호</b>(펜타킬러 · 철거왕 · 스틸왕 · 와드왕 · 라딸왕 · 풀캠왕 · 채굴왕 …).</p></div>
      <div><h3>통계</h3><p>명예의 전당, 스탯 랭킹(DPM · 시야 · 핑 …), 챔피언별 승률. 협곡과 칼바람은 따로 계산해요. 증바람은 전적 표의 아이템 아래에 <b>증강</b>이 나와요.</p></div>
      <div><h3>디스코드에서</h3>${cmd('/랭킹', '승수 상위 10명')}${cmd('/질문', '말로 물어보기 (AI가 답해요)')}</div>
    </div>
    <div class="gd-warn good"><b>💬 /질문</b><span>디스코드에서 <b>/질문</b>에 궁금한 걸 그대로 적으면 AI가 기록을 찾아보고 답해요. 예: <b>이번 주에 누가 제일 많이 이겼어?</b> · <b>나 정글로 승률 몇이야?</b> · <b>임세준이랑 김동현 맞라인 누가 이겨?</b> · <b>지각비 안 낸 사람 누구야?</b> · <b>헌스피 지금 얼마야?</b> 15분 안에 다시 물으면 앞 질문에 이어서 답해요. 사이트에서는 <b>챗봇</b> 탭에서 넓은 화면으로 대화할 수 있어요 (디스코드 로그인 필요). <b>상점</b> 탭에서 BP로 캐릭터를 사면 챗봇에 세워 두고 대화할 수 있어요. 캐릭터를 누르면 옷도 입혀 보고 골라 담아 한 번에 살 수 있어요. 처음에는 <b>첫 구매 반값 쿠폰</b> 두 장이 있어서 캐릭터 1명과 옷 · 소품 1개를 절반 값에 살 수 있어요. 챗봇 화면의 표정 버튼으로 캐릭터 표정을 직접 고를 수 있고, <b>자동</b>이면 답에 맞춰 바뀌어요. 여러 캐릭터를 가지고 있으면 챗봇의 <b>🎭 캐릭터</b> 버튼에서 캐릭터와 옷을 바로 바꿀 수 있어요. 입력칸 아래 <b>🧠 기억하기</b>를 켜면 하루 동안 나눈 이야기를 이어서 알아듣고, 호칭 · 목표처럼 내가 말한 것을 메모로 20줄까지 기억해요. <b>내 기억</b>에서 보고 지울 수 있고, 디스코드 답에는 쓰지 않아요. 세워 둔 캐릭터는 디스코드 <b>/질문</b>에도 이름을 달고 나와 답해요. 등록한 선수만, 디스코드와 사이트를 합쳐 하루 30번까지. 디스코드 답은 채널에 모두 보이고, AI라서 가끔 틀릴 수 있어요.</span></div>
    <div class="gd-warn good"><b>🏅 라인별 레이팅</b><span>통계 탭의 <b>레이팅</b>에서 라인마다 내 점수와 등급(S+ · S · A · B · C · D)을 볼 수 있어요. ${since.getUTCMonth() + 1}월 ${since.getUTCDate()}일부터 한 협곡 내전만 반영하고, 그 판에 선 라인의 점수만 움직여요. 시작 점수는 현재 티어(부 포지션 ${MMR.sub}, 그 밖의 라인 ${MMR.off}). 이기면 오르고 지면 내려가는데, 강한 팀이나 나보다 점수가 높은 맞라인을 이기면 더 많이 오르고 맞라인보다 잘하면 최대 ${MMR.perf * 100}% 더 붙어요. 등급은 라인별 순위로 나누고(상위 ${MMR.grades.join(' · ')}%), 그 라인 ${MMR.minGames}판부터 붙어요. 5:5 팀 짜기는 이 점수로 맞춰요.</span></div>
    <div class="gd-warn good"><b>🥊 라딸왕 · 🏕️ 풀캠왕</b><span>스탯 랭킹의 라인전 · 정글 점수예요. 맞라인 상대와 비교해 내가 가져간 몫을 0~100점으로 내고 <b>50점이 비긴 것</b>이에요. <b>라딸왕</b>(탑 · 미드 · 원딜): CS ${LANE_W.cs} · 포탑 방패 골드 ${LANE_W.plate} · 15분 전 킬 관여 ${LANE_W.early} · 포탑 피해 ${LANE_W.tdmg}. <b>풀캠왕</b>(정글): 정글 몬스터 처치 ${CAMP_W.jm} · 드래곤 · 바론 · 전령 · 유충 관여 ${CAMP_W.epic} · 15분 전 킬 관여 ${-CAMP_W.early}(적을수록 높아요). 2판 이상 한 사람 중 1등은 칭호를 받아요.</span></div>
    <div class="gd-warn good"><b>⛏️ 채굴왕 · 👻 흑백 화면 단골</b><span>판당 포탑 방패 골드 1등은 <b>채굴왕</b>, 판당 죽어 있던 시간 1등은 <b>흑백 화면 단골</b> 칭호예요. 15분 전 킬 관여도 스탯 랭킹에 있어요. 서폿으로 한 판은 DPM · DPG · 라딸왕에서 빼요.</span></div>
    <div class="gd-warn good"><b>👦 소년가장 · 🦛 하마</b><span><b>DPG</b>는 골드당 딜량(챔피언에게 준 피해 ÷ 번 골드)이에요. 적은 골드로 딜을 많이 뽑은 1등은 <b>소년가장</b>, 골드는 먹었는데 딜이 가장 적은 꼴등은 <b>하마</b> 칭호예요 (협곡만, 2판 이상).</span></div>
    ${shot('player', '개인 전적 화면')}
    <a class="${C.btn()}" href="#/matches">전적 보기</a> <a class="${C.btn()}" href="#/rank">통계 보기</a>
  </section>

  <section class="card gd" id="gd-bp"><h2>💰 5. BP — BOOMSPERS POINT</h2>
    <p class="sub">내전을 하고 <b>리플레이를 올리면</b> 쌓이는 포인트예요. 등록한 사람은 <b>시작 포인트 ${n(cfg.start)} BP</b>를 받고 시작해요. ${new Date(cfg.since + 9 * 3600e3).getUTCMonth() + 1}월 ${new Date(cfg.since + 9 * 3600e3).getUTCDate()}일부터 한 경기만 포인트를 줘요. 전적 화면에서 경기마다 받은 BP가 보여요.</p>
    <div class="grules">${Object.entries(BP_KO).filter(([k]) => cfg[k]).map(([k, label]) => `<span><em>${label}</em><b class="num">+${n(cfg[k])}</b></span>`).join('')}</div>
    <p class="gd-note">경기 종류별 배수: 협곡 ×${cfg.mult.sr} · 칼바람 ×${cfg.mult.aram} · 통계 제외 룰 ×${cfg.mult.none}. 위 숫자는 지금 적용 중인 값이에요.</p>
    ${shot('dashboard', '포인트 대시보드 — 누가 내전으로 얼마를 벌고 투자로 얼마를 벌었는지')}
  </section>

  <section class="card gd" id="gd-gspi"><h2>📈 6. 붐스닥 — BP로 하는 모의 투자</h2>
    <p class="sub">두 사람의 솔로 랭크가 곧 주가예요. ${open}.</p>
    <div class="glist">${TICKERS.map((t) => { const p = C.state?.prices?.[t.id];
      return `<a class="grow" href="#/gspi/${t.id}"><span class="glogo ${t.of ?? t.id}${t.inv ? ' inv' : ''}${t.img ? ' pic' : ''}"${t.img ? ` style="background-image:url(${t.img})"` : ''}>${t.img ? '' : t.ch ?? (t.of ?? t.id).slice(-1)}</span><span class="gname"><b>${t.name}</b><small>${C.esc(t.riotId)}${p ? ' · ' + C.esc(p.info.split(' · ')[0]) : ''}</small></span><span class="gpr"><b class="num">${p ? n(p.price) + ' BP' : '-'}</b><small>지금 가격</small></span></a>`; }).join('')}</div>
    <ol class="gd-steps">
      ${step(1, '로그인', '<p>붐스닥 탭에서 <b>디스코드로 로그인</b>. 한 번 하면 그 브라우저에서 30일 동안 유지돼요.</p>')}
      ${step(2, '사고팔기', `<p>종목을 눌러 <b>사기 / 팔기</b>. 최소 ${cfg.minSh}주, 1주 단위로 24시간 언제든 거래해요.</p>`)}
      ${step(3, `가격은 ${cfg.lev}배로 움직여요`, `<p>솔랭 점수가 오르내리면 가격은 그 <b>${cfg.lev}배</b>로 움직여요. 한 판 이기면 +${n(20 * cfg.lev)} BP쯤, 지면 -${n(20 * cfg.lev)} BP쯤. 가격은 1분마다 새로 확인해요.</p>`)}
    </ol>
    <div class="gd-warn good"><b>🔻 인버스 종목</b><span>이름에 <b>인버스</b>가 붙은 종목은 거꾸로 움직여요. 솔랭 점수가 <b>내려가면 가격이 오르고</b>, 올라가면 가격이 내려가요 (같은 ${cfg.lev}배). 인버스는 점수가 많이 <b>오르면</b> 청산돼요.</span></div>
    <div class="gd-warn"><b>🔴 게임 중에는 거래 정지</b><span>그 종목의 계정이 솔랭 게임을 시작하면 <b>시작 5분까지만</b> 사고팔 수 있어요. 그 뒤로는 게임이 끝나 가격이 바뀔 때까지 그 종목과 인버스 거래가 멈춰요. 미리 사 두는 건 게임 시작 전에!</span></div>
    <div class="gd-warn"><b>⏰ 게임 중에는 예약</b><span>거래가 멈춘 동안에는 <b>예약 사기 · 예약 팔기</b>를 넣어 둘 수 있어요. 게임이 끝나 가격이 바뀌면 <b>그 새 가격</b>으로 자동으로 체결돼요 (예약할 때 보던 가격이 아니에요). 가격 조건(예: 1주 2,300 BP <b>이하</b>일 때만 · <b>이상</b>일 때만)을 적으면 게임이 끝났을 때 가격이 맞아야 체결되고, 안 맞으면 다음 게임이 끝날 때 다시 봐요. 예약은 <b>넣은 날 밤 12시</b>에 끝나요. 한 종목에 예약은 하나, 체결 전에는 취소할 수 있고, 그때 BP가 모자라면 예약은 실패해요.</span></div>
    <div class="gd-warn"><b>💥 청산 주의</b><span>가격이 0이 되면 그 종목을 가진 모두의 주식이 <b>사라져요</b>. 종목 화면에 "솔랭 점수가 몇 점 더 떨어지면 청산"이 항상 나와요.</span></div>
    <div class="gd-warn good"><b>💬 종목토론방</b><span>종목 화면마다 토론방이 있어요. 읽기는 누구나, 쓰기는 로그인한 등록 선수만(200자). 그 종목을 가진 사람은 이름 옆에 <b>N주 주주</b>가 붙어요. 내 글은 내가 지울 수 있어요.</span></div>
    <div class="gd-warn good"><b>📈 붐스닥 큰손</b><span>투자로 가장 많이 번 사람은 개인 전적에 <b>붐스닥 큰손</b> 칭호가 붙어요. 1등이 바뀌면 칭호도 넘어가요.</span></div>
    ${shot('chart', '종목 화면 예시 (그래프는 예시 기록이에요)')}
    <p class="gd-note">BP는 재미로 하는 가상의 포인트이고 실제 돈과는 아무 관계가 없어요.</p>
    <a class="${C.btn('primary')}" href="#/gspi">붐스닥 가보기</a>
  </section>

  <section class="card gd" id="gd-late"><h2>💸 7. 지각비</h2>
    <p class="sub">약속에 늦으면 내기로 한 돈을 사이트에서 같이 기록해요.</p>
    <ol class="gd-steps">
      ${step(1, '제보하기', '<p><b>내전 → 지각비</b>에서 <b>🚨 지각 제보하기</b>. 내전이면 전적에서 그 판을 고르고, 모임이면 모임 이름과 날짜를 적어요. 늦은 사람 · 온라인/오프라인 · 몇 분 늦었는지를 넣고, 인증 스크린샷(디스코드 접속 시각 등)을 붙여요. 디스코드 로그인한 등록 선수만 제보할 수 있고, 내가 늦었으면 자수도 돼요.</p>')}
      ${step(2, '관리자 확인', '<p>관리자가 확인해서 <b>확정 · 봐주기(0원) · 거절</b> 중에 골라요. 확인 전에는 제보한 사람이 취소할 수 있어요.</p>')}
      ${step(3, '장부', '<p><b>장부</b>에서 누가 얼마 내야 하는지 보여요. 돈을 내면 관리자가 <b>💰 냈어요</b>로 표시해요.</p>')}
    </ol>
    <div class="gd-warn good"><b>요금표</b><span>온라인: 첫 5분 2,000원 → 10분까지 3,000원 → 그 뒤 4,500원.<br>오프라인: 첫 15분 1,000원(거리에 따라 봐드려요) → 30분까지 3,000원 → 그 뒤 4,500원.</span></div>
    <a class="${C.btn('primary')}" href="#/late">지각비 가보기</a>
  </section>`;
}
