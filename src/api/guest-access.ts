import { z } from 'zod';
import { callGas } from './gas-client';

/**
 * 임시 공개 API.
 *
 * **상태 조회는 공개 라우트다** — 로그인 화면이 "지금 들여보내도 되는가"를 알아야 하므로
 * 토큰 없이도 읽힌다. 바꾸는 쪽은 관리자 전용이고 서버가 막는다 (CLAUDE.md §5.3).
 *
 * ⚠️ 이 스위치는 **되돌릴 수 있지만 되돌리기 전까지 데이터가 이미 나가 있다.**
 * 그래서 서버가 만료 시각을 들고 있고, 지나면 스스로 닫힌다.
 */

/** 임시 공개 상태 스키마. */
export const guestAccessSchema = z.object({
  /** 지금 열려 있는지 */
  isOpen: z.boolean(),
  /** 만료 시각(ISO). 닫혀 있으면 빈 문자열 */
  untilIso: z.string(),
  /** 남은 시간(분). 올림이라 30초 남아도 `1`이다 */
  remainingMinutes: z.number(),
  /** 한 번에 열 수 있는 최대 분 */
  maxMinutes: z.number(),
});

/** 임시 공개 상태. */
export type GuestAccess = z.infer<typeof guestAccessSchema>;

/** 열기·잠그기 결과 스키마. */
const guestAccessChangeSchema = z.object({
  applied: z.boolean(),
  reason: z.string(),
  requestedMinutes: z.number(),
  before: guestAccessSchema,
  after: guestAccessSchema,
});

/** 열기·잠그기 결과. */
export type GuestAccessChange = z.infer<typeof guestAccessChangeSchema>;

/**
 * 지금 임시 공개가 열려 있는지 확인한다. **로그인 없이 호출된다.**
 * @returns 공개 상태
 * @throws {GasRequestError} 서버 호출 실패
 */
export async function fetchGuestAccess(): Promise<GuestAccess> {
  return callGas('guestAccess', {}, guestAccessSchema);
}

/**
 * 임시 공개를 열거나 잠근다. **관리자 전용.**
 * @param minutes 열 시간(분). `0`이면 잠근다
 * @param confirm 확인 여부. `false`면 서버가 아무것도 바꾸지 않는다
 * @returns 바뀐 뒤 상태
 * @throws {GasRequestError} 권한 부족 등
 */
export async function setGuestAccess(
  minutes: number,
  confirm: boolean,
): Promise<GuestAccessChange> {
  return callGas('setGuestAccess', { minutes, confirm }, guestAccessChangeSchema);
}
