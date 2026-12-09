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
import { resolveLatestMonth } from '../../lib/usage-metrics';
import { MonthPicker } from '../dashboard/MonthPicker';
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
 * 구글 시트로 내보내는 버튼을 두지 않은 이유: 그러려면 코드가 탭을 새로 만들어야 하는데,
 * **코드는 탭을 만들지 않는다**(§10.5) — 오타 난 탭 이름이 조용히 새 탭으로 생겨
 * 원본이 비어 보이기 때문이다. CSV를 받아 시트로 열면 같은 일을 사람이 통제하며 한다.
 * @returns 내보내기 화면
 */
export function ExportsPage() {
  const [month, setMonth] = useState(() => resolveLatestMonth(new Date()));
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
          <p className="exports__subtitle">화면에 보이는 그대로 CSV로 받거나 인쇄합니다</p>
        </div>
        <div className="exports__actions no-print">
          <MonthPicker
            value={month}
            latestMonth={resolveLatestMonth(new Date())}
            onChange={setMonth}
          />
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
            {/*
              PDF를 따로 만들지 않고 **브라우저 인쇄**를 쓴다. 라이브러리로 PDF를 그리면
              화면과 다른 글꼴·다른 줄바꿈이 나와 "화면과 같은 것"이라는 약속이 깨진다.
              인쇄 스타일은 이미 모든 화면에 있다 (CLAUDE.md 4.8 — 필터·버튼을 숨기고 표를 편다).
            */}
            <button
              type="button"
              className="exports__button"
              onClick={() => {
                window.print();
              }}
            >
              인쇄 · PDF로 저장
            </button>
          </div>

          <p className="exports__note">
            구글 시트로 바로 쓰는 버튼은 두지 않았습니다 — 코드가 탭을 새로 만들면 오타 난 이름이
            조용히 새 탭으로 생겨 원본이 비어 보입니다 (§10.5). 받은 CSV를 시트에서 열면 같은 일을
            직접 보면서 할 수 있습니다.
          </p>
        </DataState>
      </Panel>
    </div>
  );
}
