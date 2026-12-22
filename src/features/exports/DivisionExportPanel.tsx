import { useCallback, useState } from 'react';
import { applyDivisionExport, previewDivisionExport } from '../../api/division-export';
import { DataState } from '../../components/DataState';
import { Panel } from '../../components/Panel';
import { clearCache } from '../../hooks/response-cache';
import { useAsyncData } from '../../hooks/use-async-data';
import { formatCount, formatMonthLabel, formatUsd } from '../../lib/format';
import type { DivisionExportReport } from '../../types/division-export';

/** `DivisionExportPanel`의 입력. */
type DivisionExportPanelProps = {
  /** 내보낼 월 `YYYY-MM` */
  readonly month: string;
};

/**
 * 본부 내보내기 패널.
 *
 * `시트_내보내기` 탭에 등록된 **본부별 대상 스프레드시트**를 열어 그 달 탭을
 * 만들거나 덮어쓴다. 대상은 이 프로젝트의 시트가 아니다.
 *
 * **미리보기 → 확인 → 실행**으로 나눈 이유 (§5.4): 같은 이름 탭을 덮어쓰는 작업이라
 * 누르면 그 탭의 기존 내용이 사라진다. 무엇이 어디로 가는지 보고 나서 누르게 한다.
 *
 * 대상 URL이 없는 본부를 **목록에서 지우지 않는 이유**: 사라지면 그 본부가 보고를
 * 못 받는다는 사실까지 함께 사라진다. 행을 남기고 이유를 적는다.
 *
 * 한 본부가 실패해도 나머지는 계속된다 — 서버가 그렇게 돈다. 실패는 사유와 함께
 * 목록에 남고 감사 로그에도 간다 (Q-46).
 * @param props 컴포넌트 입력
 * @param props.month 내보낼 월
 * @returns 본부 내보내기 패널
 */
export function DivisionExportPanel({ month }: DivisionExportPanelProps) {
  const load = useCallback(() => previewDivisionExport(month), [month]);
  const preview = useAsyncData(load, `division-export:${month}`);

  const [isConfirming, setIsConfirming] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [report, setReport] = useState<DivisionExportReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const apply = useCallback(async (): Promise<void> => {
    setIsApplying(true);
    setError(null);
    try {
      setReport(await applyDivisionExport(month));
      // 감사 로그가 늘었다. 다른 메뉴가 옛 목록을 보여주지 않게 비운다 (Q-76).
      clearCache();
    } catch {
      setError('내보내지 못했습니다. 권한과 `시트_내보내기` 탭의 URL을 확인해주세요.');
    } finally {
      setIsApplying(false);
      setIsConfirming(false);
    }
  }, [month]);

  const plan = preview.data ?? null;
  /*
    금액 열의 머리글이자 **순서의 기준**이다. 구버전 백엔드가 안 보내면 빈 배열이
    되어 그 열만 사라지고 표는 그대로 그려진다 (Q-71·Q-80).
  */
  const groups = plan?.groups ?? [];
  const targets = (plan?.divisions ?? []).filter((row) => row.hasUrl);
  const withoutUrl = (plan?.divisions ?? []).filter((row) => !row.hasUrl);
  const failures = (report?.results ?? []).filter((row) => row.error !== '');

  return (
    <Panel
      title="본부 내보내기"
      description={
        plan === null
          ? '`시트_내보내기`에 등록된 본부 시트로 보냅니다'
          : `${plan.subscriptionLabel} 기준 · 대상 시트의 \`${plan.tabName}\` 탭을 덮어씁니다`
      }
    >
      <DataState
        isLoading={preview.isLoading}
        error={preview.error}
        isEmpty={plan !== null && plan.divisions.length === 0}
        emptyMessage="`시트_내보내기` 탭에 본부가 등록되어 있지 않습니다."
        onRetry={preview.reload}
      >
        {plan !== null && (
          <>
            {/*
              누르기 **전에** 무엇이 어디로 가는지 읽을 수 있어야 한다. 덮어쓴 뒤에
              알면 되돌릴 방법이 없다.
            */}
            <ul className="exports__facts">
              <li>
                본부 <strong>{formatCount(targets.length, '곳')}</strong>의 시트에서 각각{' '}
                <strong>{plan.tabName}</strong> 탭을 만들거나 <strong>덮어씁니다.</strong>
              </li>
              <li>
                <strong>개인 명세</strong>에 담기는 구독은 {plan.subscriptionLabel} 하나입니다 —
                선결제 구독을 섞으면 안 쓴 좌석 요금이 `사용금액`에 들어가고 한도 대비율이 전원
                100%가 됩니다.
              </li>
              {groups.length > 0 && (
                <li>
                  <strong>구독별 금액</strong>은 본부 요약 줄에만 들어갑니다. 개인 행에 섞지 않는
                  이유는 좌석 요금이 많이 써도 적게 써도 같은 금액이라, 그 사람이 얼마나 썼는지를
                  가리기 때문입니다.
                </li>
              )}
              <li>
                금액은 <strong>USD</strong>로 적습니다. 환율이 바뀌면 같은 달 보고서가 서로 달라지기
                때문입니다 (Q-18).
              </li>
              {/*
                이메일을 담지 않는다는 사실을 적는다. 본부장 시트는 공유 범위를
                우리가 통제하지 못하는 곳이다 (§5.7).
              */}
              <li>
                <strong>사내 이메일은 담지 않습니다</strong> — 이름·부서·직급까지만 들어갑니다.
              </li>
              {plan.excludedResigned > 0 && (
                <li>
                  퇴사자 <strong>{formatCount(plan.excludedResigned, '행')}</strong>은 화면과 같은
                  규칙으로 빠집니다.
                </li>
              )}
              {plan.excludedUnmatched > 0 && (
                <li>
                  명부 미매칭 <strong>{formatCount(plan.excludedUnmatched, '행')}</strong>도
                  빠집니다.
                </li>
              )}
              {plan.missingTargets.length > 0 && (
                <li className="exports__warn">
                  <strong>{plan.missingTargets.join(' · ')}</strong>은 `시트_내보내기`에 없어{' '}
                  <strong>어느 시트로도 나가지 않습니다.</strong> 그 본부 행을 추가해주세요.
                </li>
              )}
              {withoutUrl.length > 0 && (
                <li className="exports__warn">
                  <strong>{withoutUrl.map((row) => row.division).join(' · ')}</strong>은 대상 시트
                  URL이 비어 있어 건너뜁니다.
                </li>
              )}
            </ul>

            <div className="exports__table-scroll">
              <table role="table" className="data-table exports__table">
                <caption className="visually-hidden">본부별 내보낼 내용</caption>
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader" scope="col">
                      본부
                    </th>
                    <th role="columnheader" scope="col" className="exports__num">
                      명부인원
                    </th>
                    <th role="columnheader" scope="col" className="exports__num">
                      활성
                    </th>
                    <th role="columnheader" scope="col" className="exports__num">
                      행
                    </th>
                    <th role="columnheader" scope="col" className="exports__num">
                      사용금액
                    </th>
                    {/*
                    구독별 금액은 **머리글을 서버가 준다.** 화면에 5개를 박아두면
                    구독이 늘 때 갈리고, 빠뜨린 화면은 그 금액을 조용히 안 보여준다.
                  */}
                    {groups.map((group) => (
                      <th
                        role="columnheader"
                        scope="col"
                        className="exports__num"
                        key={group.groupKey}
                      >
                        {group.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {plan.divisions.map((row) => (
                    <tr role="row" key={row.division}>
                      <th role="rowheader" scope="row">
                        {row.division}
                        {!row.hasUrl && <span className="exports__tag">URL 없음</span>}
                      </th>
                      <td role="cell" data-label="명부인원" className="exports__num">
                        {row.headcount}
                      </td>
                      <td role="cell" data-label="활성" className="exports__num">
                        {row.activeCount}
                      </td>
                      <td role="cell" data-label="행" className="exports__num">
                        {row.rowCount}
                      </td>
                      <td role="cell" data-label="사용금액" className="exports__num">
                        {formatUsd(row.spendUsd)}
                      </td>
                      {groups.map((group, index) => (
                        <td
                          role="cell"
                          data-label={group.label}
                          className="exports__num exports__num--group"
                          key={group.groupKey}
                        >
                          {/*
                          구버전 백엔드가 금액을 안 보내면 `0`이 아니라 `—`다.
                          `$0`으로 찍으면 "안 썼다"가 되는데 여기서는 **모른다**이다 (§9.8).
                        */}
                          {formatUsd(row.spendByGroup?.[index] ?? null)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {error !== null && (
              <p className="exports__error" role="alert">
                {error}
              </p>
            )}

            <div className="no-print">
              {isConfirming ? (
                <div
                  className="exports__confirm"
                  role="alertdialog"
                  aria-label="본부 내보내기 확인"
                >
                  <p className="exports__confirm-text">
                    본부 {formatCount(targets.length, '곳')}의 시트에서 `{plan.tabName}` 탭을
                    덮어씁니다. 그 탭에 들어 있던 내용은 사라지며 되돌릴 수 없습니다. 계속할까요?
                  </p>
                  <div className="exports__buttons">
                    <button
                      type="button"
                      className="exports__button exports__button--danger"
                      disabled={isApplying}
                      onClick={() => void apply()}
                    >
                      {isApplying ? '내보내는 중…' : '내보낸다'}
                    </button>
                    <button
                      type="button"
                      className="exports__button"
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
                  className="exports__button exports__button--danger"
                  disabled={targets.length === 0}
                  onClick={() => setIsConfirming(true)}
                >
                  {formatMonthLabel(month)} · 본부 {formatCount(targets.length, '곳')}으로 내보내기
                </button>
              )}
            </div>
          </>
        )}

        {report !== null && (
          <div className="exports__report" role="status">
            <h3 className="exports__report-title">
              {formatCount(report.results.length - failures.length, '곳')} 성공
              {failures.length > 0 && ` · ${formatCount(failures.length, '곳')} 실패`}
            </h3>

            {/*
              시간이 모자라 못 쓴 본부를 **조용히 넘기지 않는다.** 넘기면 안 나간
              본부가 나간 것으로 읽힌다.
            */}
            {report.remaining.length > 0 && (
              <p className="exports__warn">
                시간이 모자라 <strong>{report.remaining.join(' · ')}</strong>은 아직 쓰지
                못했습니다. 한 번 더 눌러주세요.
              </p>
            )}
            {report.auditError !== '' && (
              <p className="exports__warn">
                시트에는 기록했지만 감사 로그에는 남기지 못했습니다: {report.auditError}
              </p>
            )}

            <ul className="exports__results">
              {report.results.map((row) => (
                <li key={row.division} className={row.error === '' ? '' : 'exports__warn'}>
                  <strong>{row.division}</strong>{' '}
                  {row.error === '' ? (
                    <>
                      {formatCount(row.rowCount, '행')} 기록{' '}
                      <a href={row.sheetUrl} target="_blank" rel="noreferrer">
                        시트 열기
                      </a>
                    </>
                  ) : (
                    /* 실패 사유를 접지 않는다 — 펼쳐야 보이면 아무도 안 펼친다 (Q-46). */
                    row.error
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </DataState>
    </Panel>
  );
}
