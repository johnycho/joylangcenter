import SnowballPlay from './SnowballPlay';
import {useEffect, useRef, useState} from 'react';
import styles from './styles.module.css';
import './decor.css';
import {pickSeason, type Decoration, type Season} from './seasons';

type Particle = {x: number; y: number; r: number; depth: number; vy: number; sway: number; phase: number; spin: number; angle: number; glyph: string};

const DEFAULT_DENSITY = {snow: 30, glyph: 14};
const DEFAULT_SIZE = {snow: [1.5, 4.5] as [number, number], glyph: [16, 24] as [number, number]};
const DEFAULT_SPEED = {snow: [18, 48] as [number, number], glyph: [25, 50] as [number, number]};
/** 화면이 아주 커도 이 수를 넘기지 않는다(성능) */
const MAX_PARTICLES = 120;

const rand = (a: number, b: number) => a + Math.random() * (b - a);

function makeParticle(s: Season, w: number, h: number, anywhere: boolean): Particle {
  const kind = s.effect ?? 'snow';
  const [r0, r1] = s.size ?? DEFAULT_SIZE[kind];
  const [v0, v1] = s.speed ?? DEFAULT_SPEED[kind];
  const glyphs = s.glyphs ?? ['❄️'];
  // depth 0 = 멀리(작고 느리고 흐림), 1 = 가까이(크고 빠르고 또렷). 먼 눈이 더 많게
  const depth = Math.pow(Math.random(), 1.6);
  const r = r0 + (r1 - r0) * depth;
  return {
    x: rand(0, w),
    y: anywhere ? rand(-h * 0.1, h) : -r * 4,
    r,
    depth,
    vy: (v0 + (v1 - v0) * depth) * rand(0.85, 1.15),
    sway: rand(6, 22) * (0.5 + depth),
    phase: rand(0, Math.PI * 2),
    spin: kind === 'glyph' ? rand(-0.8, 0.8) : 0,
    angle: rand(0, Math.PI * 2),
    glyph: glyphs[Math.floor(Math.random() * glyphs.length)] ?? '❄️',
  };
}

/** 눈송이 하나: 가운데는 하얗고 가장자리로 갈수록 부드럽게 사라지는 원. 흰 배경에서도 보이게 가장자리에 옅은 푸른 회색 */
function drawFlake(ctx: CanvasRenderingContext2D, x: number, y: number, p: Particle, base: number) {
  const R = p.r * 1.8;
  const g = ctx.createRadialGradient(x, y, 0, x, y, R);
  const a = base * (0.35 + 0.65 * p.depth);
  g.addColorStop(0, `rgba(255,255,255,${a})`);
  g.addColorStop(0.45, `rgba(255,255,255,${a * 0.9})`);
  g.addColorStop(0.75, `rgba(200,214,232,${a * 0.45})`);
  g.addColorStop(1, 'rgba(200,214,232,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, R, 0, Math.PI * 2);
  ctx.fill();
}

/** 장식 하나를 요소에 붙이고, 떼는 함수를 돌려준다 */
function attach(el: HTMLElement, d: Decoration, glyph: string, i: number): () => void {
  const span = document.createElement('span');
  span.className = `season-decor season-decor--${d.place}${d.hideOnMobile ? ' season-decor--desktop' : ''}`;
  span.setAttribute('aria-hidden', 'true');
  span.textContent = glyph;
  if (d.size) span.style.fontSize = d.size;
  if (d.tilt) span.style.setProperty('--tilt', `${i % 2 === 0 ? d.tilt : -d.tilt}deg`);
  span.style.setProperty('--delay', `${(i % 5) * -0.7}s`);
  let restore = () => {};
  if (d.place !== 'after' && getComputedStyle(el).position === 'static') {
    const prev = el.style.position;
    el.style.position = 'relative';
    restore = () => (el.style.position = prev);
  }
  el.appendChild(span);
  return () => {
    span.remove();
    restore();
  };
}

/**
 * 시즌 테마(홈 화면). 시즌 목록(seasons.ts)에서 오늘에 맞는 시즌을 골라
 * 화면 곳곳에 장식을 얹고, 내리는 효과가 있으면 투명한 캔버스에 그린다(클릭은 통과).
 * html 에 data-season 을 달아 decor.css 의 시즌 전용 CSS 장식이 켜지게 한다.
 * 움직임 줄이기 설정이면 내리는 효과와 흔들림은 빼고 장식만 둔다. 탭이 보이지 않으면 멈춘다.
 */
export default function SeasonalTheme() {
  const ref = useRef<HTMLCanvasElement>(null);
  const [season, setSeason] = useState<Season | null>(null);
  const [motion, setMotion] = useState(true);

  useEffect(() => {
    setMotion(!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    setSeason(pickSeason(new Date()));
  }, []);

  // 장식
  useEffect(() => {
    if (!season) return;
    const root = document.documentElement;
    root.dataset.season = season.id;
    if (season.winter) root.dataset.winter = '';
    const undo: (() => void)[] = [];
    for (const d of season.decorations ?? []) {
      const every = Math.max(1, d.every ?? 1);
      let n = 0;
      document.querySelectorAll<HTMLElement>(d.at).forEach((el, idx) => {
        if (idx % every !== 0) return;
        undo.push(attach(el, d, d.glyphs[n % d.glyphs.length] ?? '', n));
        n++;
      });
    }
    return () => {
      undo.forEach((f) => f());
      delete root.dataset.season;
      delete root.dataset.winter;
    };
  }, [season]);

  // 내리는 효과
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!season?.effect || !motion || !canvas || !ctx) return;
    const kind = season.effect;

    let w = 0;
    let h = 0;
    let particles: Particle[] = [];
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const target = Math.min(MAX_PARTICLES, Math.round(((w * h) / 1_000_000) * (season.density ?? DEFAULT_DENSITY[kind])));
      if (particles.length > target) particles = particles.slice(0, target);
      while (particles.length < target) particles.push(makeParticle(season, w, h, true));
    };
    resize();
    window.addEventListener('resize', resize);

    const base = season.opacity ?? 0.9;
    let raf = 0;
    let last = performance.now();
    let t = 0;
    const frame = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      t += dt;
      // 바람: 아주 느리게 방향과 세기가 바뀐다
      const wind = Math.sin(t * 0.13) * 10 + Math.sin(t * 0.37) * 4;
      ctx.clearRect(0, 0, w, h);
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i]!;
        p.y += p.vy * dt;
        p.x += wind * (0.3 + p.depth) * dt;
        p.angle += p.spin * dt;
        if (p.x < -40) p.x += w + 80;
        else if (p.x > w + 40) p.x -= w + 80;
        const x = p.x + Math.sin(t * (0.5 + p.depth * 0.6) + p.phase) * p.sway;
        if (p.y - p.r * 4 > h) {
          particles[i] = makeParticle(season, w, h, false);
          continue;
        }
        if (kind === 'snow') {
          drawFlake(ctx, x, p.y, p, base);
        } else {
          ctx.save();
          ctx.globalAlpha = base * (0.6 + 0.4 * p.depth);
          ctx.translate(x, p.y);
          ctx.rotate(Math.sin(p.angle) * 0.6);
          ctx.font = `${p.r}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(p.glyph, 0, 0);
          ctx.restore();
        }
      }
      raf = requestAnimationFrame(frame);
    };

    const start = () => {
      cancelAnimationFrame(raf);
      last = performance.now();
      raf = requestAnimationFrame(frame);
    };
    const onVisibility = () => (document.hidden ? cancelAnimationFrame(raf) : start());
    document.addEventListener('visibilitychange', onVisibility);
    start();

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [season, motion]);

  if (season?.winter) {
    // 눈송이마다 시작 위치와 주기를 분산하고 프레임마다 다시 그리지 않는다.
    return (
      <>
        <SnowballPlay />
        <div className={styles.snowfall} aria-hidden="true">
          {Array.from({length: 12}, (_, i) => {
            const duration = 16 + (i * 3) % 10;
            // 가로 위치와 낙하 진행률의 반복 주기를 달리해 눈이 줄지어 보이지 않게 한다.
            const phase = ((i + 1) * 0.618034) % 1;
            return (
              <span key={i} style={{
                left: `${(i * 37 + 3) % 100}%`,
                fontSize: 16 + (i * 7) % 11,
                opacity: 0.42 + (i % 5) * 0.09,
                animationDuration: `${duration}s, ${duration / 4}s`,
                animationDelay: `-${phase * duration}s`,
              }}>❄️</span>
            );
          })}
        </div>
      </>
    );
  }
  if (!season?.effect || !motion) return null;
  return <canvas ref={ref} className={styles.canvas} aria-hidden="true" data-season={season.id} />;
}
