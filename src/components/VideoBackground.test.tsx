import { describe, expect, it, vi, afterEach } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import { VideoBackground } from './VideoBackground';

/**
 * `prefers-reduced-motion` 응답을 심는다.
 *
 * jsdom에는 `matchMedia`가 **아예 없다.** 테스트마다 직접 깔아야 하고,
 * 안 깔면 컴포넌트가 "판정 불가 → 켜지지 않음"으로 떨어진다(그 경로도 검사한다).
 * @param matches 「움직임 줄이기」가 켜져 있다고 답할지
 * @returns 등록된 change 리스너를 꺼내 쓸 수 있는 핸들
 */
function stubMatchMedia(matches: boolean) {
  const listeners: ((event: MediaQueryListEvent) => void)[] = [];
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn(() => ({
      matches,
      addEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) =>
        listeners.push(listener),
      removeEventListener: vi.fn(),
    })),
  });
  return listeners;
}

/**
 * 배경 영상 엘리먼트를 꺼낸다. 장식이라 `aria-hidden`이어서 role로는 못 찾는다.
 * @param container 렌더링 결과의 컨테이너
 * @returns `<video>` 엘리먼트. 없으면 null
 */
function findVideo(container: HTMLElement) {
  return container.querySelector('video');
}

afterEach(() => {
  Reflect.deleteProperty(window, 'matchMedia');
});

describe('VideoBackground', () => {
  it('자동재생·무한반복·무음·인라인으로 재생한다', () => {
    const { container } = render(<VideoBackground />);
    const video = findVideo(container);

    expect(video).not.toBeNull();
    // 넷 중 하나라도 빠지면 브라우저가 자동재생을 거절하거나(무음) iOS가
    // 전체 화면으로 띄운다(인라인).
    expect(video).toHaveAttribute('autoplay');
    expect(video).toHaveAttribute('loop');
    expect(video).toHaveAttribute('playsinline');
    expect(video?.muted).toBe(true);
  });

  it('`public/`의 파일을 base 경로를 붙여 가리킨다', () => {
    const { container } = render(<VideoBackground />);

    // base를 빼먹으면 Pages 하위 경로에서 404가 난다 (Q-79).
    expect(findVideo(container)?.getAttribute('src')).toBe(
      `${import.meta.env.BASE_URL}background.mp4`,
    );
  });

  it('장식이라 스크린 리더에서 숨기고 초점을 받지 않는다', () => {
    const { container } = render(<VideoBackground />);

    expect(container.querySelector('.video-bg')).toHaveAttribute('aria-hidden', 'true');
    expect(findVideo(container)).toHaveAttribute('tabindex', '-1');
  });

  it('파일을 불러오지 못하면 아무것도 남기지 않는다', () => {
    const { container } = render(<VideoBackground />);
    const video = findVideo(container);
    expect(video).not.toBeNull();

    fireEvent.error(video as HTMLVideoElement);

    // 아직 `background.mp4`를 안 넣었을 때 깨진 검은 상자가 뜨면 안 된다.
    expect(findVideo(container)).toBeNull();
    expect(container.querySelector('.video-bg')).toBeNull();
  });

  it('「움직임 줄이기」를 켠 사용자에게는 그리지 않는다', () => {
    stubMatchMedia(true);

    const { container } = render(<VideoBackground />);

    expect(container.querySelector('.video-bg')).toBeNull();
  });

  it('설정을 도중에 켜면 그 자리에서 치운다', () => {
    const listeners = stubMatchMedia(false);
    const { container } = render(<VideoBackground />);
    expect(findVideo(container)).not.toBeNull();

    // `act`로 감싸지 않으면 리스너가 부른 setState를 React가 흘려보내지 않아
    // 화면이 그대로 남는다 — 기능이 아니라 테스트가 거짓으로 실패한다.
    act(() => {
      listeners.forEach((listener) => listener({ matches: true } as MediaQueryListEvent));
    });

    expect(container.querySelector('.video-bg')).toBeNull();
  });

  it('`matchMedia`가 없는 환경에서도 영상을 그린다', () => {
    // 판정하지 못한 것을 "줄여 달라고 했다"로 읽으면 배경이 어디서도 안 나온다.
    expect(typeof window.matchMedia).toBe('undefined');

    const { container } = render(<VideoBackground />);

    expect(findVideo(container)).not.toBeNull();
  });

  it('로그인 화면에서도 앱 화면에서도 같은 엘리먼트 하나만 쓴다', () => {
    render(<VideoBackground />);

    expect(document.body.querySelectorAll('video')).toHaveLength(1);
  });
});
