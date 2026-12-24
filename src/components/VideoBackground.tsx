import { useCallback, useEffect, useState } from 'react';
import './video-background.css';

/**
 * 배경 영상이 놓이는 자리.
 *
 * `public/`의 자산은 **Vite가 base를 붙여 주지 않는다** — Pages가
 * `/ai-usage-platform/` 하위라 `/background.mp4`로 적으면 도메인 루트를 찾아가
 * 404가 난다 (Q-79에서 파비콘이 같은 이유로 깨졌다).
 */
const VIDEO_SRC = `${import.meta.env.BASE_URL}background.mp4`;

/** 움직임을 줄여 달라고 설정한 사용자인지 판정하는 미디어 쿼리. */
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/**
 * 지금 「움직임 줄이기」가 켜져 있는지 읽는다.
 *
 * `matchMedia`가 있는지 먼저 보는 이유: jsdom에는 없어서 그냥 부르면 테스트가
 * 전부 죽는다. 없으면 **켜지지 않은 것으로** 본다 — 판정하지 못한 것을 "줄여
 * 달라고 했다"로 읽으면 배경이 아무 데서도 안 나온다.
 * @returns 움직임을 줄여야 하면 true
 */
function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

/**
 * 화면 전체를 덮는 배경 영상. **로그인 화면과 앱 화면이 같은 것을 쓴다.**
 *
 * 앱 쪽에서는 헤더·좌측 네비·패널이 전부 불투명이라 **패널 사이 여백에만** 비친다.
 * 패널을 반투명으로 만들지 않은 이유: 영상이 움직이는 동안 글자 대비가 계속
 * 바뀌어, 하루 종일 숫자를 보는 총무팀 화면에서 읽기가 나빠진다 (2026-12-24 확정).
 *
 * 지키는 것 넷:
 * - **소리를 끄고 `playsInline`을 준다.** 브라우저는 소리 있는 자동재생을 막으므로
 *   `muted`가 없으면 **재생 자체가 안 된다.** iOS는 `playsInline`이 없으면 영상을
 *   전체 화면으로 띄워 버려 앱을 덮는다.
 * - **파일이 없으면 조용히 사라진다**(`onError`). 아직 `background.mp4`를 넣지
 *   않았거나 경로가 틀려도 화면은 원래 배경색 그대로다 — 깨진 검은 상자가 뜨는
 *   것보다 낫다.
 * - **「움직임 줄이기」를 켠 사용자에게는 아예 그리지 않는다.** 끊임없이 움직이는
 *   배경은 전정기관 증상을 일으킬 수 있고, 그 설정은 그러지 말아 달라는 뜻이다.
 *   설정을 중간에 바꿔도 따라가도록 변화도 듣는다.
 * - **스크린 리더에서 숨기고 초점도 받지 않는다**(`aria-hidden` · `tabIndex={-1}`).
 *   순수 장식이라 읽을 내용이 없고, 탭이 여기 걸리면 로그인 칸으로 가는 길이 는다.
 * @returns 배경 영상 엘리먼트. 못 쓰는 상황이면 아무것도 그리지 않는다
 * @example
 * ```tsx
 * <VideoBackground />
 * <AuthProvider>…</AuthProvider>
 * ```
 */
export function VideoBackground() {
  const [hasFailed, setHasFailed] = useState(false);
  const [isReduced, setIsReduced] = useState(prefersReducedMotion);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;

    const query = window.matchMedia(REDUCED_MOTION_QUERY);
    const handleChange = (event: MediaQueryListEvent) => setIsReduced(event.matches);
    query.addEventListener('change', handleChange);
    return () => query.removeEventListener('change', handleChange);
  }, []);

  /*
    `muted` 속성만 적어서는 모자란다. React는 `muted`를 DOM **속성(attribute)**으로
    반영하지 않는 것으로 알려져 있어, 프로퍼티를 직접 켜 두지 않으면 브라우저가
    "소리 있는 영상"으로 보고 자동재생을 거절할 수 있다.
  */
  const attachElement = useCallback((node: HTMLVideoElement | null) => {
    if (node) node.muted = true;
  }, []);

  if (hasFailed || isReduced) return null;

  return (
    <div className="video-bg" aria-hidden="true">
      <video
        ref={attachElement}
        className="video-bg__media"
        /*
          `<source>`가 아니라 `src`로 다는 이유: `<source>`가 실패하면 오류가
          그 엘리먼트에서 나고 `<video>`의 `onError`로 오지 않는다 — 파일이 없을 때
          조용히 사라지는 폴백이 **동작하지 않는다.**
        */
        src={VIDEO_SRC}
        autoPlay
        loop
        muted
        playsInline
        preload="auto"
        tabIndex={-1}
        onError={() => setHasFailed(true)}
      />
      <div className="video-bg__scrim" />
    </div>
  );
}
