import type { Role } from '../../types/auth';

/** 네비게이션 항목 하나. */
export type NavItem = {
  /** 화면 식별자 */
  readonly id: string;
  /** 메뉴에 표시할 이름 */
  readonly label: string;
  /** 한 줄 설명. 처음 쓰는 사람이 무엇을 하는 메뉴인지 알 수 있게 한다 */
  readonly description: string;
  /** 접근에 필요한 최소 역할 */
  readonly requiredRole: Role;
  /** 아직 구현되지 않았으면 true — `준비중`으로 표시하고 누를 수 없게 한다 */
  readonly isComingSoon?: boolean;
};

/** 메뉴 묶음. */
export type NavSection = {
  /** 묶음 제목 */
  readonly title: string;
  /** 묶음에 속한 항목 */
  readonly items: readonly NavItem[];
};

/**
 * 좌측 네비게이션 구조.
 *
 * **아직 구현되지 않은 메뉴도 처음부터 보여준다.** 스텝이 진행될 때마다 메뉴가 늘어나면
 * 사용자가 위치를 다시 익혀야 한다. 대신 `준비중`을 명시해 눌렀다 실망하지 않게 한다.
 *
 * 묶음을 셋으로 나눈 이유: **보는 것 / 바꾸는 것 / 본인 것**이 섞이면
 * 처음 쓰는 사람이 "여기서 뭘 눌러도 되는지" 판단하기 어렵다.
 * 특히 파괴적 액션(한도 감액·라이선스 해지)이 조회 메뉴 옆에 있으면 안 된다.
 */
export const NAV_SECTIONS: readonly NavSection[] = [
  {
    title: '조회',
    items: [
      {
        id: 'dashboard',
        label: '대시보드',
        description: '사용량·비용 한눈에 보기',
        requiredRole: 'ADMIN',
      },
      {
        id: 'usage',
        label: '사용량 분석',
        description: '본부 → 부서 → 개인 드릴다운',
        requiredRole: 'ADMIN',
        isComingSoon: true,
      },
      {
        id: 'audit',
        label: '감사 로그',
        description: '누가 언제 무엇을 바꿨는지',
        requiredRole: 'ADMIN',
        isComingSoon: true,
      },
    ],
  },
  {
    title: '관리',
    items: [
      {
        id: 'limits',
        label: '한도 관리',
        description: '1인 한도 증액·감액',
        requiredRole: 'ADMIN',
        isComingSoon: true,
      },
      {
        id: 'licenses',
        label: '라이선스',
        description: '좌석 부여·해지',
        requiredRole: 'ADMIN',
        isComingSoon: true,
      },
      {
        id: 'org-mapping',
        label: '조직 매핑',
        description: '본부·부서 추가와 삭제',
        requiredRole: 'ADMIN',
        isComingSoon: true,
      },
      {
        id: 'accounts',
        label: '계정 관리',
        description: '계정 발급·비밀번호 초기화',
        requiredRole: 'ADMIN',
        isComingSoon: true,
      },
      {
        id: 'exports',
        label: '내보내기',
        description: 'CSV · PDF · 구글시트',
        requiredRole: 'ADMIN',
        isComingSoon: true,
      },
    ],
  },
  {
    title: '내 정보',
    items: [
      {
        id: 'my-usage',
        label: '내 사용량',
        description: '본인 사용량과 잔여 한도',
        requiredRole: 'EMPLOYEE',
        isComingSoon: true,
      },
    ],
  },
];

/**
 * 역할로 접근 가능한 항목만 남긴 메뉴를 돌려준다.
 *
 * ⚠️ 이것은 **화면 정리일 뿐 권한 통제가 아니다.** 실제 차단은 GAS가 action마다 한다
 * (CLAUDE.md 5절 3항). 메뉴를 숨겼다고 그 데이터가 안전해지지 않는다.
 * @param role 사용자 역할
 * @param hasRole 역할 충족 여부를 판정하는 함수
 * @returns 항목이 하나라도 남은 묶음만
 */
export function filterNavSections(
  role: Role,
  hasRole: (role: Role, required: Role) => boolean,
): NavSection[] {
  return NAV_SECTIONS.map((section) => ({
    title: section.title,
    items: section.items.filter((item) => hasRole(role, item.requiredRole)),
  })).filter((section) => section.items.length > 0);
}
