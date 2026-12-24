/**
 * 시즌 장면: 한 요소(보통 상단 배너) 안에 통째로 깔리는 그림·움직임.
 * 이름 → HTML(정적 문자열, 사용자 입력 없음). 모양과 움직임은 decor.css 의 .season-scene--<이름>.
 */

/** 눈 덮인 산타마을: 집(지붕에 눈, 불 켜진 창), 전나무, 굴뚝 연기. 아래 가장자리에 깔린다 */
const VILLAGE = `
<svg viewBox="0 0 1200 130" preserveAspectRatio="xMidYMax slice" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="sv-snow" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#e6eef8"/>
    </linearGradient>
    <radialGradient id="sv-glow" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#ffd27a" stop-opacity="0.9"/><stop offset="1" stop-color="#ffd27a" stop-opacity="0"/>
    </radialGradient>
    <g id="sv-pine">
      <path d="M0 -46 L13 -22 L7 -22 L18 -4 L-18 -4 L-7 -22 L-13 -22 Z" fill="#2f5d46"/>
      <path d="M0 -46 L6 -35 L2 -33 L-3 -36 L-6 -35 Z M-7 -22 L-2 -19 L4 -22 L10 -18 L13 -22 L7 -22 L0 -24 Z M-18 -4 L-10 -7 L-3 -4 L5 -8 L12 -4 L18 -4 Z" fill="#fff"/>
      <rect x="-2.5" y="-4" width="5" height="7" fill="#5b3a1e"/>
    </g>
  </defs>
  <!-- 먼 언덕 -->
  <path d="M0 88 Q150 60 300 82 T600 78 T900 74 T1200 84 V130 H0 Z" fill="#dfe8f3"/>
  <!-- 전나무(뒤) -->
  <use href="#sv-pine" transform="translate(70 92) scale(0.9)"/>
  <use href="#sv-pine" transform="translate(395 88) scale(0.8)"/>
  <use href="#sv-pine" transform="translate(760 86) scale(0.95)"/>
  <use href="#sv-pine" transform="translate(1135 90) scale(0.85)"/>
  <!-- 집 1 -->
  <g transform="translate(150 70)">
    <rect x="0" y="18" width="70" height="34" fill="#a5643a"/>
    <path d="M-8 20 L35 -10 L78 20 Z" fill="#7c3f24"/>
    <path d="M-10 21 Q-2 14 8 16 L35 -12 L62 16 Q72 14 80 21 Q70 18 62 20 L35 -6 L8 20 Q0 18 -10 21 Z" fill="url(#sv-snow)"/>
    <rect x="48" y="-6" width="9" height="16" fill="#6b3a22"/><rect x="46" y="-9" width="13" height="5" rx="2" fill="#fff"/>
    <circle cx="20" cy="33" r="12" fill="url(#sv-glow)"/><rect x="13" y="27" width="14" height="12" rx="1.5" fill="#ffd27a"/>
    <path d="M20 27 V39 M13 33 H27" stroke="#a5643a" stroke-width="1.5"/>
    <rect x="40" y="30" width="14" height="22" rx="1.5" fill="#5b2f18"/>
  </g>
  <!-- 집 2(큰 집, 산타의 집) -->
  <g transform="translate(520 56)">
    <rect x="0" y="22" width="110" height="44" fill="#b9472f"/>
    <path d="M-10 24 L55 -18 L120 24 Z" fill="#7a2a1c"/>
    <path d="M-12 25 Q-2 17 10 20 L55 -20 L100 20 Q112 17 122 25 Q110 21 100 24 L55 -13 L10 24 Q-2 21 -12 25 Z" fill="url(#sv-snow)"/>
    <rect x="80" y="-8" width="11" height="20" fill="#6b2a1a"/><rect x="78" y="-12" width="15" height="6" rx="2" fill="#fff"/>
    <circle cx="25" cy="42" r="14" fill="url(#sv-glow)"/><rect x="16" y="35" width="18" height="15" rx="2" fill="#ffd27a"/>
    <circle cx="85" cy="42" r="14" fill="url(#sv-glow)"/><rect x="76" y="35" width="18" height="15" rx="2" fill="#ffd27a"/>
    <path d="M25 35 V50 M16 42.5 H34 M85 35 V50 M76 42.5 H94" stroke="#b9472f" stroke-width="1.6"/>
    <rect x="46" y="38" width="18" height="28" rx="2" fill="#4a1f12"/>
    <circle cx="55" cy="30" r="6" fill="none" stroke="#2f5d46" stroke-width="3"/><circle cx="55" cy="25" r="1.6" fill="#d33"/>
  </g>
  <!-- 집 3 -->
  <g transform="translate(860 72)">
    <rect x="0" y="16" width="60" height="32" fill="#c98a4b"/>
    <path d="M-7 18 L30 -8 L67 18 Z" fill="#8a5a2b"/>
    <path d="M-9 19 Q-1 13 8 15 L30 -10 L52 15 Q61 13 69 19 Q60 16 52 18 L30 -4 L8 18 Q-1 16 -9 19 Z" fill="url(#sv-snow)"/>
    <circle cx="30" cy="30" r="11" fill="url(#sv-glow)"/><rect x="23" y="24" width="14" height="12" rx="1.5" fill="#ffd27a"/>
    <path d="M30 24 V36 M23 30 H37" stroke="#c98a4b" stroke-width="1.5"/>
  </g>
  <!-- 전나무(앞) -->
  <use href="#sv-pine" transform="translate(255 108) scale(1.15)"/>
  <use href="#sv-pine" transform="translate(470 110) scale(1.25)"/>
  <use href="#sv-pine" transform="translate(690 108) scale(1.1)"/>
  <use href="#sv-pine" transform="translate(965 110) scale(1.2)"/>
  <use href="#sv-pine" transform="translate(1040 112) scale(0.9)"/>
  <!-- 눈 쌓인 땅 -->
  <path d="M0 108 Q100 98 200 106 T400 104 T600 108 T800 102 T1000 106 T1200 102 V130 H0 Z" fill="url(#sv-snow)"/>
</svg>`;

/** 루돌프가 끄는 산타 썰매: 배너 위를 가끔 가로질러 날아간다 */
const SLEIGH = `
<div class="season-sleigh">
  <span class="season-sleigh__deer season-sleigh__deer--rudolph">🦌<i class="season-sleigh__nose"></i></span>
  <span class="season-sleigh__deer">🦌</span>
  <span class="season-sleigh__sled">🛷<span class="season-sleigh__santa">🎅</span></span>
</div>`;

export const SCENES: Record<string, string> = {
  village: VILLAGE,
  sleigh: SLEIGH,
};
