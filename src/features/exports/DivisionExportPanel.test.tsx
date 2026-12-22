import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../test/render-with-providers';
import { DivisionExportPanel } from './DivisionExportPanel';
import { applyDivisionExport, previewDivisionExport } from '../../api/division-export';
import type { DivisionExportPreview, DivisionExportReport } from '../../types/division-export';

vi.mock('../../api/division-export');

const PREVIEW: DivisionExportPreview = {
  month: '2026-12',
  tabName: '클로드_12월 사용현황',
  subscriptionLabel: 'Claude Enterprise',
  totalSpendUsd: 18297.71,
  excludedResigned: 2,
  excludedUnmatched: 14,
  // 집계에는 있는데 `시트_내보내기`에 없는 본부 (§9.4가 지적한 상태)
  missingTargets: ['AI Labs'],
  groups: [
    { groupKey: 'claude-ent', label: 'Claude Enterprise' },
    { groupKey: 'claude-team', label: 'Claude Team' },
    { groupKey: 'chatgpt-biz', label: 'ChatGPT Business' },
  ],
  divisions: [
    {
      division: '경영본부',
      hasUrl: true,
      rowCount: 42,
      spendUsd: 3120.5,
      headcount: 120,
      activeCount: 42,
      spendByGroup: [3120.5, 375, 0],
    },
    {
      division: '쇼츠비',
      hasUrl: false,
      rowCount: 3,
      spendUsd: 90,
      headcount: 8,
      activeCount: 3,
      spendByGroup: [90, 0, 25],
    },
  ],
};

const REPORT: DivisionExportReport = {
  applied: true,
  month: '2026-12',
  tabName: '클로드_12월 사용현황',
  subscriptionLabel: 'Claude Enterprise',
  results: [
    { division: '경영본부', rowCount: 42, sheetUrl: 'https://example.test/a', error: '' },
    {
      division: '광고사업 1본부',
      rowCount: 0,
      sheetUrl: '',
      error: '대상 시트를 열 권한이 없습니다. 웹앱 소유자 계정을 편집자로 추가해주세요.',
    },
  ],
  remaining: [],
  missingTargets: [],
  excludedResigned: 2,
  excludedUnmatched: 14,
  auditError: '',
  elapsedMs: 42000,
};

describe('DivisionExportPanel', () => {
  beforeEach(() => {
    vi.mocked(previewDivisionExport).mockResolvedValue(PREVIEW);
    vi.mocked(applyDivisionExport).mockResolvedValue(REPORT);
  });

  it('누르기 전에 어느 탭을 덮어쓰는지 보여준다', async () => {
    renderWithProviders(<DivisionExportPanel month="2026-12" />);
    expect(await screen.findAllByText(/클로드_12월 사용현황/)).not.toHaveLength(0);
  });

  it('대상 URL이 없는 본부를 지우지 않고 표시를 단다', async () => {
    renderWithProviders(<DivisionExportPanel month="2026-12" />);

    // 목록에서 지우면 그 본부가 보고를 못 받는다는 사실까지 사라진다.
    const row = await screen.findByRole('rowheader', { name: /쇼츠비/ });
    expect(row).toHaveTextContent('URL 없음');
  });

  it('`시트_내보내기`에 없는 본부를 경고한다 — 조용히 누락되지 않게', async () => {
    renderWithProviders(<DivisionExportPanel month="2026-12" />);
    expect(await screen.findByText('AI Labs')).toBeInTheDocument();
    expect(screen.getByText(/어느 시트로도 나가지 않습니다/)).toBeInTheDocument();
  });

  it('확인을 거치지 않으면 쓰지 않는다', async () => {
    const user = userEvent.setup();
    renderWithProviders(<DivisionExportPanel month="2026-12" />);

    await user.click(await screen.findByRole('button', { name: /내보내기/ }));
    // 확인 창이 떴을 뿐 아직 아무것도 쓰지 않았다 (§5.4).
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(applyDivisionExport).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: '취소' }));
    expect(applyDivisionExport).not.toHaveBeenCalled();
  });

  it('확인하면 내보내고 실패 본부를 사유와 함께 남긴다', async () => {
    const user = userEvent.setup();
    renderWithProviders(<DivisionExportPanel month="2026-12" />);

    await user.click(await screen.findByRole('button', { name: /내보내기/ }));
    await user.click(screen.getByRole('button', { name: '내보낸다' }));

    await waitFor(() => {
      expect(applyDivisionExport).toHaveBeenCalledWith('2026-12');
    });
    // 실패 사유를 접지 않는다 — 펼쳐야 보이면 아무도 안 펼친다 (Q-46).
    expect(await screen.findByText(/권한이 없습니다/)).toBeInTheDocument();
    expect(screen.getByText(/1곳 성공/)).toBeInTheDocument();
    expect(screen.getByText(/1곳 실패/)).toBeInTheDocument();
  });

  it('시간이 모자라 못 쓴 본부를 조용히 넘기지 않는다', async () => {
    const user = userEvent.setup();
    vi.mocked(applyDivisionExport).mockResolvedValue({
      ...REPORT,
      remaining: ['콘텐츠커머스사업본부'],
    });
    renderWithProviders(<DivisionExportPanel month="2026-12" />);

    await user.click(await screen.findByRole('button', { name: /내보내기/ }));
    await user.click(screen.getByRole('button', { name: '내보낸다' }));

    expect(await screen.findByText(/아직 쓰지 못했습니다/)).toBeInTheDocument();
  });

  it('URL이 있는 본부가 하나도 없으면 버튼을 막는다', async () => {
    vi.mocked(previewDivisionExport).mockResolvedValue({
      ...PREVIEW,
      divisions: [{ ...PREVIEW.divisions[0]!, hasUrl: false }],
    });
    renderWithProviders(<DivisionExportPanel month="2026-12" />);

    expect(await screen.findByRole('button', { name: /내보내기/ })).toBeDisabled();
  });
  it('본부마다 구독 그룹 금액을 보여준다', async () => {
    /*
      본부장이 묻는 질문이 「우리 본부가 어디에 얼마를 쓰나」다. 개인 명세는
      Claude Enterprise 하나만 담지만(선결제 좌석 요금을 개인 행에 섞으면
      한도 대비율이 전원 100%가 된다 — Q-58), 본부 요약에서는 뜻이 있다.
    */
    renderWithProviders(<DivisionExportPanel month="2026-12" />);

    const row = (await screen.findByRole('rowheader', { name: /경영본부/ })).closest('tr');
    if (row === null) throw new Error('행을 찾지 못했습니다');
    expect(row).toHaveTextContent('$375');
    // 머리글은 서버가 준 그룹 이름이다 — 화면에 5개를 박아두지 않는다.
    expect(screen.getByRole('columnheader', { name: 'ChatGPT Business' })).toBeInTheDocument();
  });

  it('구버전 백엔드가 구독별 금액을 안 보내면 그 열만 빠지고 표는 그린다', async () => {
    // 스키마가 통째로 실패해 화면이 안 뜨는 것보다 낫다 (Q-71).
    vi.mocked(previewDivisionExport).mockResolvedValue({
      ...PREVIEW,
      groups: undefined,
      divisions: PREVIEW.divisions.map((row) => ({ ...row, spendByGroup: undefined })),
    });
    renderWithProviders(<DivisionExportPanel month="2026-12" />);

    expect(await screen.findByRole('rowheader', { name: /경영본부/ })).toBeInTheDocument();
    expect(
      screen.queryByRole('columnheader', { name: 'ChatGPT Business' }),
    ).not.toBeInTheDocument();
  });

  it('명부 인원을 본부별로 보여준다', async () => {
    /*
      전체가 `0명`으로 나오던 자리다. 명부 레코드는 조직 정보를 `org` 안에 담는데
      `employees[i].division`을 읽고 있었고, 그 값은 사전을 거치지 않은 명부 원문이라
      집계의 본부명과 맞지도 않았다. 분자(집계)와 분모(명부)가 같은 축이어야 한다.
    */
    renderWithProviders(<DivisionExportPanel month="2026-12" />);

    const row = (await screen.findByRole('rowheader', { name: /경영본부/ })).closest('tr');
    if (row === null) throw new Error('행을 찾지 못했습니다');
    expect(row).toHaveTextContent('120');
  });
});
