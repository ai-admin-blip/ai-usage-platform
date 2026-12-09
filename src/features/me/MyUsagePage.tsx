import { useCallback, useMemo, useState } from 'react';
import { fetchMyUsage } from '../../api/usage';
import { DataState } from '../../components/DataState';
import { Panel } from '../../components/Panel';
import { StatTile } from '../../components/StatTile';
import { useAsyncData } from '../../hooks/use-async-data';
import { formatCount, formatMonthLabel, formatPercent, NOT_AVAILABLE } from '../../lib/format';
import { calculateLimitUsage, resolveLatestMonth } from '../../lib/usage-metrics';
import { useCurrency } from '../currency/use-currency';
import { MonthPicker } from '../dashboard/MonthPicker';
import './me.css';

/**
 * 한도 값을 `calculateLimitUsage`가 받는 형태로 바꾼다.
 *
 * `null`을 `unassigned`로 보내는 이유: 서버에서 `null`은 "한도 없음"이 아니라
 * **알 수 없음**이다. 0으로 바꾸면 한도를 안 정한 사람이 전부 초과로 보인다.
 * @param limitUsd 서버가 준 한도
 * @returns 한도 값
 */
function toSpendLimit(limitUsd: number | null) {
  if (limitUsd === null) return { kind: 'unassigned' } as const;
  if (limitUsd === 0) return { kind: 'zero' } as const;
  return { kind: 'amount', limitUsd } as const;
}

/**
 * 내 사용량 화면 (임직원 포털).
 *
 * **본인 것만 보인다.** 대상 이메일을 세션에서 강제하므로(`auth_resolveTargetEmail`)
 * 요청에 남의 이메일을 실어 보내도 자기 것이 돌아온다 — 프론트가 가리는 방식이 아니다
 * (CLAUDE.md §5.3).
 *
 * 실청구를 담지 않는 이유: 그건 관리자 전용이다 (Q-9). 임직원에게 보여줄 일이 없고,
 * 수기 입력이라 빠진 달에는 숫자가 흔들린다.
 *
 * 잔여 한도를 **같이** 보여주는 이유: 쓴 금액만 보면 많이 쓴 것인지 알 수 없다.
 * 한도를 모르는 구독(선결제·미배정)은 `—`로 둔다 — 0%로 찍으면 "다 썼다"와
 * "모른다"가 같아 보인다 (§9.8).
 * @returns 내 사용량 화면
 */
export function MyUsagePage() {
  const { formatMoney } = useCurrency();
  const [month, setMonth] = useState(() => resolveLatestMonth(new Date()));

  const load = useCallback(() => fetchMyUsage(month), [month]);
  const usage = useAsyncData(load, `my-usage:${month}`);

  /*
    한도를 아는 구독만 모아 잔여를 센다. 모르는 구독을 0으로 끼워 넣으면
    **잔여가 실제보다 적게** 보여 괜히 아껴 쓰게 된다.
  */
  const limitTotals = useMemo(() => {
    let limit = 0;
    let known = 0;
    for (const row of usage.data?.subscriptions ?? []) {
      if (row.limitUsd === null) continue;
      limit += row.limitUsd;
      known += 1;
    }
    return { limitUsd: limit, knownCount: known };
  }, [usage.data]);

  const spendUsd = usage.data?.spendUsd ?? 0;
  const hasLimit = limitTotals.knownCount > 0 && limitTotals.limitUsd > 0;
  const remainingUsd = hasLimit ? limitTotals.limitUsd - spendUsd : null;
  const usedRatio = hasLimit ? spendUsd / limitTotals.limitUsd : null;

  return (
    <div className="me">
      <header className="me__header">
        <div>
          <h1 className="me__title">내 사용량</h1>
          <p className="me__subtitle">
            {usage.data?.email ?? ''} · {formatMonthLabel(month)}
          </p>
        </div>
        <div className="no-print">
          <MonthPicker
            value={month}
            latestMonth={resolveLatestMonth(new Date())}
            onChange={setMonth}
          />
        </div>
      </header>

      <DataState
        isLoading={usage.isLoading}
        error={usage.error}
        isEmpty={usage.data !== null && usage.data.subscriptions.length === 0}
        emptyMessage={`${formatMonthLabel(month)}에 사용 기록이 없습니다.`}
        onRetry={usage.reload}
      >
        <div className="me__tiles">
          <StatTile label="이번 달 사용액" value={formatMoney(spendUsd)} />
          <StatTile
            label="남은 한도"
            value={formatMoney(remainingUsd)}
            secondary={hasLimit ? `한도 ${formatMoney(limitTotals.limitUsd)}` : '한도 미설정'}
            /*
              한도를 모르면 `—`가 나온다 (`formatMoney`가 `null`을 그렇게 바꾼다).
              힌트로 **왜 모르는지**를 적는다 — 빈칸만 보면 고장난 줄 안다.
            */
            hint={
              hasLimit
                ? `사용률 ${formatPercent(usedRatio)}`
                : '선결제 구독이거나 한도가 아직 배정되지 않았습니다'
            }
            tone={usedRatio !== null && usedRatio >= 1 ? 'critical' : 'neutral'}
          />
          <StatTile
            label="사용한 구독"
            value={formatCount(usage.data?.subscriptions.length ?? 0, '개')}
            hint="그 달에 기록이 있는 구독 수"
          />
        </div>

        <Panel title="구독별 내역" description="한도가 있는 구독만 사용률이 나옵니다">
          <table className="me__table">
            <caption className="visually-hidden">구독별 내 사용량</caption>
            <thead>
              <tr>
                <th scope="col">구독</th>
                <th scope="col" className="me__num">
                  사용금액
                </th>
                <th scope="col" className="me__num">
                  설정한도
                </th>
                <th scope="col" className="me__num">
                  사용률
                </th>
              </tr>
            </thead>
            <tbody>
              {(usage.data?.subscriptions ?? []).map((row) => {
                const limitUsage = calculateLimitUsage(row.spendUsd, toSpendLimit(row.limitUsd));

                return (
                  <tr key={row.subscriptionKey}>
                    <th scope="row">{row.subscriptionKey}</th>
                    <td className="me__num">{formatMoney(row.spendUsd)}</td>
                    <td className="me__num">
                      {/*
                        `무제한`과 `미상`을 나눈다 (Q-70). 둘 다 금액이 `null`이지만
                        할 일이 다르다 — 미상은 총무팀에 문의할 일이고, 무제한은 그대로다.
                      */}
                      {row.isUnlimited === true
                        ? '무제한'
                        : limitUsage.state === 'unassigned'
                          ? NOT_AVAILABLE
                          : formatMoney(limitUsage.limitUsd)}
                    </td>
                    <td className={`me__num me__ratio--${limitUsage.state}`}>
                      {limitUsage.state === 'over' && <span aria-hidden="true">▲ </span>}
                      {limitUsage.ratio === null
                        ? NOT_AVAILABLE
                        : formatPercent(limitUsage.ratio, 0)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>
      </DataState>
    </div>
  );
}
