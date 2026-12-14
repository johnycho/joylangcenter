import ExecutionEnvironment from '@docusaurus/ExecutionEnvironment';

/**
 * 평가·검사 페이지의 검사 카드로 바로 들어오면(예: 홈 슬라이더 카드 → /docs/assessment#selsi)
 * 그 카드를 화면 가운데로 스크롤하고 잠깐 하이라이트한다(전역 CSS는 custom.css의 .assess-card.is-flash).
 * 사이트 안 이동(history.push)에서는 :target이 갱신되지 않아 라우트 변경 시점에 직접 처리한다.
 */

function highlight(hash: string) {
  const el = hash ? document.getElementById(decodeURIComponent(hash.slice(1))) : null;
  if (!el || !el.classList.contains('assess-card')) return;
  el.scrollIntoView({block: 'center', behavior: 'smooth'});
  el.classList.remove('is-flash');
  void el.offsetWidth; // 같은 카드로 다시 들어와도 애니메이션이 처음부터 돌게 리플로우
  el.classList.add('is-flash');
  el.addEventListener('animationend', () => el.classList.remove('is-flash'), {once: true});
}

// 라우트 전환 후(초기 진입 포함) 실행. Docusaurus의 해시 스크롤이 끝난 뒤에 가운데로 다시 맞춘다
export function onRouteDidUpdate({location}: {location: Location}) {
  if (!ExecutionEnvironment.canUseDOM || !location.hash) return;
  setTimeout(() => highlight(location.hash), 150);
}
