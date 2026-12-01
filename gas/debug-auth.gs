/**
 * ===================================================================
 * 인증 진단 — Apps Script 편집기에서 직접 실행
 * ===================================================================
 * 편집기는 **반환값을 보여주지 않는다.** 그래서 결과를 `Logger.log`로 찍는다.
 * (스텝 3에서 서비스 함수를 그냥 실행했다가 결과를 못 봐서 한 번 헛돌았다.)
 *
 * 실행 순서
 *   1. `debug_benchmarkPasswordHash()` → `PASSWORD_ITERATIONS` 확정
 *   2. `debug_selfTestAuth()`          → 해시·세션·권한 로직 검증 (시트를 건드리지 않음)
 *   3. `debug_bootstrapAdmin()`        → 최초 관리자 계정 발급
 *   4. `debug_inspectAccounts()`       → `_계정` 탭 상태 확인
 */

/**
 * PBKDF2 반복 횟수별 소요 시간을 측정한다.
 *
 * 왜 측정이 필요한가: GAS는 반복 1회마다 JS→Java 왕복이 일어나 속도가 환경에 좌우된다.
 * 일반적인 권장치(수십만 회)를 그대로 쓰면 로그인 한 번이 수 분 걸린다.
 * **로그인 1회 ≈ 300ms**를 목표로, 측정값에서 역산한 권장값을 출력한다.
 * @returns {void}
 */
function debug_benchmarkPasswordHash() {
  var salt = auth_generateSalt();
  var password = 'benchmark-password-1234';
  var samples = [500, 1000, 2000, 4000];

  Logger.log('=== PBKDF2 반복 횟수 벤치마크 ===');
  Logger.log('현재 설정값: PASSWORD_ITERATIONS = ' + PASSWORD_ITERATIONS);
  Logger.log('');

  var perIterationMs = 0;

  for (var i = 0; i < samples.length; i++) {
    var started = new Date().getTime();
    auth_deriveKey(password, salt, samples[i]);
    var elapsed = new Date().getTime() - started;

    perIterationMs = elapsed / samples[i];
    Logger.log(
      '  ' + samples[i] + '회 → ' + elapsed + 'ms  (1회당 ' + perIterationMs.toFixed(4) + 'ms)',
    );
  }

  Logger.log('');
  if (perIterationMs > 0) {
    var recommended = Math.round(300 / perIterationMs / 100) * 100;
    Logger.log('▶ 300ms 목표 기준 권장값: 약 ' + recommended + '회');
    Logger.log('  `gas/auth/password.gs`의 PASSWORD_ITERATIONS를 이 값으로 바꾸세요.');
    Logger.log('  (기존 계정은 해시에 반복 횟수가 들어 있어 그대로 로그인됩니다.)');
    Logger.log('');
    Logger.log(
      '  참고: 480명 일괄 생성 시 예상 소요 = 약 ' +
        Math.round((recommended * perIterationMs * 480) / 1000) +
        '초 → 6분 제한에 걸리면 provisionEmployeeAccounts의 limit을 줄이세요.',
    );
  }
}

/**
 * 시트를 건드리지 않고 해시·세션·권한 로직을 검증한다.
 *
 * 실제 계정을 만들지 않는 이유: 진단 함수가 `_계정` 탭에 쓰레기 행을 남기면
 * 그 행이 **로그인 가능한 계정**으로 남는다.
 * @returns {void}
 */
function debug_selfTestAuth() {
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

    for (var i = 0; i < summary.accounts.length; i++) {
      var account = summary.accounts[i];
      if (account.mustChangePassword) pending++;
      if (account.lockedUntil !== null && account.lockedUntil.getTime() > now) locked++;
      if (!account.hasPassword) {
        Logger.log('  ⚠️ 비밀번호 미설정: ' + account.email);
      }
    }

    Logger.log('  비밀번호 변경 대기: ' + pending + '명');
    Logger.log('  현재 잠긴 계정    : ' + locked + '명');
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
