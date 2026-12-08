/**
 * ===================================================================
 * 인증 진단 — Apps Script 편집기에서 직접 실행
 * ===================================================================
 * 편집기는 **반환값을 보여주지 않는다.** 그래서 결과를 `Logger.log`로 찍는다.
 * (스텝 3에서 서비스 함수를 그냥 실행했다가 결과를 못 봐서 한 번 헛돌았다.)
 *
 * 실행 순서
 *   1. `debug_setupPepper()`           → **최초 1회.** 서버 비밀값 생성 (이게 없으면 해시 불가)
 *   2. `debug_benchmarkPasswordHash()` → `PASSWORD_ITERATIONS` 확정
 *   3. `debug_selfTestAuth()`          → 해시·세션·권한 로직 검증 (시트를 건드리지 않음)
 *   4. `debug_setupAutoSheets()`       → `_계정`·`_감사로그` 헤더 기록
 *   5. `debug_bootstrapAdmin()`        → 최초 관리자 계정 발급
 *   6. `debug_inspectAccounts()`       → `_계정` 탭 상태 확인
 */

/**
 * PBKDF2 반복 횟수별 소요 시간을 측정한다.
 *
 * **측정 방식을 고친 이유** (2026-12-01)
 * 처음에는 표본을 한 번씩만 재고 **마지막 표본으로 역산**했는데, GAS는 첫 호출에서
 * JIT 워밍업·GC가 섞여 1회당 비용이 0.93~1.79ms로 2배 가까이 흔들렸다.
 * 그래서 ① 측정 전에 워밍업을 돌리고 ② 각 표본을 2회 재어 **최솟값**을 쓴다.
 * 최솟값을 쓰는 이유는, 더 걸린 쪽은 항상 바깥 요인(GC·스케줄링)이 섞인 값이기 때문이다.
 *
 * 또한 "권장값 하나"를 찍지 않는다. 반복 횟수는 **로그인 지연과 맞바꾸는 선택**이라
 * 사람이 보고 고를 수 있게 표로 보여준다.
 * @returns {void}
 */
function debug_benchmarkPasswordHash() {
  var salt = auth_generateSalt();
  var password = 'benchmark-password-1234';
  var samples = [500, 1000, 2000, 4000];

  Logger.log('=== PBKDF2 반복 횟수 벤치마크 ===');
  Logger.log('현재 설정값: PASSWORD_ITERATIONS = ' + PASSWORD_ITERATIONS);
  Logger.log('');

  // 워밍업: 첫 호출에는 JIT 컴파일 비용이 섞여 1회당 비용이 절반 가까이 낮게 나온다.
  auth_deriveKey(password, salt, 200);

  var fastestPerIterationMs = 0;
  var slowestPerIterationMs = 0;

  for (var i = 0; i < samples.length; i++) {
    var fastestMs = -1;
    // 같은 표본을 2회 재고 최솟값을 쓴다. 느린 쪽은 GC·스케줄링이 섞인 값이다.
    for (var run = 0; run < 2; run++) {
      var started = new Date().getTime();
      auth_deriveKey(password, salt, samples[i]);
      var elapsedMs = new Date().getTime() - started;
      if (fastestMs < 0 || elapsedMs < fastestMs) fastestMs = elapsedMs;
    }

    var perIterationMs = fastestMs / samples[i];
    if (fastestPerIterationMs === 0 || perIterationMs < fastestPerIterationMs) {
      fastestPerIterationMs = perIterationMs;
    }
    if (perIterationMs > slowestPerIterationMs) slowestPerIterationMs = perIterationMs;

    Logger.log(
      '  ' + samples[i] + '회 → ' + fastestMs + 'ms  (1회당 ' + perIterationMs.toFixed(3) + 'ms)',
    );
  }

  if (slowestPerIterationMs === 0) return;

  // 1회당 비용이 표본마다 2배 가까이 흔들리므로 하나의 값으로 단정하지 않고 범위로 보고한다.
  Logger.log('');
  Logger.log(
    '1회당 비용: ' +
      fastestPerIterationMs.toFixed(3) +
      '~' +
      slowestPerIterationMs.toFixed(3) +
      'ms  (초당 약 ' +
      Math.round(1000 / slowestPerIterationMs) +
      '~' +
      Math.round(1000 / fastestPerIterationMs) +
      '회)',
  );
  Logger.log('');

  // 예상 지연은 **가장 느렸던 값**으로 계산한다.
  // 빠른 쪽으로 추정하면 실제 로그인이 예상보다 느려져 반복 횟수를 과하게 잡게 된다.
  Logger.log('반복 횟수별 예상 비용 (보수적 추정 — 가장 느린 측정값 기준):');
  Logger.log('  반복      해시 1회       로그인(재해시 시)   100명 일괄생성');

  var options = [500, 1000, 2000, 4000];
  for (var k = 0; k < options.length; k++) {
    var hashMs = options[k] * slowestPerIterationMs;
    var bulkSec = (hashMs * 100) / 1000;
    Logger.log(
      '  ' +
        ('     ' + options[k]).slice(-5) +
        '    ' +
        ('      ' + Math.round(hashMs) + 'ms').slice(-9) +
        '    ' +
        ('        ' + Math.round(hashMs * 2) + 'ms').slice(-12) +
        '    ' +
        ('       ' + Math.round(bulkSec) + '초').slice(-10),
    );
  }

  Logger.log('');
  Logger.log('  * 로그인은 보통 해시 1회. 반복 횟수를 올린 뒤 첫 로그인만 재해시로 2회가 된다.');
  Logger.log('  * 여기에 GAS 왕복 오버헤드(약 1.5초)가 더해진 것이 체감 로그인 시간이다.');
  Logger.log('  * 일괄 생성이 6분(360초)을 넘으면 provisionEmployeeAccounts의 limit을 줄인다.');

  Logger.log('');
  Logger.log('⚠️ 이 숫자 중 어느 것도 오프라인 공격을 막지 못한다(GPU는 초당 10억 회 규모).');
  Logger.log('   실제 방어는 페퍼가 담당한다 — `debug_setupPepper()` 참고.');
  Logger.log('   반복 횟수는 "페퍼까지 함께 털린 경우"를 늦추는 보조 수단일 뿐이다.');
}

/**
 * 페퍼(서버 비밀값)를 스크립트 속성에 설정한다. **최초 1회만 실행한다.**
 *
 * 이미 있으면 덮어쓰지 않는 이유: 페퍼를 바꾸면 **기존 비밀번호가 전부 검증 불가**가 되어
 * 전원이 로그인하지 못한다. 실수로 한 번 더 실행하는 것만으로 그런 일이 생기면 안 된다.
 * @returns {void}
 */
function debug_setupPepper() {
  var properties = PropertiesService.getScriptProperties();
  var existing = properties.getProperty(PASSWORD_PEPPER_PROPERTY);

  Logger.log('=== 페퍼 설정 ===');

  if (existing) {
    Logger.log('✅ 이미 설정돼 있습니다. (길이 ' + existing.length + '자)');
    Logger.log('');
    Logger.log('⚠️ 값을 바꾸거나 지우지 마세요. 바꾸면 모든 계정이 로그인 불가가 되어');
    Logger.log('   비밀번호를 전원 재발급해야 합니다.');
    return;
  }

  properties.setProperty(PASSWORD_PEPPER_PROPERTY, auth_generatePepper());
  Logger.log('✅ 새 페퍼를 생성해 스크립트 속성에 저장했습니다.');
  Logger.log('');
  Logger.log('   키 이름: ' + PASSWORD_PEPPER_PROPERTY);
  Logger.log('   값은 로그에 찍지 않습니다. 확인이 필요하면');
  Logger.log('   프로젝트 설정 → 스크립트 속성에서 볼 수 있습니다.');
  Logger.log('');
  Logger.log('⚠️ 이 값을 잃어버리면 모든 비밀번호를 복구할 수 없습니다.');
  Logger.log('   스크립트 프로젝트를 옮기거나 재생성할 때 반드시 함께 옮기세요.');
}

/**
 * 시트를 건드리지 않고 해시·세션·권한 로직을 검증한다.
 *
 * 실제 계정을 만들지 않는 이유: 진단 함수가 `_계정` 탭에 쓰레기 행을 남기면
 * 그 행이 **로그인 가능한 계정**으로 남는다.
 * @returns {void}
 */
function debug_selfTestAuth() {
  // 페퍼가 없으면 모든 해시 검사가 같은 예외로 터져 원인을 알기 어렵다. 먼저 걸러낸다.
  try {
    auth_requirePepper_();
  } catch (error) {
    Logger.log('=== 인증 로직 자가 검증 ===');
    Logger.log('❌ ' + error.message);
    Logger.log('   `debug_setupPepper()`를 먼저 실행한 뒤 다시 시도하세요.');
    return;
  }

  var results = [];

  /**
   * 검사 한 건을 기록한다.
   * @param {string} name 검사 이름
   * @param {boolean} passed 통과 여부
   * @param {string} detail 추가 설명
   * @returns {void}
   */
  function check(name, passed, detail) {
    results.push({ name: name, passed: passed, detail: detail || '' });
  }

  // ── 해시 ──────────────────────────────────────────────────────
  var salt = auth_generateSalt();
  var hash = auth_encodePasswordHash('CorrectHorse12', salt);

  check('솔트가 base64 16바이트', Utilities.base64Decode(salt).length === 16, salt);
  check('해시 포맷이 alg$iter$hash', hash.split('$').length === 3, hash.substring(0, 24) + '...');
  check('올바른 비밀번호 통과', auth_verifyPassword('CorrectHorse12', salt, hash) === true);
  check('틀린 비밀번호 거부', auth_verifyPassword('CorrectHorse13', salt, hash) === false);
  check(
    '다른 솔트로는 불일치',
    auth_verifyPassword('CorrectHorse12', auth_generateSalt(), hash) === false,
  );
  check('깨진 해시 거부', auth_verifyPassword('CorrectHorse12', salt, 'garbage') === false);

  // 빈 입력으로 예외가 나면 로그인이 INVALID_CREDENTIALS가 아니라 INTERNAL_ERROR로 떨어진다.
  // 실제로 그렇게 터진 적이 있어 검사를 남긴다 (GAS는 빈 바이트 배열을 HMAC 인자로 받지 않는다).
  check('빈 비밀번호 거부 (예외 아님)', auth_verifyPassword('', salt, hash) === false);
  check('null 비밀번호 거부 (예외 아님)', auth_verifyPassword(null, salt, hash) === false);
  check('빈 솔트 거부', auth_verifyPassword('CorrectHorse12', '', hash) === false);

  // 같은 비밀번호라도 솔트가 다르면 해시가 달라야 한다(레인보우 테이블 방어).
  var otherHash = auth_encodePasswordHash('CorrectHorse12', auth_generateSalt());
  check('같은 비번 + 다른 솔트 → 다른 해시', hash !== otherHash);

  // 옛 반복 횟수로 만든 해시도 검증되어야 한다(점진적 상향).
  var legacy = PASSWORD_ALGORITHM + '$100$' + auth_deriveKey('CorrectHorse12', salt, 100);
  check('옛 반복 횟수 해시도 검증됨', auth_verifyPassword('CorrectHorse12', salt, legacy) === true);
  check('옛 반복 횟수는 재해시 대상', auth_needsRehash(legacy) === true);
  check('현재 반복 횟수는 재해시 불필요', auth_needsRehash(hash) === false);

  // ── 임시 비밀번호 ─────────────────────────────────────────────
  var temp = auth_generateTempPassword();
  var temp2 = auth_generateTempPassword();
  check('임시 비번 길이', temp.length === TEMP_PASSWORD_LENGTH, temp);
  check('임시 비번이 매번 다름', temp !== temp2);
  check('임시 비번에 혼동 문자 없음', !/[0O1lI]/.test(temp));

  // ── 정책 ──────────────────────────────────────────────────────
  check('짧은 비번 거부', auth_checkPasswordPolicy('Ab1').ok === false);
  check('숫자 없는 비번 거부', auth_checkPasswordPolicy('abcdefghijk').ok === false);
  check('영문 없는 비번 거부', auth_checkPasswordPolicy('12345678901').ok === false);
  check('공백 포함 거부', auth_checkPasswordPolicy('abc def 123').ok === false);
  check('정상 비번 통과', auth_checkPasswordPolicy('MyPassword12').ok === true);

  // ── 세션 ──────────────────────────────────────────────────────
  var fakeEmail = 'selftest@example.invalid';
  var session = auth_createSession({
    email: fakeEmail,
    role: ROLES.EMPLOYEE,
    mustChangePassword: false,
  });
  check('토큰 길이 64(=256비트)', session.token.length === 64);
  check('세션 TTL 6시간', session.expiresInSeconds === 21600);

  var read = auth_readSession(session.token);
  check('세션 조회됨', read !== null && read.email === fakeEmail);
  check('employeeId = 이메일', read !== null && read.employeeId === fakeEmail);
  check('없는 토큰은 null', auth_readSession('nonexistent-token') === null);

  // 비밀번호 변경 시 다른 기기 세션이 끊기는지
  auth_bumpSessionEpoch(fakeEmail);
  check('세대값 갱신 후 기존 세션 무효', auth_readSession(session.token) === null);

  var session2 = auth_createSession({
    email: fakeEmail,
    role: ROLES.EMPLOYEE,
    mustChangePassword: false,
  });
  check('갱신 후 새 세션은 유효', auth_readSession(session2.token) !== null);
  auth_destroySession(session2.token);
  check('로그아웃 후 즉시 무효', auth_readSession(session2.token) === null);

  // ── 권한 ──────────────────────────────────────────────────────
  var admin = { email: 'a@x.com', role: ROLES.ADMIN };
  var employee = { email: 'b@x.com', role: ROLES.EMPLOYEE };

  check('관리자는 관리자 권한 충족', auth_hasRole(admin, ROLES.ADMIN) === true);
  check('임직원은 관리자 권한 미충족', auth_hasRole(employee, ROLES.ADMIN) === false);
  check('관리자는 임직원 권한도 충족', auth_hasRole(admin, ROLES.EMPLOYEE) === true);
  check('세션 없으면 미충족', auth_hasRole(null, ROLES.EMPLOYEE) === false);
  check('알 수 없는 역할은 최소 권한', auth_normalizeRole('SUPERUSER') === ROLES.EMPLOYEE);
  check('빈 역할은 최소 권한', auth_normalizeRole('') === ROLES.EMPLOYEE);

  // 타인 데이터 조회 차단 (스텝 4 DoD)
  check(
    '임직원이 타인 이메일을 넣어도 본인으로 고정',
    auth_resolveTargetEmail(employee, 'victim@x.com') === 'b@x.com',
  );
  check(
    '관리자는 지정 대상 조회 가능',
    auth_resolveTargetEmail(admin, 'target@x.com') === 'target@x.com',
  );

  // ── 라우트 권한 선언 ──────────────────────────────────────────
  var publicActions = [];
  var adminActions = [];
  Object.keys(ROUTES).forEach(function (action) {
    var access = resolveAccess_(ROUTES[action]);
    if (access === ACCESS_PUBLIC) publicActions.push(action);
    if (access === ROLES.ADMIN) adminActions.push(action);
  });
  check(
    '공개 action은 ping·login뿐',
    publicActions.length === 2 &&
      publicActions.indexOf('ping') !== -1 &&
      publicActions.indexOf('login') !== -1,
    publicActions.join(', '),
  );

  // ── 출력 ──────────────────────────────────────────────────────
  var failed = 0;
  Logger.log('=== 인증 로직 자가 검증 ===');
  for (var i = 0; i < results.length; i++) {
    var mark = results[i].passed ? '✅' : '❌';
    if (!results[i].passed) failed++;
    Logger.log(
      '  ' + mark + ' ' + results[i].name + (results[i].detail ? ' — ' + results[i].detail : ''),
    );
  }
  Logger.log('');
  Logger.log(
    failed === 0
      ? '✅ ' + results.length + '건 전부 통과'
      : '❌ ' + results.length + '건 중 ' + failed + '건 실패',
  );
  Logger.log('');
  Logger.log('공개 action: ' + publicActions.join(', '));
  Logger.log('관리자 전용 action: ' + adminActions.join(', '));
}

/**
 * 최초 관리자 계정을 만든다.
 *
 * 편집기를 실행하는 **본인 계정**으로 만든다. 웹 API에 관리자 생성 엔드포인트를 두지 않은
 * 이유는 관리자가 0명인 상태에서 그 엔드포인트가 곧 "누구나 관리자" 구멍이 되기 때문이다.
 * @returns {void}
 */
function debug_bootstrapAdmin() {
  var email = Session.getEffectiveUser().getEmail();

  Logger.log('=== 최초 관리자 계정 발급 ===');
  Logger.log('대상: ' + email);

  try {
    var result = svc_bootstrapAdmin(email);
    Logger.log('');
    Logger.log('✅ 생성 완료');
    Logger.log('  이메일      : ' + result.email);
    Logger.log('  임시 비밀번호: ' + result.tempPassword);
    Logger.log('');
    Logger.log('⚠️ 이 비밀번호는 **다시 볼 수 없습니다.** 지금 복사하세요.');
    Logger.log('   최초 로그인 시 변경이 강제됩니다. 변경 후에는 이 로그를 지우세요.');
  } catch (error) {
    Logger.log('');
    Logger.log('❌ ' + error.message);
    Logger.log('   이미 있는 계정이라면 비밀번호 초기화는 관리자 화면에서 하세요.');
  }
}

/**
 * `_계정` 탭 상태를 점검한다. (솔트·해시는 출력하지 않는다)
 * @returns {void}
 */
function debug_inspectAccounts() {
  Logger.log('=== `_계정` 탭 점검 ===');

  try {
    var summary = svc_listAccounts();
    Logger.log('총 ' + summary.accounts.length + '개 계정 / 관리자 ' + summary.adminCount + '명');

    if (summary.adminCount === 0) {
      Logger.log('⚠️ 관리자가 없습니다. `debug_bootstrapAdmin()`을 실행하세요.');
    }

    var pending = 0;
    var locked = 0;
    var now = new Date().getTime();
    var algorithms = {};

    for (var i = 0; i < summary.accounts.length; i++) {
      var account = summary.accounts[i];
      if (account.mustChangePassword) pending++;
      if (account.lockedUntil !== null && account.lockedUntil.getTime() > now) locked++;
      if (!account.hasPassword) {
        Logger.log('  ⚠️ 비밀번호 미설정: ' + lib_maskEmail(account.email));
      }
      algorithms[account.hashAlgorithm] = (algorithms[account.hashAlgorithm] || 0) + 1;
    }

    Logger.log('  비밀번호 변경 대기: ' + pending + '명');
    Logger.log('  현재 잠긴 계정    : ' + locked + '명');
    Logger.log('');

    // 저장된 해시의 세대가 지금 코드와 다르면 로그인이 "비밀번호 불일치"로만 보인다.
    // 원인을 바로 집어낼 수 있도록 세대를 세어 보여준다.
    Logger.log('저장된 해시 알고리즘 (현재 코드 기준: ' + PASSWORD_ALGORITHM + ')');
    var algorithmKeys = Object.keys(algorithms);
    for (var a = 0; a < algorithmKeys.length; a++) {
      var key = algorithmKeys[a];
      var mark = key === PASSWORD_ALGORITHM ? '✅' : '⚠️';
      Logger.log('  ' + mark + ' ' + (key || '(없음)') + ' — ' + algorithms[key] + '건');
      if (key !== PASSWORD_ALGORITHM && key !== '') {
        Logger.log('     이 계정들은 현재 코드로 검증되지 않습니다.');
        Logger.log('     웹앱이 옛 버전을 돌고 있지 않은지(재배포 누락) 확인하세요.');
      }
    }
    Logger.log('');

    var employees = repo_listActiveEmployees();
    var existing = repo_listAccountEmails();
    var withoutAccount = employees.filter(function (employee) {
      return existing[employee.email] === undefined;
    });
    Logger.log(
      '명부 재직자 ' + employees.length + '명 중 계정 없음: ' + withoutAccount.length + '명',
    );
    if (withoutAccount.length > 0) {
      Logger.log('  → `provisionEmployeeAccounts` action으로 일괄 발급할 수 있습니다.');
    }
  } catch (error) {
    Logger.log('❌ ' + error.message);
  }
}

/**
 * 최근 감사 로그를 출력한다.
 * @returns {void}
 */
function debug_recentAudit() {
  Logger.log('=== 최근 감사 로그 ===');

  try {
    var entries = repo_readRecentAudit(30);
    if (entries.length === 0) {
      Logger.log('기록이 없습니다.');
      return;
    }
    for (var i = 0; i < entries.length; i++) {
      var entry = entries[i];
      var at =
        entry.at === null
          ? '(시각없음)'
          : Utilities.formatDate(entry.at, 'Asia/Seoul', 'MM-dd HH:mm:ss');
      Logger.log(
        '  ' +
          at +
          '  ' +
          entry.result +
          '  ' +
          entry.action +
          '  ' +
          entry.actor +
          (entry.errorMessage ? '  — ' + entry.errorMessage : ''),
      );
    }
  } catch (error) {
    Logger.log('❌ ' + error.message);
  }
}
