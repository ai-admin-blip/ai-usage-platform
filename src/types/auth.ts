import { z } from 'zod';

/**
 * 역할 목록.
 *
 * `enum` 대신 `as const` 유니온을 쓰는 이유는 CLAUDE.md 4.5 참조.
 * `MANAGER`(본부장)는 D-3으로 보류 상태이며, 서버(`gas/auth/guard.gs`)는 등급을 숫자로
 * 비교하므로 나중에 중간 등급을 추가해도 기존 비교 코드를 고칠 필요가 없다.
 */
export const ROLES = ['ADMIN', 'EMPLOYEE'] as const;

/** 사용자 역할. */
export type Role = (typeof ROLES)[number];

/**
 * 서버가 돌려주는 사용자 정보 스키마.
 *
 * ⚠️ 서버 응답을 그대로 믿지 않고 파싱하는 이유: 배포 버전이 어긋나 필드가 빠지면
 * `user.role`이 `undefined`가 되어 **권한 판정이 조용히 통과**할 수 있다.
 * 형태가 어긋나면 로그인 자체를 실패시키는 편이 안전하다 (CLAUDE.md 4.5).
 */
export const sessionUserSchema = z.object({
  email: z.string().min(1),
  role: z.enum(ROLES),
  mustChangePassword: z.boolean(),
});

/** 로그인한 사용자. */
export type SessionUser = z.infer<typeof sessionUserSchema>;

/** 로그인·비밀번호 변경 응답 스키마 (둘 다 새 토큰을 돌려준다). */
export const authResultSchema = z.object({
  token: z.string().min(1),
  expiresInSeconds: z.number().positive(),
  user: sessionUserSchema,
});

/** 로그인·비밀번호 변경 결과. */
export type AuthResult = z.infer<typeof authResultSchema>;

/** `me` action 응답 스키마. */
export const currentUserSchema = z.object({ user: sessionUserSchema });

/** 로그아웃 응답 스키마. */
export const logoutResultSchema = z.object({ loggedOut: z.boolean() });

/**
 * 서버가 인증 흐름에서 돌려주는 오류 코드.
 *
 * 화면 전환을 이 코드로 결정한다(메시지 문자열로 분기하면 문구만 바뀌어도 깨진다).
 * 서버 쪽 정의는 `gas/auth/guard.gs`의 `AUTH_ERRORS`다.
 */
export const AUTH_ERROR_CODES = {
  /** 세션이 없거나 만료됨 → 로그인 화면으로 */
  UNAUTHORIZED: 'UNAUTHORIZED',
  /** 권한 부족 → 접근 거부 안내 */
  FORBIDDEN: 'FORBIDDEN',
  /** 이메일 또는 비밀번호 불일치 */
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  /** 로그인 시도 초과로 잠김 */
  ACCOUNT_LOCKED: 'ACCOUNT_LOCKED',
  /** 임시 비밀번호 상태 → 비밀번호 변경 화면으로 */
  PASSWORD_CHANGE_REQUIRED: 'PASSWORD_CHANGE_REQUIRED',
  /** 새 비밀번호가 정책 위반 */
  PASSWORD_POLICY: 'PASSWORD_POLICY',
} as const;

/** 인증 관련 오류 코드. */
export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[keyof typeof AUTH_ERROR_CODES];

/**
 * 오류 코드가 "세션을 버리고 로그인 화면으로 보내야 하는" 종류인지 판정한다.
 * @param code 서버가 돌려준 오류 코드
 * @returns 세션을 폐기해야 하면 true
 */
export function isSessionExpiredCode(code: string): boolean {
  return code === AUTH_ERROR_CODES.UNAUTHORIZED;
}
