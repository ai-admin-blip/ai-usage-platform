import { Fragment, useCallback, useState } from 'react';
import { fetchMyUsage } from '../../api/usage';
import { DataState } from '../../components/DataState';
import { Panel } from '../../components/Panel';
import { StatTile } from '../../components/StatTile';
import { useAsyncData } from '../../hooks/use-async-data';
import {
  formatChange,
  formatCount,
  formatMonthLabel,
  formatPercent,
  NOT_AVAILABLE,
} from '../../lib/format';
import { calculateProductShares, resolveShareBasis } from '../../lib/person-filter';
import { calculateLimitUsage, comparePeriods, resolveCurrentMonth } from '../../lib/usage-metrics';
import type { PersonUsage } from '../../types/usage';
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

/** `MyUsageDetail`의 입력. */
type MyUsageDetailProps = {
  /** 펼친 구독 한 줄 */
  readonly row: PersonUsage;
  /** 통화 토글을 반영한 금액 포맷터 */
  readonly formatMoney: (amountUsd: number | null) => string;
};

/**
 * 구독 한 줄을 펼쳤을 때 보이는 상세. 사용량 분석 표와 **같은 항목**이다.
 *
 * 머리글에 열로 더하지 않고 아래로 펴는 이유: 제품 5열까지 넣으면 폭이 모자라
 * 표 전체가 가로로 넘친다 — 큰 표 하나가 페이지를 늘리면 그 화면의 다른 것까지
 * 같이 넘친다 (Q-78).
 *
 * 비중의 기준이 **금액일 때와 요청수일 때가 섞인다**(Q-63). 선결제 구독은 제품별
 * 금액이 전부 0이라 분모가 0이 되는데, 그때 요청수로 잰다. 같은 화면에서 기준이
 * 갈리므로 **무엇으로 쟀는지 적는다** — 툴팁에만 두면 마우스를 올린 사람만 알고
 * 인쇄하면 사라진다.
 * @param props 컴포넌트 입력
 * @param props.row 펼친 구독 한 줄
 * @param props.formatMoney 금액 포맷터
 * @returns 상세 블록
 */
function MyUsageDetail({ row, formatMoney }: MyUsageDetailProps) {
  /*
    `?? 0`으로 접는 이유: 전월에 그 구독 행이 없으면 쓴 금액이 $0인 것이 맞다.
    `comparePeriods`가 전월 0을 `신규`로 바꾼다 — 0에서 늘어난 비율은 정의되지
    않으므로 임의로 +100%를 만들지 않는다.
  */
  const change = comparePeriods(row.spendUsd, row.previousSpendUsd ?? 0);
  const changeDisplay = formatChange(change.changeRatio);
  const shares = calculateProductShares(row.products, row.productRequests);
  const basis = resolveShareBasis(row.products, row.productRequests);

  return (
    <div className="me__detail-grid">
      <div className="me__fact">
        <span className="me__fact-label">전월대비</span>
        <span className={`me__fact-value me__change--${changeDisplay.direction}`}>
          {changeDisplay.text}
        </span>
        <span className="me__fact-note">전월 {formatMoney(change.previousUsd)}</span>
      </div>

      {shares.map((slice) => (
        <div className="me__fact" key={slice.key}>
          <span className="me__fact-label">{slice.label}</span>
          <span className="me__fact-value">
            {slice.share === null ? NOT_AVAILABLE : formatPercent(slice.share, 0)}
          </span>
        </div>
      ))}

      {/*
        기준을 **표 안에** 적는다. 금액으로 잰 줄과 요청수로 잰 줄이 한 화면에
        섞이는데, 밝히지 않으면 두 숫자를 같은 뜻으로 읽는다 (Q-63).
      */}
      <p className="me__detail-note">
        {basis === 'requests' ? (
          <>
            제품 비중은 <strong>요청수</strong> 기준입니다 — 선결제 구독이라 제품별 금액이 없습니다.
          </>
        ) : (
          <>
            제품 비중은 <strong>사용금액</strong> 기준입니다.
          </>
        )}
      </p>
    </div>
  );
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
 *
 * KPI 타일은 **맞춤한도를 쓰는 구독만** 반영한다(`headline` — 서버가 고른다).
 * 아래 표는 전 구독을 그대로 보여준다: 선결제 좌석도 본인 것이라 지울 이유가 없고,
 * 타일에서 뺀 것은 숨기려는 게 아니라 **뺄셈의 분자와 분모를 맞추기 위해서**다.
 * 그래서 타일 라벨에 어느 구독 기준인지 적는다 — 적지 않으면 표 합계와 어긋난
 * 것으로 읽힌다.
 * @returns 내 사용량 화면
 */
export function MyUsagePage() {
  const { formatMoney } = useCurrency();
  /*
    목록의 상한도 기본 선택값도 **당월**이다 (Q-99). 전에는 기본값만 전월이었는데,
    달의 나머지 29일 동안 매번 당월로 바꿔 줘야 했고 **지난달이 최신인 줄 알고 보는**
    사고가 났다. 달 초의 빈 화면은 한 번 고르면 되돌아오지만, 틀린 달을 보고 있다는
    것은 화면이 말해주지 않는다.
    `useState`로 한 번만 정하는 이유: 렌더마다 다시 세면 자정을 넘길 때 목록이 흔들린다.
  */
  const [latestMonth] = useState(resolveCurrentMonth);
  const [month, setMonth] = useState(resolveCurrentMonth);

  const load = useCallback(() => fetchMyUsage(month), [month]);
  const usage = useAsyncData(load, `my-usage:${month}`);

  /*
    펼친 구독. 기본은 **전부 접힘**이다 — 구독 수만큼 상세가 한꺼번에 펼쳐지면
    표가 세로로 길어져 정작 위의 요약 타일이 화면 밖으로 밀린다.
    달을 바꿔도 비우지 않는다: 같은 구독을 달마다 비교하는 것이 보통인데,
    바꿀 때마다 접히면 매번 다시 펼쳐야 한다.
  */
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const toggle = useCallback((key: string) => {
    setOpened((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  /*
    타일이 반영할 구독은 **서버가 고른다** (`headline`). 사용액과 한도를 같은 구독
    집합에서 세기 위한 것이다 — 전에는 사용액만 전 구독 합계라 선결제 좌석
    요금($125)이 사용액에만 섞여 **남은 한도가 음수**로 찍혔다.
    여기서 구독 키로 거르지 않는 이유: 화면에 박으면 플랜이 바뀔 때 고칠 곳이
    갈리고, 빠뜨린 화면은 조용히 틀린 채로 남는다 (CLAUDE.md §9.8).
  */
  const headline = usage.data?.headline ?? null;
  const spendUsd = headline?.spendUsd ?? 0;
  const limitUsd = headline?.limitUsd ?? null;

  // 한도를 아는 경우에만 잔여를 센다. 모르면 `null`로 두고 `—`가 나오게 한다.
  const hasLimit = limitUsd !== null && limitUsd > 0;
  const remainingUsd = hasLimit ? limitUsd - spendUsd : null;
  const usedRatio = hasLimit ? spendUsd / limitUsd : null;

  // 타일 밑에 붙일 구독 이름. 서버가 이름을 주므로 화면이 짓지 않는다.
  const headlineLabel = headline === null ? '구독 미상' : `${headline.label} 기준`;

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
          <MonthPicker value={month} latestMonth={latestMonth} onChange={setMonth} />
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
          {/*
            타일이 **어느 구독의 숫자인지** 라벨에 적는다. 표에는 선결제 좌석도
            함께 보이므로, 밝히지 않으면 표 합계와 타일이 어긋난 것으로 읽힌다.
          */}
          <StatTile
            label="이번 달 사용액"
            value={headline === null || !headline.hasRows ? NOT_AVAILABLE : formatMoney(spendUsd)}
            secondary={headlineLabel}
            /*
              그 달 그 구독 행이 없으면 `$0`이 아니라 `—`다. `$0`으로 찍으면
              좌석이 없는 사람이 "쓰지 않았다"로 읽는다 (§9.8 — `null`은 0이 아니다).
            */
            hint={
              headline === null
                ? '서버가 아직 이 값을 보내지 않습니다 (GAS 재배포 필요)'
                : headline.hasRows
                  ? undefined
                  : `${formatMonthLabel(month)}에 ${headline.label} 사용 기록이 없습니다`
            }
          />
          <StatTile
            label="남은 한도"
            value={
              headline?.isUnlimited === true
                ? '무제한'
                : formatMoney(hasLimit ? remainingUsd : null)
            }
            secondary={hasLimit ? `한도 ${formatMoney(limitUsd)}` : headlineLabel}
            /*
              한도를 모르면 `—`가 나온다 (`formatMoney`가 `null`을 그렇게 바꾼다).
              힌트로 **왜 모르는지**를 적는다 — 빈칸만 보면 고장난 줄 안다.
              `무제한`과 `미상`을 나눠 적는 이유는 할 일이 다르기 때문이다 (Q-70).
            */
            hint={
              headline?.isUnlimited === true
                ? '한도가 무제한으로 설정돼 있습니다'
                : hasLimit
                  ? `사용률 ${formatPercent(usedRatio)}`
                  : '한도가 아직 배정되지 않았습니다 — 총무팀에 문의해주세요'
            }
            tone={usedRatio !== null && usedRatio >= 1 ? 'critical' : 'neutral'}
          />
          <StatTile
            label="사용한 구독"
            value={formatCount(usage.data?.subscriptions.length ?? 0, '개')}
            hint="그 달에 기록이 있는 구독 수 (아래 표 전체)"
          />
        </div>

        <Panel title="구독별 내역" description="구독 이름을 눌러 전월 대비와 제품 비중을 펼칩니다">
          <table role="table" className="data-table me__table">
            <caption className="visually-hidden">구독별 내 사용량</caption>
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader" scope="col">
                  구독
                </th>
                <th role="columnheader" scope="col" className="me__num">
                  사용금액
                </th>
                <th role="columnheader" scope="col" className="me__num">
                  설정한도
                </th>
                <th role="columnheader" scope="col" className="me__num">
                  사용률
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {(usage.data?.subscriptions ?? []).map((row) => {
                const limitUsage = calculateLimitUsage(row.spendUsd, toSpendLimit(row.limitUsd));
                const isOpen = opened.has(row.subscriptionKey);
                /*
                  구독 이름은 **서버가 준다**(`label`). 구버전 백엔드가 살아 있으면
                  없을 수 있어 키로 되돌아간다 — 보기 나쁠 뿐 화면은 뜬다 (Q-71).
                */
                const label = row.label ?? row.subscriptionKey;

                return (
                  <Fragment key={row.subscriptionKey}>
                    <tr role="row">
                      <th role="rowheader" scope="row">
                        <button
                          type="button"
                          className="me__toggle"
                          aria-expanded={isOpen}
                          onClick={() => toggle(row.subscriptionKey)}
                        >
                          {/*
                            열림·닫힘은 `aria-expanded`가 말한다. 기호까지 읽히면
                            같은 말을 두 번 듣는다.
                          */}
                          <span className="me__chevron" aria-hidden="true">
                            {isOpen ? '▾' : '▸'}
                          </span>
                          {label}
                        </button>
                      </th>
                      <td role="cell" data-label="사용금액" className="me__num">
                        {formatMoney(row.spendUsd)}
                      </td>
                      <td role="cell" data-label="설정한도" className="me__num">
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
                      <td
                        role="cell"
                        data-label="사용률"
                        className={`me__num me__ratio--${limitUsage.state}`}
                      >
                        {limitUsage.state === 'over' && <span aria-hidden="true">▲ </span>}
                        {limitUsage.ratio === null
                          ? NOT_AVAILABLE
                          : formatPercent(limitUsage.ratio, 0)}
                      </td>
                    </tr>

                    {isOpen && (
                      <tr role="row" className="me__detail-row">
                        {/*
                          상세는 **열을 늘리지 않고 아래로 편다.** 제품 5열까지
                          머리글에 두면 폭이 모자라 표 전체가 가로로 넘친다 (Q-78).
                        */}
                        <td role="cell" data-label="상세" colSpan={4} className="me__detail">
                          <MyUsageDetail row={row} formatMoney={formatMoney} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </Panel>
      </DataState>
    </div>
  );
}
