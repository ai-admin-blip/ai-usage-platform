import { callGas } from './gas-client';
import {
  dictionaryListSchema,
  orgCoverageSchema,
  type DictionaryRow,
  type MappingKind,
  type OrgCoverage,
} from '../types/org-mapping';
import { z } from 'zod';

/**
 * 본부 사전 API.
 *
 * **관리자 전용**이다. 서버가 라우트에서 막는다 (CLAUDE.md §5.3).
 *
 * 사전을 고치면 **과거 달의 본부별 금액이 달라진다.** 사전은 집계 결과가 아니라
 * 집계의 입력이라, 고친 뒤에는 재집계가 따라붙는다.
 */

/**
 * 사전이 명부를 얼마나 덮고 있는지 점검한다.
 * @returns 인원 집계·미매핑 값·충돌·내보내기 누락
 * @throws {GasRequestError} 권한 부족·탭 누락 등
 */
export async function fetchOrgCoverage(): Promise<OrgCoverage> {
  return callGas('checkOrgMapping', {}, orgCoverageSchema);
}

/**
 * 사전 전체를 가져온다.
 * @returns 본부별 별칭·부서
 * @throws {GasRequestError} 권한 부족·탭 누락 등
 */
export async function fetchDictionary(): Promise<DictionaryRow[]> {
  const result = await callGas('listOrgMapping', {}, dictionaryListSchema);
  return result.rows;
}

/** 서버가 동작마다 다른 모양을 돌려주므로 느슨하게 받는다. 화면은 성공 여부만 쓴다. */
const applyResultSchema = z.object({}).passthrough();

/** 사전 변경 요청. */
export type OrgMappingChange =
  | { readonly action: 'addDivision'; readonly division: string }
  | { readonly action: 'removeDivision'; readonly division: string }
  | {
      readonly action: 'addMapping';
      readonly division: string;
      readonly value: string;
      readonly kind: MappingKind;
    }
  | {
      readonly action: 'removeMapping';
      readonly division: string;
      readonly value: string;
      readonly kind: MappingKind;
    };

/**
 * 사전을 한 건 고친다. 변경 내역은 `_감사로그`에 남는다.
 *
 * `removeDivision`은 **되돌릴 수 없다** — 그 본부의 별칭·부서가 함께 사라진다.
 * 호출 전에 화면이 확인 단계를 거쳐야 한다 (§5.4).
 * @param change 변경 내용
 * @returns 서버 응답 (성공 여부만 쓴다)
 * @throws {GasRequestError} 중복·미존재 등 서버 거절
 */
export async function applyOrgMapping(change: OrgMappingChange): Promise<unknown> {
  return callGas('applyOrgMapping', { ...change }, applyResultSchema);
}
