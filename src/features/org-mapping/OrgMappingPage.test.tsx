import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../test/render-with-providers';
import { OrgMappingPage } from './OrgMappingPage';
import { applyOrgMapping, fetchDictionary, fetchOrgCoverage } from '../../api/org-mapping';
import type { DictionaryRow, OrgCoverage } from '../../types/org-mapping';

vi.mock('../../api/org-mapping');

/** §9.4 실측을 축약한 샘플 — 미지정 13명 중 9명이 사전으로 고칠 수 있는 값이다. */
const COVERAGE: OrgCoverage = {
  total: 480,
  resolved: 467,
  unassigned: 13,
  noOrgInfo: 4,
  byDivision: { 경영본부: 120, 'AI Labs': 11, 미지정: 13 },
  unmapped: [
    { value: '글로벌팀', kind: 'department', headcount: 5 },
    { value: 'CEO Office', kind: 'department', headcount: 3 },
    { value: '쇼츠비', kind: 'division', headcount: 1 },
  ],
  conflicts: [
    { value: '총무팀', kind: 'department', keptDivision: '경영본부', ignoredDivision: 'AI Labs' },
  ],
  missingInExportMap: ['AI Labs'],
};

const DICTIONARY: DictionaryRow[] = [
  {
    rowIndex: 2,
    division: '경영본부',
    aliases: ['재무본부'],
    departments: ['총무팀', '회계 1팀'],
  },
  { rowIndex: 3, division: 'AI Labs', aliases: [], departments: ['AI Labs팀'] },
];

describe('OrgMappingPage', () => {
  beforeEach(() => {
    vi.mocked(fetchOrgCoverage).mockResolvedValue(COVERAGE);
    vi.mocked(fetchDictionary).mockResolvedValue(DICTIONARY);
    vi.mocked(applyOrgMapping).mockResolvedValue({});
  });

  it('미지정 인원을 맨 위에서 보여준다', async () => {
    // 이 숫자가 0이 아니면 돈이 `미지정`으로 흐르고 있다는 뜻이다.
    renderWithProviders(<OrgMappingPage />);

    expect(await screen.findByText('480명')).toBeInTheDocument();
    expect(screen.getByText('13명')).toBeInTheDocument();
    expect(screen.getByText('467명')).toBeInTheDocument();
  });

  it('명부가 비어 있는 인원은 사전으로 못 고친다고 알린다', async () => {
    // 미매핑과 섞어 세면 "미매핑 값 합계"와 "미지정 인원"이 안 맞아 혼란을 준다.
    renderWithProviders(<OrgMappingPage />);

    expect(await screen.findByText(/사전으로 고칠 수 없습니다/)).toBeInTheDocument();
  });

  describe('미매핑 값을 바로 배정한다', () => {
    it('본부를 고르기 전에는 추가할 수 없다', async () => {
      renderWithProviders(<OrgMappingPage />);
      await screen.findByText('미매핑 값 3개');

      const row = screen.getByRole('row', { name: /글로벌팀/ });
      expect(within(row).getByRole('button', { name: '추가' })).toBeDisabled();
    });

    it('부서 칸에서 온 값은 `department`로 넣는다', async () => {
      const user = userEvent.setup();
      renderWithProviders(<OrgMappingPage />);
      await screen.findByText('미매핑 값 3개');

      const row = screen.getByRole('row', { name: /글로벌팀/ });
      await user.selectOptions(within(row).getByRole('combobox'), '경영본부');
      await user.click(within(row).getByRole('button', { name: '추가' }));

      await waitFor(() => {
        expect(vi.mocked(applyOrgMapping)).toHaveBeenCalledWith({
          action: 'addMapping',
          division: '경영본부',
          value: '글로벌팀',
          kind: 'department',
        });
      });
    });

    it('본부 칸에서 온 값은 `alias`로 넣는다', async () => {
      // 섞으면 사전이 엉켜 같은 값이 두 종류로 등록된다.
      const user = userEvent.setup();
      renderWithProviders(<OrgMappingPage />);
      await screen.findByText('미매핑 값 3개');

      const row = screen.getByRole('row', { name: /쇼츠비/ });
      await user.selectOptions(within(row).getByRole('combobox'), 'AI Labs');
      await user.click(within(row).getByRole('button', { name: '추가' }));

      await waitFor(() => {
        expect(vi.mocked(applyOrgMapping)).toHaveBeenCalledWith({
          action: 'addMapping',
          division: 'AI Labs',
          value: '쇼츠비',
          kind: 'alias',
        });
      });
    });

    it('바꾸고 나면 두 조회를 모두 다시 받는다', async () => {
      // 한쪽만 갱신하면 "추가했는데 미매핑 목록에 그대로"로 보여 실패로 읽힌다.
      const user = userEvent.setup();
      renderWithProviders(<OrgMappingPage />);
      await screen.findByText('미매핑 값 3개');

      const row = screen.getByRole('row', { name: /글로벌팀/ });
      await user.selectOptions(within(row).getByRole('combobox'), '경영본부');
      await user.click(within(row).getByRole('button', { name: '추가' }));

      await waitFor(() => {
        expect(vi.mocked(fetchOrgCoverage).mock.calls.length).toBeGreaterThan(1);
      });
      expect(vi.mocked(fetchDictionary).mock.calls.length).toBeGreaterThan(1);
    });

    it('바꾸면 재집계가 필요하다고 알린다', async () => {
      // 사전은 집계 결과가 아니라 **입력**이다. 안 알리면 옛 배분이 그대로 보인다.
      const user = userEvent.setup();
      renderWithProviders(<OrgMappingPage />);
      await screen.findByText('미매핑 값 3개');

      const row = screen.getByRole('row', { name: /글로벌팀/ });
      await user.selectOptions(within(row).getByRole('combobox'), '경영본부');
      await user.click(within(row).getByRole('button', { name: '추가' }));

      // 충돌 알림도 `role="note"`라 문구로 집는다.
      expect(await screen.findByText(/재집계 후에/)).toBeInTheDocument();
    });
  });

  it('충돌을 알린다', async () => {
    // 같은 값이 두 본부에 있으면 어느 쪽으로 갈지가 읽는 순서에 달린다.
    renderWithProviders(<OrgMappingPage />);

    expect(await screen.findByText(/충돌 1건/)).toBeInTheDocument();
    // 채택된 쪽과 무시된 쪽이 한 줄에 함께 보여야 지울 쪽을 고를 수 있다.
    const item = screen.getByText(/채택/).closest('li');
    expect(item?.textContent).toContain('경영본부');
    expect(item?.textContent).toContain('AI Labs');
  });

  it('`시트_내보내기`에 없는 본부에 표시를 단다', async () => {
    // 거기 없는 본부의 인원은 내보내기에서 조용히 누락된다 (§9.4).
    renderWithProviders(<OrgMappingPage />);
    await screen.findByText('공식 본부 2개');

    expect(screen.getByText('내보내기 누락')).toBeInTheDocument();
  });

  it('본부별 인원을 함께 보여준다', async () => {
    // 0명인 본부는 오타로 만들었거나 사라진 조직이다. 지워도 되는지 판단에 쓴다.
    renderWithProviders(<OrgMappingPage />);
    await screen.findByText('공식 본부 2개');

    const item = screen.getByRole('heading', { name: /AI Labs/ });
    expect(within(item).getByText('11명')).toBeInTheDocument();
  });

  describe('본부 삭제는 확인을 거친다 (§5.4)', () => {
    it('버튼만 눌러서는 호출하지 않는다', async () => {
      const user = userEvent.setup();
      renderWithProviders(<OrgMappingPage />);
      await screen.findByText('공식 본부 2개');

      await user.click(screen.getAllByRole('button', { name: '본부 삭제' })[0] as HTMLElement);

      expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
      expect(vi.mocked(applyOrgMapping)).not.toHaveBeenCalled();
    });

    it('확인 창에서 삭제해야 호출된다', async () => {
      const user = userEvent.setup();
      renderWithProviders(<OrgMappingPage />);
      await screen.findByText('공식 본부 2개');

      await user.click(screen.getAllByRole('button', { name: '본부 삭제' })[0] as HTMLElement);
      const dialog = await screen.findByRole('alertdialog');
      await user.click(within(dialog).getByRole('button', { name: '삭제' }));

      await waitFor(() => {
        expect(vi.mocked(applyOrgMapping)).toHaveBeenCalledWith({
          action: 'removeDivision',
          division: '경영본부',
        });
      });
    });
  });

  it('부서 칩을 하나씩 뺄 수 있다', async () => {
    const user = userEvent.setup();
    renderWithProviders(<OrgMappingPage />);
    await screen.findByText('공식 본부 2개');

    await user.click(screen.getByRole('button', { name: '회계 1팀 제거' }));

    await waitFor(() => {
      expect(vi.mocked(applyOrgMapping)).toHaveBeenCalledWith({
        action: 'removeMapping',
        division: '경영본부',
        value: '회계 1팀',
        kind: 'department',
      });
    });
  });

  it('서버 오류를 그대로 보여준다', async () => {
    vi.mocked(applyOrgMapping).mockRejectedValue(new Error('이미 `AI Labs`에 등록된 값입니다'));

    const user = userEvent.setup();
    renderWithProviders(<OrgMappingPage />);
    await screen.findByText('미매핑 값 3개');

    const row = screen.getByRole('row', { name: /글로벌팀/ });
    await user.selectOptions(within(row).getByRole('combobox'), '경영본부');
    await user.click(within(row).getByRole('button', { name: '추가' }));

    expect(await screen.findByRole('status')).toHaveTextContent('이미 `AI Labs`에 등록된');
  });
});
