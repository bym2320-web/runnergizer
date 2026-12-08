# 꿀런 (KKULRUN, 구 러너자이져) 개발 메모 & 진행 기록

> 마지막 정리: 2026-12-08 (화) 밤  
> 저장소: https://github.com/bym2320-web/runnergizer  
> 안전 백업(리브랜딩 직전 복구용): 브랜치 `backup/runnergizer-2026-12-08` · 태그 `backup-pre-kkulrun`  
> 자동 OTA 주소: https://bym2320-web.github.io/runnergizer/ota-manifest.json

---

## 0-1. 2026-12-08 밤 — **꿀런 (KKULRUN) Phase 0 + Phase 1 전면 리브랜딩 & MVP 업그레이드 완료** 🐷⚡
- **안전 백업 선행**: 리브랜딩 직전 상태(`0ad04f6`)를 `backup/runnergizer-2026-12-08` 브랜치 + `backup-pre-kkulrun` 태그로 GitHub에 영구 보존.
- **꿀런 3D 돼지 마스코트 8장 분류·누끼·아이콘 전면 교체**:
  - 흰 배경 투명화(흰 양말·클립보드 보존) → `www/assets/mascots/*.png` + `www/js/mascots-data.js` 반영 (`run`/`hero`, `welcome`, `coach`, `calendar`/`community`, `shoe`, `profile`, `sns` 찰칵).
  - 오렌지 배경 1장은 우하단 마크 제거 크롭 → 웹 아이콘(`icon-192/512/1024.png`) + 안드로이드 `mipmap-*` & 적응형 아이콘(`ic_launcher_foreground.png`) 전면 교체.
- **전면 리브랜딩 & 톤 전환**: `러너자이져 / RUNNERGIZER` → `꿀런 / KKULRUN` (`strings.xml`, `manifest.json`, `index.html`, 전체 JS 모듈, SNS 워터마크·파일명·갤러리 폴더 `Movies/KKULRUN`·`Pictures/KKULRUN`). 기존 유저 데이터·OTA·Health Connect 브릿지(`RunnergizerNative`, `com.runnergizer.app`, `runnergizer_state_v3`)는 100% 하위 호환 유지.
- **홈 '3초 결론' + 1분 컷 온보딩**:
  - 홈 최상단 `#rg-home-conclusion` 카드에 꿀런 캐릭터 + 오늘의 한 줄 가이드 + 원탭 컨디션 체크(`😴 피곤 / 😐 보통 / 🔥 최고`) 배치, 세부 지표는 1탭 펼치기/접기로 정리.
  - 스플래시 초단축(재방문 0.35초) + 최초 1회 3단계 온보딩(`① 목표·일상모드 선택 → ② 워치/헬스 커넥트 연결 → ③ 3초 컨디션 체크`).
- **수면·HRV·안정시 심박 선택 연동 + 3초 컨디션 폴백**:
  - `HealthConnectHelper.kt`에 `SleepSessionRecord`, `HeartRateVariabilityRmssdRecord`, `RestingHeartRateRecord` 독립 안전 조회 추가(가민 등 HRV 미지원 기기/권한 거절 시에도 러닝 동기화 절대 중단 없음).
  - `sync-engine.js` → `RG.state.condition` 자동 병합 및 `rg:condition-changed` 이벤트로 홈·플랜·AI 코치 즉시 반영.
- **10K 주력 & 일상 즐런 모드 + 완주 후 다음 대회 추천**:
  - `weekly-plan.js`에 `🎯 대회 준비 모드` / `🌿 일상 즐런 모드` 전환 토글 추가, 기본 추천 거리 10K 중심화, 완주 직후 다음 10K·하프 추천 카드 추가.
  - `ai-coach.js`를 친구 같은 존2 톤 + 비의료 안내 표현으로 개편, 10K·하프·풀 예상 기록 3종 표시.
  - `shoe-mileage.js`에 `🌿 노카본·데일리` 빠른 필터 추가.
- **대회 접수일(`regOpenDate`) 데이터 & 로컬 푸시 알림**:
  - `korea-races.json` & `races-db.js` 전체 117개 대회에 접수 시작일(`regOpenDate`) 추가 + `⭐ 접수 알림` / `🔔 알림 ON` 토글.
  - `RaceAlertReceiver.kt` + `MainActivity.kt` + `HealthBridge.kt`에 접수 D-1(09:00)·당일(08:30) 로컬 푸시 알림 구현 (`setAndAllowWhileIdle` 안전 사용, 하루 최대 2건 피로 방지 제한).
- **SNS 탭 정리**: 로컬 가짜 크루 피드를 제거해 **📸 기록 카드 · 🎬 위성 코스 릴스** 2탭 스튜디오로 집중, `🐷 KKULRUN · 꿀런` 워터마크 + 찰칵 스티커 반영.

---

## 0. 오늘(2026-12-08) 낮 완료한 작업 & 리브랜딩 준비 기록

### ① SNS 스튜디오 · 위성 코스 릴스 대폭 개선 (`v2.1.10` ~ `v2.1.16`)
- **과거 기록 8개 표시 제한 해제** (`sns-studio.js`): 8개까지만 보이던 제한을 풀어 전체 러닝 기록 선택 가능 + 7건 이상 시 상단 전체 기록 드롭다운 추가 + GPS 포함 기록 `📍` 표시.
- **GPX 불러오기 시 해당 날짜 즉시 선택** (`sns-studio.js`, `sync-engine.js`): 10월 4일 같은 과거 GPX를 불러올 때 최신 기록으로 튀지 않고 불러온 기록이 바로 선택되도록 수정.
- **릴스 하단 상승고도 그래프 추가** (`sns-studio.js`): 페이스(흰색)·심박(빨강) 그래프에 **에메랄드색 상승고도 산악 실루엣 그래프(`▲ 상승고도 +...m`)**와 ON/OFF 토글 버튼 추가.
- **`NEXT 목표` 앞 문구 직접 입력** (`sns-studio.js`): `.gpx` 파일명 대신 원하는 대회명/문구(예: `2026 안동마라톤`)를 직접 입력·저장할 수 있게 개선(한글 입력 깨짐 방지).
- **기록 수치 보정 패널 추가** (`sns-studio.js`): GPX 단독 파일에 없는 공식 칼로리·워치 보정 거리 등을 삼성헬스 수치와 똑같이 맞출 수 있는 `✏️ 기록 수치 보정` 추가(카드·릴스 동시 영구 반영, 1km 스플릿 비율 자동 재계산).

### ② OTA 마스코트 깨짐 해결 · 토스트 UI · 헬스 커넥트 정밀도 개선
- **OTA 마스코트 이미지 깨짐 원천 해결** (`mascots-data.js`, `index.html`, `core.js`, `MainActivity.kt`): 안드로이드 OTA 내부 저장소(`/ota/`)에서 `.webp`가 깨지던 문제를 해결하기 위해 마스코트 9종을 `mascots-data.js`에 내장 + `MainActivity.kt`에 `.webp` MIME 타입 명시 및 폴백 추가.
- **하단 알림창(토스트) 줄바꿈 수정** (`theme.css`): 긴 안내 문구가 알림창 밖으로 삐져나가지 않도록 자동 줄바꿈 적용.
- **GPX 파서 & 헬스 커넥트 개선** (`GpxNativeParser.kt`, `HealthConnectHelper.kt`, `HealthBridge.kt`, `MainActivity.kt`, `sync-engine.js`):
  - GPX 3D 원본 거리 계산, 장시간 정지(15초+)만 제외, 고도 7점 스무딩+2.5m 기준, 심박·고도 반영 칼로리 추정, 단독 GPX 재불러오기 시 이전 수치 갱신.
  - 헬스 커넥트 특정 날짜 조회(`syncDateRuns`), `dataOrigin` 전용 집계, `ActiveCaloriesBurnedRecord`(운동 칼로리) 지원 및 GPX ↔ 삼성헬스 양방향 자동 합체 구현.
  - *확인된 삼성헬스 제한*: 삼성헬스는 헬스 커넥트 연동을 켠 시점 이후(약 최근 30일) 기록만 헬스 커넥트로 넘겨주므로, 연동 이전 옛날 기록(예: 10월 4일)은 헬스 커넥트에 0건으로 조회됨(연동 이후 기록은 자동 합체, 이전 옛날 기록은 `✏️ 기록 수치 보정`으로 보정).

### ③ 브랜드 리브랜딩 확정 — **꿀런 (KKULRUN)** 🐷⚡
- **새 브랜드명 방향 확정**: **꿀런 (KKULRUN)** — 돼지(`꿀꿀`) + `꿀잼 러닝` 이중 의미, 상표권 리스크 회피 + SNS 바이럴 차별화.
- **공식 3D 돼지 마스코트 제작 완료 (`꿀런 이미지/` 폴더에 8장 저장 & GitHub 백업)**:
  - 무광 아트토이 3D 스타일, 검정 러닝캡 거꾸로 착용 + 삐져나온 귀 + 오렌지 미러 선글라스(무로고) + `#FC4C02` 오렌지 싱글렛 + 블랙 GPS 러닝워치 + 크루삭스 + 오렌지 카본화(무로고).
  - 메인 질주 포즈, 앱 아이콘, 각종 포즈 시안 8장이 `꿀런 이미지/` 폴더에 보관되어 있음.

### ④ 집에서 이어서 할 일 (NEXT TODO)
1. **`꿀런 이미지/` 8장 분류·선별 및 누끼(배경 투명화) 처리**
   - 각 파일(`Gemini_Generated_Image_*.png`)을 확인해 용도별(`run`, `sns`(손흥민 찰칵), `profile`, `coach`, `calendar`, `shoe`, `welcome`, 앱 아이콘)로 이름 정리.
   - 필요 시 손흥민 찰칵 세리머니 등 빠진 포즈 1~2종 추가 생성.
   - 흰 배경 투명화(누끼) → 경량 `.webp` 변환 → `www/assets/mascots/` 및 `mascots-data.js` 교체 + 앱 아이콘 전 해상도(`mipmap-*`, `icon-192/512/1024`) 교체.
2. **키프리스(https://www.kipris.or.kr) `꿀런 / KKULRUN` 상표 조회** (제9류 앱 / 제41류 운동·코칭).
3. **앱 전체 리브랜딩 일괄 반영**:
   - 앱 이름(`러너자이져` → `꿀런`), 영문 표기(`RUNNERGIZER` → `KKULRUN`), 슬로건·문구·스플래시/SNS 워터마크 변경.
   - *(선택)* 안드로이드 패키지 ID(`com.kkulrun.app`) 및 고정 서명키(Keystore) 등록 후 정식 Release APK 빌드.

---

## 1. 어제(2026-12-07) 완료한 주요 업데이트

### ① 헬스 앱 연동 & 데이터 정밀도 개선
- **멀티플랫폼 중립 연동 UI**: 삼성헬스 전용 안내를 정리하고 아이폰(Apple 건강)·안드로이드(Health Connect)·가민·NRC·스트라바가 동등하게 보이도록 개편.
- **깨끗한 초기 상태 시작**: 가짜 샘플 데이터 제거 (`runnergizer_state_v3`), 실제 내 헬스 앱 연동 기록만 표시.
- **정확한 운동 지표 계산** (`HealthConnectHelper.kt`, `GpxNativeParser.kt`):
  - `StepsRecord` 세션 겹침 비율 기반 케이던스 산출.
  - 5초 이상 지속 정지만 일시정지로 제외(급수대·교량 1~4초 GPS 드롭 유지)해 순수 운동 시간·평균 페이스 정확도 향상.
  - 3점 이동평균 좌표 스무딩 + 삼성헬스 공식 거리 비율 보정으로 1km 구간 페이스 오차 최소화.
  - **PB(최고기록) 3년 조회**: `READ_HEALTH_DATA_HISTORY` 과거 기록 권한 요청 및 최근 3년(최대 250건) 조회, 실제 종목 완주 기록 우선 적용.
- **GPX 파일·폴더 연동** (`MainActivity.kt`, `HealthBridge.kt`, `sync-engine.js`):
  - `*/*` MIME 대응으로 파일 선택창·삼성헬스 공유 시트에서 러너자이져 선택 가능.
  - `Download > 삼성 헬스 > GPX` **폴더 1회 자동연결** 기능 추가 (동기화 시 폴더 내 GPX 자동 스캔·병합).
  - *참고*: 삼성헬스 정책상 GPS 경로·고도는 Health Connect로 전달되지 않으므로 GPX 폴더 자동연결 또는 공유로 보강.

### ② 주간 훈련 플랜 & 전국 대회 관리
- **오전·오후 2부 훈련 모드** (`weekly-plan.js`): 1회 훈련 / 오전·오후 2부 병행 전환 및 요일별 개별 분리·완료 체크 지원.
- **12월 전체 대회 상단 표시** (`races-db.js`): 이번 달(12월) 대회는 며칠 지났어도(예: `12/6 부산 브릿지 마라톤`) 상단에 함께 표시 + **`🏅 완주 대회 등록 (회복기 반영)`** 버튼 추가.
- **대회 완주 후 자동 회복기 플랜** (`weekly-plan.js`):
  - 완주 등록 대회 또는 최근 14일 내 풀코스(40km+)·7일 내 하프(20km+) 실제 완주 기록 자동 감지.
  - 다음 목표(예: `대구마라톤`)가 설정되어 있어도 완주 직후 3일(풀) / 2일(하프)은 강제 완전 휴식, 이후 초경량 회복 조깅으로 자동 전환.
- **주간 목표 거리(km) 200km 상한 제한 해제** (`core.js`).

### ③ SNS 위성 코스 릴스 & 네이티브 MP4 인코더
- **안드로이드 네이티브 H.264 `.mp4` 인코더 추가** (`ReelVideoEncoder.kt`, `MainActivity.kt`):
  - WebView `MediaRecorder`의 4초 잘림 및 조각난 MP4(fMP4) 문제를 `MediaCodec` + `MediaMuxer` 프레임 단위 인코딩으로 원천 해결.
  - 갤러리(`Movies/Runnergizer`)에 정확한 재생 시간·썸네일의 표준 `.mp4` 저장 및 `FileProvider`로 인스타·카톡 바로 공유.
- **코스 릴스 UX 개선** (`sns-studio.js`):
  - `0.75x` 배속 추가 (`0.75x · 1x · 1.5x · 2x`).
  - 상단 구간 페이스 막대 그래프 15km 제한 해제(풀마라톤 42km+ 전체 표시) 및 `40/41` 숫자 겹침 수정.
  - 날짜 파싱 버그 수정 → 실제 운동 날짜·시간(예: `12월 6일 일요일 오전 7:45`) 정확 표기.
  - `GPS 야외 코스` 문구 제거 → **`🏁 2026 부산 브릿지 마라톤 · NEXT 대구마라톤 D-83`** 형태로 실제 대회명과 다음 목표 분리 표기.

### ④ 신발 마일리지 & 글로벌 신상 DB
- **한글 검색 자모 분리(띄어쓰기 깨짐) 해결** (`shoe-mileage.js`): 검색 입력 시 `input`을 다시 그리지 않고 결과 목록만 부분 갱신 + 띄어쓰기 무시·영문/오타 별칭(`부스터`↔`부스트`) 지원.
- **2026 신상 러닝화 29종 추가 (총 87종 → 116종)** (`shoe-mileage.js`, `shoes-catalog.json`):
  - 아디다스 `하이퍼부스트 엣지`, `하이퍼부스트 런`, `아디오스 프로 에보 3` 등 10개 주요 브랜드 2026 신상 반영.

### ⑤ 자동 업데이트(OTA) & 빌드 환경
- Android SDK `compileSdk = 36`, AGP `8.9.1`, Gradle `8.11.1` 업그레이드 완료.
- `OtaUpdateManager.kt` 자동 업데이트 확인 주기를 20분 → **2분**으로 단축.
- 앞으로 웹(`www/`) 수정은 APK 재설치 없이 앱 안에서 자동 OTA(`v2.1.x`)로 즉시 적용됨.

---

## 2. 다음에 검토·진행할 일 (TODO)

1. **브랜드명 리브랜딩 검토 (상표권/부정경쟁방지법 리스크 예방)**
   - 사유: `러너자이져(RUNNERGIZER)` + 배터리/충전 컨셉이 유명 상표 `에너자이저(Energizer)`와 유사해 정식 출시·상표 등록 시 거절 또는 분쟁 위험이 큼.
   - 1차 후보:
     - **런볼트 (RUNVOLT)** — 번개(⚡) 디자인 유지, 강렬한 에너지 느낌
     - **런펄스 (RUNPULSE)** — 심박·페이스 분석 스마트 코치 느낌
     - **페이스온 (PACEON)** — 마라톤 기록·페이스·대회 플랜 직관성
     - 기타: `런차지(RUNCHARGE)`, `페이슬리(PACELY)`, `스트라이드온(STRIDEON)`, `스플릿온(SPLITON)`
   - 확인 방법: https://www.kipris.or.kr (특허청 키프리스 → 상표 탭 → 제9류 앱 / 제41류 운동·코칭 선행 상표 조회).
   - 최종 이름 확정 시: 앱 이름, 패키지 ID(`applicationId`), 로고·문구·GitHub 저장소 일괄 변경.

2. **실기기 최종 점검 체크리스트**
   - 네이티브 MP4(`00:15`~`00:19`) 갤러리 저장 및 인스타그램 릴스/스토리 업로드 확인.
   - `v2.1.9` 자동 OTA 적용 후 SNS 대회명(`2026 부산 브릿지 마라톤 · NEXT 대구마라톤 D-83`) 및 신발 한글 검색(`하이퍼부스터 엣지`) 확인.

3. **(선택) APK 고정 서명키 1회 등록**
   - 추후 네이티브(Kotlin) 수정 시에도 기존 앱을 지우지 않고 덮어쓰기 업데이트하려면 GitHub Secrets에 고정 Keystore(`RUNNERGIZER_KEYSTORE_BASE64` 등) 1회 등록.
