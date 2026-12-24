import {useEffect, useRef} from 'react';
import styles from './snowball.module.css';

export default function SnowballPlay() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const section = document.querySelector('.joyHome .proc');
    const surface = canvas.current;
    if (!section || !surface || !window.IntersectionObserver) return;

    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let near = false;
    let visible = false;
    let pending = false;
    let disposed = false;
    let play: ReturnType<typeof import('./snowballScene').createSnowballScene>;
    const sync = () => {
      const enabled = !motion.matches && !document.hidden;
      if (near && enabled && !pending && !play) {
        pending = true;
        import('./snowballScene').then(({createSnowballScene}) => {
          if (disposed) return;
          play = createSnowballScene(surface);
          sync();
        }).catch(() => { surface.hidden = true; });
      }
      play?.setActive(visible, enabled);
    };
    const preload = new IntersectionObserver(([entry]) => {
      near = !!entry?.isIntersecting;
      sync();
    }, {rootMargin: '360px'});
    const observer = new IntersectionObserver(([entry]) => {
      visible = !!entry?.isIntersecting && entry.intersectionRatio >= 0.25;
      sync();
    }, {threshold: 0.25});
    preload.observe(section);
    observer.observe(section);
    motion.addEventListener('change', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      disposed = true;
      preload.disconnect();
      observer.disconnect();
      motion.removeEventListener('change', sync);
      document.removeEventListener('visibilitychange', sync);
      play?.dispose();
    };
  }, []);
  return <canvas ref={canvas} className={styles.play} aria-hidden="true" hidden/>;
}
