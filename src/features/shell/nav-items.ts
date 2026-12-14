import type { Role } from '../../types/auth';

/** 네비게이션 항목 하나. */
export type NavItem = {
  /** 화면 식별자 */
  readonly id: string;
  /** 메뉴에 표시할 이름 */
  readonly label: string;
  /**
   * 한 줄 설명. 처음 쓰는 사람이 무엇을 하는 메뉴인지 알 수 있게 한다.
   *
   * **선택이다.** 이름만으로 뜻이 분명한 메뉴에는 두지 않는다 — 설명이 줄마다 붙으면
   * 그 자체가 배경이 되어 정작 설명이 필요한 메뉴에서도 아무도 안 읽는다.
   */
  readonly description?: string;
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
/**
 * 화면 아이디 → 접근에 필요한 최소 역할.
 *
 * 셔이 화면을 감쌀 때 **화면별로** 써야 한다. 전에는 전부 `ADMIN`으로
 * 감쌀는데, 그러면 임직원은 `내 사용량`에도 **자기 데이터를 못 본다** —
 * 메뉴는 보이는데 들어가면 `접근 권한 없음`이 뜨는 상태가 된다.
 *
 * 메뉴 정의에서 꺼내 쓰므로 두 곳이 어긋날 일이 없다.
 * ⚠️ 이것도 **화면 정리일 뿐 권한 통제가 아니다.** 실제 차단은 GAS가 한다 (§5.3).
 * @param id 화면 식별자
 * @returns 필요한 최소 역할. 목록에 없는 화면은 관리자 전용으로 본다
 */
export function roleForScreen(id: string): Role {
  for (const section of NAV_SECTIONS) {
    for (const item of section.items) {
      if (item.id === id) return item.requiredRole;
    }
  }
  // 모르는 화면은 **관리자 전용**으로 두는다. 서버 라우트와 같은 기본값이다.
  return 'ADMIN';
}

export const NAV_SECTIONS: readonly NavSection[] = [
  {
    title: '조회',
    items: [
      {
        id: 'dashboard',
        label: '대시보드',
        requiredRole: 'ADMIN',
      },
      {
        id: 'usage',
        label: '사용량 분석',
        requiredRole: 'ADMIN',
      },
      {
        id: 'audit',
        label: '감사 로그',
        requiredRole: 'ADMIN',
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
      },
      {
        id: 'licenses',
        label: '라이선스',
        description: '좌석 부여·해지',
        requiredRole: 'ADMIN',
      },
      {
        id: 'org-mapping',
        label: '조직 매핑',
        description: '본부·부서 추가와 삭제',
        requiredRole: 'ADMIN',
      },
      {
        id: 'roster',
        label: '명부 정리',
        /*
          설명을 다는 이유: 이름만으로는 무엇을 "정리"하는지 알 수 없고,
          **되돌릴 수 없는 삭제**가 있는 메뉴라 눌러 보고 알게 하면 안 된다.
        */
        description: '퇴사자를 재직자 명부에서 걷어내기',
        requiredRole: 'ADMIN',
      },
      {
        id: 'settings',
        label: '설정',
        description: '임시 공개 열기·잠그기',
        requiredRole: 'ADMIN',
      },
      {
        id: 'accounts',
        label: '계정 관리',
        description: '계정 발급·비밀번호 초기화',
        requiredRole: 'ADMIN',
      },
      {
        id: 'exports',
        label: '내보내기',
        description: 'CSV · 본부별 시트',
        requiredRole: 'ADMIN',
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
 * @param allowedIds 이 아이디만 남긴다. 생략하면 역할로만 거른다
 * @returns 항목이 하나라도 남은 묶음만
 */
export function filterNavSections(
  role: Role,
  hasRole: (role: Role, required: Role) => boolean,
  allowedIds?: readonly string[],
): NavSection[] {
  return NAV_SECTIONS.map((section) => ({
    title: section.title,
    items: section.items.filter(
      (item) =>
        hasRole(role, item.requiredRole) &&
        (allowedIds === undefined || allowedIds.includes(item.id)),
    ),
  })).filter((section) => section.items.length > 0);
}

/**
 * 임시 공개로 들어온 손님에게 보여줄 메뉴.
 *
 * **서버가 `guestReadable`로 표시한 라우트로 만들 수 있는 화면만** 담는다
 * (`gas/main.gs`). 다른 메뉴를 남기면 눌렀을 때 전부 `UNAUTHORIZED`가 나는데,
 * 사용자는 화면이 고장난 줄 안다 — 못 쓰는 것을 보여주느니 안 보여주는 편이 낫다.
 *
 * 감사 로그가 빠진 이유: 개인 이메일과 권한 변경 내역이 담긴다. 잠깐 보여주려고
 * 연 자리에 그것까지 열 이유가 없다.
 */
export const GUEST_NAV_IDS: readonly string[] = ['dashboard', 'usage'];
