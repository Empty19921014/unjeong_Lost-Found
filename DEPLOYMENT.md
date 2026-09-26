# 운정 Lost & Found 배포 안내

이 프로젝트는 Supabase를 연결하면 여러 학생이 같은 분실물 목록을 함께 사용하는 서버형 웹앱으로 동작합니다. 서버 환경값이 없을 때는 브라우저에만 저장되는 데모 모드로 실행됩니다.

## 1. Supabase 프로젝트 준비

1. Supabase에서 새 프로젝트를 만듭니다.
2. 프로젝트 폴더에서 Supabase CLI에 로그인하고 프로젝트를 연결합니다.

```powershell
pnpm supabase login
pnpm supabase link --project-ref 프로젝트_REF
pnpm supabase db push
```

`supabase/migrations`의 데이터베이스 구조와 보안 정책이 적용됩니다.

## 2. 관리자 계정 만들기

Supabase 대시보드의 **Authentication → Users**에서 관리자 이메일과 비밀번호를 만듭니다. 그다음 SQL Editor에서 아래 SQL의 이메일을 실제 관리자 이메일로 바꾸어 실행합니다.

```sql
update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
  || '{"role":"admin"}'::jsonb
where email = 'admin@example.com';
```

관리자 권한은 브라우저에서 임의로 바꿀 수 없는 `app_metadata`를 기준으로 확인합니다.

## 3. 환경값 연결

`.env.example`을 복사해 `.env` 파일을 만들고 Supabase 대시보드의 **Project Settings → API** 값으로 채웁니다.

```env
VITE_SUPABASE_URL=https://프로젝트_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

브라우저 앱에는 publishable key만 사용합니다. `service_role` 또는 secret key는 절대 넣지 않습니다.

## 4. 실행 및 배포

```powershell
pnpm install
pnpm dev
pnpm build
```

`pnpm build`가 만든 `dist` 폴더를 정적 웹 호스팅 서비스에 배포하면 됩니다. Vercel에서는 저장소를 연결한 뒤 환경 변수 두 개를 등록하면 포함된 설정으로 빌드됩니다.

배포 주소가 정해지면 Supabase의 **Authentication → URL Configuration**에서 Site URL을 그 주소로 설정합니다.

## 저장되는 정보

- 공개: 사진, 물건 종류, 발견 장소·날짜, 특징, 보관 장소, 공개 질문, 예약 여부와 마스킹된 신청자 표시
- 관리자만 열람: 찾으러 가는 학생의 학번과 이름
- 비공개 검증용: 본인 확인 답변의 SHA-256 해시

수령 완료를 누르면 해당 분실물과 연결된 예약 정보가 삭제됩니다. 예약은 24시간이 지나면 자동으로 만료됩니다.
# 웹 푸시 알림

웹 푸시는 `send-student-push` Supabase Edge Function과 `push_config`의 런타임 값으로 동작합니다. 저장소의 `PENDING_RUNTIME_*` 값은 실제 비밀값이 아니며, 새 Supabase 프로젝트로 이전할 때는 VAPID 키·디스패치 비밀값·호출용 JWT를 별도로 설정해야 합니다. 개인 키와 디스패치 비밀값은 프론트엔드 코드나 Git에 저장하지 마세요.
