/**
 * ===================================================================
 * 초기 세팅 서비스 — 자동 생성 탭에 헤더 기록
 * ===================================================================
 * `_` 접두 탭 6개는 시트에 이미 만들어져 있고(Q-10), 여기서 **헤더만** 기록한다.
 * 탭을 코드로 생성하지 않는 이유: 사람이 만든 탭을 코드가 임의로 추가·삭제하면
 * 시트 구조의 책임 소재가 흐려진다 (CLAUDE.md 7절).
 */

/** 자동 생성 탭별 헤더 정의. */
var AUTO_SHEET_HEADERS = {
  _집계_월별: [
    '월',
    '구독키',
    '소속법인',
    '본부',
    '부서',
    '제품',
    '모델',
    '요청수',
    '입력토큰',
    '출력토큰',
    '사용액_USD',
    '활성사용자수',
    '집계시각',
  ],
  // 제품별 금액 5열을 개인 집계에 둔 이유: `_집계_월별`에는 제품 축이 있지만 **이메일이 없고**,
  // 개인 집계는 이메일이 있지만 제품을 합산해버려 "개인 x 제품" 조합을 복원할 수 없었다.
  // 사용량 분석 화면이 1인당 제품 비중을 보여주려면 이 열들이 필요하다 (2026-12-02).
  _집계_개인월별: [
    '월',
    '구독키',
    '사내이메일',
    '성명',
    '직급',
    '소속법인',
    '본부',
    '부서',
    '사용액_USD',
    '한도_USD',
    '한도대비_PCT',
    '요청수',
    '제품_Chat_USD',
    '제품_ClaudeCode_USD',
    '제품_ClaudeDesign_USD',
    '제품_Cowork_USD',
    '제품_기타_USD',
    // 제품별 **요청수**를 금액과 따로 둔다 (2026-12-07).
    // 선결제 구독은 제품별 금액이 전부 0이라(Q-20) 금액으로는 비중을 만들 수
    // 없고, 화면의 제품 비중 칸이 통째로 비었다. 한 칸에 두 단위를 섮지 않는 이유는
    // 나중에 누가 그 칸을 금액으로 더하면 **조용히 틀리기** 때문이다 (§4.4).
    '요청_Chat',
    '요청_ClaudeCode',
    '요청_ClaudeDesign',
    '요청_Cowork',
    '요청_기타',
    '집계시각',
  ],
  _감사로그: [
    '발생시각',
    '요청ID',
    '행위자',
    '액션',
    '구독키',
    '대상이메일',
    '변경전',
    '변경후',
    '결과',
    '오류메시지',
  ],
  _작업큐: [
    '작업ID',
    '생성시각',
    '유형',
    '구독키',
    '대상이메일',
    '내용',
    '상태',
    '실행방식',
    '요청자',
    '확인자',
    '실행시각',
    '오류메시지',
  ],
  /*
   * 월별 환율. 매달 1일 트리거가 한국수출입은행 매매기준율을 받아 기록한다.
   *
   * 월별로 두는 이유: 11월 사용액을 오늘 환율로 환산하면 틀린다. 각 달의 금액은
   * **그 달의 환율**로 바꿔야 하고, 한 번 고정해 두면 다시 조회해도 숫자가 흔들리지 않는다.
   * 제공사 장애 시 사람이 손으로 채울 수 있어야 해서, 코드는 **해당 월 한 행만** 덮어쓴다.
   */
  _환율: ['적용월', '통화', '매매기준율', '고시일자', '출처', '수집시각'],
  // `_청구`는 **사람이 적는 탭**이다(Q-9). 코드는 헤더만 만들고 내용은 읽기만 한다.
  _청구: ['청구월', '구독키', '청구금액_USD', '청구금액_KRW', '적용환율', '비고'],
  _계정: [
    '사내이메일',
    '역할',
    '솔트',
    '비밀번호해시',
    '강제변경',
    '비밀번호변경시각',
    '로그인실패횟수',
    '잠금해제시각',
    '최근로그인시각',
  ],
};

/**
 * 자동 생성 탭에 헤더를 기록한다. 이미 헤더가 있는 탭은 건너뛴다(멱등).
 *
 * `_조직_본부매핑`은 매핑 서비스가 자체 헤더를 기록하므로 여기서 제외한다.
 * @returns {{created: string[], skipped: string[], missing: string[]}} 처리 결과
 */
function svc_setupAutoSheets() {
  var created = [];
  var skipped = [];
  var missing = [];

  Object.keys(AUTO_SHEET_HEADERS).forEach(function (sheetName) {
    try {
      var didCreate = io_ensureHeaders(sheetName, AUTO_SHEET_HEADERS[sheetName]);
      if (didCreate) created.push(sheetName);
      else skipped.push(sheetName);
    } catch (error) {
      // 탭이 없으면 사람이 만들어야 한다. 코드가 임의로 탭을 추가하지 않는다.
      missing.push(sheetName);
    }
  });

  // `_조직_본부매핑`은 **사람이 관리하는 사전**이라 헤더를 코드가 만들지 않는다.
  // 구조가 코드의 기대와 맞는지만 확인하고, 틀리면 알려준다.
  try {
    var dictionary = repo_readDivisionDictionary();
    if (dictionary.divisions.length === 0) {
      missing.push(SHEET_NAMES.ORG_MAPPING + ' (본부가 한 건도 없음)');
    } else {
      skipped.push(SHEET_NAMES.ORG_MAPPING + ' (사전 ' + dictionary.divisions.length + '개 본부)');
    }
  } catch (error) {
    missing.push(SHEET_NAMES.ORG_MAPPING);
  }

  return { created: created, skipped: skipped, missing: missing };
}

/**
 * 시트 구조가 코드의 기대와 맞는지 점검한다.
 *
 * 열 추가·이름 변경으로 조용히 깨지는 것을 막기 위한 진단용. 결과를 사람이 읽고 판단한다.
 * @returns {Object[]} `{target, ok, message}` 배열
 */
function svc_verifySheetStructure() {
  var results = [];

  // 1) 명부: 구독 레지스트리의 모든 그룹이 실제로 존재하는가
  [SHEET_NAMES.ACTIVE_MEMBERS, SHEET_NAMES.LEFT_MEMBERS].forEach(function (sheetName) {
    try {
      var values = io_readAll(sheetName);
      var grouped = io_buildGroupedHeaderIndex(values[0], values[1]);
      var missingGroups = [];

      for (var i = 0; i < SUBSCRIPTIONS.length; i++) {
        if (!grouped[SUBSCRIPTIONS[i].memberGroup]) {
          missingGroups.push(SUBSCRIPTIONS[i].memberGroup);
        }
      }

      results.push({
        target: sheetName,
        ok: missingGroups.length === 0,
        message:
          missingGroups.length === 0
            ? '구독 그룹 ' + SUBSCRIPTIONS.length + '개 모두 확인'
            : '누락된 그룹: ' + missingGroups.join(', '),
      });
    } catch (error) {
      results.push({ target: sheetName, ok: false, message: error.message });
    }
  });

  // 2) 사용량 탭: 필수 헤더가 있는가
  var usageSheets = config_listUsageSheets();
  for (var i = 0; i < usageSheets.length; i++) {
    try {
      var values = io_readAll(usageSheets[i]);
      var index = io_buildHeaderIndex(values.length > 0 ? values[0] : []);
      var ok = index[USAGE_HEADERS.EMAIL] !== undefined && index[USAGE_HEADERS.MONTH] !== undefined;
      results.push({
        target: usageSheets[i],
        ok: ok,
        message: ok ? '헤더 확인' : '`월` 또는 `user_email` 헤더 없음',
      });
    } catch (error) {
      results.push({ target: usageSheets[i], ok: false, message: error.message });
    }
  }

  var apiConfig = {};

  // 3) API연동: 구독별 한도 항목을 찾을 수 있는가
  //    실패 이유를 "그룹 없음 / 항목 없음 / 값 비어 있음"으로 구분해 보여준다.
  //    같은 메시지로 뭉뚱그리면 어디를 고쳐야 할지 알 수 없어 확인에 한 번 더 왕복이 생긴다.
  try {
    apiConfig = repo_readApiConfig();
    for (var j = 0; j < SUBSCRIPTIONS.length; j++) {
      var found = repo_describeSubscriptionLimit(SUBSCRIPTIONS[j].key, apiConfig);
      var message;
      if (found.found) {
        message = '한도 $' + lib_parseNumber(found.value);
      } else {
        message = found.reason;
        if (found.availableItems.length > 0) {
          message += ' → 실제 항목: ' + found.availableItems.join(' / ');
        }
      }
      results.push({
        target: 'API연동 / ' + SUBSCRIPTIONS[j].label,
        ok: found.found,
        message: message,
      });
    }
  } catch (error) {
    results.push({ target: SHEET_NAMES.API_CONFIG, ok: false, message: error.message });
  }

  // 4) 환율: 값이 타당한 범위에 있는가 (오입력된 50 같은 값을 잡아낸다)
  try {
    var rates = repo_describeExchangeRates(apiConfig);
    var applied = repo_getExchangeRate(apiConfig);
    var rateMessage =
      applied === null ? '타당한 환율 값이 없음' : '적용 환율 ' + applied + ' (중앙값)';
    if (rates.invalid.length > 0) {
      var broken = rates.invalid.map(function (entry) {
        return entry.group + '=' + entry.rate;
      });
      rateMessage += ' ⚠️ 범위를 벗어난 값: ' + broken.join(', ');
    }
    results.push({
      target: 'API연동 / 실시간환율',
      ok: applied !== null && rates.invalid.length === 0,
      message: rateMessage,
    });
  } catch (error) {
    results.push({ target: 'API연동 / 실시간환율', ok: false, message: error.message });
  }

  // 5) 좌석수: 구독별 계약 좌석수를 찾을 수 있는가
  try {
    var seatProblems = [];
    for (var m = 0; m < SUBSCRIPTIONS.length; m++) {
      var seats = repo_getSubscriptionSeatTotal(SUBSCRIPTIONS[m].key, apiConfig);
      if (seats === null) seatProblems.push(SUBSCRIPTIONS[m].label);
    }
    results.push({
      target: 'API연동 / 좌석수',
      ok: seatProblems.length === 0,
      message:
        seatProblems.length === 0
          ? '구독 ' + SUBSCRIPTIONS.length + '개 모두 확인'
          : '좌석수를 못 찾음: ' + seatProblems.join(', '),
    });
  } catch (error) {
    results.push({ target: 'API연동 / 좌석수', ok: false, message: error.message });
  }

  // 6) 본부 사전: 명부를 얼마나 덮는가 (신규 부서가 생기면 미지정으로 떨어진다)
  try {
    var coverage = svc_checkOrgMappingCoverage();
    var coverageMessage =
      '재직자 ' +
      coverage.total +
      '명 중 ' +
      coverage.resolved +
      '명 분류 / 미지정 ' +
      coverage.unassigned +
      '명';
    if (coverage.unmapped.length > 0) {
      coverageMessage += ' · 사전에 없는 값 ' + coverage.unmapped.length + '종';
    }
    if (coverage.conflicts.length > 0) {
      coverageMessage += ' · 중복 ' + coverage.conflicts.length + '건';
    }
    if (coverage.missingInExportMap.length > 0) {
      coverageMessage += ' · 내보내기 탭에 없는 본부: ' + coverage.missingInExportMap.join(', ');
    }
    results.push({
      target: SHEET_NAMES.ORG_MAPPING,
      ok:
        coverage.unassigned === 0 &&
        coverage.conflicts.length === 0 &&
        coverage.missingInExportMap.length === 0,
      message: coverageMessage,
    });
  } catch (error) {
    results.push({ target: SHEET_NAMES.ORG_MAPPING, ok: false, message: error.message });
  }

  // 7) 내보내기 본부 목록
  try {
    var divisions = repo_listOfficialDivisions();
    results.push({
      target: SHEET_NAMES.EXPORT_MAP,
      ok: divisions.length > 0,
      message: '공식 본부 ' + divisions.length + '개',
    });
  } catch (error) {
    results.push({ target: SHEET_NAMES.EXPORT_MAP, ok: false, message: error.message });
  }

  return results;
}

/**
 * 자동 생성 탭의 헤더를 **현재 정의로 맞춘다.** 바뀐 탭은 본문을 비운다.
 *
 * 왜 필요한가: `svc_setupAutoSheets`는 멱등을 위해 기존 헤더를 건드리지 않는다.
 * 그래서 열을 추가해도 반영되지 않고, 새 코드가 없는 열을 읽으려다 조용히 빈 값을 얻는다.
 * 사전 집계 탭은 재생성 가능하므로 **비우고 다시 집계**하는 편이 안전하다.
 *
 * ⚠️ 사람이 관리하는 탭(`_조직_본부매핑`·`_청구`)은 **대상에서 제외**한다.
 *    수기 데이터를 지우면 복구할 수 없다.
 * @returns {{upgraded: Object[], unchanged: string[], missing: string[]}} 처리 결과
 */
function svc_upgradeAutoSheetHeaders() {
  // 사람이 적는 탭은 손대지 않는다.
  var HUMAN_MANAGED = ['_청구'];

  var upgraded = [];
  var unchanged = [];
  var missing = [];

  Object.keys(AUTO_SHEET_HEADERS).forEach(function (sheetName) {
    if (HUMAN_MANAGED.indexOf(sheetName) !== -1) {
      unchanged.push(sheetName + ' (수기 관리 — 제외)');
      return;
    }
    try {
      var result = io_upgradeHeaders(sheetName, AUTO_SHEET_HEADERS[sheetName]);
      if (result.changed) {
        upgraded.push({
          sheetName: sheetName,
          clearedRows: result.clearedRows,
          beforeCount: result.before.length,
          afterCount: AUTO_SHEET_HEADERS[sheetName].length,
        });
      } else {
        unchanged.push(sheetName);
      }
    } catch (error) {
      missing.push(sheetName);
    }
  });

  return { upgraded: upgraded, unchanged: unchanged, missing: missing };
}
