import { callGas } from './gas-client';
import {
  licenseApplyResultSchema,
  licenseCandidatesSchema,
  type LicenseApplyResult,
  type LicenseCandidates,
} from '../types/license';

/**
 * 라이선스 관리 API.
 *
 * **관리자 전용**이다. 서버가 라우트에서 막으므로 화면에서 숨기는 것에 기대지 않는다
 * (CLAUDE.md §5.3).
 *
 * 해지는 되돌릴 수 없다. 그래서 `applyLicenseChanges`는 `confirm: true`를 받아야만
 * 실행되고, 없이 부르면 아무것도 하지 않고 돌아온다 (§5.4). 화면이 확인 단계를
 * 건너뛰어도 서버에서 한 번 더 막힌다.
 */

/**
 * 부여·해지 대상을 조회한다.
 *
 * 두 목록을 한 번에 받는 이유: 따로 조회하면 그 사이에 멤버가 바뀌어 같은 사람이 양쪽에
 * 동시에 뜰 수 있다.
 * @returns 부여 대상·해지 대상·대기 초대
 * @throws {GasError} 서버가 오류를 돌려준 경우 (키 미등록·권한 부족 등)
 */
export async function fetchLicenseCandidates(): Promise<LicenseCandidates> {
  return callGas('licenseCandidates', {}, licenseCandidatesSchema);
}

/**
 * 체크한 사람들의 라이선스를 한 번에 처리한다.
 *
 * `confirm`을 인자로 받지 않고 **항상 true로 보내는** 이유: 이 함수를 부르는 시점은
 * 사용자가 확인 단계를 이미 통과한 뒤다. 화면이 실수로 확인 없이 부르는 것을 막는 책임은
 * 호출부가 아니라 **화면의 흐름**에 있고, 서버도 한 번 더 막는다.
 * @param action `grant`(초대) 또는 `revoke`(해지)
 * @param emails 대상 사내이메일 목록
 * @returns 성공·실패 집계
 * @throws {GasError} 서버가 오류를 돌려준 경우
 * @example
 * await applyLicenseChanges('revoke', ['a@thesmc.co.kr']);
 */
export async function applyLicenseChanges(
  action: 'grant' | 'revoke',
  emails: readonly string[],
): Promise<LicenseApplyResult> {
  return callGas(
    'applyLicenseChanges',
    { action, emails: [...emails], confirm: true },
    licenseApplyResultSchema,
  );
}
