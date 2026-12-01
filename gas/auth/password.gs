/**
 * ===================================================================
 * 비밀번호 해시 — PBKDF2-HMAC-SHA256
 * ===================================================================
 * ⚠️ GAS에는 `crypto` API가 없다. 쓸 수 있는 원시 함수는
 *    `Utilities.computeHmacSha256Signature` 하나뿐이라 PBKDF2를 직접 돌린다.
 *
 * **반복 횟수가 낮을 수밖에 없는 이유**
 * 반복 1회마다 JS→Java 왕복이 일어나므로 수십만 회를 돌리면 요청이 수 분 단위로 늘어난다.
 * (일반 서버의 bcrypt/scrypt 기준치를 그대로 쓸 수 없다.)
 * 그래서 이 프로젝트는 세 가지로 벌충한다.
 *   ① 임시 비밀번호를 **서버가 생성**(12자 ≈ 69bit) — 사람이 고른 약한 비번을 초기값으로 두지 않는다
 *   ② 최소 길이 10자 강제
 *   ③ 로그인 시도 제한(5회 → 15분 잠금)
 * 해시 자체는 시트 소유자만 읽을 수 있는 `_계정` 탭에만 있다.
 *
 * **저장 포맷**: `pbkdf2-sha256$<반복횟수>$<base64 해시>`
 * 파라미터를 해시 문자열에 함께 담는 이유: 나중에 반복 횟수를 올려도
 * `_계정` 탭에 열을 추가할 필요가 없고, 기존 계정은 **자기가 만들어질 때의 반복 횟수로**
 * 검증되므로 일괄 재해시 없이 점진적으로 넘어갈 수 있다. (passlib·PHC 문자열과 같은 발상)
 */

/**
 * 해시 알고리즘 식별자. 저장 포맷의 첫 필드로 들어간다.
 *
 * `p1` 접미사는 **페퍼를 섞은 1세대**라는 뜻이다. 페퍼 없이 만든 옛 해시와 구분하기 위해
 * 식별자를 바꿨다. 같은 문자열이면 검증 방식이 달라진 것을 알아챌 수 없다.
 */
var PASSWORD_ALGORITHM = 'pbkdf2-sha256p1';

/**
 * 신규 해시에 쓸 PBKDF2 반복 횟수.
 *
 * **1,000회인 근거** (2026-12-01 실측, `debug_benchmarkPasswordHash()`)
 * GAS는 반복 1회당 **0.72~1.47ms**가 들어 초당 680~1,400회가 한계다.
 * 1,000회면 해시 1회에 최대 약 1.5초, 여기에 GAS 왕복 오버헤드(약 1.5초)가 더해져
 * 체감 로그인 3초 안쪽이다. 6시간에 한 번 하는 로그인에는 감수할 만하다.
 * 2,000회로 올리면 일괄 생성 100명이 약 290초가 되어 6분 제한에 위험하게 가까워진다.
 *
 * ⚠️ **이 숫자는 오프라인 공격을 막지 못한다.** GPU는 초당 10억 회 규모로 돌린다.
 * GAS에서는 반복 횟수로 이길 수 없어서, 실제 방어는 **페퍼**가 담당한다(아래).
 * 반복 횟수는 "페퍼까지 함께 털린 경우"를 조금 늦추는 보조 수단일 뿐이다.
 *
 * 이 값을 바꿔도 기존 계정은 그대로 로그인된다(해시에 반복 횟수가 들어 있다).
 */
var PASSWORD_ITERATIONS = 1000;

/**
 * 페퍼(서버 비밀값)를 담는 스크립트 속성 키.
 *
 * **왜 페퍼가 반복 횟수보다 중요한가**
 * 해시 크래킹의 전제는 "공격자가 해시를 손에 넣었다"이고, 이 시스템에서 그것은
 * **`_계정` 탭을 읽었다**는 뜻이다. 현실적인 유출 경로는 시트 공유 설정 실수다.
 * 그런데 스크립트 속성은 **시트와 접근 경계가 다르다.** 시트 열람 권한만으로는 읽을 수 없다.
 * 따라서 페퍼를 섞어 두면 시트가 통째로 유출돼도 **해시만으로는 비밀번호를 복원할 수 없다.**
 * GAS처럼 반복 횟수를 올릴 수 없는 환경에서 이 차이가 결정적이다.
 *
 * ⚠️ **페퍼를 잃어버리면 모든 비밀번호를 복구할 수 없다.** 전원 재발급만이 방법이다.
 *    값을 바꾸거나 지우지 말 것. 설정은 `debug_setupPepper()`로 한다.
 */
var PASSWORD_PEPPER_PROPERTY = 'PASSWORD_PEPPER';

/** 사용자가 직접 정하는 비밀번호의 최소 길이. */
var PASSWORD_MIN_LENGTH = 10;

/** 서버가 발급하는 임시 비밀번호 길이. */
var TEMP_PASSWORD_LENGTH = 12;

/**
 * 임시 비밀번호에 쓰는 문자 집합.
 *
 * `0/O`, `1/l/I`를 뺀 이유: 관리자가 구두·메신저로 전달하고 임직원이 **직접 타이핑**하므로
 * 혼동되는 글자가 섞이면 로그인 실패가 "비번 오류"로 기록돼 잠금까지 간다.
 */
var TEMP_PASSWORD_ALPHABET = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** 솔트 길이(바이트). */
var PASSWORD_SALT_BYTES = 16;

/**
 * 난수 16진 문자열을 만든다.
 *
 * `Math.random()`을 쓰지 않는 이유: 예측 가능한 PRNG라 솔트·토큰·임시 비번에 부적합하다.
 * `Utilities.getUuid()`는 난수 기반 UUID v4다.
 *
 * 13번째·17번째 니블을 버리는 이유: UUID v4는 그 자리가 버전(`4`)과 variant(`8/9/a/b`)로
 * **고정**돼 있다. 그대로 쓰면 특정 자리에만 같은 글자가 반복되는 치우침이 생긴다.
 * @param {number} length 필요한 16진 문자 수
 * @returns {string} 난수 16진 문자열
 */
function auth_randomHex_(length) {
  var hex = '';
  while (hex.length < length) {
    var uuid = Utilities.getUuid().replace(/-/g, '');
    hex += uuid.substring(0, 12) + uuid.substring(13, 16) + uuid.substring(17);
  }
  return hex.substring(0, length);
}

/**
 * 난수 바이트 배열을 만든다.
 *
 * 128 이상을 음수로 바꾸는 이유: GAS의 `Byte[]`는 **부호 있는 8비트**(-128~127)라
 * 0~255 범위의 값을 그대로 넘기면 `Utilities`가 거부한다.
 * @param {number} count 바이트 수
 * @returns {number[]} 부호 있는 바이트 배열
 */
function auth_randomBytes_(count) {
  var hex = auth_randomHex_(count * 2);
  var bytes = [];
  for (var i = 0; i < count; i++) {
    var value = parseInt(hex.substr(i * 2, 2), 16);
    bytes.push(value > 127 ? value - 256 : value);
  }
  return bytes;
}

/**
 * 새 솔트를 만든다.
 * @returns {string} base64 인코딩된 16바이트 솔트
 */
function auth_generateSalt() {
  return Utilities.base64Encode(auth_randomBytes_(PASSWORD_SALT_BYTES));
}

/**
 * 페퍼를 읽는다. 없으면 **해시를 만들지 않고 멈춘다.**
 *
 * 실패를 열어두지 않는(fail-closed) 이유: 페퍼가 없을 때 조용히 페퍼 없이 해시하면
 * **아무도 모르게 보호 수준이 떨어진 계정**이 만들어진다. 나중에 페퍼를 넣으면
 * 그 계정들은 로그인조차 못 하게 되어 원인 추적이 더 어려워진다.
 * @returns {string} base64 페퍼
 * @throws {Error} 스크립트 속성에 페퍼가 없는 경우
 */
function auth_requirePepper_() {
  var pepper = PropertiesService.getScriptProperties().getProperty(PASSWORD_PEPPER_PROPERTY);
  if (!pepper) {
    throw new Error(
      '스크립트 속성 `' +
        PASSWORD_PEPPER_PROPERTY +
        '`가 없습니다. `debug_setupPepper()`를 먼저 실행하세요.',
    );
  }
  return pepper;
}

/**
 * 새 페퍼 값을 만든다. (설정용 — 실제 저장은 `debug_setupPepper()`가 한다)
 * @returns {string} base64 인코딩된 32바이트 페퍼
 */
function auth_generatePepper() {
  return Utilities.base64Encode(auth_randomBytes_(32));
}

/**
 * PBKDF2-HMAC-SHA256 유도 키를 계산한다.
 *
 * 블록을 1개만 쓰는 이유: SHA-256 출력이 32바이트이고 우리가 쓰는 키 길이도 32바이트라
 * PBKDF2의 블록 반복(`INT(i)`)이 1회로 끝난다.
 *
 * 페퍼를 `HMAC(key=페퍼, msg=비밀번호)`로 **먼저 섞은 뒤** 그 결과를 PBKDF2의 비밀번호로
 * 쓰는 이유: 단순히 문자열을 이어 붙이면 길이 경계가 모호해져(`"ab"+"c"`와 `"a"+"bc"`가
 * 같은 입력이 된다) 서로 다른 입력이 같은 해시로 겹칠 수 있다. HMAC은 그 모호함이 없다.
 * @param {string} password 평문 비밀번호
 * @param {string} saltBase64 base64 솔트
 * @param {number} iterations 반복 횟수
 * @returns {string} base64 유도 키 (32바이트)
 * @throws {Error} 반복 횟수가 1 미만이거나 페퍼가 설정되지 않은 경우
 */
function auth_deriveKey(password, saltBase64, iterations) {
  if (!(iterations >= 1)) throw new Error('반복 횟수는 1 이상이어야 합니다: ' + iterations);

  // 빈 비밀번호를 여기서 막는 이유: `Utilities.newBlob('').getBytes()`는 **빈 바이트 배열**이고,
  // `computeHmacSha256Signature`는 그것을 인자로 받아들이지 않아 예외가 난다.
  // 정책상 빈 비밀번호는 저장될 수 없으므로(최소 10자), 여기까지 온 것은 호출 측 실수다.
  // 조용히 대체값으로 해시하지 않고 명시적으로 알린다.
  if (String(password) === '') {
    throw new Error('빈 비밀번호로는 해시를 만들 수 없습니다. 호출 측에서 먼저 걸러야 합니다.');
  }

  var pepperBytes = Utilities.base64Decode(auth_requirePepper_());
  var passwordBytes = Utilities.computeHmacSha256Signature(
    Utilities.newBlob(String(password)).getBytes(),
    pepperBytes,
  );
  var salt = Utilities.base64Decode(saltBase64);

  // PBKDF2의 첫 입력 = salt || INT_32_BE(1)
  var block = [];
  for (var s = 0; s < salt.length; s++) block.push(salt[s]);
  block.push(0, 0, 0, 1);

  var u = Utilities.computeHmacSha256Signature(block, passwordBytes);
  var result = [];
  for (var k = 0; k < u.length; k++) result.push(u[k]);

  for (var i = 1; i < iterations; i++) {
    u = Utilities.computeHmacSha256Signature(u, passwordBytes);
    // 부호 있는 8비트끼리의 XOR은 2의 보수에서 8비트 XOR과 결과가 같으므로 그대로 써도 된다.
    for (var j = 0; j < result.length; j++) result[j] = result[j] ^ u[j];
  }
  return Utilities.base64Encode(result);
}

/**
 * 저장용 해시 문자열을 만든다.
 * @param {string} password 평문 비밀번호
 * @param {string} saltBase64 base64 솔트
 * @returns {string} `pbkdf2-sha256$<반복>$<base64>` 형식 문자열
 */
function auth_encodePasswordHash(password, saltBase64) {
  var derived = auth_deriveKey(password, saltBase64, PASSWORD_ITERATIONS);
  return PASSWORD_ALGORITHM + '$' + PASSWORD_ITERATIONS + '$' + derived;
}

/**
 * 저장된 해시 문자열을 분해한다.
 * @param {*} stored `_계정` 탭의 비밀번호해시 셀 값
 * @returns {{algorithm: string, iterations: number, hash: string}|null} 분해 결과. 형식이 다르면 null
 */
function auth_decodePasswordHash_(stored) {
  var parts = String(stored === null || stored === undefined ? '' : stored).split('$');
  if (parts.length !== 3) return null;

  var iterations = parseInt(parts[1], 10);
  if (!(iterations >= 1)) return null;

  return { algorithm: parts[0], iterations: iterations, hash: parts[2] };
}

/**
 * 두 문자열을 **길이와 무관하게 끝까지** 비교한다.
 *
 * `===`를 쓰지 않는 이유: 첫 불일치에서 즉시 반환되므로 응답 시간으로 해시 앞자리를
 * 한 글자씩 추측할 여지가 생긴다(타이밍 공격). 자릿수가 적어 실제 위험은 낮지만,
 * 비교 비용이 무시할 수준이라 안전한 쪽을 기본으로 둔다.
 * @param {string} a 비교 대상 1
 * @param {string} b 비교 대상 2
 * @returns {boolean} 두 값이 같으면 true
 */
function auth_constantTimeEquals_(a, b) {
  var left = String(a);
  var right = String(b);
  if (left.length === 0 || right.length === 0) return left.length === right.length;

  var diff = left.length ^ right.length;
  var max = Math.max(left.length, right.length);
  for (var i = 0; i < max; i++) {
    diff |= left.charCodeAt(i % left.length) ^ right.charCodeAt(i % right.length);
  }
  return diff === 0;
}

/**
 * 비밀번호가 저장된 해시와 일치하는지 확인한다.
 *
 * 해시에 담긴 **그 계정의 반복 횟수**로 검증한다. 전역 상수로 검증하면
 * `PASSWORD_ITERATIONS`를 올린 순간 기존 사용자 전원이 로그인하지 못한다.
 * @param {string} password 입력된 평문 비밀번호
 * @param {string} saltBase64 base64 솔트
 * @param {*} stored 저장된 해시 문자열
 * @returns {boolean} 일치 여부
 */
function auth_verifyPassword(password, saltBase64, stored) {
  // 빈 비밀번호는 어떤 계정과도 일치할 수 없다(정책상 최소 10자). 해시 계산 없이 거부한다.
  // 계정 존재 여부를 드러내지 않으므로 사용자 열거에도 영향이 없다.
  if (String(password === null || password === undefined ? '' : password) === '') return false;

  var decoded = auth_decodePasswordHash_(stored);
  if (decoded === null || decoded.algorithm !== PASSWORD_ALGORITHM) return false;
  if (!saltBase64) return false;

  var derived = auth_deriveKey(password, saltBase64, decoded.iterations);
  return auth_constantTimeEquals_(derived, decoded.hash);
}

/**
 * 저장된 해시가 **현재 기준보다 약한 파라미터**로 만들어졌는지 알려준다.
 *
 * 로그인 성공 시점에만 평문을 알 수 있으므로, 그때 재해시해 점진적으로 끌어올린다.
 * @param {*} stored 저장된 해시 문자열
 * @returns {boolean} 재해시가 필요하면 true
 */
function auth_needsRehash(stored) {
  var decoded = auth_decodePasswordHash_(stored);
  if (decoded === null) return true;
  return decoded.algorithm !== PASSWORD_ALGORITHM || decoded.iterations < PASSWORD_ITERATIONS;
}

/**
 * 임시 비밀번호를 만든다.
 *
 * 나머지 연산 대신 거부 표집(rejection sampling)을 쓰는 이유:
 * `byte % 57`은 앞쪽 문자가 더 자주 뽑히는 치우침을 만든다. 버리는 비용이 거의 없으므로
 * 범위를 벗어난 값은 그냥 버린다.
 * @returns {string} 임시 비밀번호
 */
function auth_generateTempPassword() {
  var alphabet = TEMP_PASSWORD_ALPHABET;
  var limit = 256 - (256 % alphabet.length);
  var password = '';

  while (password.length < TEMP_PASSWORD_LENGTH) {
    var hex = auth_randomHex_(64);
    for (var i = 0; i < 32 && password.length < TEMP_PASSWORD_LENGTH; i++) {
      var value = parseInt(hex.substr(i * 2, 2), 16);
      if (value < limit) password += alphabet.charAt(value % alphabet.length);
    }
  }
  return password;
}

/**
 * 비밀번호가 정책을 만족하는지 확인한다.
 *
 * ⚠️ 같은 규칙이 `src/lib/password-policy.ts`에도 있다(프론트 즉시 피드백용).
 * **기준과 단위 테스트는 TS 쪽**이며, 최종 판정은 항상 이 서버 함수가 한다.
 * @param {*} password 검사할 비밀번호
 * @returns {{ok: boolean, message: string}} 통과 여부와 사용자에게 보여줄 사유
 */
function auth_checkPasswordPolicy(password) {
  var value = String(password === null || password === undefined ? '' : password);

  if (value.length < PASSWORD_MIN_LENGTH) {
    return { ok: false, message: '비밀번호는 ' + PASSWORD_MIN_LENGTH + '자 이상이어야 합니다.' };
  }
  if (value.length > 128) {
    return { ok: false, message: '비밀번호는 128자를 넘을 수 없습니다.' };
  }
  if (!/[A-Za-z]/.test(value)) {
    return { ok: false, message: '영문자를 1자 이상 포함해야 합니다.' };
  }
  if (!/[0-9]/.test(value)) {
    return { ok: false, message: '숫자를 1자 이상 포함해야 합니다.' };
  }
  if (/\s/.test(value)) {
    return { ok: false, message: '공백은 사용할 수 없습니다.' };
  }
  return { ok: true, message: '' };
}
