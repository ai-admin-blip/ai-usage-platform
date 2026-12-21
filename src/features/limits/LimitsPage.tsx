import { useCallback, useState } from 'react';
import { applyLimitSync, previewLimitSync } from '../../api/limits';
import { DataState } from '../../components/DataState';
import { clearCache } from '../../hooks/response-cache';
import { Panel } from '../../components/Panel';
import { useAsyncData } from '../../hooks/use-async-data';
import { formatCount, formatUsd } from '../../lib/format';
import type { LimitChange, LimitSyncReport } from '../../types/limits';
import './limits.css';

/**
 * 한도 값을 화면에 적을 문자열로 바꾼다.
 *
 * `null`을 `(공백)`으로 쓰는 이유: 명부가 비어 있다는 것은 **한도가 없다는 뜻이 아니라
 * 적어 두지 않았다는 뜻**이다. `$0`으로 찍으면 "한 푼도 못 쓴다"는 다른 뜻이 된다 (Q-4).
 * 문자열(`무제한`)은 그대로 둔다 — 숫자로 바꿀 값이 아니다.
 * @param value 서버가 준 한도 값
 * @returns 화면 문자열
 */
function formatLimitCell(value: number | string | null): string {
  if (value === null) return '(공백)';
  if (typeof value === 'string') return value;
  // 통화 토글을 타지 않고 **USD로 고정**한다. API가 주는 값이 USD이고, 이 화면은
  // 명부와 API를 글자 그대로 맞춰 보는 자리라 환산하면 비교가 흐려진다.
  return formatUsd(value);
}

/**
 * 한도 출처를 사람이 읽는 말로 바꾼다.
 *
 * 코드값을 그대로 쓰면 화면에 `seat_tier`가 뜬다. 출처를 보여주는 이유는
 * **왜 그 금액인지**가 한도를 조정할 때 필요하기 때문이다 — 개인 지정은 그 사람만
 * 바꾸면 되지만, 좌석 등급이나 그룹에서 상속받은 값은 **다른 사람도 함께 바뀐다.**
 */
const SOURCE_LABEL: Record<string, string> = {
  user: '개인 지정',
  seat_tier: '좌석 등급',
  rbac_group: '그룹',
};

/**
 * 한도 관리 화면.
 *
 * **고치는 화면이 아니라 맞추는 화면이다.** 한도는 Claude 콘솔에서 실제로 적용되는
 * 값이 정답이고 명부는 사본이다 (Q-37). 둘이 다르면 **한도 대비율이 통째로 틀린다** —
 * $200 쓰는 사람이 $50 한도로 4배 초과처럼 보인다.
 *
 * 한도를 올리고 내리는 경로를 두지 않은 이유: `POST /v1/organizations/spend_limits`는
 * 존재하지만 Admin 키로 막혀 있을 수 있다 (Q-33 — 문서에 403 오류가 적혀 있다).
 * 확인되지 않은 엔드포인트를 추측해 만들지 않는다 (§7). 그 일은 콘솔에서 한다.
 *
 * 미리보기와 실행을 나눈 이유 (§5.4): 사람이 적어 둔 값을 덮으므로, **무엇이 바뀌는지
 * 보고 나서** 누르게 한다. 바뀐 칸은 전부 감사 로그에 남는다.
 * @returns 한도 관리 화면
 */
export function LimitsPage() {
  const load = useCallback(() => previewLimitSync(), []);
  const preview = useAsyncData(load);

  const [isApplying, setIsApplying] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [applied, setApplied] = useState<LimitSyncReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const apply = useCallback(async (): Promise<void> => {
    setIsApplying(true);
    setError(null);
    try {
      setApplied(await applyLimitSync());
      // 한도가 바뀜면 **한도 대비율이 전부** 바뀜다. 다른 메뉴의 캐시를 비운다.
      clearCache();
      // 쓴 뒤에는 **다시 조회한다.** 화면에 옛 목록이 남으면 이미 처리한 칸을
      // 또 바꿔야 하는 것으로 읽힌다.
      preview.reload();
    } catch {
      setError('반영하지 못했습니다. 권한과 Claude 키 설정을 확인해주세요.');
    } finally {
      setIsApplying(false);
      setIsConfirming(false);
    }
  }, [preview]);

  const report = preview.data;
  const changes: readonly LimitChange[] = report?.changes ?? [];

  return (
    <div className="limits">
      <header className="limits__header">
        <h1 className="limits__title">한도 관리</h1>
        <p className="limits__subtitle">
          Claude Enterprise의 실제 적용 한도를 명부에 맞춥니다 · 한도 자체의 증감은 Claude 콘솔에서
          합니다
        </p>
      </header>

      <Panel
        title="명부와 API 비교"
        description="API가 말하는 실제 적용값과 명부에 적힌 값이 다른 칸"
      >
        <DataState
          isLoading={preview.isLoading}
          error={preview.error}
          isEmpty={report !== null && changes.length === 0}
          emptyMessage="명부가 API와 일치합니다. 바꿀 칸이 없습니다."
          onRetry={preview.reload}
        >
          {report !== null && (
            <>
              <ul className="limits__summary">
                <li>
                  API 한도 <strong>{formatCount(report.apiRowCount, '건')}</strong>
                </li>
                <li>
                  이미 같음 <strong>{formatCount(report.unchanged, '칸')}</strong>
                </li>
                <li className="limits__summary--accent">
                  바뀔 칸 <strong>{formatCount(changes.length, '칸')}</strong>
                </li>
              </ul>

              {/*
                명부 밖 인원을 **접지 않고** 보여준다. 코드가 행을 만들지 않으므로(Q-37)
                사람이 명부를 고치지 않으면 그 사람들의 한도는 영영 비어 있다.
              */}
              {report.notInRoster.length > 0 && (
                <p className="limits__note" role="note">
                  <span aria-hidden="true">⚠️ </span>
                  API에는 있는데{' '}
                  <strong>명부에 없는 사람 {formatCount(report.notInRoster.length, '명')}</strong>.
                  코드가 행을 만들지 않습니다 — 오타난 이메일이 조용히 새 사람으로 생기기
                  때문입니다. 명부에 추가해야 이 사람들의 한도가 채워집니다.
                </p>
              )}

              <table role="table" className="data-table limits__table">
                <caption className="visually-hidden">명부와 다른 한도 목록</caption>
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader" scope="col">
                      사내이메일
                    </th>
                    <th role="columnheader" scope="col">
                      명부 (지금)
                    </th>
                    <th role="columnheader" scope="col">
                      API (실제 적용)
                    </th>
                    <th role="columnheader" scope="col">
                      출처
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {changes.map((change) => (
                    <tr role="row" key={change.email}>
                      <th role="rowheader" scope="row" className="limits__email">
                        {change.email}
                      </th>
                      <td
                        role="cell"
                        data-label="명부 (지금)"
                        className="limits__num limits__before"
                      >
                        {formatLimitCell(change.before)}
                      </td>
                      <td
                        role="cell"
                        data-label="API (실제 적용)"
                        className="limits__num limits__after"
                      >
                        {formatLimitCell(change.after)}
                      </td>
                      <td role="cell" data-label="출처">
                        {SOURCE_LABEL[change.source] ?? change.source}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </DataState>
      </Panel>

      {changes.length > 0 && (
        <Panel
          title="명부에 반영"
          description="API 값으로 명부의 한도 칸을 덮어씁니다 · 바뀐 칸은 감사 로그에 남습니다"
        >
          {error !== null && (
            <p className="limits__error" role="alert">
              {error}
            </p>
          )}

          {isConfirming ? (
            <div className="limits__confirm" role="alertdialog" aria-label="한도 반영 확인">
              <p className="limits__confirm-text">
                {formatCount(changes.length, '칸')}을 덮어씁니다. 사람이 적어 둔 값이 사라집니다 —
                되돌리려면 명부에서 직접 고쳐야 합니다. 계속할까요?
              </p>
              <div className="limits__actions">
                <button
                  type="button"
                  className="limits__button limits__button--danger"
                  disabled={isApplying}
                  onClick={() => void apply()}
                >
                  {isApplying ? '반영 중…' : '반영한다'}
                </button>
                <button
                  type="button"
                  className="limits__button"
                  disabled={isApplying}
                  onClick={() => setIsConfirming(false)}
                >
                  취소
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="limits__button limits__button--danger"
              onClick={() => setIsConfirming(true)}
            >
              {formatCount(changes.length, '칸')} 반영하기
            </button>
          )}

          {/*
            매일 09:00 트리거가 같은 일을 한다 (Q-42). 그걸 적어 두는 이유:
            여기서 안 눌러도 내일이면 맞춰진다는 것을 알면 **급하게 누르지 않는다.**
          */}
          <p className="limits__note">
            매일 09:00에 자동으로도 맞춰집니다. 지금 눌러야 하는 것은 아닙니다.
          </p>
        </Panel>
      )}

      {applied !== null && (
        <Panel title="반영 결과">
          <ul className="limits__summary">
            <li>
              한도 <strong>{formatCount(applied.written, '칸')}</strong>
            </li>
            <li>
              라이선스 <strong>{formatCount(applied.licenseWritten, '칸')}</strong>
            </li>
          </ul>
          {/*
            라이선스 칸을 함께 채운다 (Q-42). API에 한도가 있다는 건 그 사람이 실제
            멤버라는 뜻이라, 한도만 채우고 라이선스를 비워 두면 명부만 보는 사람에게
            "한도는 있는데 권한은 없는" 모순으로 보인다.
          */}
          <p className="limits__note">
            API에 한도가 있다는 것은 그 사람이 실제 멤버라는 뜻이라, 라이선스 칸도 함께 채웁니다.
          </p>
          <p className="limits__note">
            <span aria-hidden="true">⚠️ </span>
            한도가 바뀌면 <strong>과거 달의 한도 대비율도 달라집니다.</strong> 사용량 분석에서
            재집계하면 반영됩니다.
          </p>
        </Panel>
      )}
    </div>
  );
}
