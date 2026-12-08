import { GuestAccessPanel } from './GuestAccessPanel';
import './settings.css';

/**
 * 설정 화면.
 *
 * 지금은 임시 공개 하나뿐이지만 화면을 따로 둔 이유: 이 스위치는 **조회 메뉴 옆에
 * 있으면 안 된다.** 대시보드를 보다 손이 미끄러질 자리에 전사 데이터를 여는 버튼을
 * 두지 않는다 (`nav-items.ts`가 묶음을 보는 것/바꾸는 것으로 나눈 것과 같은 이유).
 * @returns 설정 화면
 */
export function SettingsPage() {
  return (
    <div className="settings">
      <header className="settings__header">
        <h1 className="settings__title">설정</h1>
        <p className="settings__subtitle">접근 권한과 공개 범위</p>
      </header>

      <GuestAccessPanel />
    </div>
  );
}
