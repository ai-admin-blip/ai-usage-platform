import { useCallback, useMemo, useState } from 'react';
import { fetchDrilldown } from '../../api/usage';
import { DataState } from '../../components/DataState';
import { Panel } from '../../components/Panel';
import { TabBar } from '../../components/TabBar';
import { useAsyncData } from '../../hooks/use-async-data';
import { buildCsv, downloadCsv } from '../../lib/csv';
import { formatCount, formatMonthLabel } from '../../lib/format';
import { countResigned, countUnmatched, filterPeople } from '../../lib/person-filter';
import { EMPTY_PERSON_FILTER } from '../../lib/person-filter';
import { resolveCurrentMonth } from '../../lib/usage-metrics';
import { MonthPicker } from '../dashboard/MonthPicker';
import { DivisionExportPanel } from './DivisionExportPanel';
import './exports.css';

/** CSV 머리글. 화면 표와 **같은 순서**로 둔다 — 둘을 나란히 놓고 대조하게 된다. */
const CSV_HEADERS = [
  '월',
  '구독키',
  '사내이메일',
  '성명',
  '직급',
  '소속법인',
  '본부',
  '부서',
  '사용금액_USD',
  '설정한도_USD',
  '요청수',
] as const;

/**
 * 내보내기 화면.
 *
 * **보고 있는 것을 그대로 내보낸다.** 서버에 다시 묻지 않는 이유: 같은 숫자를 다시
 * 조회하면 그 사이 집계가 바뀌어 **화면과 파일이 다른 값**이 될 수 있다.
 *
 * 화면과 같은 규칙으로 거른다 — 퇴사자와 명부 미매칭 행은 빠진다 (Q-60·Q-62).
 * 몇 행이 빠졌는지 **파일을 만들기 전에** 적는다: 합계가 대시보드와 어긋나는 것은
 * 괜찮지만 **왜 어긋나는지 모르는 것**은 괜찮지 않다.
 *
 * **본부 내보내기**는 아래 패널이 맡는다 (`DivisionExportPanel`). `시트_내보내기`에
 * 등록된 본부별 시트로 보내는 것이라, 여기 CSV와 달리 **대상이 정해져 있고 쓰기다.**
 * 그래서 확인 단계를 따로 둔다.
 *
 * 탭 이름을 코드가 짓는 것을 §10.5가 경계하는데(오타 난 이름이 새 탭으로 생긴다),
 * 여기서는 **월에서 결정적으로** 만들어 같은 달이면 반드시 같은 탭을 덮어쓴다.
 * 사람이 이름을 적는 자리가 없다.
 * @returns 내보내기 화면
 */
export function ExportsPage() {
  /*
    목록의 상한도 기본 선택값도 **당월**이다 (Q-99). 전에는 기본값만 전월이었는데,
    달의 나머지 29일 동안 매번 당월로 바꿔 줘야 했고 **지난달이 최신인 줄 알고 보는**
    사고가 났다. 달 초의 빈 화면은 한 번 고르면 되돌아오지만, 틀린 달을 보고 있다는
    것은 화면이 말해주지 않는다.
    `useState`로 한 번만 정하는 이유: 렌더마다 다시 세면 자정을 넘길 때 목록이 흔들린다.
  */
  const [latestMonth] = useState(resolveCurrentMonth);
  const [month, setMonth] = useState(resolveCurrentMonth);
  const [groupKey, setGroupKey] = useState('');

  const load = useCallback(() => fetchDrilldown(month, groupKey), [month, groupKey]);
  // 사용량 분석과 **같은 키**를 쓴다 — 같은 조회라 한 쪽에서 받은 걸 다른 쪽이 그대로 쓴다.
  const drilldown = useAsyncData(load, `drilldown:${month}:${groupKey}`);

  const people = useMemo(() => drilldown.data?.people ?? [], [drilldown.data]);
  // 화면과 **같은 함수**로 거른다. 따로 구현하면 파일과 화면이 서로 다른 행을 담는다.
  const visible = useMemo(() => filterPeople(people, EMPTY_PERSON_FILTER), [people]);
  const resignedCount = useMemo(() => countResigned(people), [people]);
  const unmatchedCount = useMemo(() => countUnmatched(people), [people]);

  const tabs = [
    { id: '', label: '전체' },
    ...(drilldown.data?.groups ?? []).map((group) => ({
      id: group.groupKey,
      label: group.label,
    })),
  ];

  const download = useCallback((): void => {
    const rows = visible.map((person) => [
      month,
      person.subscriptionKey,
      person.email,
      person.name,
      person.position,
      person.company,
      person.division,
      person.department,
      person.spendUsd,
      // `무제한`은 숫자가 아니라 **뜻**이라 그대로 적는다. 0으로 바꾸면 정반대가 된다 (Q-70).
      person.isUnlimited === true ? '무제한' : person.limitUsd,
      person.requests,
    ]);

    const suffix = groupKey === '' ? '전체' : groupKey;
    downloadCsv(`ai-usage_${month}_${suffix}.csv`, buildCsv(CSV_HEADERS, rows));
  }, [visible, month, groupKey]);

  return (
    <div className="exports">
      <header className="exports__header">
        <div>
          <h1 className="exports__title">내보내기</h1>
          <p className="exports__subtitle">
            화면에 보이는 그대로 CSV로 받거나, 본부별 시트로 내보냅니다
          </p>
        </div>
        <div className="exports__actions no-print">
          <MonthPicker value={month} latestMonth={latestMonth} onChange={setMonth} />
        </div>
      </header>

      <TabBar tabs={tabs} activeId={groupKey} onSelect={setGroupKey} label="구독 선택" />

      <Panel
        title={`${formatMonthLabel(month)} 내보내기`}
        description={`대상 ${formatCount(visible.length, '행')}`}
      >
        <DataState
          isLoading={drilldown.isLoading}
          error={drilldown.error}
          isEmpty={drilldown.data !== null && visible.length === 0}
          emptyMessage={`${formatMonthLabel(month)} 집계가 없습니다. 사용량 분석에서 먼저 재집계해주세요.`}
          onRetry={drilldown.reload}
        >
          {/*
            무엇이 들어가고 무엇이 빠지는지를 **누르기 전에** 읽을 수 있어야 한다.
            파일을 열어 보고 나서야 알면 그 파일을 이미 어딘가로 보낸 뒤다.
          */}
          <ul className="exports__facts">
            <li>
              열 {CSV_HEADERS.length}개: {CSV_HEADERS.join(' · ')}
            </li>
            <li>
              금액은 <strong>USD</strong>로 적습니다 — 통화 토글을 타지 않습니다. 환율이 바뀌면 같은
              달 파일이 서로 달라지기 때문입니다 (Q-18).
            </li>
            {resignedCount > 0 && (
              <li>
                퇴사자 <strong>{formatCount(resignedCount, '행')}</strong>은 화면과 같은 규칙으로
                빠집니다.
              </li>
            )}
            {unmatchedCount > 0 && (
              <li>
                명부 미매칭 <strong>{formatCount(unmatchedCount, '행')}</strong>도 빠집니다 — 누구의
                사용인지 알 수 없는 행입니다.
              </li>
            )}
            <li>
              <strong>사내 이메일이 담깁니다.</strong> 받는 사람을 확인하고 보내주세요 (§5.7).
            </li>
          </ul>

          <div className="exports__buttons no-print">
            <button type="button" className="exports__button" onClick={download}>
              CSV 내려받기
            </button>
          </div>

          {/*
            인쇄 버튼을 없애도 **인쇄는 그대로 된다** — 모든 화면에 `@media print`
            스타일이 있어 `Ctrl+P`가 필터·버튼을 숨기고 표를 편다 (§4.8).
            버튼만 사라지면 인쇄가 안 되는 줄 알기 때문에 적어 둔다.
          */}
          <p className="exports__note">
            PDF로 받으려면 <strong>Ctrl+P</strong>(Mac은 ⌘P)로 인쇄하세요 — 필터와 버튼은 자동으로
            빠집니다.
          </p>
        </DataState>
      </Panel>

      {/*
        본부 내보내기는 **구독 탭을 타지 않는다.** 담기는 구독을 서버가 레지스트리로
        정하기 때문이다 — 탭을 바꿀 때마다 보고서 내용이 달라지면, 본부장이 받은
        보고서가 어느 구독 기준인지 보낸 사람도 알 수 없게 된다.
      */}
      <DivisionExportPanel month={month} />
    </div>
  );
}
