/**
 * 홈 화면 시즌 테마 목록.
 *
 * 새 시즌은 SEASONS 에 한 줄 더하면 된다: 기간(월-일, 한국 시간), 내리는 효과(없어도 됨), 화면 곳곳의 장식(decorations).
 * 장식은 "어느 자리(CSS 선택자)에 무엇을 어디에" 만 적는다. 그 시즌에만 쓸 CSS 장식(예: 카드 위 눈)은
 * decor.css 에 html[data-season='<id>'] 로 시작하는 규칙으로 더한다.
 * 기간이 겹치면 목록에서 앞에 있는 시즌이 이긴다. 연말→연초처럼 해를 넘기는 기간(start > end)도 된다.
 */

/** 효과 종류. snow = 부드러운 흰 점이 흔들리며 내림, glyph = 이모지가 천천히 떠다니며 내림 */
export type EffectKind = 'snow' | 'glyph';

/**
 * 화면 곳곳에 얹는 장식 하나.
 * at 에 맞는 요소마다(every 개에 하나) glyphs 를 차례로 돌려 가며 하나씩 붙인다.
 */
export type Decoration = {
  /** 장식을 붙일 요소의 CSS 선택자 */
  at: string;
  /** 붙일 이모지. 요소마다 차례로 돌아가며 쓴다 */
  glyphs: string[];
  /** after = 글자 뒤에 이어서, top-right·top-left = 요소의 위 모서리 빈 곳에 */
  place: 'after' | 'top-right' | 'top-left';
  /** 글자 크기(CSS 값). 기본 after 1.1em, 모서리 clamp(34px, 4.6vw, 60px) */
  size?: string;
  /** n 개 요소마다 하나만(기본 1 = 모두) */
  every?: number;
  /** 기울기(도). 요소마다 부호를 번갈아 쓴다 */
  tilt?: number;
  /** 휴대폰 폭(700px 이하)에서 숨김 */
  hideOnMobile?: boolean;
};

export type Season = {
  id: string;
  /** 사람이 읽는 이름(주석용) */
  name: string;
  /** 'MM-DD' 시작일(포함) */
  start: string;
  /** 'MM-DD' 종료일(포함) */
  end: string;
  /** 배너·카드·장면과 눈송이·눈싸움을 함께 쓰는 겨울 테마 */
  winter?: boolean;
  /** 내리는 효과. 없으면 장식만 */
  effect?: EffectKind;
  /** glyph 효과에 쓸 이모지. 무작위로 고른다 */
  glyphs?: string[];
  /** snow 효과 색(기본 흰색) */
  color?: string;
  /** 화면 100만 픽셀당 입자 수(기본 snow 30, glyph 14). 모바일에서도 같은 밀도 */
  density?: number;
  /** 입자 크기 범위(px) */
  size?: [number, number];
  /** 떨어지는 속도 범위(px/초) */
  speed?: [number, number];
  /** 입자 불투명도(0~1, 기본 0.9) */
  opacity?: number;
  /** 화면 곳곳의 장식 */
  decorations?: Decoration[];
};

/** 홈 화면에서 자주 쓰는 장식 자리 */
const AT = {
  heroTitle: '[class*="heroTitle"]',
  eyebrow: '.joyHome .eyebrow',
  /** 섹션 머리의 오른쪽 위 빈 곳(칼럼·지역 섹션은 오른쪽에 버튼·지도가 있어 뺀다) */
  sectionCorner: '.joyHome section.sec:not(.col):not(.area) > .wrap',
};

/** 시즌마다 같은 자리에 이모지만 바꿔 쓰는 기본 장식 */
function decorSet(hero: string, labels: string[], corners: string[]): Decoration[] {
  return [
    {at: AT.heroTitle, glyphs: [hero], place: 'after', size: '0.8em'},
    {at: AT.eyebrow, glyphs: labels, place: 'after'},
    {at: AT.sectionCorner, glyphs: corners, place: 'top-right', every: 2, tilt: 12, hideOnMobile: true},
  ];
}

export const SEASONS: Season[] = [
  {
    id: 'christmas',
    name: '크리스마스',
    start: '12-01',
    end: '12-26',
    winter: true,
  },
  {
    id: 'newyear',
    name: '새해·겨울',
    start: '12-27',
    end: '01-31',
    winter: true,
  },
  {
    id: 'spring',
    name: '벚꽃',
    start: '03-28',
    end: '04-15',
    effect: 'glyph',
    glyphs: ['🌸'],
    density: 14,
    size: [14, 22],
    speed: [25, 55],
    decorations: decorSet('🌸', ['🌸'], ['🌸', '🌷']),
  },
  {
    id: 'autumn',
    name: '가을 단풍',
    start: '10-01',
    end: '10-19',
    effect: 'glyph',
    glyphs: ['🍁', '🍂'],
    density: 10,
    size: [16, 24],
    speed: [30, 60],
    decorations: decorSet('🍁', ['🍁', '🍂'], ['🍁', '🌰']),
  },
  {
    id: 'halloween',
    name: '할로윈',
    start: '10-20',
    end: '10-31',
    effect: 'glyph',
    glyphs: ['🎃', '👻', '🦇', '🍬'],
    density: 10,
    size: [18, 28],
    speed: [20, 45],
    decorations: decorSet('🎃', ['🎃', '👻', '🦇', '🍬'], ['🎃', '🕸️', '👻', '🦇']),
  },
];

/** 한국 시간 기준 'MM-DD' */
export function koreaMonthDay(now: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', {timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit'}).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('month')}-${get('day')}`;
}

/** md('MM-DD') 가 start~end(포함) 안인지. 해를 넘기는 기간도 된다 */
export function inRange(md: string, start: string, end: string): boolean {
  return start <= end ? md >= start && md <= end : md >= start || md <= end;
}

export function pickSeason(now: Date, seasons: Season[] = SEASONS): Season | null {
  const md = koreaMonthDay(now);
  return seasons.find((s) => inRange(md, s.start, s.end)) ?? null;
}
