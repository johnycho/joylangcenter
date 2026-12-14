import React, {useEffect, useState} from 'react';
import Link from '@docusaurus/Link';
import {useLocation} from '@docusaurus/router';
import styles from './PromoPopup.module.css';

// 홍보 팝업 설정 — until을 넣으면 그 시각 이후엔 자동으로 뜨지 않는다. 새 홍보는 이 객체만 바꾸면 된다(id 변경 필수).
const PROMO = {
  id: 'joy-news-20261210',
  until: null as string | null, // 노출 마감 시각(예: '2027-01-04T00:00:00+09:00'). null이면 기간 제한 없음
  image: '/img/blog/joy-news-20261210-1.png',
  alt: '조이 뉴스 · 26년 12월 새로운 소식 · 박지유 선생님 환영해요',
  badge: '2027년 1월',
  title: '신규 선생님 & 토요일 수업 안내',
  href: '/blog/joy-news-20261210',
  cta: '자세히 보기',
  planTitle: '조이의 새로운 소식',
  // 요약 줄 — href가 있으면 value가 그 페이지 링크, highlight가 있으면 빨간 강조 뱃지로 붙는다
  rows: [
    {label: '신규', value: '박지유 언어재활사', href: '/docs/therapist/slp-jiyu-park'},
    {label: '전문', value: '영유아 언어발달, 읽기·쓰기, 난독 중재'},
    {label: '확대', value: '한글·영어 난독 프로그램 1월 OPEN 예정'},
    {label: '토요일', value: '1월 수업', highlight: '대기 접수 중'},
  ] as {label: string; value: string; href?: string; highlight?: string}[],
  tableTitle: '수업 시간 (2027년 1월 4일(월)부터)',
  table: {
    head: ['구분', '수업 시간'],
    rows: [
      ['화요일~금요일', '09:00~18:30'],
      ['토요일', '09:30~15:00'],
    ],
  },
};

const HIDE_KEY = `joy:popup:${PROMO.id}:hideDate`; // localStorage — 오늘 하루 보지 않기

const yyyymmdd = () => {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
};

function shouldShow(pathname: string): boolean {
  if (PROMO.until && Date.now() >= new Date(PROMO.until).getTime()) return false;
  if (pathname.replace(/\/+$/, '') === PROMO.href) return false; // 안내 글 자체에선 띄우지 않음
  try {
    if (localStorage.getItem(HIDE_KEY) === yyyymmdd()) return false;
  } catch (_) {}
  return true;
}

export default function PromoPopup() {
  const {pathname} = useLocation();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!shouldShow(pathname)) return;
    const t = setTimeout(() => setOpen(true), 600);
    return () => clearTimeout(t);
    // 첫 진입 시에만 판단 (페이지 이동마다 다시 띄우지 않음)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // 닫기는 기록하지 않는다 — 새로고침·재방문 시 다시 뜨고, 사이트 내 페이지 이동 중에만 다시 안 뜸
  const close = () => setOpen(false);

  const hideToday = () => {
    try {
      localStorage.setItem(HIDE_KEY, yyyymmdd());
    } catch (_) {}
    close();
  };

  if (!open) return null;

  return (
    <div className={styles.backdrop} onClick={close}>
      <div
        className={styles.popup}
        role="dialog"
        aria-modal="true"
        aria-labelledby="promo-popup-title"
        onClick={(e) => e.stopPropagation()}>
        <button type="button" className={styles.x} onClick={close} aria-label="팝업 닫기">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
        <Link to={PROMO.href} onClick={close} className={styles.imageLink}>
          <img src={PROMO.image} alt={PROMO.alt} className={styles.image} />
        </Link>
        <div className={styles.body}>
          <div className={styles.heading}>
            <span className={styles.badge}>{PROMO.badge}</span>
            <strong id="promo-popup-title" className={styles.title}>{PROMO.title}</strong>
          </div>
          <div className={styles.plan}>
            <span className={styles.planTitle}>{PROMO.planTitle}</span>
            {PROMO.rows.map((row) => (
              <div key={row.label} className={styles.planRow}>
                <span className={styles.planLabel}>{row.label}</span>
                {row.href ? (
                  <Link to={row.href} onClick={close} className={styles.rowLink}>{row.value}</Link>
                ) : (
                  <span>{row.value}</span>
                )}
                {row.highlight && <span className={styles.highlight}>{row.highlight}</span>}
              </div>
            ))}
            <span className={styles.planTitle}>{PROMO.tableTitle}</span>
            <table className={styles.timetable}>
              <thead>
                <tr>
                  {PROMO.table.head.map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {PROMO.table.rows.map((cells) => (
                  <tr key={cells[0]}>
                    {cells.map((c, i) => (
                      <td key={i}>{c}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className={styles.footer}>
          <Link to={PROMO.href} onClick={close} className={styles.cta}>
            {PROMO.cta}
          </Link>
          <div className={styles.footerButtons}>
            <button type="button" onClick={hideToday}>오늘 하루 보지 않기</button>
            <button type="button" onClick={close}>닫기</button>
          </div>
        </div>
      </div>
    </div>
  );
}
