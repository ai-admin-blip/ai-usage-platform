import type { LicenseState, SpendLimit } from '@/types/domain';

/**
 * 시트 셀 값을 문자열로 안전하게 바꾼다.
 *
 * `String(unknown)`을 직접 쓰지 않는 이유: 객체가 들어오면 `[object Object]`가 되어
 * 의미 없는 값이 그대로 집계에 섞인다. 다룰 수 있는 타입만 변환하고 나머지는 빈 값으로 떨어뜨린다.
 * @param raw 시트에서 읽은 원본 값
 * @returns 문자열. 변환할 수 없는 타입이면 빈 문자열
 */
function toText(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'string') return raw;
  if (typeof raw === 'number' || typeof raw === 'boolean' || typeof raw === 'bigint') {
    return String(raw);
  }
  return '';
}

/**
 * 이메일을 비교 가능한 형태로 정규화한다.
 *
 * U+200B~U+200D(제로폭 문자), U+FEFF(BOM), U+00A0(줄바꿈 없는 공백)을 제거하는 이유:
 * 시트에 붙여넣기로 들어온 값에 눈에 보이지 않는 문자가 섞여 있어, 원문 비교로는
 * 같은 사람인데도 매칭에 실패하는 사례가 기존 GAS 구현에서 실제로 있었다.
 * 앞뒤에 잘못 붙은 쉼표·세미콜론·따옴표도 함께 제거한다.
 * @param raw 시트에서 읽은 원본 값
 * @returns 소문자로 정규화된 이메일. 값이 없으면 빈 문자열
 */
export function normalizeEmail(raw: unknown): string {
  return toText(raw)
    .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, '')
    .trim()
    .replace(/^[,;"'\s]+|[,;"'\s]+$/g, '')
    .toLowerCase();
}

/**
 * 시트 셀 값을 한도(`SpendLimit`)로 해석한다.
 *
 * Q-4 규칙(`docs/04-sheet-spec.md` §2): 공백=미배정 / `0`=한도 0 / `무제한`=무제한 / 숫자=USD.
 * 공백과 `0`을 구분하는 이유는, 둘을 합치면 "좌석이 없는 사람"과 "좌석은 있으나 한도가 0인
 * 사람"을 가릴 수 없어 초과 경고 대상을 놓치기 때문이다.
 * @param raw 시트에서 읽은 원본 값
 * @returns 해석된 한도
 */
export function parseSpendLimit(raw: unknown): SpendLimit {
  const text = toText(raw).trim();

  if (text === '' || text === '-') return { kind: 'unassigned' };
  if (text === '무제한') return { kind: 'unlimited' };

  // 1,000 처럼 천 단위 구분자가 들어온 경우까지 허용한다.
  const parsed = Number(text.replace(/,/g, ''));
  if (Number.isNaN(parsed)) return { kind: 'unassigned' };
  if (parsed === 0) return { kind: 'zero' };

  return { kind: 'amount', limitUsd: parsed };
}

/**
 * 시트의 라이선스 열 값을 정규화한다.
 *
 * 탭마다 헤더가 `라이센스부여` / `라이센스상태`로 다르고 값도 `TRUE`·`-`·`해지됨`이 섞여 있어
 * 호출부가 매번 분기하지 않도록 여기서 하나로 모은다.
 * @param raw 시트에서 읽은 원본 값
 * @returns 정규화된 라이선스 상태
 */
export function parseLicenseState(raw: unknown): LicenseState {
  if (raw === true) return 'granted';

  const text = toText(raw).trim().toUpperCase();

  if (text === '해지됨' || text === '해지' || text === 'REVOKED') return 'revoked';
  if (['TRUE', 'Y', 'YES', 'O', '완료', '부여됨', '부여', 'GRANTED'].includes(text)) {
    return 'granted';
  }
  return 'none';
}

/**
 * 시트의 날짜 값을 `YYYY-MM-DD` 문자열로 정규화한다.
 *
 * 명부의 날짜가 `2025. 11. 11`처럼 **공백이 섞인 문자열**로 저장되어 있어
 * `new Date()`에 그대로 넣으면 환경에 따라 파싱 결과가 달라진다. 그래서 숫자만 뽑아 조립한다.
 * @param raw 시트에서 읽은 원본 값 (Date 객체 또는 문자열)
 * @returns `YYYY-MM-DD` 문자열. 해석할 수 없으면 null
 */
export function normalizeDate(raw: unknown): string | null {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const year = raw.getFullYear();
    const month = String(raw.getMonth() + 1).padStart(2, '0');
    const day = String(raw.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  const matched = /(\d{4})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})/.exec(toText(raw));
  if (!matched) return null;

  const [, year, month, day] = matched;
  if (!year || !month || !day) return null;
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
}

/**
 * 월 표기를 `YYYY-MM`으로 정규화한다.
 * @param raw 시트에서 읽은 원본 값
 * @returns `YYYY-MM` 문자열. 해석할 수 없으면 null
 */
export function normalizeMonth(raw: unknown): string | null {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return `${raw.getFullYear()}-${String(raw.getMonth() + 1).padStart(2, '0')}`;
  }

  const matched = /(\d{4})\s*[.\-/]\s*(\d{1,2})/.exec(toText(raw));
  if (!matched) return null;

  const [, year, month] = matched;
  if (!year || !month) return null;
  return `${year}-${month.padStart(2, '0')}`;
}

/**
 * 조직명 등 표시용 문자열을 정리한다. 시트의 `-`와 빈 값을 같게 취급한다.
 * @param raw 시트에서 읽은 원본 값
 * @param fallback 값이 비어 있을 때 돌려줄 기본값
 * @returns 정리된 문자열
 */
export function cleanText(raw: unknown, fallback = ''): string {
  const text = toText(raw)
    .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, '')
    .trim();
  return text === '' || text === '-' ? fallback : text;
}

/**
 * 조직명을 **조회 키**로 쓸 수 있게 정규화한다.
 *
 * 괄호와 공백을 제거하는 이유: 같은 본부가 시트마다 `광고사업 1본부` / `광고사업1본부` /
 * `광고사업 1본부(신설)`처럼 다르게 적혀 있어 원문 비교로는 사전에서 찾지 못한다.
 *
 * 접미사 어간(`stem`)을 더 이상 돌려주지 않는 이유: 그것은 **폐기된 점수 기반 추론**에서만
 * 쓰였다. 지금은 `_조직_본부매핑` 사전과 **정확히 일치**로만 찾으므로 어간이 필요 없다
 * (`docs/05-org-mapping.md`).
 * @param value 원본 조직명
 * @returns 정규화된 조회 키. 값이 없으면 null
 * @example
 * normalizeOrgName('광고사업 1본부(신설)'); // '광고사업1본부'
 */
export function normalizeOrgName(value: unknown): string | null {
  const cleaned = cleanText(value);
  if (cleaned === '') return null;

  const normalized = cleaned
    .replace(/\([^)]*\)/g, '')
    .replace(/\s+/g, '')
    .toLowerCase();

  return normalized === '' ? null : normalized;
}
