import { useCallback, useMemo, useState } from 'react';
import { applyRosterCleanup, fetchResignedInActive } from '../../api/roster';
import { DataState } from '../../components/DataState';
import { Panel } from '../../components/Panel';
import { clearCache } from '../../hooks/response-cache';
import { useAsyncData } from '../../hooks/use-async-data';
import { formatCount } from '../../lib/format';
import type { RosterCleanupReport } from '../../types/roster';
import './roster.css';

/**
 * 명부 정리 화면.
 *
 * 퇴사자 명부에 있으면서 **재직자 명부에도 남아 있는** 사람을 찾아 지운다 (Q-35).
 * 집계는 재직자 명부만 읽으므로, 행이 남아 있으면 선결제 좌석 요금이 매달 계속
 * 계상된다 — 퇴사자 한 명이 $125씩 없는 비용으로 쌓인다.
 *
 * **매일 08:30 트리거가 찾기만 하고 지우지는 않는다.** 명부 행을 지우는 것은 되돌릴
 * 수 없고 사람이 손으로 채운 한도·라이선스 칸까지 날아가므로, 아무도 보고 있지 않은
 * 시간에 그런 일이 일어나게 두지 않는다 (§5.4·Q-40). 누르는 것은 여기서 한다.
 *
 * **지우기 전에 옮긴다.** 재직자 명부의 구독 블록(한도·라이선스·부여월·계정이메일)을
 * 퇴사자 명부의 같은 사람 행으로 **그룹·헤더 이름으로 맞춰** 복사한다. 위치로 옮기지
 * 않는 이유: 두 명부의 열 구성이 이미 다르고, 한 칸만 어긋나도 그 뒤가 전부 밀려
 * 한도 값이 라이선스 칸에 들어간다. 옮기지 못한 사람은 **지우지도 않는다.**
 *
 * **성명이 달라도 대상에서 빼지 않는다.** 맞추는 키는 이메일이다 — 이름까지 같아야
 * 지우게 하면 개명·오타 하나로 안 지워지고 요금이 계속 쌓인다. 대신 그 행에
 * 표시를 달고 건수를 맨 위에서 센다.
 *
 * **퇴사일이 미래인 사람은 제외한다** — 아직 재직 중이다. 「오늘 하루」로 좁히지
 * 않는 이유: 명부에는 보통 퇴사한 뒤에 적어서, 하루라도 늦으면 영영 안 잡힌다.
 *
 * **사람을 골라 지운다** (Q-87). 전부 아니면 아무것도가 아니다 — 한 사람만 급하거나
 * 한 사람만 미심쩍은 경우가 보통이고, 그때 전체 버튼뿐이면 **아무것도 못 누른다.**
 * 옮길 곳이 없는 사람은 체크를 막는다: 눌러 놓고 실패를 보는 것보다 처음부터 못
 * 고르게 하는 편이 낫다 (Q-41). 단 **목록에서 숨기지는 않는다** — 그 사람도 좌석이
 * 남아 있다.
 * @returns 명부 정리 화면
 */
export function RosterCleanupPage() {
  const load = useCallback(() => fetchResignedInActive(), []);
  const targets = useAsyncData(load, 'roster-cleanup');

  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [isConfirming, setIsConfirming] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [report, setReport] = useState<RosterCleanupReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const data = targets.data ?? null;
  const rows = useMemo(() => data?.rows ?? [], [data]);
  /*
    퇴사일이 아직 오지 않은 사람 (Q-104). **지우지는 않지만 보여준다** — 양쪽 명부에
    다 있는데 화면 어디에도 없으면 명부가 틀린 줄 알고 고칠 수 없는 것을 고치려 한다.
    구버전 백엔드는 이 칸을 보내지 않는다 (Q-71과 같은 선택 칸).
  */
  const futureRows = useMemo(() => data?.futureRows ?? [], [data]);
  const seatHolders = rows.filter((row) => row.seatKeys.length > 0).length;

  /*
    아무도 안 걸렸을 때의 문구. 「없습니다」로 끝내지 않는 이유 (Q-104): 맞추는 키는
    **사내이메일 하나**라, 두 명부의 철자가 다르면 양쪽에 다 있는 사람도 안 걸린다.
    그때 「남아 있지 않습니다」는 사실이 아니라 **못 찾았다는 뜻**이다.
  */
  const emptyMessage =
    data !== null && (data.notInActiveCount ?? 0) > 0
      ? `퇴사자 ${formatCount(data.notInActiveCount ?? 0, '명')} 모두 재직자 명부에서 찾지 못했습니다. 대부분 이미 정리된 사람이지만, 맞추는 키가 사내이메일 하나라 두 명부의 철자가 다르면 찾지 못합니다 — 양쪽에 있는 줄 아는 사람이 안 보이면 이메일을 대조해주세요.`
      : '퇴사자가 재직자 명부에 남아 있지 않습니다. 지울 것이 없습니다.';

  /*
    구버전 백엔드는 이 칸을 보내지 않는다 (§9.2). 그때는 체크박스를 아예 그리지 않고
    예전처럼 전부 지운다 — 고른 척하고 전원이 지워지는 것이 가장 나쁘다 (Q-87).
  */
  const canSelect = data?.supportsSelection === true;

  /*
    옮길 곳이 없는 사람은 **고를 수 없다.** 서버도 그 사람은 옮기지도 지우지도
    않으므로, 고르게 두면 눌러 놓고 실패를 보게 된다 (Q-41과 같은 판단).
    대신 목록에서 숨기지 않는다 — 그 사람도 좌석이 남아 있다.
  */
  const selectableEmails = useMemo(
    () => rows.filter((row) => row.leftRowNumbers.length > 0).map((row) => row.email),
    [rows],
  );
  const chosen = useMemo(
    () => (canSelect ? selectableEmails.filter((email) => selected.has(email)) : selectableEmails),
    [canSelect, selectableEmails, selected],
  );
  const isAllSelected = selectableEmails.length > 0 && chosen.length === selectableEmails.length;

  /*
    확인 창에 적을 이름. 많으면 앞 다섯만 적고 나머지는 수로 접는다 — 전부 늘어놓으면
    확인 창이 표만큼 길어져 **정작 아래 버튼이 화면 밖으로 밀린다.**
  */
  const chosenNames = useMemo(() => {
    const names = rows.filter((row) => chosen.includes(row.email)).map((row) => row.name);
    if (names.length <= 5) return names.join(', ');
    return `${names.slice(0, 5).join(', ')} 외 ${formatCount(names.length - 5, '명')}`;
  }, [rows, chosen]);

  const toggle = useCallback((email: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(email)) next.delete(email);
      else next.add(email);
      return next;
    });
  }, []);

  const toggleAll = useCallback(() => {
    setSelected((current) => (current.size > 0 ? new Set() : new Set(selectableEmails)));
  }, [selectableEmails]);

  const apply = useCallback(async (): Promise<void> => {
    setIsApplying(true);
    setError(null);
    try {
      /*
        고를 수 없는 백엔드면 **아무것도 보내지 않는다.** 구버전은 `emails`를 모르고
        전원을 지우는데, 그때 화면이 "선택한 2명"이라고 말해 두면 말과 결과가
        어긋난다. 보내지 않으면 화면도 「전부」라고 말하고 있으므로 일치한다.
      */
      setReport(await applyRosterCleanup(canSelect ? chosen : undefined));
      setSelected(new Set());
      // 명부가 바뀌면 **과거 달 좌석 요금이 전부** 바뀐다. 다른 메뉴의 캐시를 비운다.
      clearCache();
      // 지운 뒤 다시 조회한다. 화면에 옛 목록이 남으면 이미 지운 사람을 또 지우려 한다.
      targets.reload();
    } catch {
      setError('지우지 못했습니다. 권한과 명부 헤더를 확인해주세요.');
    } finally {
      setIsApplying(false);
      setIsConfirming(false);
    }
  }, [targets, chosen, canSelect]);

  return (
    <div className="roster">
      <header className="roster__header">
        <div>
          <h1 className="roster__title">명부 정리</h1>
          <p className="roster__subtitle">
            퇴사자 명부에 있는데 재직자 명부에도 남아 있는 사람을 지웁니다
          </p>
        </div>
      </header>

      <Panel
        title="양쪽 명부에 모두 있는 사람"
        description={
          data === null
            ? ''
            : `재직자 ${formatCount(data.activeCount, '명')} · 퇴사자 ${formatCount(data.resignedCount, '명')}`
        }
      >
        <DataState
          isLoading={targets.isLoading}
          error={targets.error}
          isEmpty={data !== null && rows.length === 0 && futureRows.length === 0}
          emptyMessage={emptyMessage}
          onRetry={targets.reload}
        >
          {data !== null && (rows.length > 0 || futureRows.length > 0) && (
            <>
              <ul className="roster__facts">
                {/*
                  좌석이 남아 있으면 그게 그대로 **매달 나가는 돈**이다. 가장 먼저 적는다 —
                  목록 안에 섞여 있으면 훑어야 알고, 훑어야 알면 아무도 안 본다 (Q-46).
                */}
                {seatHolders > 0 && (
                  <li className="roster__warn">
                    <strong>{formatCount(seatHolders, '명')}</strong>은 좌석이 남아 있어{' '}
                    <strong>매달 요금이 계상됩니다.</strong>
                  </li>
                )}
                {futureRows.length > 0 && (
                  <li>
                    퇴사일이 <strong>아직 오지 않은 {formatCount(futureRows.length, '명')}</strong>
                    은 아직 재직 중이라 지우지 않습니다 — <strong>아래에 따로</strong> 보여줍니다.
                    그날이 지나면 위 목록으로 들어옵니다.
                  </li>
                )}
                {data.nameMismatchCount > 0 && (
                  <li className="roster__warn">
                    <strong>{formatCount(data.nameMismatchCount, '명')}</strong>은 두 명부의 성명이
                    다릅니다. 같은 사람이 맞는지 확인하고 지워주세요 — 맞추는 키는{' '}
                    <strong>사내이메일</strong>입니다.
                  </li>
                )}
                {/* 지우는 절차 설명은 **지울 사람이 있을 때만** 적는다. 없는데 적으면 겁만 준다. */}
                {rows.length > 0 && (
                  <>
                    <li>
                      지우기 <strong>전에</strong> 한도·라이선스·부여월·계정이메일을 퇴사자 명부의
                      같은 사람 행으로 옮깁니다. <strong>열 이름으로 맞추므로</strong> 두 명부의 열
                      순서가 달라도 밀리지 않습니다.
                    </li>
                    <li>
                      라이선스 칸은 <strong>`해지됨`</strong>으로 적습니다 — 체크박스 값을 그대로
                      옮기면 해지된 좌석이 살아 있는 것으로 읽힙니다 (Q-23·Q-34).
                    </li>
                    <li>
                      옮긴 뒤 재직자 명부의 해당 행을 <strong>통째로</strong> 지웁니다 —{' '}
                      <strong>되돌릴 수 없습니다.</strong> 옮기지 못한 사람은 지우지 않습니다.
                    </li>
                    <li>
                      지운 뒤에는 <strong>과거 달 금액이 달라집니다.</strong> 사용량 분석에서
                      재집계해주세요.
                    </li>
                  </>
                )}
              </ul>

              {rows.length > 0 && (
                <>
                  <table role="table" className="data-table roster__table">
                    <caption className="visually-hidden">양쪽 명부에 모두 있는 사람</caption>
                    <thead
                      role="rowgroup"
                      className={canSelect ? 'data-table__head--select' : undefined}
                    >
                      <tr role="row">
                        {canSelect && (
                          <th
                            role="columnheader"
                            scope="col"
                            className="roster__check data-table__keep"
                          >
                            <label className="roster__hit">
                              <input
                                type="checkbox"
                                checked={isAllSelected}
                                onChange={toggleAll}
                                aria-label="전체 선택"
                                disabled={selectableEmails.length === 0}
                              />
                              <span className="data-table__keep-text">전체 선택</span>
                            </label>
                          </th>
                        )}
                        <th role="columnheader" scope="col">
                          성명
                        </th>
                        <th role="columnheader" scope="col">
                          사내이메일
                        </th>
                        <th role="columnheader" scope="col">
                          퇴사일
                        </th>
                        <th role="columnheader" scope="col">
                          남은 좌석
                        </th>
                        <th role="columnheader" scope="col" className="roster__num">
                          지울 행
                        </th>
                      </tr>
                    </thead>
                    <tbody role="rowgroup">
                      {rows.map((row) => (
                        <tr role="row" key={row.email}>
                          {canSelect && (
                            <td role="cell" data-label="선택" className="roster__check">
                              <label className="roster__hit">
                                <input
                                  type="checkbox"
                                  checked={selected.has(row.email)}
                                  onChange={() => toggle(row.email)}
                                  disabled={row.leftRowNumbers.length === 0}
                                  aria-label={`${row.name} 선택`}
                                />
                              </label>
                            </td>
                          )}
                          <th role="rowheader" scope="row">
                            {row.name}
                            {/*
                          이름이 다르면 표시를 단다. 숨기지 않는 이유는 위와 같다 —
                          빼면 안 지워지고 요금이 계속 쌓인다.
                        */}
                            {!row.nameMatches && (
                              <span className="roster__tag">
                                재직자 명부:{' '}
                                {row.activeName === '' ? '(비어 있음)' : row.activeName}
                              </span>
                            )}
                          </th>
                          <td role="cell" data-label="사내이메일" className="roster__email">
                            {row.email}
                          </td>
                          <td role="cell" data-label="퇴사일">
                            {row.leftDate === '' ? (
                              /*
                            퇴사일을 못 읽어도 **제외하지 않는다.** 빈 칸 하나가 사람을
                            조용히 숨기면 안 된다. 대신 모른다고 적는다.
                          */
                              <span className="roster__muted">미상</span>
                            ) : (
                              row.leftDate
                            )}
                          </td>
                          <td role="cell" data-label="남은 좌석">
                            {row.seatKeys.length === 0 ? (
                              <span className="roster__muted">없음</span>
                            ) : (
                              row.seatKeys.join(', ')
                            )}
                          </td>
                          <td role="cell" data-label="지울 행" className="roster__num">
                            {row.activeRowNumbers.join(', ')}
                            {/*
                          옮길 곳이 없으면 **지우지 않는다.** 행에 그 사실을 적어
                          왜 안 지워졌는지 결과를 보기 전에 알 수 있게 한다.
                        */}
                            {row.leftRowNumbers.length === 0 && (
                              <span className="roster__tag">옮길 곳 없음</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  {error !== null && (
                    <p className="roster__error" role="alert">
                      {error}
                    </p>
                  )}

                  {isConfirming ? (
                    <div className="roster__confirm" role="alertdialog" aria-label="명부 정리 확인">
                      <p className="roster__confirm-text">
                        {/*
                      확인 창에 **고른 사람의 이름을 적는다.** 숫자만 적으면 체크를
                      잘못 눌렀을 때 마지막으로 되돌아볼 자리가 없다 — 되돌릴 수 없는
                      작업이라 여기가 마지막 관문이다 (§5.4).
                    */}
                        {canSelect ? (
                          <>
                            <strong>{chosenNames}</strong>
                          </>
                        ) : (
                          formatCount(rows.length, '명')
                        )}
                        의 한도·라이선스를 퇴사자 명부로 옮긴 뒤, 재직자 명부에서 그 행을 지웁니다.{' '}
                        <strong>되돌릴 수 없습니다.</strong> 계속할까요?
                      </p>
                      <div className="roster__buttons">
                        <button
                          type="button"
                          className="roster__button roster__button--danger"
                          disabled={isApplying}
                          onClick={() => void apply()}
                        >
                          {isApplying ? '옮기고 지우는 중…' : '옮기고 지운다'}
                        </button>
                        <button
                          type="button"
                          className="roster__button"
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
                      className="roster__button roster__button--danger"
                      disabled={chosen.length === 0}
                      onClick={() => setIsConfirming(true)}
                    >
                      {canSelect
                        ? `선택한 ${formatCount(chosen.length, '명')} 옮기고 지우기`
                        : `${formatCount(rows.length, '명')} 옮기고 지우기`}
                    </button>
                  )}

                  {/*
                고를 수 없는 백엔드라는 것을 **적는다.** 체크박스만 안 보이면
                기능이 고장난 줄 알고, 모른 채 누르면 전원이 지워진다.
              */}
                  {!canSelect && (
                    <p className="roster__note roster__warn">
                      이 버튼은 <strong>위 목록 전원</strong>을 지웁니다. 사람을 골라 지우려면 GAS를
                      재배포해주세요.
                    </p>
                  )}
                </>
              )}

              {/*
                지울 사람은 없는데 퇴사 예정자만 있는 경우. **「지울 것이 없습니다」로
                끝내지 않는다** — 양쪽 명부에 다 있는 사람이 아래에 보이는데 위에서
                없다고 하면 화면이 스스로를 부정한다 (Q-104).
              */}
              {rows.length === 0 && futureRows.length > 0 && (
                <p className="roster__note">
                  <strong>지금 지울 사람은 없습니다.</strong> 아래는 퇴사일이 아직 오지 않아 지우지
                  않는 사람입니다.
                </p>
              )}

              {/*
                퇴사일이 아직 오지 않은 사람 (Q-104). 체크박스를 두지 않는다 — 서버도
                이들은 지우지 않으므로, 고르게 두면 눌러 놓고 아무 일도 안 일어난다 (Q-41).
              */}
              {futureRows.length > 0 && (
                <section className="roster__section">
                  <h2 className="roster__section-title">
                    퇴사일이 아직 오지 않은 사람 {formatCount(futureRows.length, '명')}
                  </h2>
                  <p className="roster__note roster__section-note">
                    양쪽 명부에 모두 있지만 <strong>아직 재직 중</strong>이라 지우지 않습니다. 좌석
                    요금은 그동안 정상적으로 나갑니다. 퇴사일이 지나면 위 목록으로 들어옵니다.
                  </p>
                  <table role="table" className="data-table roster__table">
                    <caption className="visually-hidden">퇴사일이 아직 오지 않은 사람</caption>
                    <thead role="rowgroup">
                      <tr role="row">
                        <th role="columnheader" scope="col">
                          성명
                        </th>
                        <th role="columnheader" scope="col">
                          사내이메일
                        </th>
                        <th role="columnheader" scope="col">
                          퇴사일
                        </th>
                        <th role="columnheader" scope="col">
                          남은 좌석
                        </th>
                      </tr>
                    </thead>
                    <tbody role="rowgroup">
                      {futureRows.map((row) => (
                        <tr role="row" key={row.email}>
                          <th role="rowheader" scope="row">
                            {row.name}
                          </th>
                          <td role="cell" data-label="사내이메일" className="roster__email">
                            {row.email}
                          </td>
                          <td role="cell" data-label="퇴사일">
                            {row.leftDate === '' ? (
                              <span className="roster__muted">미상</span>
                            ) : (
                              row.leftDate
                            )}
                          </td>
                          <td role="cell" data-label="남은 좌석">
                            {row.seatKeys.length === 0 ? (
                              <span className="roster__muted">없음</span>
                            ) : (
                              row.seatKeys.join(', ')
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              )}
            </>
          )}

          {report !== null && !report.skipped && (
            <div className="roster__done" role="status">
              <p>
                {formatCount(report.movedCells ?? 0, '칸')}을 퇴사자 명부로 옮기고{' '}
                {formatCount(report.deletedRows, '행')}을 지웠습니다. 감사 로그에 사람별로
                남았습니다. <strong>사용량 분석에서 재집계해주세요</strong> — 과거 달 금액이
                달라집니다.
              </p>

              {/*
                옮기지 못한 사람은 **지우지도 않았다.** 조용히 넘기면 안 지워진 것이
                실패인지 대상이 아니었는지 알 수 없다.
              */}
              {(report.moveFailures ?? []).length > 0 && (
                <ul className="roster__results">
                  {(report.moveFailures ?? []).map((failure) => (
                    <li key={failure.email} className="roster__warn">
                      <strong>{failure.name}</strong> — {failure.reason}. 재직자 명부에 그대로 남아
                      있습니다.
                    </li>
                  ))}
                </ul>
              )}

              {/*
                통하는 칸이 없어 못 넣은 값. 버리지 않고 드러낸다 — 버리면 한도 값이
                어디로 갔는지 모른 채 사라진다.
              */}
              {(report.unmatchedCells ?? []).length > 0 && (
                <p className="roster__warn">
                  퇴사자 명부에 칸이 없어 옮기지 못한 값{' '}
                  {formatCount(report.unmatchedCells?.length ?? 0, '개')}:{' '}
                  {(report.unmatchedCells ?? [])
                    .map((cell) => `${cell.group} · ${cell.header}`)
                    .join(', ')}
                  . 퇴사자 명부에 같은 그룹·같은 이름으로 열을 추가해주세요.
                </p>
              )}
            </div>
          )}

          {/*
            매일 08:30 트리거가 **찾기만** 한다는 것을 적어 둔다. 자동으로 지워지는 줄
            알면 이 화면을 안 열고, 안 열면 퇴사자 좌석 요금이 계속 쌓인다.
          */}
          <p className="roster__note">
            매일 08:30에 자동으로 <strong>찾아서 감사 로그에 남깁니다.</strong> 지우는 것은 여기서
            직접 눌러야 합니다 — 되돌릴 수 없는 작업이라 아무도 보지 않는 시간에 돌리지 않습니다.
          </p>
        </DataState>
      </Panel>
    </div>
  );
}
