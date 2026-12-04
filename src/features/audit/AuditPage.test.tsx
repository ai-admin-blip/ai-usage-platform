import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../test/render-with-providers';
import { AuditPage } from './AuditPage';
import { fetchRecentAudit } from '../../api/audit';
import type { AuditResponse } from '../../types/audit';

vi.mock('../../api/audit');

const RESPONSE: AuditResponse = {
  entries: [
    {
      at: '2026-12-04T06:10:00.000Z',
      requestId: 'req-1',
      actor: 'hoon2@thesmc.co.kr',
      action: '라이선스해제',
      subscriptionKey: 'claude-ent',
      targetEmail: 'left@socialmc.co.kr',
      before: '멤버 (user)',
      after: '해제됨',
      result: '성공',
      errorMessage: '',
    },
    {
      at: '2026-12-04T05:00:00.000Z',
      requestId: 'trigger-exchange',
      actor: '(트리거)',
      action: '환율수집',
      subscriptionKey: '',
      targetEmail: '',
      before: '',
      after: '',
      result: '실패',
      errorMessage: '인증키 만료',
    },
  ],
};

describe('AuditPage', () => {
  beforeEach(() => {
    vi.mocked(fetchRecentAudit).mockResolvedValue(RESPONSE);
  });

  it('기록을 새것부터 보여준다', async () => {
    renderWithProviders(<AuditPage />);

    expect(await screen.findByText('최근 기록 2건')).toBeInTheDocument();
    const rows = screen.getAllByRole('row');
    // 0번은 머리글이다.
    expect(within(rows[1] as HTMLElement).getByText('라이선스해제')).toBeInTheDocument();
  });

  describe('실패를 맨 위에서 알린다 (§9.7)', () => {
    it('실패 건수를 띄운다', async () => {
      // 트리거는 아무도 보고 있지 않아 실패가 여기에만 남는다. 훑어야 알면 아무도 안 본다.
      renderWithProviders(<AuditPage />);

      expect(await screen.findByRole('button', { name: /실패 1건/ })).toBeInTheDocument();
    });

    it('누르면 실패만 걸러 보여준다', async () => {
      const user = userEvent.setup();
      renderWithProviders(<AuditPage />);
      await screen.findByText('최근 기록 2건');

      await user.click(screen.getByRole('button', { name: /실패 1건/ }));

      expect(await screen.findByText('최근 기록 1건')).toBeInTheDocument();
      // 표에서만 사라진다. 액션 선택지는 그대로 남아야 되돌릴 수 있다.
      const table = screen.getByRole('table');
      expect(within(table).queryByText('라이선스해제')).not.toBeInTheDocument();
      expect(within(table).getByText('환율수집')).toBeInTheDocument();
    });

    it('실패가 없으면 알림을 띄우지 않는다', async () => {
      vi.mocked(fetchRecentAudit).mockResolvedValue({
        entries: [{ ...RESPONSE.entries[0]! }],
      });
      renderWithProviders(<AuditPage />);
      await screen.findByText('최근 기록 1건');

      expect(screen.queryByRole('button', { name: /실패/ })).not.toBeInTheDocument();
    });
  });

  it('실패 사유를 접지 않고 바로 보여준다', async () => {
    // 펼쳐야 보이면 아무도 안 펼친다.
    renderWithProviders(<AuditPage />);

    expect(await screen.findByText('인증키 만료')).toBeInTheDocument();
  });

  it('액션 선택지를 데이터에서 뽑는다', async () => {
    // 코드에 박으면 서버가 액션을 늘렸을 때 그 액션은 필터에서 영영 안 보인다.
    renderWithProviders(<AuditPage />);
    await screen.findByText('최근 기록 2건');

    const select = screen.getByLabelText('액션');
    expect(within(select).getByRole('option', { name: '환율수집' })).toBeInTheDocument();
    expect(within(select).getByRole('option', { name: '라이선스해제' })).toBeInTheDocument();
  });

  it('행위자·대상으로 검색한다', async () => {
    const user = userEvent.setup();
    renderWithProviders(<AuditPage />);
    await screen.findByText('최근 기록 2건');

    await user.type(screen.getByLabelText('행위자 · 대상 검색'), 'socialmc');

    expect(await screen.findByText('최근 기록 1건')).toBeInTheDocument();
  });

  it('건수를 바꾸면 다시 조회한다', async () => {
    const user = userEvent.setup();
    renderWithProviders(<AuditPage />);
    await screen.findByText('최근 기록 2건');

    await user.selectOptions(screen.getByLabelText('가져올 건수'), '300');

    await waitFor(() => {
      expect(vi.mocked(fetchRecentAudit)).toHaveBeenLastCalledWith(300);
    });
  });

  it('기록이 없을 때와 필터 결과가 없을 때를 구분해 알린다', async () => {
    const user = userEvent.setup();
    renderWithProviders(<AuditPage />);
    await screen.findByText('최근 기록 2건');

    await user.type(screen.getByLabelText('행위자 · 대상 검색'), '없는사람');

    expect(await screen.findByText('조건에 맞는 기록이 없습니다.')).toBeInTheDocument();
  });
});
