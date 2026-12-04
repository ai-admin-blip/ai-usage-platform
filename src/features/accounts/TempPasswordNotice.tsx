import { useState } from 'react';
import type { TempPasswordResult } from '../../types/account';
import './accounts.css';

/** `TempPasswordNotice`의 입력. */
type TempPasswordNoticeProps = {
  /** 방금 발급된 임시 비밀번호 */
  readonly result: TempPasswordResult;
  /** 전달을 마쳤을 때 (화면에서 지운다) */
  readonly onDismiss: () => void;
};

/**
 * 임시 비밀번호 안내. **이 값은 한 번만 보인다.**
 *
 * 닫기 버튼을 두고 자동으로 사라지지 않게 한 이유: 서버는 해시만 저장하므로 이 비밀번호를
 * 다시 조회할 수 없다. 화면을 새로 고치거나 다른 작업을 하다 사라지면 **초기화를 다시**
 * 해야 하고, 그 사이 당사자는 계속 못 들어온다.
 *
 * 복사 버튼을 두는 이유: 손으로 옮겨 적으면 `l`/`1`, `O`/`0`을 틀린다. 틀린 비밀번호를
 * 전달하면 당사자가 3회 실패해 **계정이 잠긴다.**
 * @param props 컴포넌트 입력
 * @param props.result 발급 결과
 * @param props.onDismiss 닫기 콜백
 * @returns 안내 박스
 */
export function TempPasswordNotice({ result, onDismiss }: TempPasswordNoticeProps) {
  const [isCopied, setIsCopied] = useState(false);

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(result.tempPassword);
      setIsCopied(true);
    } catch {
      // 클립보드는 권한·보안 컨텍스트에 따라 막힌다. 그때도 값은 화면에 보이므로
      // 실패를 조용히 삼키되 "복사됨"이라고 거짓말하지 않는다.
      setIsCopied(false);
    }
  };

  return (
    <div className="temp-password" role="alert">
      <h2 className="temp-password__title">임시 비밀번호가 발급되었습니다</h2>
      <p className="temp-password__warning">
        이 비밀번호는 <strong>지금 한 번만</strong> 보입니다. 다시 조회할 수 없고, 잃으면 초기화를
        다시 해야 합니다.
      </p>

      <dl className="temp-password__fields">
        <dt>대상</dt>
        <dd>{result.email}</dd>
        <dt>임시 비밀번호</dt>
        <dd>
          <code className="temp-password__value">{result.tempPassword}</code>
          <button type="button" className="temp-password__copy" onClick={() => void copy()}>
            {isCopied ? '복사됨' : '복사'}
          </button>
        </dd>
      </dl>

      {/* 명부에 없는 이메일은 오타일 가능성이 높다. 계정은 이미 만들어졌으므로 알려만 준다. */}
      {result.isInMemberSheet === false && (
        <p className="temp-password__warning">
          ⚠️ 명부에 없는 이메일입니다. 오타가 아닌지 확인하세요 — 이미 계정은 생성되었습니다.
        </p>
      )}

      <p className="temp-password__note">
        최초 로그인 시 비밀번호 변경이 강제됩니다 (D-1). 전달은 사내 메신저 등
        <strong> 본인에게만</strong> 하세요.
      </p>

      <button type="button" className="temp-password__done" onClick={onDismiss}>
        전달했습니다 · 닫기
      </button>
    </div>
  );
}
