import { useCallback, useMemo, useState } from 'react';
import { applyLicenseChanges, fetchLicenseCandidates } from '../../api/licenses';
import { clearCache } from '../../hooks/response-cache';
import { DataState } from '../../components/DataState';
import { Panel } from '../../components/Panel';
import { useAsyncData } from '../../hooks/use-async-data';
import { formatCount } from '../../lib/format';
import { LicenseTable } from './LicenseTable';
import './licenses.css';

/** 처리 중인 동작. 확인 단계를 거치는 중이면 그 동작이 담긴다. */
type PendingAction = { readonly action: 'grant' | 'revoke'; readonly emails: readonly string[] };

/**
 * 라이선스 관리 화면.
 *
 * 흐름을 **체크 → 버튼 → 확인 → 실행** 세 단계로 둔 이유: 해지는 되돌릴 수 없고, 그 사람은
 * 즉시 Claude를 못 쓴다. 기존 GAS는 체크박스 한 번에 조직 멤버가 삭제됐다
 * (CLAUDE.md §5 4항) — 그 사고를 되풀이하지 않는다.
 *
 * 부여·해지를 한 화면에 두되 **묶음을 나눈** 이유: 둘은 방향이 반대고 위험도 다르다.
 * 같은 표에 섞으면 어느 쪽을 누르는지 헷갈린다.
 * @returns 라이선스 관리 화면
 */
export function LicensesPage() {
  const load = useCallback(() => fetchLicenseCandidates(), []);
  const candidates = useAsyncData(load);

  const [revokeSelected, setRevokeSelected] = useState<ReadonlySet<string>>(new Set());
  const [grantSelected, setGrantSelected] = useState<ReadonlySet<string>>(new Set());
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [isWorking, setIsWorking] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  const toRevoke = useMemo(() => candidates.data?.toRevoke ?? [], [candidates.data]);
  const toGrant = useMemo(() => candidates.data?.toGrant ?? [], [candidates.data]);
  const pendingInvites = candidates.data?.pendingInvites ?? [];

  /*
    `?? null`로 받는 이유: 구버전 백엔드는 이 칸을 보내지 않는다(§9.2). `undefined`와
    `null`을 한 값으로 접어야 아래 분기가 "모른다" 하나만 다루면 된다. 0으로 접지
    않는다 — "잔여석을 모른다"와 "자리가 없다"는 다른 말이다 (§9.8).
  */
  const seatRemaining = candidates.data?.seatRemaining ?? null;
  const seatTotal = candidates.data?.seatTotal ?? null;
  const isSeatShort = seatRemaining !== null && grantSelected.size > seatRemaining;

  const toggle = useCallback(
    (setter: (next: ReadonlySet<string>) => void, current: ReadonlySet<string>, email: string) => {
      const next = new Set(current);
      if (next.has(email)) next.delete(email);
      else next.add(email);
      setter(next);
    },
    [],
  );

  const run = useCallback(async () => {
    if (pending === null) return;
    setIsWorking(true);
    setResult(null);
    try {
      const applied = await applyLicenseChanges(pending.action, pending.emails);
      // 라이선스가 바뀜면 좌석·도입률도 바뀜다. 다른 메뉴의 캐시를 비운다.
      clearCache();
      const verb = pending.action === 'revoke' ? '해지' : '부여';
      setResult(
        applied.failed.length === 0
          ? `${formatCount(applied.done, '명')} ${verb} 완료`
          : `${formatCount(applied.done, '명')} ${verb} 완료 · 실패 ${formatCount(applied.failed.length, '명')}: ${applied.failed.map((item) => `${item.email}(${item.reason})`).join(', ')}`,
      );
      // 처리 후 목록을 다시 받는다. 화면에서 행만 지우면 **실패한 사람도 사라져** 다시
      // 시도할 수 없다.
      setRevokeSelected(new Set());
      setGrantSelected(new Set());
      candidates.reload();
    } catch (error) {
      setResult(error instanceof Error ? error.message : '처리하지 못했습니다.');
    } finally {
      setIsWorking(false);
      setPending(null);
    }
  }, [pending, candidates]);

  return (
    <div className="licenses">
      <header className="licenses__header">
        <div>
          <h1 className="licenses__title">라이선스 관리</h1>
          <p className="licenses__subtitle">
            Claude Enterprise 좌석 부여·해지 · 체크 후 아래 버튼으로 실행합니다
          </p>
        </div>
        <button
          className="licenses__refresh"
          type="button"
          onClick={candidates.reload}
          disabled={candidates.isLoading}
        >
          다시 조회
        </button>
      </header>

      {result !== null && (
        <p className="licenses__result" role="status">
          {result}
        </p>
      )}

      {/*
        두 목록 다 수십 줄이 된다 (부여 대상은 그룹사 재직자 전원이라 특히 길다 —
        Q-86). 접을 수 없으면 아래 묶음이 화면 밖으로 밀려 **있는 줄도 모른다.**
        제목에 인원수가 적혀 있어 접어 둬도 몇 명인지는 보인다.
      */}
      <Panel
        collapsible
        title={`해지 대상 ${formatCount(toRevoke.length, '명')}`}
        description="퇴사자 명부에 있는데 아직 Claude를 쓸 수 있는 사람"
      >
        <DataState
          isLoading={candidates.isLoading}
          error={candidates.error}
          isEmpty={toRevoke.length === 0}
          emptyMessage="퇴사자 중 라이선스가 남은 사람이 없습니다."
          onRetry={candidates.reload}
        >
          <>
            <LicenseTable
              rows={toRevoke}
              selected={revokeSelected}
              showLeftAt
              caption="해지 대상 목록"
              onToggle={(email) => toggle(setRevokeSelected, revokeSelected, email)}
              onToggleAll={() =>
                setRevokeSelected(
                  revokeSelected.size > 0
                    ? new Set()
                    : new Set(
                        toRevoke
                          .filter((row) => row.role === undefined || row.role === 'user')
                          .map((row) => row.email),
                      ),
                )
              }
            />
            <div className="licenses__actions">
              <button
                className="licenses__danger"
                type="button"
                disabled={revokeSelected.size === 0 || isWorking}
                onClick={() => setPending({ action: 'revoke', emails: [...revokeSelected] })}
              >
                선택한 {formatCount(revokeSelected.size, '명')} 해지
              </button>
              <span className="licenses__hint">
                해지하면 그 즉시 Claude를 쓸 수 없습니다. 되돌리려면 초대를 새로 보내야 합니다.
              </span>
            </div>
          </>
        </DataState>
      </Panel>

      <Panel
        collapsible
        title={`부여 대상 ${formatCount(toGrant.length, '명')}`}
        description="그룹사 도메인 재직자 중 조직 멤버도 대기 초대도 아닌 사람"
      >
        <DataState
          isLoading={candidates.isLoading}
          error={candidates.error}
          isEmpty={toGrant.length === 0}
          emptyMessage="명부와 실제 멤버가 일치합니다."
          onRetry={candidates.reload}
        >
          <>
            {/*
              잔여석을 표 위에 둔다 (Q-86). 빈 좌석이 없으면 초대는 좌석을 사지 않고
              400이 난다 (Q-39). 목록이 수십 명인데 숫자가 없으면 전체 선택이 대부분
              실패로 끝나고, 그게 코드 문제처럼 보인다.
            */}
            {seatRemaining !== null && (
              <p
                className={
                  isSeatShort ? 'licenses__seats licenses__seats--short' : 'licenses__seats'
                }
              >
                초대할 수 있는 좌석 <strong>{formatCount(seatRemaining, '석')}</strong>
                {seatTotal !== null && ` (계약 ${formatCount(seatTotal, '석')})`}
                {isSeatShort && ' — 고른 인원이 잔여석보다 많습니다. 넘는 인원은 실패합니다.'}
              </p>
            )}
            <LicenseTable
              rows={toGrant}
              selected={grantSelected}
              showLeftAt={false}
              showGrantInfo
              caption="부여 대상 목록"
              onToggle={(email) => toggle(setGrantSelected, grantSelected, email)}
              onToggleAll={() =>
                setGrantSelected(
                  grantSelected.size > 0 ? new Set() : new Set(toGrant.map((row) => row.email)),
                )
              }
            />
            <div className="licenses__actions">
              <button
                className="licenses__primary"
                type="button"
                disabled={grantSelected.size === 0 || isWorking}
                onClick={() => setPending({ action: 'grant', emails: [...grantSelected] })}
              >
                선택한 {formatCount(grantSelected.size, '명')} 초대
              </button>
              {/* Q-39: 좌석 등급을 고를 수 없다. 화면에서 기대를 만들지 않는다. */}
              <span className="licenses__hint">
                초대는 <strong>남는 좌석 중 가장 낮은 등급</strong>으로 들어갑니다. 등급을
                지정하려면 콘솔에서 해야 합니다. 빈 좌석이 없으면 실패합니다.
              </span>
              {/*
                Q-29: Claude Team으로 옮긴 사람은 일부러 Ent를 뗀 것이다. 목록에서 빼지
                않는 이유는 그 판정을 코드가 하면 진짜 신규 입사자까지 같이 사라지기
                때문이다 — 대신 표에 적고 여기서 한 번 더 말한다.
              */}
              <span className="licenses__hint">
                <strong>보유 구독</strong>이 적힌 사람은 다른 구독으로 옮겼을 수 있습니다. 비어 있는
                사람(<strong>없음</strong>)이 아직 아무것도 받지 않은 사람입니다.
              </span>
            </div>
          </>
        </DataState>
      </Panel>

      {pendingInvites.length > 0 && (
        <Panel
          title={`대기 중인 초대 ${formatCount(pendingInvites.length, '건')}`}
          description="수락 전에도 좌석을 차지합니다"
        >
          <ul className="licenses__invites">
            {pendingInvites.map((invite) => (
              <li key={invite.inviteId}>
                {invite.email} · {invite.role}
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {pending !== null && (
        <div className="licenses__confirm" role="alertdialog" aria-labelledby="license-confirm">
          <div className="licenses__confirm-box">
            <h2 id="license-confirm">
              {pending.action === 'revoke' ? '라이선스를 해지합니다' : '초대를 보냅니다'}
            </h2>
            <p>
              대상 <strong>{formatCount(pending.emails.length, '명')}</strong>
              {pending.action === 'revoke'
                ? ' — 해지하면 그 즉시 Claude를 쓸 수 없고, 되돌리려면 초대를 새로 보내야 합니다.'
                : ' — 대기 중인 초대도 좌석을 차지합니다.'}
            </p>
            <ul className="licenses__confirm-list">
              {pending.emails.map((email) => (
                <li key={email}>{email}</li>
              ))}
            </ul>
            <div className="licenses__confirm-actions">
              <button type="button" onClick={() => setPending(null)} disabled={isWorking}>
                취소
              </button>
              <button
                type="button"
                className={pending.action === 'revoke' ? 'licenses__danger' : 'licenses__primary'}
                onClick={() => void run()}
                disabled={isWorking}
              >
                {isWorking ? '처리 중…' : '실행'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
