import { useCallback, useEffect, useState } from 'react';
import { Panel } from '../../components/Panel';
import { fetchGuestAccess, setGuestAccess, type GuestAccess } from '../../api/guest-access';
import { useAuth } from '../auth/use-auth';
import './settings.css';

/**
 * 한 번에 열 수 있는 시간 선택지.
 *
 * `무기한`을 두지 않는 이유: 다시 잠그는 일을 사람의 기억에 맡기면 **언젠가 반드시
 * 잊는다.** 이 웹앱은 "모든 사용자"로 배포돼 있어 열려 있는 동안은 URL을 아는 누구나
 * 들어온다. 짧게 열고 더 필요하면 다시 누르는 편이 안전하다.
 */
const DURATION_CHOICES: readonly { minutes: number; label: string }[] = [
  { minutes: 15, label: '15분' },
  { minutes: 30, label: '30분' },
  { minutes: 60, label: '1시간' },
  { minutes: 240, label: '4시간' },
];

/**
 * 임시 공개 스위치.
 *
 * **열려 있는 동안에도 쓰기는 막힌다.** 서버가 라우트마다 `guestReadable`을 보고
 * 조회만 통과시키므로, 라이선스 해지·계정 초기화·명부 삭제는 그대로 잠겨 있다
 * (`gas/main.gs`의 `authorize_`). 되돌릴 수 없는 일까지 여는 것은 "잠깐 보여주기"의
 * 대가로 너무 크다.
 *
 * 확인 단계를 두는 이유 (CLAUDE.md §5.4): 되돌릴 수 있는 작업이지만 **되돌리기 전까지
 * 데이터가 이미 나가 있다.** 눌렀다는 사실 자체가 의도여야 한다.
 * @returns 설정 패널
 */
export function GuestAccessPanel() {
  const { refreshGuestAccess } = useAuth();
  const [access, setAccess] = useState<GuestAccess | null>(null);
  const [pendingMinutes, setPendingMinutes] = useState<number | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async (): Promise<void> => {
    try {
      setAccess(await fetchGuestAccess());
      setError(null);
    } catch {
      setError('상태를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.');
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const apply = useCallback(
    async (minutes: number): Promise<void> => {
      setIsBusy(true);
      try {
        const result = await setGuestAccess(minutes, true);
        setAccess(result.after);
        setError(null);
        // 셸 배너가 같은 값을 보도록 컨텍스트도 함께 갱신한다.
        await refreshGuestAccess();
      } catch {
        setError('변경하지 못했습니다. 관리자 권한인지 확인해주세요.');
      } finally {
        setIsBusy(false);
        setPendingMinutes(null);
      }
    },
    [refreshGuestAccess],
  );

  const isOpen = access?.isOpen === true;

  return (
    <Panel
      title="임시 공개"
      description="로그인 없이 대시보드·사용량 분석을 볼 수 있게 잠시 풀어둡니다"
    >
      <p className="settings__state" role="status">
        {access === null
          ? '상태를 확인하는 중…'
          : isOpen
            ? `🔓 지금 열려 있습니다 — 약 ${access.remainingMinutes}분 남음`
            : '🔒 잠겨 있습니다 — 로그인해야 들어올 수 있습니다'}
      </p>

      {/*
        위험을 접지 않는다. 펼쳐야 보이면 아무도 안 펼친다 (Q-46과 같은 이유).
        무엇이 열리고 무엇이 안 열리는지를 **누르기 전에** 읽을 수 있어야 한다.
      */}
      <ul className="settings__facts">
        <li>
          열려 있는 동안 <strong>URL을 아는 누구나</strong> 전사 사용량과 사내 이메일을 봅니다.
        </li>
        <li>
          열려도 <strong>조회만</strong> 됩니다. 라이선스 해지·계정 초기화·명부 삭제는 그대로 잠겨
          있습니다.
        </li>
        <li>
          <strong>시간이 지나면 스스로 잠깁니다.</strong> 잠그는 것을 잊어도 계속 열려 있지는
          않습니다.
        </li>
        <li>감사 로그에 누가 언제 열고 닫았는지 남습니다.</li>
      </ul>

      {error !== null && (
        <p className="settings__error" role="alert">
          {error}
        </p>
      )}

      {pendingMinutes === null ? (
        <div className="settings__actions">
          {DURATION_CHOICES.map((choice) => (
            <button
              key={choice.minutes}
              type="button"
              className="settings__button"
              disabled={isBusy}
              onClick={() => setPendingMinutes(choice.minutes)}
            >
              {isOpen ? `${choice.label}로 연장` : `${choice.label} 열기`}
            </button>
          ))}
          {isOpen && (
            <button
              type="button"
              className="settings__button settings__button--lock"
              disabled={isBusy}
              onClick={() => setPendingMinutes(0)}
            >
              지금 잠그기
            </button>
          )}
        </div>
      ) : (
        <div className="settings__confirm" role="alertdialog" aria-label="임시 공개 변경 확인">
          <p className="settings__confirm-text">
            {pendingMinutes === 0
              ? '지금 잠급니다. 보고 있던 사람은 바로 로그인 화면으로 돌아갑니다.'
              : `${pendingMinutes}분 동안 로그인 없이 들어올 수 있게 됩니다. 계속할까요?`}
          </p>
          <div className="settings__actions">
            <button
              type="button"
              className={`settings__button${pendingMinutes === 0 ? ' settings__button--lock' : ' settings__button--danger'}`}
              disabled={isBusy}
              onClick={() => void apply(pendingMinutes)}
            >
              {isBusy ? '처리 중…' : pendingMinutes === 0 ? '잠근다' : '연다'}
            </button>
            <button
              type="button"
              className="settings__button"
              disabled={isBusy}
              onClick={() => setPendingMinutes(null)}
            >
              취소
            </button>
          </div>
        </div>
      )}
    </Panel>
  );
}
