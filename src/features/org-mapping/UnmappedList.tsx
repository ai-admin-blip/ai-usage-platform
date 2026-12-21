import { useState } from 'react';
import { formatCount } from '../../lib/format';
import type { MappingKind, UnmappedValue } from '../../types/org-mapping';
import './org-mapping.css';

/** `UnmappedList`의 입력. */
type UnmappedListProps = {
  /** 사전에 없어 미지정으로 떨어진 값 (인원수 내림차순) */
  readonly rows: readonly UnmappedValue[];
  /** 배정할 수 있는 공식 본부 */
  readonly divisions: readonly string[];
  /** 처리 중이면 버튼을 막는다 */
  readonly isWorking: boolean;
  /** 사전에 추가 */
  readonly onAssign: (division: string, value: string, kind: MappingKind) => void;
};

/**
 * 미매핑 값 목록 — **여기서 바로 본부에 배정한다.**
 *
 * 목록만 보여주고 사전 편집을 따로 두지 않는 이유: 그러면 값을 손으로 옮겨 적어야 하고,
 * 옮겨 적다 한 글자 틀리면 **사전에는 들어갔는데 여전히 미지정**인 상태가 된다.
 * 그 상태는 화면에서 "추가했는데 왜 안 줄지?"로만 보여 원인을 찾기 어렵다.
 *
 * 인원수 내림차순으로 두는 이유(서버 정렬): 23명짜리 하나를 고치는 것이 1명짜리 열
 * 개를 고치는 것보다 금액에 훨씬 크게 영향을 준다.
 * @param props 컴포넌트 입력
 * @param props.rows 미매핑 값
 * @param props.divisions 공식 본부 목록
 * @param props.isWorking 처리 중 여부
 * @param props.onAssign 배정 콜백
 * @returns 미매핑 목록
 */
export function UnmappedList({ rows, divisions, isWorking, onAssign }: UnmappedListProps) {
  // 행마다 어느 본부를 골랐는지. 값 자체를 키로 쓴다 — 서버가 중복 없이 준다.
  const [picked, setPicked] = useState<Record<string, string>>({});

  return (
    <table role="table" className="data-table org-table">
      <caption className="visually-hidden">사전에 없는 조직 값과 배정</caption>
      <thead role="rowgroup">
        <tr role="row">
          <th role="columnheader" scope="col">
            값
          </th>
          <th role="columnheader" scope="col">
            출처
          </th>
          <th role="columnheader" scope="col" className="org-table__num">
            인원
          </th>
          <th role="columnheader" scope="col">
            배정할 본부
          </th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        {rows.map((row) => {
          const selected = picked[row.value] ?? '';
          // 명부의 `본부` 칸에서 온 값은 **본부 별칭**, `부서` 칸에서 온 값은 **부서**로
          // 넣어야 한다. 섞으면 사전이 엉켜 같은 값이 두 종류로 등록된다.
          /*
            명부의 어느 칸에서 온 값인지에 따라 **사전의 같은 성격의 칸**에 넣는다.
            섮으면 사전이 엉켜 같은 값이 두 종류로 등록된다 (Q-47).
          */
          const kind: MappingKind =
            row.kind === 'division' ? 'alias' : row.kind === 'jobRole' ? 'jobRole' : 'department';

          return (
            <tr role="row" key={`${row.kind}:${row.value}`}>
              <th role="rowheader" scope="row">
                {row.value}
              </th>
              <td role="cell" data-label="출처">
                {row.kind === 'division' ? '본부 칸' : '부서 칸'}
              </td>
              <td role="cell" data-label="인원" className="org-table__num">
                {formatCount(row.headcount, '명')}
              </td>
              <td role="cell" data-label="배정할 본부" className="org-table__assign">
                <label className="visually-hidden" htmlFor={`assign-${row.value}`}>
                  {row.value} 배정할 본부
                </label>
                <select
                  id={`assign-${row.value}`}
                  value={selected}
                  onChange={(event) => setPicked({ ...picked, [row.value]: event.target.value })}
                >
                  <option value="">선택</option>
                  {divisions.map((division) => (
                    <option key={division} value={division}>
                      {division}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={selected === '' || isWorking}
                  onClick={() => onAssign(selected, row.value, kind)}
                >
                  추가
                </button>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
