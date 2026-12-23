import React, {useEffect, useRef, useState} from 'react';
import {AREA_PATHS, LAND_PATH, POINTS, WONJU_PARTS_PATH, WONJU_POINTS} from './serviceAreaPaths';
import styles from './ServiceAreaMap.module.css';

// 센터에서 찾아가는 지역. 라벨 위치(lx, ly)는 점 기준이고 서로 겹치지 않게 바깥쪽으로 둔다
const VISITS = [
  {key: 'hoengseong', name: '횡성', lx: 0.5, ly: -3, anchor: 'middle'},
  {key: 'pyeongchang', name: '평창', lx: 3, ly: -0.6, anchor: 'start'},
  {key: 'yeongwol', name: '영월', lx: 3, ly: 3.6, anchor: 'start'},
  {key: 'yeoju', name: '여주', lx: 0, ly: 6.4, anchor: 'middle'},
  {key: 'icheon', name: '이천', lx: 0, ly: 6.4, anchor: 'middle'},
  {key: 'yangpyeong', name: '양평', lx: 0, ly: -3, anchor: 'middle'},
  {key: 'jecheon', name: '제천', lx: 3, ly: 2.6, anchor: 'start'},
  {key: 'chungju', name: '충주', lx: 0, ly: 6.4, anchor: 'middle'},
  {key: 'danyang', name: '단양', lx: 3, ly: 2.6, anchor: 'start'},
] as const;

/** 센터에서 목적지까지 위로 살짝 휘는 곡선 */
function arc([x1, y1]: readonly [number, number], [x2, y2]: readonly [number, number]): string {
  const lift = Math.hypot(x2 - x1, y2 - y1) * 0.28;
  return `M${x1},${y1}Q${(x1 + x2) / 2},${(y1 + y2) / 2 - lift} ${x2},${y2}`;
}

// 그림 틀은 440x300. 왼쪽에 대한민국 전체(작게), 오른쪽에 찾아가는 지역을 확대한 원
const KOREA = {scale: 0.36, x: -13.6, y: 46}; // 지도 원본 좌표 → 틀 좌표
const FOCUS = {x: 251, y: 144}; // 확대해 보여 줄 곳의 중심 (지도 원본 좌표)
const LENS = {x: FOCUS.x * KOREA.scale + KOREA.x, y: FOCUS.y * KOREA.scale + KOREA.y, r: 26}; // 작은 지도에서 확대하는 범위
const ZOOM = {x: 302, y: 150, r: 132, scale: 1.84}; // 확대 원
const ZOOM_TRANSFORM = `translate(${ZOOM.x - FOCUS.x * ZOOM.scale} ${ZOOM.y - FOCUS.y * ZOOM.scale}) scale(${ZOOM.scale})`;

/** 작은 원(확대 범위)과 큰 원(확대 그림)을 잇는 바깥 접선 두 개의 끝점 */
function tangents(): [number, number, number, number][] {
  const base = Math.atan2(ZOOM.y - LENS.y, ZOOM.x - LENS.x);
  const spread = Math.acos((LENS.r - ZOOM.r) / Math.hypot(ZOOM.x - LENS.x, ZOOM.y - LENS.y));
  return [base + spread, base - spread].map((a) => [
    LENS.x + LENS.r * Math.cos(a),
    LENS.y + LENS.r * Math.sin(a),
    ZOOM.x + ZOOM.r * Math.cos(a),
    ZOOM.y + ZOOM.r * Math.sin(a),
  ]) as [number, number, number, number][];
}
const [T1, T2] = tangents();
const BEAM_FILL = `M${T1[0]},${T1[1]}L${T1[2]},${T1[3]}L${T2[2]},${T2[3]}L${T2[0]},${T2[1]}Z`;
const BEAM_LINES = `M${T1[0]},${T1[1]}L${T1[2]},${T1[3]}M${T2[0]},${T2[1]}L${T2[2]},${T2[3]}`;

/**
 * 홈 화면의 찾아가는 지역 지도.
 * 왼쪽 작은 대한민국 지도에서 찾아가는 지역을 원으로 표시하고, 화면에 들어오면 그 자리에서 확대 원이 커지며 나타난 뒤
 * 센터에서 각 지역으로 선이 그려진다.
 */
export default function ServiceAreaMap(): React.ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setSeen(true);
        io.disconnect();
      },
      {threshold: 0.45},
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const [hx, hy] = POINTS.home;
  return (
    <div ref={ref} className={`${styles.map} ${seen ? styles.in : ''}`}>
      <svg viewBox="0 0 440 300" role="img" aria-labelledby="serviceAreaTitle" xmlns="http://www.w3.org/2000/svg">
        <title id="serviceAreaTitle">조이 언어발달센터가 찾아가는 지역: 원주 전 지역, 횡성, 평창, 영월, 제천, 단양, 충주, 여주, 이천, 양평</title>
        {/* 지도 도형은 한 번만 넣고 작은 지도와 확대 원에서 같이 쓴다. 스타일 클래스는 여기 원본에 단다 */}
        <defs>
          <path id="serviceAreaLand" className={styles.land} d={LAND_PATH} />
          <g id="serviceAreaAreas" className={styles.areas}>
            <path className={styles.home} d={AREA_PATHS.wonju} />
            <path d={AREA_PATHS.hoengseong} />
            <path d={AREA_PATHS.pyeongchang} />
            <path d={AREA_PATHS.yeongwol} />
            <path d={AREA_PATHS.yeoju} />
            <path d={AREA_PATHS.icheon} />
            <path d={AREA_PATHS.yangpyeong} />
            <path d={AREA_PATHS.jecheon} />
            <path d={AREA_PATHS.chungju} />
            <path d={AREA_PATHS.danyang} />
          </g>
          <clipPath id="serviceAreaClip">
            <circle cx={ZOOM.x} cy={ZOOM.y} r={ZOOM.r} />
          </clipPath>
        </defs>

        {/* 대한민국 전체 (작게) */}
        <g transform={`translate(${KOREA.x} ${KOREA.y}) scale(${KOREA.scale})`}>
          <use href="#serviceAreaLand" />
          <use href="#serviceAreaAreas" />
        </g>
        <path className={styles.beam} d={BEAM_FILL} />
        <path className={styles.beamLine} d={BEAM_LINES} />
        <circle className={styles.lens} cx={LENS.x} cy={LENS.y} r={LENS.r} />

        {/* 확대 원: 작은 지도의 원 자리에서 커지며 나타난다 */}
        <g className={styles.zoom} style={{transformOrigin: `${LENS.x}px ${LENS.y}px`}}>
          <circle className={styles.zoomBg} cx={ZOOM.x} cy={ZOOM.y} r={ZOOM.r} />
          <g clipPath="url(#serviceAreaClip)">
            <g transform={ZOOM_TRANSFORM}>
              <use href="#serviceAreaLand" />
              <use href="#serviceAreaAreas" />
              {/* 원주는 읍면동 경계까지 보여 준다 */}
              <path className={styles.parts} d={WONJU_PARTS_PATH} />
              {/* 원주 안은 이름 없이 센터에서 각 읍·면과 시내로 뻗는 짧은 선으로 '전 지역'을 나타낸다 */}
              <g className={styles.local}>
                {WONJU_POINTS.map((p, i) => (
                  <path key={i} d={arc(POINTS.home, p)} pathLength={1} style={{'--i': i} as React.CSSProperties} />
                ))}
                {WONJU_POINTS.map(([x, y], i) => (
                  <circle key={i} cx={x} cy={y} r={0.8} />
                ))}
              </g>
              <g className={styles.arcs}>
                {VISITS.map((v, i) => (
                  <path key={v.key} d={arc(POINTS.home, POINTS[v.key])} pathLength={1} style={{'--i': i} as React.CSSProperties} />
                ))}
              </g>
              <g className={styles.dots}>
                {VISITS.map((v) => (
                  <circle key={v.key} cx={POINTS[v.key][0]} cy={POINTS[v.key][1]} r={1.4} />
                ))}
                <circle className={styles.pulse} cx={hx} cy={hy} r={2.3} />
                <circle className={styles.homeDot} cx={hx} cy={hy} r={2.3} />
              </g>
              <g className={styles.labels}>
                {VISITS.map((v) => (
                  <text key={v.key} x={POINTS[v.key][0] + v.lx} y={POINTS[v.key][1] + v.ly} textAnchor={v.anchor}>
                    {v.name}
                  </text>
                ))}
                <text x={hx - 2.5} y={hy - 4} textAnchor="end">원주</text>
              </g>
            </g>
          </g>
          <circle className={styles.zoomRing} cx={ZOOM.x} cy={ZOOM.y} r={ZOOM.r} />
        </g>
      </svg>
    </div>
  );
}
