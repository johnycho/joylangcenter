import React, { useState } from 'react';
import { Swiper, SwiperSlide } from 'swiper/react';
import {
  Autoplay,
  Pagination,
  Navigation,
  EffectFade,
} from 'swiper/modules';

import 'swiper/css';
import 'swiper/css/effect-fade';
import 'swiper/css/pagination';
import 'swiper/css/navigation';

import styles from './BannerSlider.module.css';


export default function BannerSlider() {
  // 센터 치료실 사진 3개 (언어·미술·인지)
  const [slides] = useState([
    {src: '/img/home/concept/room-eoneo.jpg', pos: 'center'},
    {src: '/img/home/concept/room-misul.jpg', pos: 'center'},
    {src: '/img/home/concept/room-inji.jpg', pos: 'center'},
  ]);

  return (
      <div className={styles.bannerWrapper}>
        <Swiper
            modules={[Autoplay, Pagination, Navigation, EffectFade]}
            onSwiper={(swiper) => {
              // 느린 연결에서도 첫 사진을 보여 준 뒤부터 전환 시간을 센다.
              const first = swiper.el.querySelector<HTMLImageElement>('img');
              if (!first) return;
              if (first.complete) {
                if (!first.naturalWidth) swiper.slideNext();
                return;
              }
              swiper.autoplay.stop();
              const resume = () => {
                if (swiper.destroyed) return;
                if (!first.naturalWidth && swiper.realIndex === 0) swiper.slideNext();
                swiper.autoplay.start();
              };
              first.addEventListener('load', resume, {once: true});
              first.addEventListener('error', resume, {once: true});
              swiper.once('destroy', () => {
                first.removeEventListener('load', resume);
                first.removeEventListener('error', resume);
              });
            }}
            effect="fade"
            fadeEffect={{ crossFade: true }}
            speed={700}
            autoplay={{
              delay: 4500,
              disableOnInteraction: false,
              pauseOnMouseEnter: true,
            }}
            loop
            pagination={{ clickable: true }}
            navigation
            className={styles.swiper}
        >
          {slides.map((slide, idx) => (
              <SwiperSlide key={idx}>
                <img
                    src={slide.src}
                    alt={`조이 언어발달센터, 원주 언어치료센터, 원주 언어재활센터, 원주 언어발달센터`}
                    className={styles.slideImage}
                    style={{objectPosition: slide.pos}}
                    decoding="async"
                    loading={idx === 0 ? 'eager' : 'lazy'}
                    fetchPriority={idx === 0 ? 'high' : 'low'}
                />
              </SwiperSlide>
          ))}
        </Swiper>
      </div>
  );
}