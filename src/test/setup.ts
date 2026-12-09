import '@testing-library/jest-dom/vitest';
import { afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';
import { clearCache } from '../hooks/response-cache';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  /*
    조회 캐시는 **모듈 전역**이라 테스트 사이에 그대로 남는다. 안 비우면 앞 테스트가
    받아 둔 응답을 뒤 테스트가 그대로 써, "조회 중에는 로딩을 보여준다" 같은 검사가
    **첫 테스트에서만** 통과한다. 실제로 그렇게 깨져서 알았다.
  */
  clearCache();
});
