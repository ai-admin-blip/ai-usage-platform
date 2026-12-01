# ai-usage-platform

사내 AI 구독(Claude · ChatGPT)의 **사용량 · 비용 · 한도 · 라이선스**를 관리하는 플랫폼.

- **총무팀 관리자**: 월/연 사용량 대시보드, 모델별 드릴다운, 한도 증감, 권한 부여/해제, 내보내기
- **임직원**: 본인 사용량과 한도 대비 잔여량 조회

## 구조

```
GitHub Pages (React SPA)  ──POST(text/plain)──>  Google Apps Script 웹앱
                                                      ├─ Google Sheets (DB)
                                                      ├─ Script Properties (API 키)
                                                      └─ Anthropic / OpenAI Admin API
```

자세한 설계는 [`docs/`](docs/)를 참조하세요.

| 문서                                               | 내용                                       |
| -------------------------------------------------- | ------------------------------------------ |
| [CLAUDE.md](CLAUDE.md)                             | 코딩 규칙 · 프로젝트 기본 정보 · 진행 상태 |
| [docs/01-architecture.md](docs/01-architecture.md) | 아키텍처 · 인증 · 보안                     |
| [docs/02-data-model.md](docs/02-data-model.md)     | 논리 데이터 모델(장래 DB 이전 기준)        |
| [docs/03-roadmap.md](docs/03-roadmap.md)           | 스텝 1~10과 완료 기준                      |
| [docs/04-sheet-spec.md](docs/04-sheet-spec.md)     | **시트 실제 구조 (구현 기준)**             |
| [docs/05-org-mapping.md](docs/05-org-mapping.md)   | 본부 자동 매칭 설계                        |

## 개발

```bash
npm install
cp .env.example .env     # VITE_GAS_URL 입력
npm run dev
```

| 명령                    | 설명                                                 |
| ----------------------- | ---------------------------------------------------- |
| `npm run dev`           | 개발 서버                                            |
| `npm run build`         | 타입 체크 후 프로덕션 빌드                           |
| `npm run verify`        | 린트 · 포맷 · 타입 · 테스트 일괄 검증 (커밋 전 필수) |
| `npm test`              | 단위 테스트                                          |
| `npm run test:coverage` | 커버리지 (`src/lib` 80% 기준)                        |
| `npm run docs`          | TypeDoc API 문서 생성 → `docs/api`                   |

## GAS 백엔드

`gas/` 디렉터리가 Apps Script 프로젝트의 소스입니다.

```bash
npx clasp login
cp .clasp.json.example .clasp.json   # scriptId 입력
npm run gas:push
```

배포는 Apps Script 편집기에서 **배포 → 새 배포 → 웹 앱**으로 하며,
`실행 계정: 나` / `액세스 권한: 모든 사용자`로 설정합니다.
발급된 `/exec` URL을 `.env`의 `VITE_GAS_URL`과 GitHub Actions secret에 등록합니다.

> ⚠️ 웹앱이 "모든 사용자"로 공개되므로 **모든 인증 검증은 GAS 내부에서** 수행합니다.
> API 키는 **스크립트 속성에만** 보관하며, 시트 셀이나 프론트 번들에 두지 않습니다.

## 배포

`main` 브랜치에 푸시하면 GitHub Actions가 GitHub Pages로 배포합니다.
저장소 설정에서 **Settings → Pages → Source: GitHub Actions**를 선택하고,
**Settings → Secrets → Actions**에 `VITE_GAS_URL`을 등록해야 합니다.
