# 02. 데이터 모델 · 수집 설계

> 스텝 1 산출물 / 상태: 초안(검토 필요)

> **⚠️ 이 문서의 위치**
> 1차 구현은 **Google Sheets 기준**이며, 구현의 유일한 기준은 `docs/04-sheet-spec.md`다.
> 이 문서는 **나중에 DB로 옮길 때의 논리 모델**과 수집 어댑터 설계를 담는다.
> 따라서 아래 표의 "테이블"은 현재 시트 탭과 1:1로 대응하지 않는다.
> 두 문서가 충돌하면 `04-sheet-spec.md`가 우선한다.

## 1. 설계 원칙

1. **구독(workspace)을 1급 엔티티로 둔다.** 구독이 5개이고 제공사·플랜·API 지원 범위가 제각각이라,
   "Claude 테이블 / ChatGPT 테이블"로 나누면 구독이 늘 때마다 스키마가 흔들린다.
2. **사람(employee)과 구독 계정(employee_account)을 분리한다.** 한 사람이 Claude Enterprise와
   ChatGPT Enterprise 좌석을 동시에 가질 수 있고, 구독마다 이메일이 다를 수 있다.
3. **원본 사실(fact)과 집계(rollup)를 분리한다.** 조회 성능과 재계산 가능성을 동시에 확보한다.
4. **멱등 적재.** 같은 달을 몇 번 수집해도 결과가 같아야 한다.
   (기존 GAS는 "시트 전체를 지우고 다시 쓰는" 방식이라 실패 시 데이터가 날아갈 수 있었다)
5. **금액은 USD 소수로 정규화해 저장하고, 원화는 조회 시 환산한다.** 환율은 스냅샷으로 함께 기록.

## 2. 테이블 (1차에는 스프레드시트 탭 1개 = 테이블 1개)

### `companies`

법인 구분. 본사 / teammint.

| 컬럼   | 타입   | 비고             |
| ------ | ------ | ---------------- |
| `id`   | string | `hq`, `teammint` |
| `name` | string |                  |

### `workspaces`

관리자콘솔 계정 = 구독 단위.

| 컬럼                 | 타입                                   | 비고                                             |
| -------------------- | -------------------------------------- | ------------------------------------------------ |
| `id`                 | string                                 | `claude-ent`, `chatgpt-biz` 등                   |
| `company_id`         | FK                                     |                                                  |
| `provider`           | `'anthropic' \| 'openai'`              |                                                  |
| `plan`               | `'enterprise' \| 'team' \| 'business'` |                                                  |
| `external_org_id`    | string?                                | 제공사 조직 ID                                   |
| `secret_key_name`    | string                                 | **키 값이 아니라 Script Property의 이름만 저장** |
| `ingest_mode`        | `'api' \| 'csv' \| 'manual'`           | 구독별 수집 방식                                 |
| `seat_total`         | number                                 | 계약 좌석 수                                     |
| `seat_unit_cost_usd` | number?                                | 좌석 과금형 플랜용                               |
| `is_active`          | boolean                                |                                                  |

### `employees`

인사 마스터. (기존 `Employee_Master` 대체)

| 컬럼                                            | 타입                 | 비고                                  |
| ----------------------------------------------- | -------------------- | ------------------------------------- |
| `id`                                            | EmployeeId           | 사번 권장                             |
| `company_id`                                    | FK                   |                                       |
| `email`                                         | string               | 정규화 저장(소문자, 제로폭 문자 제거) |
| `name` / `division` / `department` / `position` | string               |                                       |
| `status`                                        | `'active' \| 'left'` |                                       |
| `joined_at` / `left_at`                         | date?                |                                       |

> 기존 코드처럼 **열 위치(K열)로 값을 읽지 않는다.** 모든 접근은 컬럼명 기준.

### `employee_accounts`

사람 ↔ 구독 좌석 매핑. **사용량은 이 키로 집계한다.**

| 컬럼                         | 타입                                   | 비고                                 |
| ---------------------------- | -------------------------------------- | ------------------------------------ |
| `id`                         | string                                 |                                      |
| `employee_id`                | FK?                                    | 미매칭(미등록) 허용 → `null`         |
| `workspace_id`               | FK                                     |                                      |
| `external_user_id`           | string?                                | 제공사의 user id (이메일보다 안정적) |
| `account_email`              | string                                 |                                      |
| `seat_status`                | `'assigned' \| 'invited' \| 'removed'` |                                      |
| `assigned_at` / `removed_at` | date?                                  |                                      |

### `usage_facts`

일 단위 원본 사실.

| 컬럼                                       | 타입                         | 비고                                                                      |
| ------------------------------------------ | ---------------------------- | ------------------------------------------------------------------------- |
| `workspace_id`                             | FK                           |                                                                           |
| `employee_account_id`                      | FK                           |                                                                           |
| `usage_date`                               | date                         |                                                                           |
| `product`                                  | string                       | `chat`, `claude_code`, `claude_design`, `cowork`, `other`                 |
| `model`                                    | string?                      | **기존 GAS는 저장만 하고 집계에 쓰지 않았음 → 이번엔 집계 차원으로 사용** |
| `artifact_type`                            | string?                      | 제공 여부 미확인(§5 참조). 없으면 `null`                                  |
| `requests`                                 | number                       |                                                                           |
| `input_tokens` / `output_tokens`           | number                       |                                                                           |
| `cache_read_tokens` / `cache_write_tokens` | number                       |                                                                           |
| `spend_usd`                                | number                       |                                                                           |
| `credits`                                  | number?                      | ChatGPT 크레딧제용                                                        |
| `code_lines`                               | number?                      |                                                                           |
| `source`                                   | `'api' \| 'csv' \| 'manual'` |                                                                           |
| `ingested_at`                              | datetime                     |                                                                           |

**유니크 키**: `(workspace_id, usage_date, employee_account_id, product, model)` → upsert로 멱등 보장.

### `usage_rollup_monthly`

사전 집계. **조회는 원칙적으로 이 테이블만 읽는다.**

| 컬럼                                                             | 비고                                                                                 |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `month`                                                          | `YYYY-MM`                                                                            |
| `workspace_id`                                                   |                                                                                      |
| `scope_type`                                                     | `'company' \| 'division' \| 'department' \| 'employee'`                              |
| `company_id`                                                     | **항상 채운다.** 법인 간 본부명이 중복될 수 있어 `division`만으로는 키가 되지 않는다 |
| `scope_key`                                                      | 본부명 / 부서키 / employee_id (`company_id`와 묶어서 식별)                           |
| `product` / `model`                                              | 집계 차원(`*`는 전체)                                                                |
| `requests` / `tokens` / `spend_usd` / `credits` / `active_users` | 지표                                                                                 |
| `computed_at`                                                    |                                                                                      |

> 연간 집계는 월 롤업의 합으로 계산한다(별도 테이블 없음). 기존 GAS의 "전체 누적"은
> **연도 구분이 없어 의미가 모호했으므로 폐기**하고, `기간 선택(월/분기/연)`으로 대체한다.

### `spend_limits`

구독별·개인별 한도.

| 컬럼                           | 비고                                      |
| ------------------------------ | ----------------------------------------- |
| `workspace_id` / `employee_id` |                                           |
| `period_type`                  | `'monthly'`                               |
| `limit_usd`                    | `is_unlimited=true`면 무시                |
| `is_unlimited`                 | **제공사 API에서 `null`은 무제한을 의미** |
| `source`                       | `'api' \| 'manual'`                       |
| `synced_at`                    |                                           |

### `admin_tasks`

관리자의 모든 쓰기 액션(라이선스 부여/해지, 한도 증액/감액)을 **작업으로 만든 뒤 확인 단계를 거쳐**
실행한다. 즉시 실행하지 않는다.

| 컬럼                                                            | 비고                                                                  |
| --------------------------------------------------------------- | --------------------------------------------------------------------- |
| `id`                                                            |                                                                       |
| `type`                                                          | `'license_grant' \| 'license_revoke' \| 'limit_change'`               |
| `workspace_id` / `employee_id`                                  |                                                                       |
| `payload`                                                       | 변경 내용 (예: `{ limitUsd: 500 }`)                                   |
| `status`                                                        | `'pending' \| 'executing' \| 'awaiting_manual' \| 'done' \| 'failed'` |
| `execution_mode`                                                | `'api' \| 'manual'` — 구독의 API 지원 여부로 결정                     |
| `requested_by` / `confirmed_by` / `executed_by` / `executed_at` |                                                                       |
| `error_message`                                                 |                                                                       |

> `awaiting_manual`은 **API가 해당 액션을 지원하지 않을 때**의 상태다(D-4).
> 관리자가 콘솔에서 직접 처리한 뒤 완료 체크하면 `done`이 된다.
> API가 나중에 열리면 실행 단계만 자동 경로로 바꾸면 되고, 화면·감사 로그는 그대로 쓴다.

### `audit_logs`

모든 쓰기 액션 기록.

| 컬럼                                  | 비고                                                                           |
| ------------------------------------- | ------------------------------------------------------------------------------ |
| `actor_user_id`                       |                                                                                |
| `action`                              | `LOGIN`, `LIMIT_UPDATE`, `LICENSE_GRANT`, `LICENSE_REVOKE`, `EXPORT`, `INGEST` |
| `workspace_id` / `target_employee_id` |                                                                                |
| `before` / `after`                    | JSON 스냅샷                                                                    |
| `result`                              | `'success' \| 'failed'`                                                        |
| `request_id` / `created_at`           |                                                                                |

### `users` / `sessions`

로그인 계정.

| 컬럼                               | 비고                                                              |
| ---------------------------------- | ----------------------------------------------------------------- |
| `id`                               |                                                                   |
| `employee_id`                      | FK                                                                |
| `role`                             | `'ADMIN' \| 'EMPLOYEE'` (`MANAGER`는 보류, 유니온만 확장하면 됨)  |
| `password_hash`                    | scrypt                                                            |
| `must_change_password`             | **관리자 발급 임시 비밀번호면 `true`** → 최초 로그인 시 변경 강제 |
| `password_updated_at`              |                                                                   |
| `failed_attempts` / `locked_until` | 로그인 시도 제한                                                  |
| `last_login_at`                    |                                                                   |

`sessions`는 GAS `CacheService`에 저장한다(`session:<token>`, TTL 6시간 — CacheService 상한).

### `ingest_runs`

수집 실행 이력. `workspace_id`, `period`, `status`, `row_count`, `started_at`, `finished_at`, `error`.

## 3. 기존 시트 → 새 모델 매핑

| 기존                        | 신규                                                                        |
| --------------------------- | --------------------------------------------------------------------------- |
| `Employee_Master`           | `employees` + `users` + `spend_limits`(K·L열) + `admin_tasks`(완료 체크 열) |
| `Usage_Raw_Monthly`         | `usage_facts` (`source='api'`)                                              |
| `Usage_Raw_ChatGPT_Monthly` | `usage_facts` (`source='csv'`)                                              |
| `ChatGPT_Account_Map`       | `employee_accounts`                                                         |
| `API연동` 탭                | `workspaces` + GAS Script Properties(키) + 앱 설정                          |
| `Division_Export_Map`       | `export_targets` (스텝 9에서 정의)                                          |

**버리는 것**: 시트 셀의 API 키, "전체 누적" 개념, `총시트수` 등 수기 관리 값(API 동기화로 대체).

## 4. Provider 어댑터

구독마다 수집 방식이 다르므로 **하나의 인터페이스에 여러 구현**을 둔다.

```ts
/** 제공사별 사용량 수집 어댑터. 저장소를 알지 못하며, 정규화된 사실만 반환한다. */
export interface UsageProvider {
  readonly workspaceId: WorkspaceId;
  /** 지정 기간의 사용 실적을 정규화해 반환한다. */
  fetchUsage(range: DateRange): Promise<UsageFact[]>;
  /** 구독의 개인별 한도 목록을 반환한다. 미지원이면 null. */
  fetchSpendLimits?(): Promise<SpendLimitSnapshot[] | null>;
  /** 좌석 배정 현황을 반환한다. */
  fetchSeatUsage?(): Promise<SeatUsage | null>;
}
```

구현 예정: `AnthropicApiProvider`, `OpenAiApiProvider`, `CsvUploadProvider`.
어떤 구독에 어떤 구현을 붙일지는 `workspaces.ingest_mode`로 결정한다.

### 이식할 검증된 규약 (기존 GAS에서 확인된 것)

- Anthropic 금액 필드는 **센트 단위** → `/100`으로 USD 변환
- 한도 `amount`가 `null`이면 **무제한**
- Analytics 데이터는 하루 이상 지연될 수 있고, 지연일은 고정이 아니다
  → 오류 응답의 "Latest available data ..." 날짜로 재시도하는 로직을 그대로 가져온다
- 사용량/비용이 **다른 엔드포인트로 나뉘어** 있어 `(user, product, model)` 키로 머지 필요
- 페이지네이션은 `next_page` 커서 방식

## 5. 검증 필요 (실제 키로 확인 후 이 표를 채운다)

| #   | 확인 사항                                                           | 영향                                                                          | 상태 |
| --- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ---- |
| V-1 | Claude **Team Premium** 플랜에서 Admin/Analytics API 사용 가능 여부 | 불가 시 해당 2개 구독은 CSV 수집                                              | ⬜   |
| V-2 | 자회사(teammint) 계정의 키 발급 가능 여부                           | 불가 시 수동 업로드                                                           | ⬜   |
| V-3 | **한도 변경(쓰기) API** 제공 여부                                   | 미제공 시 "증액/감액"은 작업 목록 생성 + 콘솔 수동 반영으로 대체              | ⬜   |
| V-4 | ChatGPT **Enterprise** 사용량 API 실제 경로·응답                    | 기존 GAS 구현은 추측이라 신뢰 불가                                            | ⬜   |
| V-5 | ChatGPT **Business** 플랜의 API 지원 여부                           | 미지원 가능성 높음 → CSV 전제                                                 | ⬜   |
| V-6 | **아티팩트 종류별** 지표 제공 여부                                  | ❌ **없다** (2026-12-07 확정). 최소 단위는 `product` — 아래 참고              | ✅   |
| V-7 | ChatGPT 크레딧 → USD 환산 근거                                      | 기존 설정값(1100크레딧=$77)이 코드에서 미사용이었음. 실제 계약 기준 확인 필요 | ⬜   |

### 2026-12-04 공식 문서 확인 결과

| #    | 확인 사항                             | 결과                                                                                              | 상태 |
| ---- | ------------------------------------- | ------------------------------------------------------------------------------------------------- | ---- |
| V-10 | Claude 멤버 조회 (이메일 ↔ `user_id`) | ✅ **실호출 검증 완료** (2026-12-04, 399명 1페이지). `GET /v1/organizations/users`                | ✅   |
| V-11 | Claude 1인 한도 **조회**              | ✅ **실호출 검증 완료** (2026-12-04, 399건). `GET /v1/organizations/spend_limits/effective`       | ✅   |
| V-12 | Claude 1인 한도 **쓰기**              | ⚠️ 읽기는 됐으므로 403 우려는 줄었다. **쓰기는 여전히 미검증** — 필요해지면 그때 확인한다         | 🟡   |
| V-13 | Claude 라이선스 해제                  | ✅ `DELETE /v1/organizations/users/{user_id}` — 조직에서 제거                                     | 🟡   |
| V-14 | **ChatGPT 좌석 관리 API**             | ❌ **문서에 없다.** OpenAI Admin API는 _API Platform_ 조직용이고 ChatGPT 워크스페이스 좌석과 별개 | ✅   |

- 🟡 = 문서로 확인, **실호출 미검증** (`debug_verifyAdminApi()`로 확인한다)

### 2026-12-04 실호출 결과 (`debug_verifyAdminApi()`)

Claude Enterprise 키 하나로 멤버·한도 **둘 다 읽혔다.** 403은 없었다.

| 항목          | 값                                                                           |
| ------------- | ---------------------------------------------------------------------------- |
| 멤버          | 399명 · 명부 매칭 394 / 명부 밖 5                                            |
| 도메인        | `thesmc` 265 · `socialmc` 76 · `dadecomm` 38 · **`3rabbits` 20** (신규 확인) |
| 한도 조회     | 399건 · 출처 `seat_tier` 319 / **`user` 67** / `rbac_group` 13               |
| 한도 분포     | $50 × 334 · $200 × 18 · $100 × 12 · $1,000 × 2 … · **무제한(null) 12**       |
| **명부 대조** | 일치 50 · **다름 2** · **공백 342** · 명부 밖 5                              |

> **키 접두는 `sk-ant-api01-`다** (길이 108). 문서에서 기대하던 `sk-ant-admin01-`가 아닌데
> 정상 동작한다 → 접두로 키를 판정하지 않는다.
>
> **공백 342건이 문제다.** 비면 구독 기본값 $50로 폴백하는데 실제로는 $100·$200·$1,000·
> 무제한인 사람이 약 65명이다. 그 사람들의 **한도 대비율이 지금 전부 틀렸다.**
> → `svc_syncClaudeEntLimits()`로 API를 정답 삼아 명부를 맞춘다 (Q-37).

- 금액 단위는 **최소 단위 문자열**이다 — _"non-negative integer decimal string in the minor
  unit (cents for USD)"_. `"50000"`이 **$500.00**이다. 숫자로 바로 쓰면 100배 틀린다.
  `amount`가 `null`이면 **무제한**이고 0이 아니다.
- 사람은 **`user_id`로만** 가리킨다. 한도 API는 이메일을 받지 않으므로 멤버 목록으로
  이메일↔ID 역색인을 먼저 만들어야 한다.
- 호출 한도: 멤버 API 100회/분, 한도 API **60회/분**(8개 엔드포인트 공유).

> **V-12 — 쓰기가 막혀 있을 수 있다.** 문서에 `spend_limits_admin_api_writes_not_enabled`
> (403) 오류가 있고 설명이 *"cannot retrieve, set or delete spend limits with an Admin API
> credential"*이다. 그래서 **쓰기 경로를 미리 구현하지 않았다.** `debug_verifyAdminApi()`가
> 읽기만 시도해 상태 코드를 찍고, 403이면 콘솔에서 허용을 받아야 한다.

> **V-14 — _API Platform_ Admin API로는 안 된다.** OpenAI 문서: _"API Platform organization
> Admin keys are separate from ChatGPT workspace Admin keys created in Admin Console."_
> 그 문서들에는 ChatGPT 워크스페이스 좌석·멤버 API가 없다.
>
> **V-15 — 그러나 워크스페이스 쪽은 별도로 있는 것으로 보인다** (2026-12-04 정정).
> OpenAI 릴리스 노트에 _"workspace owners can update built-in roles and seats and remove
> workspace memberships"_가 있고, Admin Console의 **워크스페이스 범위 Admin 키**가
> "supported ChatGPT and Codex administration APIs, including group management and the
> Spend Controls API"에 쓰인다고 돼 있다. 로그용 **Compliance API**도 별도로 있다.
> ⬜ **공식 엔드포인트 레퍼런스를 아직 못 찾았다.** 확인 전까지 구현하지 않는다.
> → **ChatGPT 2종은 당분간 수기 유지.** 단 키는 폐기하지 않는다.

> **원칙**: 검증되지 않은 엔드포인트는 구현하지 않는다. 확인 전까지 해당 구독은 `ingest_mode='csv'`로 둔다.
>
> 환율은 **방어적 파싱 + 진단 함수**로 먼저 구현했다. 실패해도
> `API연동` 탭의 수기 환율로 폴백되어 화면이 멈추지 않고, `debug_verifyExchangeApi()`가
> **실제 응답을 그대로 찍어** 구조를 확인하게 해둔다. 확인 뒤 이 두 줄을 지운다.

## 5-2. 환율 (2026-12-02 확정)

**월별로 고정한다.** 11월 사용액을 오늘 환율로 환산하면 틀리므로, 각 달의 금액은
**그 달의 환율**로 바꾼다. 한 번 받아 `_환율` 탭에 적어 두면 나중에 다시 조회해도 같은
숫자가 나와 보고서가 흔들리지 않는다.

| 항목        | 내용                                                                    |
| ----------- | ----------------------------------------------------------------------- |
| 출처        | **한국수출입은행** Open API — 매매기준율(`deal_bas_r`)                  |
| 인증키 발급 | https://www.koreaexim.go.kr/ir/HPHKIR020M01?apino=2&viewtype=C          |
| 호출 한도   | **일 1,000회** (월 1회 + 소급 수집이라 여유가 크다)                     |
| 키 만료     | **2년마다 재동의 필요** — 만료되면 조용히 실패한다 (운영 런북 항목)     |
| 수집 시점   | 매달 **1일 오전 10시**(KST) 시간 기반 트리거                            |
| 기준일      | 그 달 **1일**. 주말·공휴일이면 **직전 영업일로 최대 10일 역산**         |
| 저장        | `_환율` 탭 (적용월·통화·매매기준율·고시일자·출처·수집시각)              |
| 인증키      | 스크립트 속성 `KOREAEXIM_API_KEY` — **시트 셀·코드에 두지 않는다**      |
| 폴백 순서   | ① 그 달 환율 → ② 직전 달 환율(적용 월을 화면에 밝힘) → ③ `API연동` 수기 |

**하나은행을 쓰지 않은 이유**: 공개 API가 없다. 고시환율 페이지 스크래핑뿐인데 페이지
구조가 바뀌면 조용히 깨지고, 7절("외부 API 구조를 추측해서 구현하지 않는다")에도 어긋난다.

**미래 환율을 쓰지 않는 이유**: 과거 달을 소급 수집할 때 그 달에 없던 값으로 환산하게 된다.
그래서 `repo_findExchangeRateForMonth`는 **요청한 달 이하**에서만 고른다.

**트리거 함수를 따로 둔 이유**: 시간 기반 트리거는 **인자를 넘길 수 없다.** 인자가 필요한
함수를 직접 걸면 `month`가 `undefined`로 들어와 매번 실패한다.

**V-9 해소 (2026-12-02)**: 실제 응답으로 구조를 검증했다. USD 매매기준율 1,333.7 수신 · 호스트 `oapi.koreaexim.go.kr`.

```json
[
  {
    "result": 1,
    "cur_unit": "AED",
    "ttb": "359.48",
    "tts": "366.75",
    "deal_bas_r": "363.12",
    "bkpr": "363",
    "kftc_deal_bas_r": "363.12",
    "cur_nm": "아랍에미리트 디르함"
  }
]
```

통화 수만큼 배열로 들어오고, 쓰는 값은 `cur_unit`과 `deal_bas_r`이다.

검증 과정에서 **`result` 코드**를 발견해 처리를 추가했다. 인증 오류나 일일 한도 초과도
같은 배열 형태로 오는데, 그걸 "USD 항목 없음"으로만 보면 **날짜 문제로 오인해 10일을
거슬러 올라가며 호출을 10번 낭비**한다. 이제 코드를 보고 날짜 문제와 설정 문제를 가르고,
설정 문제면 즉시 멈춘다. 모르는 코드는 **설정 문제로 분류**한다 — 조용히 재시도하는 것보다
사람이 보는 편이 낫다.

**V-8 해소 (2026-12-02)**: 도메인은 `oapi.koreaexim.go.kr` 하나다. 구 도메인
(`www.koreaexim.go.kr`) 병행 가동이 **2026-04-30에 종료**됐다고 공식 명세가 공지했다.
폴백으로 남겨 두면 실패할 때마다 쓸모없는 호출이 한 번 더 나가므로 제거했다.

## 5-1. 한도 결정 규칙 (2026-12-01 확정)

명부의 개인별 한도 열이 **현재 전원 공백**이다(Q-15 확인됨). 그래서 한도를 개인 열에만
의존하면 전원이 "미배정"으로 떨어져 한도 대비율을 하나도 계산할 수 없다.

**적용 순서 (fallback)**

1. **개인 한도** — 명부의 해당 구독 `한도` 열. 값이 있으면 이것이 최우선
2. **구독 기본 한도** — `API연동`의 `한도_프리미엄_USD` 등 (Claude Ent $50 / Premium $125 / Standard $25)
3. 둘 다 없으면 `null` (대비율 계산 제외)

> 개인 열은 **"예외 한도"** 로 쓴다. 전사 공통 한도는 구독 설정에서 오고,
> 특정 인원만 다르게 줄 때 개인 열에 적는 구조다. 이렇게 두면 명부가 비어 있어도 집계가 돌아가고,
> 나중에 Admin API로 개인 한도를 채우면 자동으로 그쪽이 우선한다.

**좌석 보유 판정도 같은 문제를 안고 있다.** 명부 `라이센스` 열이 비어 있어
"누가 어느 구독 좌석을 갖고 있는지"를 명부만으로는 알 수 없다. 보완 순서:

1. 명부 `라이센스` 열 (현재 비어 있음)
2. **사용량 탭에 이메일이 등장하면 그 구독의 좌석 보유자로 간주** (사용 이력이 곧 증거)
3. Admin API의 멤버 목록 (스텝 5에서 키 발급 후)

→ 2번만으로는 **사용량 0인 좌석 보유자**를 놓친다. 총 좌석 수는 `API연동`의
`할당시트수`(Claude Ent 409석)로 보정한다.

## 6. 비용·지표 계산 규칙 (shared/domain에 구현)

| 지표           | 정의                                                                                    |
| -------------- | --------------------------------------------------------------------------------------- |
| 사용금액       | `sum(spend_usd)`. 좌석 과금형은 `seat_unit_cost_usd × 좌석수`를 별도 항목으로 분리 표기 |
| 한도 대비율    | `spend_usd / limit_usd × 100`. 개인 한도 우선, 없으면 구독 기본 한도. 무제한이면 `null` |
| 도입률         | `활성 사용자 / 명부 인원 × 100` (명부 인원 = 재직자 기준)                               |
| 활성 사용자    | 해당 기간 `requests > 0`인 사람 수                                                      |
| 제품/모델 비중 | `제품별 spend / 전체 spend × 100`                                                       |
| 원화 환산      | `spend_usd × rate`. 적용 환율과 기준 시각을 화면에 함께 표기                            |

> 기존 GAS의 "사용 인원" KPI는 내부적으로 **좌석 수로 덮어써져** 활성 사용자와 혼용됐다.
> 신규에서는 `좌석 배정 수`와 `활성 사용자 수`를 **항상 별도 지표로 표기**한다.

---

## 5-3. 아티팩트 종류별 집계는 API에 없다 (V-6 확정, 2026-12-07)

**HTML·문서·PPT·엑셀·이미지·동영상 같은 "무엇을 만들었나"를 주는 축은 Anthropic API에
존재하지 않는다.** 사용량·비용 API의 `group_by`, 응답 필드, Claude Code 분석 지표 어디에도
artifact·attachment·file·mime·output type에 해당하는 것이 없다.

가장 가까운 축은 **`product`** — "무엇으로 만들었나"다.

| `products[]` 값                                                          | 뜻                        |
| ------------------------------------------------------------------------ | ------------------------- |
| `chat` · `claude_code` · `cowork` · `chat_cowork_unified`                | 작업 표면                 |
| **`office_agent`**                                                       | Office 문서 계열로 보인다 |
| **`claude_design`**                                                      | 디자인 계열로 보인다      |
| `claude_in_chrome` · `claude_tag` · `claude_console` · `messages_api` 등 | 그 외 표면                |

> ⚠️ `office_agent`·`claude_design`이 **무엇을 산출하는지는 문서가 말하지 않는다.**
> 이름으로 "PPT·엑셀"이라고 단정하면 추측 구현이 된다 (§7). 둘을 쓰려면 실제 응답에서
> 확인해야 한다.

**그래서 I열에 아티팩트 종류를 넣으려면 수기 입력뿐이다.** API가 채울 수 없다.

## 5-4. 🆕 Analytics API 발견 — 로우데이터 자동 수집의 길 (2026-12-07)

V-6을 조사하다 **기존에 몰랐던 API**를 찾았다. `docs`가 권장하는 신규 엔드포인트다.

| 항목       | 내용                                                                             |
| ---------- | -------------------------------------------------------------------------------- |
| 엔드포인트 | `GET /v1/organizations/analytics/usage` · `GET /v1/organizations/analytics/cost` |
| 베타 헤더  | `anthropic-beta: analytics-usage-cost-2026-08-24` (필수)                         |
| `group_by` | 최대 5개 — **`actor` `model` `product`** `session_id` `rbac_group_id` 등 20종    |
| 버킷       | `1m` · `1h` · `1d`, 생략 시 전체 합계                                            |
| 제약       | 한 요청 **최대 31일**, `starting_at`은 2026-01-01 이후이고 **최근 365일 이내**   |
| 지연       | 약 4시간마다 갱신(최대 24시간), **월말 후 7일간 수정될 수 있다**                 |
| 응답       | `uncached_input_tokens` `output_tokens` `cache_*` `total_tokens` `requests`      |

**이게 왜 중요한가**: `group_by=[actor, model, product]` + `1d` 버킷이면 사용량 탭의
`user_email / model / product / 토큰 / 요청수`를 **그대로** 만들 수 있다. §9.6의
「로우데이터 자동 수집」이 막혀 있던 이유가 "엔드포인트 미확인"이었는데, 그게 풀렸다.

> ⬜ **남은 확인**: 이 API가 **Claude Team 플랜에도** 적용되는지 문서가 말하지 않는다.
> 레거시 `usage_report/messages`는 "Console organizations only"이고 Claude Code 분석은
> "구독 사용량 미포함"이라고 명시한다. Team 2개 구독의 키를 속성에 넣고
> 실호출로 확인해야 한다 (§7 — 추측하지 않는다).
>
> ⚠️ **월말 후 7일간 수치가 바뀐다.** 월초에 지난달을 확정해 버리면 나중에 어긋난다.
> 수집 트리거를 짤 때 그 달을 **다시 덮어쓰는** 구조여야 한다.
