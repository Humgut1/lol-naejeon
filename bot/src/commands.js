// 슬래시 명령어 정의 (봇의 /register 와 register.mjs 가 같이 써요)
export function buildCommands(rulesets) {
  const choices = (list) => list.map((v) => (Array.isArray(v) ? { name: v[0], value: v[1] } : { name: v, value: v }));
  const POSC = choices([['탑', 'TOP'], ['정글', 'JGL'], ['미드', 'MID'], ['원딜', 'ADC'], ['서폿', 'SUP']]);
  return [
    { name: '내전', description: '참가자를 골라 팀을 짜요', options: [
      { type: 3, name: '룰', description: '어떤 룰로 할까요? (기본: 일반 내전)', choices: rulesets.map((r) => ({ name: `${r.emoji} ${r.name}`, value: r.id })) }] },
    { name: '등록', description: '내전 선수로 등록하거나 정보를 수정해요', options: [
      { type: 3, name: '티어', description: '현재 티어', required: true, choices: choices(['아이언', '브론즈', '실버', '골드', '플래티넘', '에메랄드', '다이아', '마스터']) },
      { type: 3, name: '주포지션', description: '주 포지션', required: true, choices: POSC },
      { type: 3, name: '부포지션', description: '부 포지션', required: true, choices: POSC },
      { type: 3, name: '이름', description: '사이트에 보일 이름 (기본: 서버 닉네임)' },
      { type: 3, name: '롤닉네임', description: '롤 닉네임#태그 (나중에 스크린샷 인식에 써요)' },
      { type: 6, name: '대상', description: '다른 사람을 대신 등록할 때' }] },
    { name: '랭킹', description: '내전 승수 상위 10명', options: [
      { type: 3, name: '종류', description: '기본: 협곡', choices: choices([['협곡', 'sr'], ['칼바람', 'aram']]) }] },
  ];
}
