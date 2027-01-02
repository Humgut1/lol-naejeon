// 슬래시 명령어 정의 (봇의 /register 와 register.mjs 가 같이 써요)
export function buildCommands(rulesets) {
  const choices = (list) => list.map((v) => (Array.isArray(v) ? { name: v[0], value: v[1] } : { name: v, value: v }));
  const POSC = choices([['탑', 'TOP'], ['정글', 'JGL'], ['미드', 'MID'], ['원딜', 'ADC'], ['서폿', 'SUP']]);
  return [
    { name: '내전', description: '참가자를 골라 팀을 짜요', options: [
      { type: 3, name: '룰', description: '어떤 룰로 할까요? (기본: 일반 내전)', choices: rulesets.map((r) => ({ name: `${r.emoji} ${r.name}`, value: r.id })) }] },
    { name: '모집', description: '내전 참가자를 모아요 (선착순 10명, 나머지는 대기)', options: [
      { type: 3, name: '시간', description: '예: 오늘 10시' },
      { type: 3, name: '룰', description: '어떤 룰로 할까요? (기본: 일반 내전)', choices: rulesets.map((r) => ({ name: `${r.emoji} ${r.name}`, value: r.id })) }] },
    { name: '리플레이', description: '경기 리플레이를 올릴 수 있는 링크를 받아요 (나에게만 보여요)' },
    { name: '등록', description: '내전 선수로 등록하거나 정보를 수정해요', options: [
      { type: 3, name: '주포지션', description: '주 포지션', required: true, choices: POSC },
      { type: 3, name: '부포지션', description: '부 포지션', required: true, choices: POSC },
      { type: 3, name: '롤닉네임', description: '이름#태그 — 넣으면 티어와 주 챔피언을 자동으로 불러와요' },
      { type: 3, name: '부캐1', description: '부캐 롤닉네임 (이름#태그). 그 계정으로 한 내전도 내 기록으로 들어가요. 지우려면 "없음"' },
      { type: 3, name: '부캐2', description: '두 번째 부캐 롤닉네임 (이름#태그). 지우려면 "없음"' },
      { type: 3, name: '티어', description: '직접 고르면 자동 조회보다 우선해요 (롤닉네임이 없으면 필수)', choices: choices(['아이언', '브론즈', '실버', '골드', '플래티넘', '에메랄드', '다이아', '마스터', '그랜드마스터', '챌린저']) },
      { type: 3, name: '이름', description: '사이트에 보일 이름 (기본: 서버 닉네임)' },
      { type: 6, name: '대상', description: '다른 사람을 대신 등록할 때' }] },
    { name: '질문', description: '내전 전적 · 통계 · 레이팅 · 붐스닥 · 지각비를 말로 물어봐요', options: [
      { type: 3, name: '내용', description: '예: 이번 주에 누가 제일 많이 이겼어? / 나랑 김동현 맞라인 누가 이겨?', required: true, max_length: 200 }] },
    { name: '관리자', description: '붐스닥 · 포인트 관리자 페이지를 열어요 (관리자만)' },
    { name: '설명서', description: '내전 도우미 사용 설명서 페이지 링크를 올려요' },
    { name: '랭킹', description: '내전 승수 상위 10명', options: [
      { type: 3, name: '종류', description: '기본: 협곡', choices: choices([['협곡', 'sr'], ['칼바람', 'aram']]) }] },
  ];
}
