/**
 * KKULRUN (꿀런) — 신발 마일리지 & 글로벌 신상 DB 매니저
 * 마운트 슬롯: #slot-gear-shoes
 * 이벤트:
 *   - 수신: rg:workout-synced, rg:state-changed, rg:tab-changed
 *   - 발행: rg:shoe-updated
 */
(function () {
  'use strict';

  var CATALOG_CACHE_KEY = 'rg_shoes_catalog_cache_v2';
  var CATALOG_URL = 'data/shoes-catalog.json';

  var BRANDS = [
    '나이키', '아디다스', '아식스', '호카', '뉴발란스',
    '써코니', '온(On)', '푸마', '브룩스', '미즈노'
  ];

  var CATEGORIES = ['레이싱(카본)', '템포', '데일리', '맥스쿠션'];

  // 내장 글로벌 최신 러닝화 폴백 카탈로그 (116종 — shoes-catalog.json과 동일)
  var BUILTIN_CATALOG = [
    { id: 'nike-alphafly-4', brand: '나이키', model: '알파플라이 4', category: '레이싱(카본)', defaultLife: 350, releaseTag: '2026 NEW', note: '차세대 에어 줌 포드·줌X 풀마라톤 최상위 레이서' },
    { id: 'nike-alphafly-3', brand: '나이키', model: '알파플라이 3', category: '레이싱(카본)', defaultLife: 350, releaseTag: '인기', note: '연결형 아웃솔과 폭발적 반발력의 마라톤 세계기록화' },
    { id: 'nike-vaporfly-4', brand: '나이키', model: '베이퍼플라이 4', category: '레이싱(카본)', defaultLife: 350, releaseTag: '2026 NEW', note: '초경량 어퍼와 경쾌한 롤링감의 5K~풀코스 레이싱화' },
    { id: 'nike-streakfly-2', brand: '나이키', model: '스트릭플라이 2', category: '레이싱(카본)', defaultLife: 320, releaseTag: '2026 NEW', note: '풀 카본 플라이플레이트 탑재, 5K·10K 단거리·트랙 스피드 레이서' },
    { id: 'nike-zoom-fly-6', brand: '나이키', model: '줌 플라이 6', category: '템포', defaultLife: 550, releaseTag: '인기', note: '줌X 폼 + 카본 플레이트, 포인트 훈련용 슈퍼트레이너' },
    { id: 'nike-pegasus-42', brand: '나이키', model: '페가수스 42', category: '데일리', defaultLife: 750, releaseTag: '2026 NEW', note: '리액트X 쿠션 업그레이드, 믿고 신는 전천후 데일리화' },
    { id: 'nike-pegasus-plus', brand: '나이키', model: '페가수스 플러스', category: '템포', defaultLife: 600, releaseTag: '인기', note: '풀 줌X 폼의 경쾌한 탄력, 조깅부터 템포런까지' },
    { id: 'nike-pegasus-premium', brand: '나이키', model: '페가수스 프리미엄', category: '맥스쿠션', defaultLife: 700, releaseTag: '2026 NEW', note: '전장 스컬프티드 에어 + 줌X 삼중 쿠셔닝 플래그십' },
    { id: 'nike-vomero-premium', brand: '나이키', model: '보메로 프리미엄', category: '맥스쿠션', defaultLife: 750, releaseTag: '2026 NEW', note: '듀얼 에어 줌 유닛 + 풀 줌X 초고스택 프리미엄 맥스쿠션화' },
    { id: 'nike-vomero-plus', brand: '나이키', model: '보메로 플러스', category: '맥스쿠션', defaultLife: 750, releaseTag: '2026 NEW', note: '두툼한 풀 줌X 미드솔, 장거리 회복주·LSD 특화' },
    { id: 'nike-vomero-18', brand: '나이키', model: '보메로 18', category: '맥스쿠션', defaultLife: 750, releaseTag: '인기', note: '줌X와 리액트X 듀얼 폼의 안정적인 푹신함' },
    { id: 'nike-structure-26', brand: '나이키', model: '스트럭처 26', category: '데일리', defaultLife: 750, releaseTag: '2026 NEW', note: '과내전 러너의 발목을 부드럽게 잡아주는 안정화' },
    { id: 'nike-structure-plus', brand: '나이키', model: '스트럭처 플러스', category: '맥스쿠션', defaultLife: 750, releaseTag: '2026 NEW', note: '줌X 쿠션과 안정적 아치 서포트를 결합한 맥스 안정화' },
    { id: 'nike-invincible-4', brand: '나이키', model: '인빈서블 4', category: '맥스쿠션', defaultLife: 700, releaseTag: '2026 NEW', note: '최대 두께 줌X 쿠션으로 거친 아스팔트 충격을 완벽 차단' },

    { id: 'adidas-hyperboost-edge', brand: '아디다스', model: '하이퍼부스트 엣지', category: '맥스쿠션', defaultLife: 700, releaseTag: '2026 NEW', note: '45mm 초임계 하이퍼부스트 프로 폼·노플레이트 최상위 맥스쿠션 슈퍼트레이너' },
    { id: 'adidas-hyperboost-run', brand: '아디다스', model: '하이퍼부스트 런', category: '데일리', defaultLife: 750, releaseTag: '2026 NEW', note: '38mm 하이퍼부스트 프로 폼·컨티넨탈 러버 그립의 만능 데일리 트레이너' },
    { id: 'adidas-adios-pro-5', brand: '아디다스', model: '아디오스 프로 5', category: '레이싱(카본)', defaultLife: 380, releaseTag: '2026 NEW', note: '진화한 라이트스트라이크 프로·에너지로드 최정상 레이서' },
    { id: 'adidas-adios-pro-4', brand: '아디다스', model: '아디오스 프로 4', category: '레이싱(카본)', defaultLife: 400, releaseTag: '인기', note: '부드러워진 폼과 강력한 앞발 로커의 마라톤 간판화' },
    { id: 'adidas-adios-pro-evo-3', brand: '아디다스', model: '아디오스 프로 에보 3', category: '레이싱(카본)', defaultLife: 200, releaseTag: '2026 NEW', note: '100g대 초극경량 라이트스트라이크 프로 에보·에너지림 엘리트 마라톤화' },
    { id: 'adidas-adios-pro-evo-2', brand: '아디다스', model: '아디오스 프로 에보 2', category: '레이싱(카본)', defaultLife: 200, releaseTag: '2026 NEW', note: '138g 초극경량 엘리트 전용 원데이 레이스 머신' },
    { id: 'adidas-evo-sl', brand: '아디다스', model: '아디제로 에보 SL', category: '템포', defaultLife: 650, releaseTag: '인기', note: '노플레이트 풀 라이트스트라이크 프로, 압도적 가성비 만능화' },
    { id: 'adidas-boston-13', brand: '아디다스', model: '보스턴 13', category: '템포', defaultLife: 650, releaseTag: '2026 NEW', note: '더 부드러운 착화감 + 에너지로드 2.0, 마라톤 훈련의 정석' },
    { id: 'adidas-takumi-sen-11', brand: '아디다스', model: '타쿠미 센 11', category: '레이싱(카본)', defaultLife: 400, releaseTag: '2026 NEW', note: '5K·10K 단거리 로드와 트랙 인터벌을 지배하는 스피드화' },
    { id: 'adidas-prime-x-3-strung', brand: '아디다스', model: '프라임 X 3 스트렁', category: '맥스쿠션', defaultLife: 550, releaseTag: '2026 NEW', note: '50mm 초고스택 바운스, 장거리 다리 피로 최소화' },
    { id: 'adidas-adizero-sl2', brand: '아디다스', model: '아디제로 SL2', category: '데일리', defaultLife: 700, releaseTag: '인기', note: '가볍고 경쾌한 데일리 조깅·입문용 만능 트레이너' },
    { id: 'adidas-supernova-prima-2', brand: '아디다스', model: '슈퍼노바 프리마 2', category: '맥스쿠션', defaultLife: 750, releaseTag: '2026 NEW', note: '드림스트라이크+ 맥스 쿠션, 편안한 매일의 조깅 파트너' },
    { id: 'adidas-supernova-rise-2', brand: '아디다스', model: '슈퍼노바 라이즈 2', category: '데일리', defaultLife: 750, releaseTag: '2026 NEW', note: '드림스트라이크+ 폼과 서포트 로드의 편안한 데일리 조깅화' },

    { id: 'asics-metaspeed-sky-tokyo', brand: '아식스', model: '메타스피드 스카이 도쿄', category: '레이싱(카본)', defaultLife: 350, releaseTag: '2026 NEW', note: 'FF 리프 폼 탑재, 보폭형 러너를 위한 초경량 레이싱화' },
    { id: 'asics-metaspeed-edge-tokyo', brand: '아식스', model: '메타스피드 엣지 도쿄', category: '레이싱(카본)', defaultLife: 350, releaseTag: '2026 NEW', note: '고케이던스 피치형 러너에게 최적화된 빠른 회전력' },
    { id: 'asics-metaspeed-ray', brand: '아식스', model: '메타스피드 레이', category: '레이싱(카본)', defaultLife: 250, releaseTag: '2026 NEW', note: '129g 초경량 미니멀 카본, 기록 경신 전용 스페셜 모델' },
    { id: 'asics-superblast-3', brand: '아식스', model: '슈퍼블라스트 3', category: '템포', defaultLife: 700, releaseTag: '2026 NEW', note: '진화한 슈퍼트레이너 왕좌, 노카본으로 LSD부터 레이스까지' },
    { id: 'asics-superblast-2', brand: '아식스', model: '슈퍼블라스트 2', category: '템포', defaultLife: 700, releaseTag: '인기', note: 'FF 터보+ 폼과 안정적 접지력의 국민 슈퍼트레이너' },
    { id: 'asics-megablast', brand: '아식스', model: '메가블라스트', category: '템포', defaultLife: 650, releaseTag: '2026 NEW', note: 'FF 터보 스퀘어드 풀미드솔, 폭발적 바운스의 신상 트레이너' },
    { id: 'asics-sonicblast', brand: '아식스', model: '소닉블라스트', category: '템포', defaultLife: 650, releaseTag: '2026 NEW', note: 'FF 블라스트 맥스 + FF 터보 스퀘어드 이중 폼 & 페박스 플레이트 템포화' },
    { id: 'asics-novablast-6', brand: '아식스', model: '노바블라스트 6', category: '데일리', defaultLife: 700, releaseTag: '2026 NEW', note: '더 경쾌해진 트램펄린 반발력, 데일리 러닝 베스트셀러' },
    { id: 'asics-novablast-5', brand: '아식스', model: '노바블라스트 5', category: '데일리', defaultLife: 700, releaseTag: '인기', note: 'FF 블라스트 맥스의 쫀득한 쿠션, 입문~중급 만능화' },
    { id: 'asics-magic-speed-5', brand: '아식스', model: '매직 스피드 5', category: '템포', defaultLife: 550, releaseTag: '2026 NEW', note: '가벼워진 풀 카본 트레이너, 인터벌·템포·하프 실전화' },
    { id: 'asics-magic-speed-4', brand: '아식스', model: '매직 스피드 4', category: '템포', defaultLife: 550, releaseTag: '인기', note: '풀 카본 플레이트 탑재, 합리적 가격의 스피드·인터벌화' },
    { id: 'asics-glideride-max-2', brand: '아식스', model: '글라이드라이드 맥스 2', category: '맥스쿠션', defaultLife: 750, releaseTag: '2026 NEW', note: '부드러운 가이드솔 로커와 고스택 쿠션의 장거리 크루저' },
    { id: 'asics-gel-nimbus-28', brand: '아식스', model: '젤 님버스 28', category: '맥스쿠션', defaultLife: 800, releaseTag: '2026 NEW', note: '구름 위를 걷는 듯한 퓨어젤 맥스쿠션, 무릎 보호 최강' },
    { id: 'asics-gel-kayano-33', brand: '아식스', model: '젤 카야노 33', category: '맥스쿠션', defaultLife: 800, releaseTag: '2026 NEW', note: '4D 가이던스 업그레이드, 장거리 무릎·발목 보호 최강 안정화' },
    { id: 'asics-gel-kayano-32', brand: '아식스', model: '젤 카야노 32', category: '맥스쿠션', defaultLife: 800, releaseTag: '인기', note: '4D 가이던스 시스템, 장거리에도 흔들림 없는 대표 안정화' },

    { id: 'hoka-cielo-x1-3', brand: '호카', model: '씨엘로 X1 3.0', category: '레이싱(카본)', defaultLife: 380, releaseTag: '2026 NEW', note: '더 가벼워진 3세대 PEBA + 윙 카본 풀코스 플래그십 레이서' },
    { id: 'hoka-cielo-x1-2', brand: '호카', model: '씨엘로 X1 2.0', category: '레이싱(카본)', defaultLife: 380, releaseTag: '2026 NEW', note: '무게 감량과 공격적 메타로커, 호카 최상위 마라톤 레이서' },
    { id: 'hoka-rocket-x-3', brand: '호카', model: '로켓 X3', category: '레이싱(카본)', defaultLife: 380, releaseTag: '2026 NEW', note: '듀얼 PEBA 폼과 날개형 카본, 안정감 있는 3시간대 레이서' },
    { id: 'hoka-mach-x-3', brand: '호카', model: '마하 X 3', category: '템포', defaultLife: 600, releaseTag: '2026 NEW', note: 'PEBAX 플레이트 + 경쾌한 추진력의 매일 신는 템포화' },
    { id: 'hoka-mach-7', brand: '호카', model: '마하 7', category: '데일리', defaultLife: 650, releaseTag: '2026 NEW', note: '초경량 노플레이트 초임계 폼, 데일리부터 업템포까지 경쾌한 반발력' },
    { id: 'hoka-mach-6', brand: '호카', model: '마하 6', category: '데일리', defaultLife: 650, releaseTag: '인기', note: '초임계 EVA 단일 폼, 가볍고 쫀득한 올라운더 트레이너' },
    { id: 'hoka-clifton-11', brand: '호카', model: '클리프톤 11', category: '데일리', defaultLife: 700, releaseTag: '2026 NEW', note: '더 매끄러운 힐투토 전환, 호카 시그니처 데일리 쿠션화' },
    { id: 'hoka-clifton-10', brand: '호카', model: '클리프톤 10', category: '데일리', defaultLife: 700, releaseTag: '인기', note: '8mm 드롭과 넉넉한 쿠션, 초보~고수 모두 찾는 스테디셀러' },
    { id: 'hoka-bondi-9', brand: '호카', model: '본디 9', category: '맥스쿠션', defaultLife: 750, releaseTag: '2026 NEW', note: '초임계 폼으로 확 가벼워진 극강의 맥스쿠션 회복화' },
    { id: 'hoka-skyflow', brand: '호카', model: '스카이플로우', category: '데일리', defaultLife: 700, releaseTag: '인기', note: '클리프톤과 본디 사이, 매끄러운 데일리 마일리지 빌더' },
    { id: 'hoka-arahi-8', brand: '호카', model: '아라히 8', category: '데일리', defaultLife: 700, releaseTag: '2026 NEW', note: 'H-프레임으로 무겁지 않게 발을 지지하는 데일리 안정화' },
    { id: 'hoka-speedgoat-7', brand: '호카', model: '스피드고트 7', category: '데일리', defaultLife: 700, releaseTag: '2026 NEW', note: '비브람 메가그립 탑재, 산악·트레일 러닝 대표 스테디셀러' },

    { id: 'nb-sc-elite-v5', brand: '뉴발란스', model: '퓨얼셀 SC 엘리트 v5', category: '레이싱(카본)', defaultLife: 380, releaseTag: '2026 NEW', note: '더 가벼워진 풀 PEBA 폼, 편안하면서도 빠른 풀코스 레이서' },
    { id: 'nb-sc-elite-v4', brand: '뉴발란스', model: '퓨얼셀 SC 엘리트 v4', category: '레이싱(카본)', defaultLife: 400, releaseTag: '인기', note: '발볼 넉넉하고 안정적인 서브4·서브3.5 인기 카본화' },
    { id: 'nb-sc-pacer-v2', brand: '뉴발란스', model: '퓨얼셀 SC 페이서 v2', category: '레이싱(카본)', defaultLife: 380, releaseTag: '2026 NEW', note: '5K·10K·하프마라톤 빠른 코너링에 특화된 경량 카본 레이서' },
    { id: 'nb-sc-trainer-v4', brand: '뉴발란스', model: '퓨얼셀 SC 트레이너 v4', category: '템포', defaultLife: 650, releaseTag: '2026 NEW', note: '고스택 에너지 아크 카본 + 부드러운 반발력, 장거리 마라톤 훈련화' },
    { id: 'nb-sc-trainer-v3', brand: '뉴발란스', model: '퓨얼셀 SC 트레이너 v3', category: '템포', defaultLife: 650, releaseTag: '인기', note: '에너지 아크 카본 + 고쿠션, 장거리 템포·마라톤 페이스주' },
    { id: 'nb-rebel-v5', brand: '뉴발란스', model: '퓨얼셀 레벨 v5', category: '템포', defaultLife: 600, releaseTag: '2026 NEW', note: '초경량 210g대 경쾌한 바운스, 데일리와 스피드를 한 번에' },
    { id: 'nb-rebel-v4', brand: '뉴발란스', model: '퓨얼셀 레벨 v4', category: '템포', defaultLife: 600, releaseTag: '인기', note: '넓은 베이스와 말랑한 반발력의 가성비 스피드 데일리화' },
    { id: 'nb-1080-v15', brand: '뉴발란스', model: '프레시폼 1080 v15', category: '맥스쿠션', defaultLife: 750, releaseTag: '2026 NEW', note: '인피니온 폼으로 새로워진 뉴발란스 간판 프리미엄 쿠션화' },
    { id: 'nb-1080-v14', brand: '뉴발란스', model: '프레시폼 1080 v14', category: '맥스쿠션', defaultLife: 750, releaseTag: '인기', note: '폭신하고 안정적인 착화감, 데일리·장거리 모두 무난' },
    { id: 'nb-880-v15', brand: '뉴발란스', model: '프레시폼 880 v15', category: '데일리', defaultLife: 750, releaseTag: '2026 NEW', note: '두툼해진 프레시폼X 미드솔, 호불호 없는 클래식 데일리 트레이너' },
    { id: 'nb-more-v6', brand: '뉴발란스', model: '프레시폼 모어 v6', category: '맥스쿠션', defaultLife: 800, releaseTag: '2026 NEW', note: '극강의 두꺼운 쿠션, 회복 조깅과 과체중 러너 강력 추천' },
    { id: 'nb-balos', brand: '뉴발란스', model: '프레시폼 발로스', category: '템포', defaultLife: 650, releaseTag: '인기', note: 'PEBA 블렌드 로커 지오메트리, 부드럽고 빠른 장거리 크루저' },

    { id: 'saucony-endorphin-elite-2', brand: '써코니', model: '엔돌핀 엘리트 2', category: '레이싱(카본)', defaultLife: 350, releaseTag: '2026 NEW', note: '인크레디런 신소재 폼의 미친 트램펄린 반발력, 최상위 레이서' },
    { id: 'saucony-endorphin-pro-5', brand: '써코니', model: '엔돌핀 프로 5', category: '레이싱(카본)', defaultLife: 400, releaseTag: '2026 NEW', note: '듀얼 밀도 PWRRUN 폼 + 스피드롤, 5K~풀코스 올라운드 카본 레이서' },
    { id: 'saucony-endorphin-pro-4', brand: '써코니', model: '엔돌핀 프로 4', category: '레이싱(카본)', defaultLife: 400, releaseTag: '인기', note: '누구나 편하게 적응하는 가장 균형 잡힌 풀코스 카본화' },
    { id: 'saucony-endorphin-speed-6', brand: '써코니', model: '엔돌핀 스피드 6', category: '템포', defaultLife: 650, releaseTag: '2026 NEW', note: '진화한 나일론 플레이트와 경쾌한 반발력, 국민 포인트 훈련화' },
    { id: 'saucony-endorphin-speed-5', brand: '써코니', model: '엔돌핀 스피드 5', category: '템포', defaultLife: 650, releaseTag: '인기', note: '나일론 플레이트 + 스피드롤, 인터벌·템포·레이스 만능 명작' },
    { id: 'saucony-endorphin-trainer', brand: '써코니', model: '엔돌핀 트레이너', category: '템포', defaultLife: 650, releaseTag: '2026 NEW', note: '인크레디런 폼과 카본 플레이트 조합의 고스택 슈퍼트레이너' },
    { id: 'saucony-triumph-23', brand: '써코니', model: '트라이엄프 23', category: '맥스쿠션', defaultLife: 800, releaseTag: '2026 NEW', note: '더 부드러워진 PWRRUN PB 폼, 내구성 뛰어난 데일리 맥스쿠션' },
    { id: 'saucony-ride-19', brand: '써코니', model: '라이드 19', category: '데일리', defaultLife: 750, releaseTag: '2026 NEW', note: 'PWRRUN+ 업그레이드, 가볍고 균형 잡힌 데일리 조깅화' },
    { id: 'saucony-ride-18', brand: '써코니', model: '라이드 18', category: '데일리', defaultLife: 750, releaseTag: '인기', note: '군더더기 없는 가볍고 탄탄한 매일의 기준점 데일리화' },
    { id: 'saucony-hurricane-25', brand: '써코니', model: '허리케인 25', category: '맥스쿠션', defaultLife: 800, releaseTag: '2026 NEW', note: '이중 쿠셔닝과 넓은 지지력으로 발목이 편안한 맥스 안정화' },
    { id: 'saucony-tempus-2', brand: '써코니', model: '템퍼스 2', category: '데일리', defaultLife: 700, releaseTag: '인기', note: '스피드와 안정성을 동시에 잡은 경량 스테빌리티 트레이너' },

    { id: 'on-cloudboom-strike-ls', brand: '온(On)', model: '클라우드붐 스트라이크 LS', category: '레이싱(카본)', defaultLife: 300, releaseTag: '2026 NEW', note: '라이트스프레이 초경량 일체형 어퍼 적용 최상위 마라톤 레이서' },
    { id: 'on-cloudboom-strike', brand: '온(On)', model: '클라우드붐 스트라이크', category: '레이싱(카본)', defaultLife: 350, releaseTag: '2026 NEW', note: '바운스보드 착탈 인솔 + 헬리온 HF, 온의 최상위 마라톤 레이서' },
    { id: 'on-cloudboom-max', brand: '온(On)', model: '클라우드붐 맥스', category: '레이싱(카본)', defaultLife: 450, releaseTag: '2026 NEW', note: '4시간대 러너를 위한 고쿠션·안정감 중심의 카본 레이싱화' },
    { id: 'on-cloudmonster-3-hyper', brand: '온(On)', model: '클라우드몬스터 3 하이퍼', category: '템포', defaultLife: 650, releaseTag: '2026 NEW', note: '헬리온 HF 폼 강화, 노플레이트로 장거리 템포와 LSD를 지배' },
    { id: 'on-cloudmonster-hyper', brand: '온(On)', model: '클라우드몬스터 하이퍼', category: '템포', defaultLife: 650, releaseTag: '인기', note: '노플레이트 PEBA 듀얼 폼, 장거리 템포와 LSD의 쾌적한 추진력' },
    { id: 'on-cloudmonster-3', brand: '온(On)', model: '클라우드몬스터 3', category: '데일리', defaultLife: 700, releaseTag: '2026 NEW', note: '3중 클라우드텍 쿠션, 스타일과 데일리 러닝 퍼포먼스 겸비' },
    { id: 'on-cloudsurfer-2', brand: '온(On)', model: '클라우드서퍼 2', category: '데일리', defaultLife: 700, releaseTag: '2026 NEW', note: '클라우드텍 페이즈의 매끄러운 도미노 착지, 부드러운 조깅화' },
    { id: 'on-cloudsurfer-max', brand: '온(On)', model: '클라우드서퍼 맥스', category: '맥스쿠션', defaultLife: 750, releaseTag: '2026 NEW', note: '이중 클라우드텍 페이즈, 장거리 회복 러닝용 초부드러운 쿠션' },
    { id: 'on-cloudeclipse', brand: '온(On)', model: '클라우드이클립스', category: '맥스쿠션', defaultLife: 750, releaseTag: '인기', note: '더블 레이어 맥스 쿠셔닝으로 충격을 부드럽게 흡수' },
    { id: 'on-cloudrunner-3', brand: '온(On)', model: '클라우드러너 3', category: '데일리', defaultLife: 750, releaseTag: '2026 NEW', note: '입문 러너에게 발목을 탄탄히 받쳐주는 깔끔한 데일리 안정화' },

    { id: 'puma-fast-r-3', brand: '푸마', model: '패스트-R 나이트로 엘리트 3', category: '레이싱(카본)', defaultLife: 320, releaseTag: '2026 NEW', note: '170g 초경량·분리형 카본 파워플레이트, 극강의 러닝 효율' },
    { id: 'puma-deviate-nitro-elite-4', brand: '푸마', model: '디비에이트 나이트로 엘리트 4', category: '레이싱(카본)', defaultLife: 380, releaseTag: '2026 NEW', note: '듀얼 나이트로 엘리트 폼 + 강화 카본 파워플레이트 & 최강 푸마그립' },
    { id: 'puma-deviate-nitro-elite-3', brand: '푸마', model: '디비에이트 나이트로 엘리트 3', category: '레이싱(카본)', defaultLife: 380, releaseTag: '인기', note: '빗길 최강 푸마그립 + 초경량 폼, 올라운드 마라톤 카본화' },
    { id: 'puma-deviate-nitro-4', brand: '푸마', model: '디비에이트 나이트로 4', category: '템포', defaultLife: 650, releaseTag: '2026 NEW', note: '더 경쾌해진 나이트로 폼과 카본 플레이트, 만능 데일리 템포화' },
    { id: 'puma-deviate-nitro-3', brand: '푸마', model: '디비에이트 나이트로 3', category: '템포', defaultLife: 650, releaseTag: '인기', note: '탄탄한 반발력과 찰떡 접지력의 가성비 카본 트레이너' },
    { id: 'puma-velocity-nitro-4', brand: '푸마', model: '벨로시티 나이트로 4', category: '데일리', defaultLife: 750, releaseTag: '2026 NEW', note: '풀 나이트로 폼으로 업그레이드된 전천후 데일리 조깅화' },
    { id: 'puma-magmax-nitro-2', brand: '푸마', model: '매그맥스 나이트로 2', category: '맥스쿠션', defaultLife: 750, releaseTag: '2026 NEW', note: '46mm 초고스택 나이트로 폼 업그레이드, 극강 바운스 회복 쿠션화' },
    { id: 'puma-magmax-nitro', brand: '푸마', model: '매그맥스 나이트로', category: '맥스쿠션', defaultLife: 750, releaseTag: '인기', note: '46mm 초고스택 나이트로 폼, 탱글탱글한 바운스의 회복 쿠션화' },
    { id: 'puma-foreverrun-nitro-2', brand: '푸마', model: '포에버런 나이트로 2', category: '데일리', defaultLife: 750, releaseTag: '2026 NEW', note: '런가이드 림이 발을 감싸주는 쫀득한 쿠션형 안정화' },

    { id: 'brooks-hyperion-elite-5', brand: '브룩스', model: '하이페리온 엘리트 5', category: '레이싱(카본)', defaultLife: 380, releaseTag: '2026 NEW', note: '100% PEBA DNA 골드 폼과 카본 스피드볼트 플레이트 플래그십' },
    { id: 'brooks-hyperion-elite-4-pb', brand: '브룩스', model: '하이페리온 엘리트 4 PB', category: '레이싱(카본)', defaultLife: 380, releaseTag: '2026 NEW', note: 'DNA 골드 100% PEBA 폼으로 확 달라진 브룩스 최상위 레이서' },
    { id: 'brooks-hyperion-max-3', brand: '브룩스', model: '하이페리온 맥스 3', category: '템포', defaultLife: 650, releaseTag: '2026 NEW', note: 'DNA 골드+플래시 이중 폼과 플레이트, 장거리 빠른 페이스 특화' },
    { id: 'brooks-hyperion-3', brand: '브룩스', model: '하이페리온 3', category: '템포', defaultLife: 600, releaseTag: '2026 NEW', note: '가볍고 민첩한 접지감, 인터벌과 빠른 조깅에 최적화' },
    { id: 'brooks-glycerin-max-2', brand: '브룩스', model: '글리세린 맥스 2', category: '맥스쿠션', defaultLife: 800, releaseTag: '2026 NEW', note: '45mm DNA 튠드 이중 셀 폼 + 글라이드롤 로커, 충격 흡수 최강자' },
    { id: 'brooks-glycerin-max', brand: '브룩스', model: '글리세린 맥스', category: '맥스쿠션', defaultLife: 800, releaseTag: '인기', note: 'DNA 튠드 이중 셀 폼, 뒤꿈치 보호와 앞발 탄력을 동시에' },
    { id: 'brooks-glycerin-22', brand: '브룩스', model: '글리세린 22', category: '맥스쿠션', defaultLife: 800, releaseTag: '2026 NEW', note: '호불호 없는 극강의 발볼 편안함과 내구성의 프리미엄 쿠션화' },
    { id: 'brooks-ghost-17', brand: '브룩스', model: '고스트 17', category: '데일리', defaultLife: 800, releaseTag: '2026 NEW', note: 'DNA 로프트 v3, 초보 러너부터 베테랑까지 가장 무난한 데일리화' },
    { id: 'brooks-ghost-max-3', brand: '브룩스', model: '고스트 맥스 3', category: '맥스쿠션', defaultLife: 800, releaseTag: '2026 NEW', note: '낮은 드롭과 글라이드롤 로커로 발바닥·무릎 부담 최소화' },
    { id: 'brooks-adrenaline-gts-25', brand: '브룩스', model: '아드레날린 GTS 25', category: '데일리', defaultLife: 800, releaseTag: '2026 NEW', note: '부드러워진 DNA 로프트 v3 + 가이드레일 무릎 보호 안정화' },
    { id: 'brooks-adrenaline-gts-24', brand: '브룩스', model: '아드레날린 GTS 24', category: '데일리', defaultLife: 800, releaseTag: '인기', note: '가이드레일이 무릎 흔들림을 자연스럽게 잡아주는 베스트 안정화' },

    { id: 'mizuno-wave-rebellion-pro-4', brand: '미즈노', model: '웨이브 리벨리온 프로 4', category: '레이싱(카본)', defaultLife: 380, releaseTag: '2026 NEW', note: '차세대 에너자이 XP 폼 + 스무스 스피드 어시스트 풀코스 레이서' },
    { id: 'mizuno-wave-rebellion-pro-3', brand: '미즈노', model: '웨이브 리벨리온 프로 3', category: '레이싱(카본)', defaultLife: 380, releaseTag: '인기', note: '에너자이 XP 폼과 독창적 스무스 스피드 어시스트, 폭발적 추진력' },
    { id: 'mizuno-wave-rebellion-pro-low', brand: '미즈노', model: '웨이브 리벨리온 프로 로우', category: '레이싱(카본)', defaultLife: 380, releaseTag: '2026 NEW', note: '리벨리온 프로의 완만한 각도 버전, 안정적인 힐~미드풋 레이서' },
    { id: 'mizuno-wave-rebellion-flash-3', brand: '미즈노', model: '웨이브 리벨리온 플래시 3', category: '템포', defaultLife: 600, releaseTag: '2026 NEW', note: '글래스파이버 웨이브 플레이트, 경쾌한 템포·하프마라톤용' },
    { id: 'mizuno-neo-vista-2', brand: '미즈노', model: '네오 비스타 2', category: '맥스쿠션', defaultLife: 700, releaseTag: '2026 NEW', note: '질소주입 에너자이 NXT 폼, 부드럽고 탱글한 슈퍼트레이너' },
    { id: 'mizuno-neo-zen-2', brand: '미즈노', model: '네오 젠 2', category: '데일리', defaultLife: 700, releaseTag: '2026 NEW', note: '질소주입 에너자이 NXT 초경량·고반발 데일리 트레이너' },
    { id: 'mizuno-neo-zen', brand: '미즈노', model: '네오 젠', category: '데일리', defaultLife: 700, releaseTag: '인기', note: '플레이트 없이 초경량·고탄력, 매일 신기 좋은 미즈노 신작' },
    { id: 'mizuno-wave-rider-29', brand: '미즈노', model: '웨이브 라이더 29', category: '데일리', defaultLife: 800, releaseTag: '2026 NEW', note: '에너자이 NXT로 한층 부드러워진 클래식 데일리 트레이너' },
    { id: 'mizuno-wave-sky-9', brand: '미즈노', model: '웨이브 스카이 9', category: '맥스쿠션', defaultLife: 800, releaseTag: '2026 NEW', note: '둥둥 떠가는 듯한 푹신한 감각, 장거리 조깅·회복주 특화' }
  ];

  // 모듈 내부 UI 상태
  var catalog = [];
  var catalogMeta = { updatedAt: '2026-12-07', version: '2026.12.2', syncedAt: null };
  var uiState = {
    view: 'closet', // 'closet' | 'catalog'
    expandedShoeIds: {},
    catalogBrand: '전체',
    catalogCategory: '전체',
    catalogQuery: '',
    isRefreshing: false
  };
  var isInitialized = false;

  // ---------- 유틸 ----------
  function rg() {
    return window.RG || null;
  }

  function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  function round1(n) {
    return Math.round((Number(n) || 0) * 10) / 10;
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getMascotSrc() {
    var R = rg();
    if (R && typeof R.mascot === 'function') {
      return R.mascot('shoe');
    }
    return 'assets/mascots/shoe.png';
  }

  function toast(msg) {
    var R = rg();
    if (R && typeof R.toast === 'function') {
      R.toast(msg);
    }
  }

  function catalogKey(item) {
    return (String(item.brand || '').trim() + '::' + String(item.model || '').trim()).toLowerCase();
  }

  function getWorkoutDist(w) {
    if (!w) return 0;
    var v = w.distance != null ? w.distance : (w.distanceKm != null ? w.distanceKm : w.km);
    var n = Number(v);
    return isFinite(n) && n > 0 ? round2(n) : 0;
  }

  function getWorkoutDate(w) {
    if (!w) return '';
    return String(w.date || w.dateStr || w.createdAt || '').slice(0, 10);
  }

  function getWorkoutPace(w) {
    if (!w) return '-';
    if (w.avgPace || w.pace) return String(w.avgPace || w.pace);
    var dist = getWorkoutDist(w);
    var sec = Number(w.durationSec || w.duration || 0);
    if (dist > 0 && sec > 0) {
      var p = Math.round(sec / dist);
      var m = Math.floor(p / 60);
      var s = p % 60;
      return m + "'" + (s < 10 ? '0' : '') + s + '"';
    }
    return '-';
  }

  function getWorkoutTitle(w) {
    if (!w) return '러닝 기록';
    return w.title || w.name || w.course || w.source || '러닝';
  }

  function formatShoeName(shoe) {
    if (!shoe) return '미지정';
    var main = [shoe.brand, shoe.model].filter(Boolean).join(' ').trim();
    return shoe.nickname ? main + ' (' + shoe.nickname + ')' : main;
  }

  // ---------- 10개 브랜드 · 모델별 디테일 시그니처 일러스트 엔진 ----------
  var _shoeSvgSeq = 0;

  function hashShoeModel(str) {
    var s = String(str || '');
    var h = 0;
    for (var i = 0; i < s.length; i++) {
      h = ((h << 5) - h) + s.charCodeAt(i);
      h |= 0;
    }
    return Math.abs(h);
  }

  function detectBrandKey(brandStr, modelStr) {
    var b = (String(brandStr || '') + ' ' + String(modelStr || '')).toLowerCase();
    if (b.indexOf('나이키') !== -1 || b.indexOf('nike') !== -1 || b.indexOf('알파플라이') !== -1 || b.indexOf('베이퍼') !== -1 || b.indexOf('페가수스') !== -1 || b.indexOf('보메로') !== -1) return 'nike';
    if (b.indexOf('아디다스') !== -1 || b.indexOf('adidas') !== -1 || b.indexOf('아디오스') !== -1 || b.indexOf('보스턴') !== -1 || b.indexOf('에보') !== -1 || b.indexOf('하이퍼부스트') !== -1) return 'adidas';
    if (b.indexOf('아식스') !== -1 || b.indexOf('asics') !== -1 || b.indexOf('메타스피드') !== -1 || b.indexOf('슈퍼블라스트') !== -1 || b.indexOf('노바블라스트') !== -1 || b.indexOf('님버스') !== -1 || b.indexOf('카야노') !== -1) return 'asics';
    if (b.indexOf('호카') !== -1 || b.indexOf('hoka') !== -1 || b.indexOf('클리프톤') !== -1 || b.indexOf('본디') !== -1 || b.indexOf('씨엘로') !== -1 || b.indexOf('마하') !== -1) return 'hoka';
    if (b.indexOf('뉴발') !== -1 || b.indexOf('new balance') !== -1 || b.indexOf('퓨얼셀') !== -1 || b.indexOf('프레시폼') !== -1 || b.indexOf('1080') !== -1) return 'nb';
    if (b.indexOf('써코니') !== -1 || b.indexOf('saucony') !== -1 || b.indexOf('엔돌핀') !== -1 || b.indexOf('트라이엄프') !== -1) return 'saucony';
    if (b.indexOf('온(') !== -1 || b.indexOf('on ') !== -1 || b.indexOf('클라우드') !== -1 || b.trim() === '온' || b.trim() === 'on') return 'on';
    if (b.indexOf('푸마') !== -1 || b.indexOf('puma') !== -1 || b.indexOf('나이트로') !== -1 || b.indexOf('디비에이트') !== -1) return 'puma';
    if (b.indexOf('브룩스') !== -1 || b.indexOf('brooks') !== -1 || b.indexOf('하이페리온') !== -1 || b.indexOf('글리세린') !== -1 || b.indexOf('고스트') !== -1) return 'brooks';
    if (b.indexOf('미즈노') !== -1 || b.indexOf('mizuno') !== -1 || b.indexOf('웨이브') !== -1 || b.indexOf('리벨리온') !== -1) return 'mizuno';
    return 'generic';
  }

  function getShoeDesignSpec(shoeLike) {
    var brand = shoeLike && shoeLike.brand ? String(shoeLike.brand) : '';
    var model = shoeLike && shoeLike.model ? String(shoeLike.model) : '';
    var cat = shoeLike && shoeLike.category ? String(shoeLike.category) : '데일리';
    var bk = detectBrandKey(brand, model);
    var ml = model.toLowerCase();
    var h = hashShoeModel(brand + '|' + model);

    var brandEnMap = {
      nike: 'NIKE', adidas: 'ADIDAS', asics: 'ASICS', hoka: 'HOKA', nb: 'NEW BALANCE',
      saucony: 'SAUCONY', on: 'ON RUNNING', puma: 'PUMA', brooks: 'BROOKS', mizuno: 'MIZUNO', generic: 'RUNNING'
    };

    var isCarbon = cat.indexOf('카본') !== -1 || cat.indexOf('레이싱') !== -1;
    var isMax = cat.indexOf('맥스') !== -1;

    // 브랜드 + 대표 모델별 정교한 컬러웨이 팔레트
    var palettesByBrand = {
      nike: [
        { upper1: '#FFFFFF', upper2: '#E2E8F0', sole1: '#F8FAFC', sole2: '#CBD5E1', accent: '#FC4C02', accent2: '#BEF264', outsole: '#0F172A', glow: 'rgba(252,76,2,0.30)' },
        { upper1: '#ECFCCB', upper2: '#BEF264', sole1: '#FFFFFF', sole2: '#E2E8F0', accent: '#0F172A', accent2: '#FC4C02', outsole: '#111827', glow: 'rgba(190,242,100,0.28)' },
        { upper1: '#F8FAFC', upper2: '#DBEAFE', sole1: '#FFFFFF', sole2: '#CBD5E1', accent: '#2563EB', accent2: '#F97316', outsole: '#0F172A', glow: 'rgba(59,130,246,0.28)' },
        { upper1: '#1E293B', upper2: '#0F172A', sole1: '#F8FAFC', sole2: '#CBD5E1', accent: '#FB7185', accent2: '#38BDF8', outsole: '#020617', glow: 'rgba(251,113,133,0.26)' }
      ],
      adidas: [
        { upper1: '#FFFFFF', upper2: '#E5E7EB', sole1: '#F8FAFC', sole2: '#D1D5DB', accent: '#111827', accent2: '#EF4444', outsole: '#090D16', glow: 'rgba(239,68,68,0.28)' },
        { upper1: '#0F172A', upper2: '#1E293B', sole1: '#FFFFFF', sole2: '#CBD5E1', accent: '#FC4C02', accent2: '#FACC15', outsole: '#020617', glow: 'rgba(252,76,2,0.30)' },
        { upper1: '#F8FAFC', upper2: '#E0F2FE', sole1: '#FFFFFF', sole2: '#BAE6FD', accent: '#0284C7', accent2: '#A3E635', outsole: '#0F172A', glow: 'rgba(14,165,233,0.26)' }
      ],
      asics: [
        { upper1: '#FAF8F5', upper2: '#E7E5E4', sole1: '#F5F5F4', sole2: '#D6D3D1', accent: '#FC4C02', accent2: '#2DD4BF', outsole: '#1C1917', glow: 'rgba(45,212,191,0.26)' },
        { upper1: '#DC2626', upper2: '#991B1B', sole1: '#FFFFFF', sole2: '#E5E7EB', accent: '#FFFFFF', accent2: '#FACC15', outsole: '#111827', glow: 'rgba(239,68,68,0.32)' },
        { upper1: '#1E3A8A', upper2: '#172554', sole1: '#F8FAFC', sole2: '#CBD5E1', accent: '#38BDF8', accent2: '#F97316', outsole: '#0F172A', glow: 'rgba(56,189,248,0.28)' }
      ],
      hoka: [
        { upper1: '#0EA5E9', upper2: '#0369A1', sole1: '#FFFFFF', sole2: '#E0F2FE', accent: '#F97316', accent2: '#38BDF8', outsole: '#0F172A', glow: 'rgba(14,165,233,0.30)' },
        { upper1: '#F8FAFC', upper2: '#E2E8F0', sole1: '#FEF08A', sole2: '#FACC15', accent: '#0F172A', accent2: '#FC4C02', outsole: '#111827', glow: 'rgba(250,204,21,0.28)' },
        { upper1: '#1E293B', upper2: '#0F172A', sole1: '#2DD4BF', sole2: '#0D9488', accent: '#F97316', accent2: '#FFFFFF', outsole: '#020617', glow: 'rgba(45,212,191,0.28)' }
      ],
      nb: [
        { upper1: '#F8FAFC', upper2: '#E2E8F0', sole1: '#FFFFFF', sole2: '#CBD5E1', accent: '#FC4C02', accent2: '#7C3AED', outsole: '#0F172A', glow: 'rgba(124,58,237,0.26)' },
        { upper1: '#E2E8F0', upper2: '#94A3B8', sole1: '#F8FAFC', sole2: '#CBD5E1', accent: '#1E3A8A', accent2: '#38BDF8', outsole: '#0F172A', glow: 'rgba(56,189,248,0.24)' },
        { upper1: '#111827', upper2: '#1F2937', sole1: '#ECFEFF', sole2: '#A5F3FC', accent: '#A3E635', accent2: '#22D3EE', outsole: '#020617', glow: 'rgba(163,230,53,0.28)' }
      ],
      saucony: [
        { upper1: '#FFFFFF', upper2: '#FEF9C3', sole1: '#FFFFFF', sole2: '#E2E8F0', accent: '#EF4444', accent2: '#FACC15', outsole: '#111827', glow: 'rgba(250,204,21,0.28)' },
        { upper1: '#F8FAFC', upper2: '#CCFBF1', sole1: '#FFFFFF', sole2: '#CBD5E1', accent: '#FC4C02', accent2: '#14B8A6', outsole: '#0F172A', glow: 'rgba(20,184,166,0.26)' }
      ],
      on: [
        { upper1: '#1E293B', upper2: '#0F172A', sole1: '#E2E8F0', sole2: '#CBD5E1', accent: '#38BDF8', accent2: '#BEF264', outsole: '#020617', glow: 'rgba(56,189,248,0.28)' },
        { upper1: '#FFFFFF', upper2: '#E5E7EB', sole1: '#F8FAFC', sole2: '#CBD5E1', accent: '#FC4C02', accent2: '#111827', outsole: '#0F172A', glow: 'rgba(252,76,2,0.28)' }
      ],
      puma: [
        { upper1: '#FC4C02', upper2: '#C2410C', sole1: '#111827', sole2: '#090D16', accent: '#BEF264', accent2: '#FFFFFF', outsole: '#020617', glow: 'rgba(252,76,2,0.34)' },
        { upper1: '#FFFFFF', upper2: '#E2E8F0', sole1: '#F8FAFC', sole2: '#CBD5E1', accent: '#E11D48', accent2: '#111827', outsole: '#0F172A', glow: 'rgba(225,29,72,0.28)' }
      ],
      brooks: [
        { upper1: '#F8FAFC', upper2: '#DBEAFE', sole1: '#FFFFFF', sole2: '#CBD5E1', accent: '#2563EB', accent2: '#FC4C02', outsole: '#0F172A', glow: 'rgba(37,99,235,0.28)' },
        { upper1: '#1E293B', upper2: '#0F172A', sole1: '#F8FAFC', sole2: '#CBD5E1', accent: '#38BDF8', accent2: '#FB923C', outsole: '#020617', glow: 'rgba(56,189,248,0.26)' }
      ],
      mizuno: [
        { upper1: '#FFFFFF', upper2: '#E2E8F0', sole1: '#F8FAFC', sole2: '#CBD5E1', accent: '#1D4ED8', accent2: '#EF4444', outsole: '#0F172A', glow: 'rgba(29,78,216,0.28)' },
        { upper1: '#0F172A', upper2: '#1E293B', sole1: '#FFFFFF', sole2: '#CBD5E1', accent: '#22C55E', accent2: '#38BDF8', outsole: '#020617', glow: 'rgba(34,197,94,0.28)' }
      ],
      generic: [
        { upper1: '#FFFFFF', upper2: '#E2E8F0', sole1: '#F8FAFC', sole2: '#CBD5E1', accent: '#FC4C02', accent2: '#FF9F1C', outsole: '#0F172A', glow: 'rgba(252,76,2,0.28)' }
      ]
    };

    var list = palettesByBrand[bk] || palettesByBrand.generic;
    var pIdx = h % list.length;
    // 대표 인기 모델 시그니처 컬러 우선 매칭
    if (bk === 'nike' && ml.indexOf('알파플라이') !== -1) pIdx = 0;
    else if (bk === 'nike' && ml.indexOf('베이퍼플라이') !== -1) pIdx = 1;
    else if (bk === 'asics' && ml.indexOf('슈퍼블라스트') !== -1) pIdx = 0;
    else if (bk === 'asics' && ml.indexOf('메타스피드') !== -1) pIdx = 1;
    else if (bk === 'adidas' && ml.indexOf('아디오스') !== -1) pIdx = 0;
    else if (bk === 'adidas' && ml.indexOf('하이퍼부스트') !== -1) pIdx = 1;
    else if (bk === 'on' && ml.indexOf('클라우드붐') !== -1) pIdx = 1;
    else if (bk === 'on' && ml.indexOf('클라우드몬스터') !== -1) pIdx = 0;
    else if (bk === 'hoka' && ml.indexOf('씨엘로') !== -1) pIdx = 1;
    else if (bk === 'hoka' && ml.indexOf('본디') !== -1) pIdx = 2;

    return {
      brandKey: bk,
      brandEn: brandEnMap[bk] || (brand ? brand.toUpperCase() : 'RUNNING'),
      isCarbon: isCarbon,
      isMax: isMax,
      palette: list[pIdx]
    };
  }

  function renderDetailedShoeSvg(shoeLike, forcedAccent) {
    var spec = getShoeDesignSpec(shoeLike);
    var p = spec.palette;
    var bk = spec.brandKey;
    var acc = forcedAccent || p.accent;
    var acc2 = forcedAccent ? '#FDE047' : p.accent2;
    var uid = 'rgsh' + (++_shoeSvgSeq);
    var soleDepth = spec.isMax ? 7 : (spec.isCarbon ? 3 : 0);
    var tailX = spec.isCarbon ? 12 : 22;

    // 1. 브랜드별 미드솔 테크 디테일
    var midsoleTech = '';
    if (bk === 'nike') {
      if (spec.isCarbon) {
        // 카본 플레이트 창 + 전족부 듀얼 에어 줌 포드(입체 유리광택 + 내부 필라멘트)
        midsoleTech = [
          '<path d="M98 92 Q 134 86 164 102 L 146 109 Q 120 98 94 100 Z" fill="#111827" stroke="#475569" stroke-width="1"/>',
          '<path d="M108 95 L 116 100 M120 93 L 128 99 M132 94 L 140 101" stroke="#64748B" stroke-width="1.2" opacity="0.7"/>',
          '<rect x="160" y="96" width="35" height="15" rx="7.5" fill="' + acc2 + '" stroke="#1E293B" stroke-width="1.6"/>',
          '<path d="M167 99 V 108 M174 99 V 108 M181 99 V 108 M188 99 V 108" stroke="rgba(15,23,42,0.35)" stroke-width="1.3"/>',
          '<rect x="165" y="98.5" width="24" height="3.2" rx="1.6" fill="#FFFFFF" opacity="0.65"/>',
          '<rect x="199" y="94" width="32" height="15" rx="7.5" fill="' + acc + '" stroke="#1E293B" stroke-width="1.6"/>',
          '<path d="M206 97 V 106 M213 97 V 106 M220 97 V 106 M226 97 V 106" stroke="rgba(15,23,42,0.35)" stroke-width="1.3"/>',
          '<rect x="204" y="96.5" width="21" height="3.2" rx="1.6" fill="#FFFFFF" opacity="0.6"/>'
        ].join('');
      } else {
        midsoleTech = [
          '<path d="M40 96 C 102 104, 186 104, 244 88" stroke="' + acc + '" stroke-width="3.5" stroke-linecap="round" opacity="0.85"/>',
          '<path d="M56 104 Q 140 112 226 98" stroke="rgba(15,23,42,0.16)" stroke-width="2" stroke-dasharray="10 6"/>'
        ].join('');
      }
    } else if (bk === 'adidas') {
      // 에너지로드 하단 라인 + 각진 라이트스트라이크 프로 컷아웃
      midsoleTech = [
        '<path d="M36 97 L 116 105 L 154 98 L 242 84" stroke="' + acc2 + '" stroke-width="3.2" stroke-linecap="round" opacity="0.9"/>',
        '<path d="M104 94 L 136 90 L 148 97 L 112 102 Z" fill="rgba(15,23,42,0.14)"/>',
        '<path d="M174 92 L 218 86 L 222 93 L 178 98 Z" fill="rgba(15,23,42,0.14)"/>'
      ].join('');
    } else if (bk === 'asics') {
      // 트램펄린 기하학 2단 웨이브 컷아웃 미드솔
      midsoleTech = [
        '<path d="M28 84 C 92 98, 182 99, 256 80 L 250 92 C 180 108, 92 108, 34 94 Z" fill="' + acc2 + '" opacity="0.92"/>',
        '<path d="M108 87 C 160 95, 214 93, 254 80 L 250 74 C 208 84, 158 86, 108 80 Z" fill="' + acc + '"/>',
        '<path d="M46 101 L 68 95 L 86 103 L 112 97 L 136 105 L 166 98 L 194 103 L 222 94" stroke="rgba(15,23,42,0.22)" stroke-width="2" fill="none" stroke-linejoin="round"/>'
      ].join('');
    } else if (bk === 'hoka') {
      // 초고스택 메타로커 듀얼 웨이브 + 액티브 풋프레임
      midsoleTech = [
        '<path d="M24 88 C 86 104, 186 104, 256 84 L 248 98 C 182 114, 86 114, 32 100 Z" fill="' + acc2 + '" opacity="0.88"/>',
        '<path d="M44 82 Q 112 96 184 90" stroke="' + acc + '" stroke-width="4" stroke-linecap="round"/>',
        '<path d="M52 107 L 72 100 M92 109 L 112 102 M138 110 L 156 103 M184 107 L 200 100" stroke="rgba(15,23,42,0.18)" stroke-width="2.5" stroke-linecap="round"/>'
      ].join('');
    } else if (bk === 'nb') {
      // 프레시폼 육각형(허니콤) 쿠션 음각 패턴
      var hexes = '';
      var hxList = [48, 72, 96, 120, 144, 168, 192, 214];
      for (var hi = 0; hi < hxList.length; hi++) {
        var hx = hxList[hi];
        var hy = 97 + (hi % 2 === 0 ? 1 : -2);
        hexes += '<polygon points="' + (hx - 7) + ',' + hy + ' ' + (hx - 3) + ',' + (hy - 5) + ' ' + (hx + 4) + ',' + (hy - 5) + ' ' + (hx + 8) + ',' + hy + ' ' + (hx + 4) + ',' + (hy + 5) + ' ' + (hx - 3) + ',' + (hy + 5) + '" fill="rgba(15,23,42,0.14)" stroke="' + acc2 + '" stroke-width="1" opacity="0.85"/>';
      }
      midsoleTech = hexes;
    } else if (bk === 'saucony') {
      // 스피드롤 아치 + PWRRUN PB 비즈 폼 텍스처
      midsoleTech = [
        '<path d="M36 92 C 96 102, 178 102, 248 84" stroke="' + acc2 + '" stroke-width="4" stroke-linecap="round"/>',
        '<circle cx="56" cy="102" r="2.2" fill="rgba(15,23,42,0.18)"/><circle cx="68" cy="104" r="2" fill="rgba(15,23,42,0.16)"/><circle cx="82" cy="102" r="2.4" fill="rgba(15,23,42,0.18)"/><circle cx="96" cy="105" r="2" fill="rgba(15,23,42,0.16)"/><circle cx="112" cy="103" r="2.3" fill="rgba(15,23,42,0.18)"/><circle cx="128" cy="105" r="2.2" fill="rgba(15,23,42,0.16)"/><circle cx="146" cy="104" r="2.3" fill="rgba(15,23,42,0.18)"/><circle cx="164" cy="104" r="2.1" fill="rgba(15,23,42,0.16)"/><circle cx="182" cy="102" r="2.2" fill="rgba(15,23,42,0.18)"/><circle cx="202" cy="99" r="2" fill="rgba(15,23,42,0.16)"/>'
      ].join('');
    } else if (bk === 'on') {
      // 클라우드텍 입체 중공 구멍 6개 + 스피드보드 플레이트 라인
      var pods = '<path d="M32 88 C 96 95, 184 95, 250 83" stroke="' + acc + '" stroke-width="3" stroke-linecap="round"/>';
      var pxList = [44, 75, 106, 137, 168, 199];
      for (var pi = 0; pi < pxList.length; pi++) {
        var px = pxList[pi];
        var py = 96 + (pi === 2 || pi === 3 ? 2 : 0);
        pods += '<rect x="' + px + '" y="' + py + '" width="23" height="13" rx="6.5" fill="#090D16" stroke="rgba(148,163,184,0.45)" stroke-width="1.3"/>';
        pods += '<path d="M' + (px + 4) + ' ' + (py + 10.5) + ' H ' + (px + 19) + '" stroke="' + acc2 + '" stroke-width="1.4" stroke-linecap="round" opacity="0.65"/>';
      }
      midsoleTech = pods;
    } else if (bk === 'puma') {
      // 나이트로 2단 + 뒤꿈치 카본 스포일러
      midsoleTech = [
        '<path d="M16 90 L 42 88 L 36 104 L 18 102 Z" fill="' + acc + '"/>',
        '<path d="M44 96 C 106 106, 186 105, 246 86" stroke="' + acc + '" stroke-width="4" stroke-linecap="round"/>',
        '<path d="M112 98 Q 164 102 214 92" stroke="' + acc2 + '" stroke-width="2" stroke-dasharray="6 5"/>'
      ].join('');
    } else if (bk === 'mizuno') {
      // 시그니처 미즈노 웨이브 물결 플레이트 리본!
      midsoleTech = [
        '<path d="M32 95 C 58 84, 78 106, 108 94 C 138 82, 162 104, 196 92 C 218 84, 236 88, 252 82" stroke="' + acc + '" stroke-width="5.5" fill="none" stroke-linecap="round"/>',
        '<path d="M32 95 C 58 84, 78 106, 108 94 C 138 82, 162 104, 196 92 C 218 84, 236 88, 252 82" stroke="' + acc2 + '" stroke-width="2" fill="none" stroke-linecap="round" opacity="0.85"/>'
      ].join('');
    } else {
      midsoleTech = '<path d="M38 96 C 104 106, 186 105, 246 87" stroke="' + acc + '" stroke-width="3.5" stroke-linecap="round"/>';
    }

    // 2. 브랜드별 어퍼 시그니처 사이드 그래픽
    var upperGraphic = '';
    if (bk === 'nike') {
      upperGraphic = [
        '<path d="M84 64 Q 134 79 208 65 Q 142 88 80 74 Q 72 70 84 64 Z" fill="' + acc + '"/>',
        '<path d="M44 48 L 70 78" stroke="' + acc2 + '" stroke-width="3.5" stroke-linecap="round" opacity="0.9"/>'
      ].join('');
    } else if (bk === 'adidas') {
      upperGraphic = [
        '<path d="M110 44 L 88 88" stroke="' + acc + '" stroke-width="8.5" stroke-linecap="round"/>',
        '<path d="M129 47 L 107 90" stroke="' + acc + '" stroke-width="8.5" stroke-linecap="round"/>',
        '<path d="M148 50 L 126 91" stroke="' + acc + '" stroke-width="8.5" stroke-linecap="round"/>',
        '<path d="M111 45 L 90 87" stroke="rgba(255,255,255,0.22)" stroke-width="1.5"/>'
      ].join('');
    } else if (bk === 'asics') {
      upperGraphic = [
        '<path d="M92 50 Q 126 62 162 56 M102 62 Q 138 72 178 64" stroke="' + acc + '" stroke-width="4" stroke-linecap="round" fill="none"/>',
        '<path d="M114 45 L 98 76 M136 48 L 120 78" stroke="' + acc2 + '" stroke-width="4" stroke-linecap="round"/>'
      ].join('');
    } else if (bk === 'hoka') {
      upperGraphic = [
        '<path d="M72 56 Q 132 72 204 60" stroke="' + acc + '" stroke-width="5.5" stroke-linecap="round" fill="none"/>',
        '<path d="M82 48 Q 128 60 176 54" stroke="' + acc2 + '" stroke-width="3" stroke-linecap="round" fill="none" opacity="0.85"/>'
      ].join('');
    } else if (bk === 'nb') {
      upperGraphic = [
        '<path d="M98 76 L 108 48 L 130 76 L 140 48" stroke="' + acc + '" stroke-width="7.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
        '<path d="M98 76 L 108 48 L 130 76 L 140 48" stroke="' + acc2 + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'
      ].join('');
    } else if (bk === 'saucony') {
      upperGraphic = [
        '<path d="M74 62 C 110 46, 152 74, 198 60" stroke="' + acc + '" stroke-width="5.5" stroke-linecap="round" fill="none"/>',
        '<circle cx="114" cy="59" r="3" fill="#FFFFFF"/><circle cx="128" cy="61" r="3" fill="#FFFFFF"/><circle cx="142" cy="63" r="3" fill="#FFFFFF"/>'
      ].join('');
    } else if (bk === 'on') {
      upperGraphic = [
        '<path d="M68 58 L 178 72" stroke="' + acc + '" stroke-width="3.5" stroke-linecap="round"/>',
        '<path d="M52 44 H 60 M56 40 V 48" stroke="#EF4444" stroke-width="2.4" stroke-linecap="round"/>',
        '<circle cx="118" cy="61" r="7.5" stroke="' + acc2 + '" stroke-width="2.6" fill="none"/>'
      ].join('');
    } else if (bk === 'puma') {
      upperGraphic = '<path d="M74 52 C 102 68, 154 78, 212 66 C 166 84, 108 78, 72 62 Z" fill="' + acc + '"/>';
    } else if (bk === 'brooks') {
      upperGraphic = [
        '<path d="M96 52 L 122 63 L 94 74" stroke="' + acc + '" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
        '<path d="M122 54 L 148 64 L 120 75" stroke="' + acc2 + '" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'
      ].join('');
    } else if (bk === 'mizuno') {
      upperGraphic = '<path d="M84 56 Q 124 44 166 64 Q 130 62 92 74 Q 116 62 84 56 Z" fill="' + acc + '"/>';
    } else {
      upperGraphic = '<path d="M84 58 L 186 70" stroke="' + acc + '" stroke-width="5" stroke-linecap="round"/>';
    }

    return [
      '<svg viewBox="0 0 280 138" fill="none" xmlns="http://www.w3.org/2000/svg">',
      '  <defs>',
      '    <radialGradient id="' + uid + '_glow" cx="50%" cy="55%" r="50%">',
      '      <stop offset="0%" stop-color="' + p.glow + '"/>',
      '      <stop offset="100%" stop-color="rgba(0,0,0,0)"/>',
      '    </radialGradient>',
      '    <linearGradient id="' + uid + '_up" x1="30" y1="22" x2="230" y2="95" gradientUnits="userSpaceOnUse">',
      '      <stop offset="0%" stop-color="' + p.upper1 + '"/>',
      '      <stop offset="100%" stop-color="' + p.upper2 + '"/>',
      '    </linearGradient>',
      '    <linearGradient id="' + uid + '_sole" x1="20" y1="74" x2="250" y2="118" gradientUnits="userSpaceOnUse">',
      '      <stop offset="0%" stop-color="' + p.sole1 + '"/>',
      '      <stop offset="100%" stop-color="' + p.sole2 + '"/>',
      '    </linearGradient>',
      '  </defs>',
      '  <ellipse cx="144" cy="76" rx="126" ry="54" fill="url(#' + uid + '_glow)"/>',
      '  <ellipse cx="144" cy="126" rx="108" ry="7.5" fill="#000000" opacity="0.48"/>',
      '  <!-- 힐 풀탭 & 텅(설포) -->',
      '  <path d="M54 34 L 44 22 C 42 19, 47 16, 51 19 L 64 31 Z" fill="' + acc + '"/>',
      '  <path d="M116 32 C 122 18, 134 14, 144 22 L 154 36 L 118 42 Z" fill="' + p.upper2 + '" stroke="rgba(15,23,42,0.22)" stroke-width="1.5"/>',
      '  <!-- 메인 어퍼 실루엣 -->',
      '  <path d="M32 82 C 42 60, 50 34, 64 28 C 76 23, 86 42, 108 43 C 122 33, 130 24, 140 28 C 166 48, 206 54, 248 64 C 260 67, 260 79, 244 84 C 186 95, 104 93, 32 82 Z" fill="url(#' + uid + '_up)" stroke="rgba(15,23,42,0.28)" stroke-width="1.8"/>',
      '  <!-- 힐 카운터 몰딩 & 칼라 패딩 -->',
      '  <path d="M36 80 C 44 62, 52 44, 66 42 C 74 44, 78 58, 72 84 Z" fill="rgba(15,23,42,0.10)"/>',
      '  <path d="M58 31 C 70 43, 88 49, 110 44" stroke="' + acc + '" stroke-width="5.2" stroke-linecap="round"/>',
      '  <!-- 엔지니어드 메쉬 통기구 디테일 -->',
      '  <g fill="rgba(15,23,42,0.18)">',
      '    <circle cx="176" cy="58" r="1.4"/><circle cx="185" cy="60" r="1.4"/><circle cx="194" cy="62" r="1.4"/><circle cx="203" cy="64" r="1.4"/>',
      '    <circle cx="180" cy="65" r="1.4"/><circle cx="189" cy="67" r="1.4"/><circle cx="198" cy="68" r="1.4"/><circle cx="207" cy="70" r="1.4"/>',
      '    <circle cx="218" cy="68" r="1.3"/><circle cx="226" cy="70" r="1.3"/><circle cx="234" cy="71" r="1.3"/>',
      '  </g>',
      '  <!-- 토캡 보강 오버레이 -->',
      '  <path d="M214 60 C 232 62, 246 65, 254 71 C 254 78, 244 82, 224 84 C 228 74, 224 65, 214 60 Z" fill="rgba(15,23,42,0.09)"/>',
      '  <!-- 신발끈 & 아일릿 -->',
      '  <path d="M134 30 L 188 55" stroke="rgba(15,23,42,0.22)" stroke-width="5" stroke-linecap="round"/>',
      '  <g stroke="#FFFFFF" stroke-width="2.6" stroke-linecap="round">',
      '    <path d="M138 30 L 146 37"/><path d="M148 35 L 156 42"/><path d="M158 40 L 166 47"/><path d="M168 45 L 176 52"/><path d="M178 49 L 186 56"/>',
      '  </g>',
      '  <g stroke="' + acc + '" stroke-width="1.4" stroke-linecap="round">',
      '    <path d="M140 31 L 147 36"/><path d="M150 36 L 157 41"/><path d="M160 41 L 167 46"/><path d="M170 46 L 177 51"/>',
      '  </g>',
      '  <!-- 브랜드 시그니처 어퍼 그래픽 -->',
      upperGraphic,
      '  <!-- 입체 고스택 미드솔 -->',
      '  <path d="M' + tailX + ' 82 C 62 92, 166 96, 258 74 C 263 92, 246 ' + (112 + soleDepth) + ', 206 ' + (114 + soleDepth) + ' L 44 ' + (114 + soleDepth) + ' C 20 ' + (114 + soleDepth) + ', 10 96, ' + tailX + ' 82 Z" fill="url(#' + uid + '_sole)" stroke="rgba(15,23,42,0.22)" stroke-width="1.5"/>',
      '  <!-- 미드솔 상단 빛 반사 하이라이트 -->',
      '  <path d="M30 85 C 94 95, 182 95, 250 78" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" opacity="0.6"/>',
      '  <!-- 브랜드별 미드솔 테크 디테일 -->',
      midsoleTech,
      '  <!-- 아웃솔 고무 트레드 -->',
      '  <path d="M40 ' + (113 + soleDepth) + ' Q 130 ' + (117 + soleDepth) + ' 216 ' + (111 + soleDepth) + ' Q 244 ' + (105 + soleDepth) + ' 256 ' + (88 + Math.round(soleDepth * 0.4)) + '" stroke="' + p.outsole + '" stroke-width="4.5" stroke-linecap="round" fill="none"/>',
      '</svg>'
    ].join('');
  }

  function compressShoePhotoFile(file, callback) {
    if (!file || typeof callback !== 'function') return;
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        try {
          var maxW = 540;
          var maxH = 380;
          var ratio = Math.min(1, maxW / img.width, maxH / img.height);
          var tw = Math.max(120, Math.round(img.width * ratio));
          var th = Math.max(90, Math.round(img.height * ratio));
          var cv = document.createElement('canvas');
          cv.width = tw;
          cv.height = th;
          var cx = cv.getContext('2d');
          cx.drawImage(img, 0, 0, tw, th);
          var dataUrl = cv.toDataURL('image/jpeg', 0.78);
          callback(dataUrl, img);
        } catch (_) {
          callback(reader.result, img);
        }
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  function getWeightAdjustment() {
    var R = rg();
    var w = Number(R && R.state && R.state.profile ? R.state.profile.weight : 0);
    if (!isFinite(w) || w <= 0) {
      return { weight: null, factor: 1.0, badge: '표준 수명', deltaText: '기본 100%', tone: 'neutral' };
    }
    if (w < 65) {
      return { weight: w, factor: 1.1, badge: '체중 보정 +10%', deltaText: w + 'kg · 수명 +10%', tone: 'plus' };
    }
    if (w > 75) {
      return { weight: w, factor: 0.85, badge: '체중 보정 -15%', deltaText: w + 'kg · 수명 -15%', tone: 'minus' };
    }
    return { weight: w, factor: 1.0, badge: '표준 수명', deltaText: w + 'kg · 표준 수명', tone: 'neutral' };
  }

  function getBaseLife(shoe) {
    var v = Number(shoe && (shoe.baseLife || shoe.defaultLife || shoe.maxMileage));
    return isFinite(v) && v >= 100 ? Math.round(v) : 650;
  }

  function getEffectiveLife(shoe) {
    if (shoe && Number(shoe.customLife) >= 100) {
      return Math.round(Number(shoe.customLife));
    }
    var adj = getWeightAdjustment();
    return Math.max(150, Math.round(getBaseLife(shoe) * adj.factor));
  }

  function getCatalogEffectiveLife(item) {
    var adj = getWeightAdjustment();
    return Math.max(150, Math.round((Number(item.defaultLife) || 650) * adj.factor));
  }

  function getStateShoes() {
    var R = rg();
    if (!R || !R.state) return [];
    if (!Array.isArray(R.state.shoes)) R.state.shoes = [];
    return R.state.shoes;
  }

  function getStateWorkouts() {
    var R = rg();
    if (!R || !R.state) return [];
    if (!Array.isArray(R.state.workouts)) R.state.workouts = [];
    return R.state.workouts;
  }

  function getLinkedWorkouts(shoeId) {
    var workouts = getStateWorkouts();
    return workouts.filter(function (w) {
      return w && w.shoeId && String(w.shoeId) === String(shoeId);
    });
  }

  function sumLinkedMileage(shoeId) {
    var list = getLinkedWorkouts(shoeId);
    var sum = 0;
    for (var i = 0; i < list.length; i++) {
      sum += getWorkoutDist(list[i]);
    }
    return round2(sum);
  }

  // 기존 core.js 샘플 신발과도 완벽 호환되도록 안전 정규화 + 마일리지 재계산
  function normalizeAndRecalculateShoes() {
    var shoes = getStateShoes();
    var hasDefault = false;

    for (var i = 0; i < shoes.length; i++) {
      var s = shoes[i];
      if (!s) continue;
      if (!s.id) s.id = 'shoe_' + Date.now() + '_' + i;
      if (!s.brand && s.name) {
        s.brand = s.name.split(' ')[0] || '기타';
        s.model = s.name.split(' ').slice(1).join(' ') || s.name;
      }
      if (!s.category) s.category = '데일리';
      if (!s.baseLife) {
        s.baseLife = Number(s.defaultLife || s.maxMileage) || 650;
      }
      var linkedKm = sumLinkedMileage(s.id);
      if (typeof s.manualMileage !== 'number' || !isFinite(s.manualMileage)) {
        var existingTotal = Number(s.currentMileage != null ? s.currentMileage : (s.mileage || 0));
        if (!isFinite(existingTotal)) existingTotal = 0;
        s.manualMileage = round2(Math.max(0, existingTotal - linkedKm));
      }
      s.currentMileage = round2(Math.max(0, s.manualMileage + linkedKm));
      s.maxMileage = getEffectiveLife(s);
      s.history = getLinkedWorkouts(s.id).map(function (w) {
        return {
          workoutId: w.id,
          date: getWorkoutDate(w),
          km: getWorkoutDist(w),
          title: getWorkoutTitle(w)
        };
      });
      if (s.isDefault) hasDefault = true;
    }

    if (shoes.length > 0 && !hasDefault) {
      shoes[0].isDefault = true;
    }
  }

  function findShoeById(id) {
    if (!id) return null;
    var shoes = getStateShoes();
    for (var i = 0; i < shoes.length; i++) {
      if (String(shoes[i].id) === String(id)) return shoes[i];
    }
    return null;
  }

  function findWorkoutById(id) {
    if (!id) return null;
    var list = getStateWorkouts();
    for (var i = 0; i < list.length; i++) {
      if (String(list[i].id) === String(id)) return list[i];
    }
    return null;
  }

  function emitShoeUpdated(detail) {
    window.dispatchEvent(new CustomEvent('rg:shoe-updated', { detail: detail || {} }));
  }

  // ---------- 핵심: 운동 기록 <-> 신발 마일리지 안전 연결/재계산 ----------
  function assignWorkoutShoe(workoutOrId, newShoeId, options) {
    options = options || {};
    var R = rg();
    if (!R || !R.state) return false;

    normalizeAndRecalculateShoes();

    var workout = typeof workoutOrId === 'object' ? workoutOrId : findWorkoutById(workoutOrId);
    if (!workout) return false;

    var dist = getWorkoutDist(workout);
    var prevShoeId = workout.shoeId ? String(workout.shoeId) : null;
    var targetShoeId = newShoeId ? String(newShoeId) : null;

    var prevShoe = prevShoeId ? findShoeById(prevShoeId) : null;
    var newShoe = targetShoeId ? findShoeById(targetShoeId) : null;

    if (prevShoeId === targetShoeId) {
      if (!options.silent) {
        toast(newShoe ? '이미 ' + formatShoeName(newShoe) + '에 연결된 기록입니다.' : '신발 연결이 해제된 상태입니다.');
      }
      return true;
    }

    // 기록의 신발 ID 갱신
    workout.shoeId = newShoe ? newShoe.id : null;
    workout.shoeName = newShoe ? formatShoeName(newShoe) : '';

    // 이전 신발에서 차감 & 새 신발에 합산 (manualMileage + 연결된 모든 운동 거리 재합산으로 오차/중복 원천 차단)
    if (prevShoe) {
      prevShoe.currentMileage = round2(Math.max(0, prevShoe.manualMileage + sumLinkedMileage(prevShoe.id)));
      prevShoe.maxMileage = getEffectiveLife(prevShoe);
      prevShoe.history = getLinkedWorkouts(prevShoe.id).map(function (w) {
        return { workoutId: w.id, date: getWorkoutDate(w), km: getWorkoutDist(w), title: getWorkoutTitle(w) };
      });
    }
    if (newShoe) {
      newShoe.currentMileage = round2(Math.max(0, newShoe.manualMileage + sumLinkedMileage(newShoe.id)));
      newShoe.maxMileage = getEffectiveLife(newShoe);
      newShoe.history = getLinkedWorkouts(newShoe.id).map(function (w) {
        return { workoutId: w.id, date: getWorkoutDate(w), km: getWorkoutDist(w), title: getWorkoutTitle(w) };
      });
    }

    if (typeof R.save === 'function') R.save();

    emitShoeUpdated({
      action: prevShoe ? (newShoe ? 'reassign' : 'unassign') : 'assign',
      shoe: newShoe,
      prevShoe: prevShoe,
      workout: workout,
      distanceDelta: dist
    });

    render();

    if (!options.silent) {
      if (prevShoe && newShoe) {
        toast('신발 변경 완료! ' + prevShoe.model + '(-' + dist.toFixed(2) + 'km) → ' + newShoe.model + '(+' + dist.toFixed(2) + 'km)');
      } else if (newShoe) {
        var life = getEffectiveLife(newShoe);
        var pct = Math.round((newShoe.currentMileage / life) * 100);
        var warn = pct >= 100 ? ' · 교체 권장!' : (pct >= 85 ? ' · 교체 임박' : '');
        toast('' + newShoe.model + ' +' + dist.toFixed(2) + 'km 적립! (누적 ' + newShoe.currentMileage.toFixed(1) + 'km' + warn + ')');
      } else if (prevShoe) {
        toast('' + prevShoe.model + '에서 ' + dist.toFixed(2) + 'km 차감되었습니다.');
      }
    }

    return true;
  }

  // ---------- 카탈로그 로드 & 실시간 업데이트 ----------
  function loadInitialCatalog() {
    catalog = BUILTIN_CATALOG.slice();
    try {
      var raw = localStorage.getItem(CATALOG_CACHE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.shoes) && parsed.shoes.length >= BUILTIN_CATALOG.length) {
          catalog = parsed.shoes;
          if (parsed.meta) catalogMeta = parsed.meta;
        }
      }
    } catch (e) {
      // 캐시 파싱 실패 시 내장 카탈로그 유지
    }
  }

  function saveCatalogCache() {
    try {
      localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify({
        shoes: catalog,
        meta: catalogMeta
      }));
    } catch (e) {
      // 스토리지 한도 초과 무시
    }
  }

  function mergeCatalogList(incoming) {
    var map = {};
    var merged = [];
    for (var i = 0; i < catalog.length; i++) {
      var k = catalogKey(catalog[i]);
      map[k] = i;
      merged.push(catalog[i]);
    }
    var added = 0;
    var updated = 0;
    for (var j = 0; j < incoming.length; j++) {
      var item = incoming[j];
      if (!item || !item.brand || !item.model) continue;
      var normalized = {
        id: item.id || ('cat_' + j + '_' + Date.now()),
        brand: String(item.brand).trim(),
        model: String(item.model).trim(),
        category: CATEGORIES.indexOf(item.category) >= 0 ? item.category : '데일리',
        defaultLife: Number(item.defaultLife) >= 150 ? Math.round(Number(item.defaultLife)) : 650,
        releaseTag: item.releaseTag === '2026 NEW' ? '2026 NEW' : '인기',
        note: String(item.note || '').trim()
      };
      var key = catalogKey(normalized);
      if (map[key] == null) {
        map[key] = merged.length;
        merged.push(normalized);
        added++;
      } else {
        var prev = merged[map[key]];
        if (prev.defaultLife !== normalized.defaultLife || prev.note !== normalized.note || prev.releaseTag !== normalized.releaseTag) {
          merged[map[key]] = normalized;
          updated++;
        }
      }
    }
    catalog = merged;
    return { added: added, updated: updated, total: merged.length };
  }

  function refreshCatalogFromServer(silent) {
    if (uiState.isRefreshing) return Promise.resolve();
    uiState.isRefreshing = true;
    render();

    var url = CATALOG_URL + '?t=' + Date.now();
    return fetch(url, { cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        var list = Array.isArray(data) ? data : (data && Array.isArray(data.shoes) ? data.shoes : []);
        if (!list.length) throw new Error('빈 카탈로그');

        var result = mergeCatalogList(list);
        var now = new Date();
        var hh = String(now.getHours()).padStart(2, '0');
        var mm = String(now.getMinutes()).padStart(2, '0');
        catalogMeta = {
          version: (data && data.version) || catalogMeta.version || '2026.12',
          updatedAt: (data && data.updatedAt) || catalogMeta.updatedAt,
          syncedAt: hh + ':' + mm
        };
        saveCatalogCache();

        if (!silent) {
          var newTagCount = catalog.filter(function (c) { return c.releaseTag === '2026 NEW'; }).length;
          if (result.added > 0) {
            toast('신상 신발 DB 업데이트 완료! 신규 ' + result.added + '종 추가 (총 ' + result.total + '종)');
          } else if (result.updated > 0) {
            toast('신상 신발 DB ' + result.updated + '종 정보 갱신 (총 ' + result.total + '종)');
          } else {
            toast('글로벌 신상 DB 최신 상태 · 총 ' + result.total + '종 (2026 NEW ' + newTagCount + '종)');
          }
        }
      })
      .catch(function () {
        // file:// 환경이나 오프라인일 때도 내장 최신 카탈로그로 안전 폴백
        var result = mergeCatalogList(BUILTIN_CATALOG);
        var now = new Date();
        catalogMeta.syncedAt = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
        saveCatalogCache();
        if (!silent) {
          toast('내장 글로벌 신상 DB 최신 적용 완료 (총 ' + result.total + '종)');
        }
      })
      .finally(function () {
        uiState.isRefreshing = false;
        render();
      });
  }

  // ---------- 스타일 주입 (스트라바 오렌지 #FC4C02 미니멀 디자인) ----------
  function injectStyles() {
    if (document.getElementById('rg-shoe-styles')) return;
    var style = document.createElement('style');
    style.id = 'rg-shoe-styles';
    style.textContent = [
      '.rg-sh-wrap{display:flex;flex-direction:column;gap:14px;padding-bottom:24px;}',
      '.rg-sh-hero{background:linear-gradient(135deg,rgba(252,76,2,0.12) 0%,rgba(252,76,2,0.03) 65%,var(--rg-surface,#ffffff) 100%);border:1px solid var(--rg-orange-border,rgba(252,76,2,0.22));border-radius:20px;padding:16px;position:relative;overflow:hidden;}',
      '.rg-sh-hero-top{display:flex;align-items:center;gap:12px;margin-bottom:14px;}',
      '.rg-sh-mascot{width:54px;height:54px;border-radius:16px;object-fit:contain;background:var(--rg-orange-soft,rgba(252,76,2,0.1));padding:4px;flex-shrink:0;}',
      '.rg-sh-hero-title{font-size:18px;font-weight:800;letter-spacing:-0.02em;color:var(--rg-ink,#111827);margin:0 0 4px;}',
      '.rg-sh-weight-pill{display:inline-flex;align-items:center;gap:5px;font-size:11px;font-weight:700;padding:3px 9px;border-radius:999px;background:rgba(252,76,2,0.12);color:var(--rg-orange,#FC4C02);}',
      '.rg-sh-weight-pill.plus{background:var(--rg-green-soft,rgba(16,185,129,0.12));color:#059669;}',
      '.rg-sh-weight-pill.minus{background:var(--rg-yellow-soft,rgba(245,158,11,0.14));color:#D97706;}',
      '.rg-sh-kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:14px;}',
      '.rg-sh-kpi{background:var(--rg-surface,#ffffff);border:1px solid var(--rg-border-soft,rgba(15,23,42,0.08));border-radius:14px;padding:10px 8px;text-align:center;}',
      '.rg-sh-kpi-val{font-family:var(--rg-font-display,inherit);font-size:20px;font-weight:900;font-variant-numeric:tabular-nums;color:var(--rg-ink,#111827);line-height:1.1;}',
      '.rg-sh-kpi-val.warn{color:var(--rg-red,#EF4444);}',
      '.rg-sh-kpi-val.orange{color:var(--rg-orange,#FC4C02);}',
      '.rg-sh-kpi-lbl{font-size:11px;font-weight:600;color:var(--rg-muted,#6B7280);margin-top:4px;}',
      '.rg-sh-hero-actions{display:grid;grid-template-columns:1fr 1fr;gap:8px;}',
      '.rg-sh-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;border:none;border-radius:12px;padding:11px 12px;font-size:13px;font-weight:700;cursor:pointer;transition:transform .12s ease,opacity .12s ease,background .15s ease;}',
      '.rg-sh-btn:active{transform:scale(0.97);}',
      '.rg-sh-btn-primary{background:var(--rg-orange,#FC4C02);color:#ffffff;box-shadow:var(--rg-shadow-orange,0 6px 16px rgba(252,76,2,0.28));}',
      '.rg-sh-btn-secondary{background:var(--rg-surface,#ffffff);color:var(--rg-ink,#111827);border:1px solid var(--rg-border,#E5E7EB);}',
      '.rg-sh-btn-ghost{background:transparent;color:var(--rg-muted,#6B7280);border:1px solid var(--rg-border,#E5E7EB);padding:7px 10px;font-size:12px;border-radius:10px;}',
      '.rg-sh-btn-danger{background:var(--rg-red-soft,rgba(239,68,68,0.1));color:var(--rg-red,#EF4444);border:none;padding:7px 10px;font-size:12px;border-radius:10px;}',
      '.rg-sh-unassigned{display:flex;align-items:center;justify-content:space-between;gap:10px;background:var(--rg-orange-soft,rgba(252,76,2,0.08));border:1px dashed rgba(252,76,2,0.45);border-radius:14px;padding:11px 14px;}',
      '.rg-sh-unassigned-txt{font-size:13px;font-weight:700;color:var(--rg-ink,#111827);}',
      '.rg-sh-unassigned-sub{font-size:11px;color:var(--rg-muted,#6B7280);margin-top:2px;}',
      '.rg-sh-seg{display:grid;grid-template-columns:1fr 1fr;background:var(--rg-border-soft,rgba(15,23,42,0.06));padding:4px;border-radius:14px;gap:4px;}',
      '.rg-sh-seg-btn{border:none;background:transparent;padding:9px 10px;border-radius:10px;font-size:13px;font-weight:700;color:var(--rg-muted,#6B7280);cursor:pointer;transition:all .15s ease;}',
      '.rg-sh-seg-btn.active{background:var(--rg-surface,#ffffff);color:var(--rg-orange,#FC4C02);box-shadow:0 2px 8px rgba(0,0,0,0.06);}',
      '.rg-sh-list{display:flex;flex-direction:column;gap:12px;}',
      '.rg-sh-closet-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;padding:14px var(--rg-page-x,16px) 22px;background:var(--rg-surface,transparent);}',
      '.rg-sh-showcase{position:relative;display:flex;flex-direction:column;justify-content:space-between;background:linear-gradient(158deg,#0F172A 0%,#1E293B 100%);border:1.5px solid rgba(255,255,255,0.12);border-radius:20px;padding:11px;color:#FFFFFF;overflow:hidden;box-shadow:0 8px 20px rgba(15,23,42,0.16);}',
      '.rg-sh-showcase.is-default{border-color:rgba(252,76,2,0.75);box-shadow:0 8px 22px rgba(252,76,2,0.2);}',
      '.rg-sh-showcase.is-retired{background:linear-gradient(158deg,#211708 0%,#0F172A 100%);border-color:rgba(250,204,21,0.75);}',
      '.rg-sh-sc-top{display:flex;align-items:center;justify-content:space-between;gap:4px;margin-bottom:6px;}',
      '.rg-sh-sc-pill{font-size:9.5px;font-weight:800;padding:2.5px 6px;border-radius:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:72%;}',
      '.rg-sh-sc-pill.def{background:#FC4C02;color:#FFFFFF;}',
      '.rg-sh-sc-pill.ret{background:#FACC15;color:#111827;}',
      '.rg-sh-sc-pill.cat{background:rgba(255,255,255,0.12);color:rgba(255,255,255,0.9);}',
      '.rg-sh-sc-pct{font-size:12px;font-weight:900;font-variant-numeric:tabular-nums;}',
      '.rg-sh-sc-stage{position:relative;width:100%;height:88px;border-radius:13px;background:rgba(2,6,23,0.52);border:1px solid rgba(255,255,255,0.08);display:flex;align-items:center;justify-content:center;overflow:hidden;margin-bottom:8px;cursor:pointer;}',
      '.rg-sh-sc-stage img.rg-sh-photo{width:100%;height:100%;object-fit:cover;display:block;}',
      '.rg-sh-sc-stage svg{width:94%;height:94%;display:block;}',
      '.rg-sh-sc-brand{font-size:9.5px;font-weight:800;letter-spacing:0.06em;color:rgba(255,255,255,0.55);text-transform:uppercase;line-height:1.1;}',
      '.rg-sh-sc-model{font-size:13px;font-weight:900;color:#FFFFFF;line-height:1.25;margin:2px 0 4px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:32px;}',
      '.rg-sh-sc-km{display:flex;align-items:baseline;justify-content:space-between;gap:4px;font-size:11px;font-weight:800;font-variant-numeric:tabular-nums;margin-bottom:5px;}',
      '.rg-sh-sc-km-cur{color:#FFFFFF;font-size:13px;font-weight:900;}',
      '.rg-sh-sc-km-max{color:rgba(255,255,255,0.55);font-size:10px;font-weight:700;}',
      '.rg-sh-sc-bar{width:100%;height:6px;border-radius:999px;background:rgba(255,255,255,0.14);overflow:hidden;margin-bottom:6px;}',
      '.rg-sh-sc-bar-fill{height:100%;border-radius:999px;background:linear-gradient(90deg,#FC4C02,#FF9F1C);}',
      '.rg-sh-sc-bar-fill.warn{background:linear-gradient(90deg,#F59E0B,#FDE047);}',
      '.rg-sh-sc-bar-fill.danger{background:linear-gradient(90deg,#EF4444,#F97316);}',
      '.rg-sh-sc-meta{font-size:10px;color:rgba(255,255,255,0.62);font-weight:600;margin-bottom:8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.rg-sh-sc-btns{display:grid;grid-template-columns:1.25fr 1fr;gap:5px;}',
      '.rg-sh-sc-btn{border:none;border-radius:9px;padding:7px 4px;font-size:11px;font-weight:800;cursor:pointer;text-align:center;white-space:nowrap;}',
      '.rg-sh-sc-btn.share{background:#FC4C02;color:#FFFFFF;}',
      '.rg-sh-sc-btn.share.ret{background:#D97706;color:#FFFFFF;}',
      '.rg-sh-sc-btn.manage{background:rgba(255,255,255,0.12);color:#FFFFFF;}',
      '.rg-sh-thumb-box{width:76px;height:52px;border-radius:11px;background:linear-gradient(145deg,#0F172A,#1E293B);border:1px solid rgba(15,23,42,0.12);display:flex;align-items:center;justify-content:center;flex-shrink:0;overflow:hidden;}',
      '.rg-sh-thumb-box svg{width:92%;height:92%;display:block;}',
      '.rg-sh-thumb-box img{width:100%;height:100%;object-fit:cover;display:block;}',
      '.rg-sh-preview-hero{background:linear-gradient(155deg,#0F172A,#1E293B);border-radius:16px;padding:12px;color:#FFFFFF;display:flex;flex-direction:column;gap:8px;}',
      '.rg-sh-preview-hero-stage{width:100%;height:112px;border-radius:12px;background:rgba(2,6,23,0.48);border:1px solid rgba(255,255,255,0.08);display:flex;align-items:center;justify-content:center;overflow:hidden;}',
      '.rg-sh-preview-hero-stage svg{width:84%;height:92%;display:block;}',
      '.rg-sh-preview-hero-stage img{width:100%;height:100%;object-fit:cover;display:block;}',
      '.rg-sh-card{background:var(--rg-surface,#ffffff);border:1px solid var(--rg-border-soft,rgba(15,23,42,0.08));border-radius:18px;padding:15px;box-shadow:var(--rg-shadow-sm,0 4px 14px rgba(15,23,42,0.04));}',
      '.rg-sh-card.is-default{border-color:rgba(252,76,2,0.45);box-shadow:0 6px 20px rgba(252,76,2,0.09);}',
      '.rg-sh-card-top{display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:10px;}',
      '.rg-sh-badges{display:flex;flex-wrap:wrap;gap:5px;margin-bottom:5px;}',
      '.rg-sh-badge{font-size:10px;font-weight:800;padding:3px 7px;border-radius:6px;letter-spacing:-0.01em;}',
      '.rg-sh-badge-brand{background:var(--rg-surface-2,#F3F4F6);color:var(--rg-ink,#111827);}',
      '.rg-sh-badge-cat{background:var(--rg-orange-soft,rgba(252,76,2,0.1));color:var(--rg-orange,#FC4C02);}',
      '.rg-sh-badge-noncarbon{background:rgba(16,185,129,0.12);color:#059669;}',
      '.rg-sh-badge-new{background:var(--rg-dark,#111827);color:#FF7A3D;}',
      '.rg-sh-badge-default{background:var(--rg-orange,#FC4C02);color:#ffffff;}',
      '.rg-sh-badge-warn{background:var(--rg-yellow-soft,rgba(245,158,11,0.16));color:#D97706;}',
      '.rg-sh-badge-danger{background:var(--rg-red-soft,rgba(239,68,68,0.16));color:var(--rg-red,#EF4444);}',
      '.rg-sh-model{font-size:16px;font-weight:800;color:var(--rg-ink,#111827);margin:0;line-height:1.25;}',
      '.rg-sh-nick{font-size:12px;color:var(--rg-muted,#6B7280);margin-top:2px;}',
      '.rg-sh-km-row{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin-bottom:7px;}',
      '.rg-sh-km-big{font-family:var(--rg-font-display,inherit);font-size:24px;font-weight:900;font-variant-numeric:tabular-nums;color:var(--rg-ink,#111827);letter-spacing:-0.03em;}',
      '.rg-sh-km-unit{font-size:12px;font-weight:600;color:var(--rg-muted,#6B7280);margin-left:2px;}',
      '.rg-sh-km-rem{font-size:12px;font-weight:700;color:var(--rg-muted,#6B7280);}',
      '.rg-sh-km-rem strong{color:var(--rg-ink,#111827);}',
      '.rg-sh-bar-bg{width:100%;height:10px;border-radius:999px;background:var(--rg-border-soft,rgba(15,23,42,0.08));overflow:hidden;margin-bottom:8px;}',
      '.rg-sh-bar-fill{height:100%;border-radius:999px;background:linear-gradient(90deg,#FC4C02,#FF7A3D);transition:width .35s ease;}',
      '.rg-sh-bar-fill.warn{background:linear-gradient(90deg,#F59E0B,#FBBF24);}',
      '.rg-sh-bar-fill.danger{background:linear-gradient(90deg,#DC2626,#EF4444);}',
      '.rg-sh-life-meta{display:flex;justify-content:space-between;font-size:11px;color:var(--rg-muted,#6B7280);margin-bottom:12px;}',
      '.rg-sh-actions{display:flex;flex-wrap:wrap;gap:6px;}',
      '.rg-sh-actions .rg-sh-btn-ghost{flex:1;min-width:74px;white-space:nowrap;}',
      '.rg-sh-history{margin-top:12px;padding-top:12px;border-top:1px solid var(--rg-border,#E5E7EB);display:flex;flex-direction:column;gap:8px;}',
      '.rg-sh-hist-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border-radius:10px;background:var(--rg-surface-2,#F9FAFB);font-size:12px;}',
      '.rg-sh-hist-title{font-weight:700;color:var(--rg-ink,#111827);}',
      '.rg-sh-hist-sub{font-size:11px;color:var(--rg-muted,#6B7280);margin-top:2px;}',
      '.rg-sh-empty{text-align:center;padding:30px 16px;background:var(--rg-surface,#ffffff);border:1px solid var(--rg-border-soft,rgba(15,23,42,0.08));border-radius:20px;}',
      '.rg-sh-empty img{width:84px;height:84px;object-fit:contain;margin:0 auto 10px;}',
      '.rg-sh-search{width:100%;box-sizing:border-box;padding:11px 14px;border-radius:12px;border:1px solid var(--rg-border,#E5E7EB);background:var(--rg-surface,#ffffff);color:var(--rg-ink,#111827);font-size:14px;outline:none;}',
      '.rg-sh-search:focus{border-color:var(--rg-orange,#FC4C02);}',
      '.rg-sh-chips{display:flex;gap:6px;overflow-x:auto;padding:2px 0 4px;-webkit-overflow-scrolling:touch;scrollbar-width:none;}',
      '.rg-sh-chips::-webkit-scrollbar{display:none;}',
      '.rg-sh-chip{flex-shrink:0;border:1px solid var(--rg-border,#E5E7EB);background:var(--rg-surface,#ffffff);color:var(--rg-muted,#6B7280);border-radius:999px;padding:6px 12px;font-size:12px;font-weight:700;cursor:pointer;}',
      '.rg-sh-chip.active{background:var(--rg-orange,#FC4C02);color:#ffffff;border-color:var(--rg-orange,#FC4C02);}',
      '.rg-sh-cat-card{display:flex;justify-content:space-between;align-items:center;gap:10px;background:var(--rg-surface,#ffffff);border:1px solid var(--rg-border-soft,rgba(15,23,42,0.08));border-radius:14px;padding:12px 13px;}',
      '.rg-sh-cat-note{font-size:11.5px;color:var(--rg-muted,#6B7280);margin-top:4px;line-height:1.35;}',
      '.rg-sh-modal{display:flex;flex-direction:column;gap:14px;}',
      '.rg-sh-modal-hdr{display:flex;align-items:center;gap:12px;}',
      '.rg-sh-modal-title{font-size:18px;font-weight:900;color:var(--rg-ink,#111827);margin:0;letter-spacing:-0.02em;}',
      '.rg-sh-modal-sub{font-size:12.5px;color:var(--rg-muted,#6B7280);margin-top:3px;}',
      '.rg-sh-pick-list{display:flex;flex-direction:column;gap:8px;max-height:52vh;overflow-y:auto;}',
      '.rg-sh-pick-item{width:100%;text-align:left;border:1.5px solid var(--rg-border,#E5E7EB);background:var(--rg-surface,#ffffff);border-radius:14px;padding:12px 13px;cursor:pointer;transition:border-color .15s ease,transform .1s ease;}',
      '.rg-sh-pick-item:hover,.rg-sh-pick-item.is-default{border-color:var(--rg-orange,#FC4C02);}',
      '.rg-sh-pick-item:active{transform:scale(0.985);}',
      '.rg-sh-form-group{display:flex;flex-direction:column;gap:5px;}',
      '.rg-sh-form-lbl{font-size:12px;font-weight:700;color:var(--rg-muted,#6B7280);}',
      '.rg-sh-input,.rg-sh-select{width:100%;box-sizing:border-box;padding:10px 12px;border-radius:11px;border:1px solid var(--rg-border,#E5E7EB);background:var(--rg-surface,#ffffff);color:var(--rg-ink,#111827);font-size:14px;}',
      '.rg-sh-catalog-mini{max-height:220px;overflow-y:auto;display:flex;flex-direction:column;gap:6px;padding-right:2px;}',
      '.rg-sh-catalog-opt{display:flex;justify-content:space-between;align-items:center;gap:8px;width:100%;text-align:left;padding:9px 11px;border-radius:11px;border:1px solid var(--rg-border,#E5E7EB);background:var(--rg-surface,#ffffff);cursor:pointer;}',
      '.rg-sh-catalog-opt.selected{border-color:var(--rg-orange,#FC4C02);background:var(--rg-orange-soft,rgba(252,76,2,0.08));}',
      '.rg-sh-db-footer{display:flex;justify-content:space-between;align-items:center;font-size:11px;color:var(--rg-muted,#6B7280);padding:2px 4px;}',
      '.rg-sh-meta-btns{display:inline-flex;align-items:center;gap:8px;}',
      '.rg-sh-share-pill{border:1px solid rgba(252,76,2,0.35);background:rgba(252,76,2,0.08);color:#FC4C02;border-radius:999px;padding:4px 10px;font-size:11.5px;font-weight:800;cursor:pointer;white-space:nowrap;}',
      '.rg-sh-share-pill.retire{border-color:rgba(217,119,6,0.45);background:rgba(245,158,11,0.14);color:#B45309;}',
      '.rg-sh-card-stage{width:100%;aspect-ratio:4/5;border-radius:16px;overflow:hidden;background:#0F172A;border:1px solid var(--rg-border,#E5E7EB);}',
      '.rg-sh-card-stage canvas{width:100%;height:100%;display:block;}',
      '.rg-sh-opt-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;}',
      '.rg-sh-opt-btn{border:1.5px solid var(--rg-border,#E5E7EB);background:var(--rg-surface,#ffffff);color:var(--rg-ink,#111827);border-radius:10px;padding:8px 6px;font-size:12px;font-weight:700;cursor:pointer;}',
      '.rg-sh-opt-btn.active{border-color:#FC4C02;background:rgba(252,76,2,0.1);color:#FC4C02;}'
    ].join('\n');
    document.head.appendChild(style);
  }

  // ---------- 메인 렌더링 (#slot-gear-shoes) ----------
  function render() {
    var slot = document.getElementById('slot-gear-shoes');
    if (!slot) return;

    injectStyles();
    normalizeAndRecalculateShoes();

    var shoes = getStateShoes();
    var workouts = getStateWorkouts();
    var weightAdj = getWeightAdjustment();

    var totalKm = 0;
    var alertCount = 0;
    for (var i = 0; i < shoes.length; i++) {
      var km = Number(shoes[i].currentMileage) || 0;
      var life = getEffectiveLife(shoes[i]);
      totalKm += km;
      if (life > 0 && (km / life) >= 0.85) alertCount++;
    }

    var unassignedWorkouts = workouts.filter(function (w) {
      return w && getWorkoutDist(w) > 0 && !w.shoeId;
    });

    var html = [];
    html.push('<div class="rg-sh-wrap">');

    // 1) 상단 요약 카드
    html.push('<div class="rg-sh-hero">');
    html.push('  <div class="rg-sh-hero-top">');
    html.push('    <img class="rg-sh-mascot" src="' + esc(getMascotSrc()) + '" alt="신발 마스코트" onerror="this.style.display=\'none\'">');
    html.push('    <div style="flex:1;min-width:0;">');
    html.push('      <h3 class="rg-sh-hero-title">꿀런 스마트 신발장</h3>');
    html.push('      <span class="rg-sh-weight-pill ' + esc(weightAdj.tone) + '">' + esc(weightAdj.deltaText) + '</span>');
    html.push('    </div>');
    html.push('  </div>');

    html.push('  <div class="rg-sh-kpis">');
    html.push('    <div class="rg-sh-kpi"><div class="rg-sh-kpi-val">' + shoes.length + '<span style="font-size:12px;font-weight:700;">켤레</span></div><div class="rg-sh-kpi-lbl">보유 신발</div></div>');
    html.push('    <div class="rg-sh-kpi"><div class="rg-sh-kpi-val orange">' + round1(totalKm).toFixed(1) + '<span style="font-size:11px;font-weight:700;">km</span></div><div class="rg-sh-kpi-lbl">총 주행거리</div></div>');
    html.push('    <div class="rg-sh-kpi"><div class="rg-sh-kpi-val ' + (alertCount > 0 ? 'warn' : '') + '">' + alertCount + '<span style="font-size:12px;font-weight:700;">켤레</span></div><div class="rg-sh-kpi-lbl">교체 임박</div></div>');
    html.push('  </div>');

    html.push('  <div class="rg-sh-hero-actions">');
    html.push('    <button type="button" class="rg-sh-btn rg-sh-btn-primary" data-sh-action="open-add">+ 신발 추가</button>');
    html.push('    <button type="button" class="rg-sh-btn rg-sh-btn-secondary" data-sh-action="refresh-db"' + (uiState.isRefreshing ? ' disabled' : '') + '>' + (uiState.isRefreshing ? '동기화 중...' : '신상 DB 업데이트') + '</button>');
    html.push('  </div>');
    html.push('</div>');

    // 2) 신발 미연결 운동 배너
    if (unassignedWorkouts.length > 0) {
      var latestUn = unassignedWorkouts[0];
      html.push('<div class="rg-sh-unassigned">');
      html.push('  <div>');
      html.push('    <div class="rg-sh-unassigned-txt">신발 미지정 기록 ' + unassignedWorkouts.length + '건</div>');
      html.push('    <div class="rg-sh-unassigned-sub">최근 ' + getWorkoutDist(latestUn).toFixed(2) + 'km (' + esc(getWorkoutDate(latestUn) || '오늘') + ')</div>');
      html.push('  </div>');
      html.push('  <button type="button" class="rg-sh-btn rg-sh-btn-primary" style="padding:8px 12px;font-size:12px;" data-sh-action="pick-workout-shoe" data-workout-id="' + esc(latestUn.id) + '">지금 연결</button>');
      html.push('</div>');
    }

    // 3) 서브 세그먼트: 내 신발장 / 신상 DB 둘러보기
    html.push('<div class="rg-sh-seg">');
    html.push('  <button type="button" class="rg-sh-seg-btn ' + (uiState.view === 'closet' ? 'active' : '') + '" data-sh-action="switch-view" data-view="closet">내 신발장 (' + shoes.length + ')</button>');
    html.push('  <button type="button" class="rg-sh-seg-btn ' + (uiState.view === 'catalog' ? 'active' : '') + '" data-sh-action="switch-view" data-view="catalog">2026 신상 DB (' + catalog.length + ')</button>');
    html.push('</div>');

    if (uiState.view === 'closet') {
      html.push(renderClosetView(shoes, weightAdj));
    } else {
      html.push(renderCatalogView(weightAdj));
    }

    html.push('</div>');
    slot.innerHTML = html.join('');
    bindSlotEvents(slot);
  }

  function renderClosetView(shoes, weightAdj) {
    if (!shoes.length) {
      return [
        '<div class="rg-sh-empty">',
        '  <img src="' + esc(getMascotSrc()) + '" alt="신발 마스코트" onerror="this.style.display=\'none\'">',
        '  <div style="font-size:16px;font-weight:800;margin-bottom:6px;">아직 등록된 러닝화가 없어요</div>',
        '  <div style="font-size:12.5px;color:var(--text-muted,#64748B);margin-bottom:14px;">2026 신상 ' + catalog.length + '종 DB에서 내 신발을 1초 만에 추가하세요.</div>',
        '  <button type="button" class="rg-sh-btn rg-sh-btn-primary" data-sh-action="open-add">+ 첫 러닝화 추가하기</button>',
        '</div>'
      ].join('');
    }

    // 기본 신발 최상단 정렬 (원본 배열 순서 보존)
    var sorted = shoes.slice().sort(function (a, b) {
      return (b.isDefault ? 1 : 0) - (a.isDefault ? 1 : 0);
    });

    var out = ['<div class="rg-sh-closet-grid">'];
    for (var i = 0; i < sorted.length; i++) {
      var s = sorted[i];
      var life = getEffectiveLife(s);
      var cur = round1(s.currentMileage);
      var rem = round1(Math.max(0, life - cur));
      var pct = life > 0 ? Math.round((cur / life) * 100) : 0;
      var barPct = Math.min(100, Math.max(0, pct));
      var isRetired = pct >= 100;
      var statusTone = isRetired ? 'danger' : (pct >= 85 ? 'warn' : '');
      var linked = getLinkedWorkouts(s.id);
      var spec = getShoeDesignSpec(s);

      var bestPaceSec = 0;
      for (var li = 0; li < linked.length; li++) {
        var lp = parsePaceSecForShoe(linked[li]);
        if (lp > 0 && (!bestPaceSec || lp < bestPaceSec)) bestPaceSec = lp;
      }

      var topPillHtml = isRetired
        ? '<span class="rg-sh-sc-pill ret">🏅 은퇴 달성</span>'
        : s.isDefault
          ? '<span class="rg-sh-sc-pill def">★ 주력화</span>'
          : '<span class="rg-sh-sc-pill cat">' + esc(s.category || '데일리') + '</span>';

      var visualHtml = s.photoDataUrl
        ? '<img class="rg-sh-photo" src="' + esc(s.photoDataUrl) + '" alt="' + esc(s.model) + '">'
        : renderDetailedShoeSvg(s, isRetired ? '#FACC15' : '');

      out.push('<div class="rg-sh-showcase ' + (isRetired ? 'is-retired' : (s.isDefault ? 'is-default' : '')) + '">');
      out.push('  <div>');
      out.push('    <div class="rg-sh-sc-top">');
      out.push('      ' + topPillHtml);
      out.push('      <span class="rg-sh-sc-pct" style="color:' + (isRetired ? '#FACC15' : (pct >= 85 ? '#FBBF24' : '#FF7A3D')) + ';">' + pct + '%</span>');
      out.push('    </div>');

      out.push('    <div class="rg-sh-sc-stage" data-sh-action="open-share-card" data-shoe-id="' + esc(s.id) + '" title="눌러서 자랑 카드 저장·공유">');
      out.push('      ' + visualHtml);
      out.push('    </div>');

      out.push('    <div class="rg-sh-sc-brand">' + esc(spec.brandEn) + '</div>');
      out.push('    <div class="rg-sh-sc-model">' + esc(s.model || '러닝화') + '</div>');
      out.push('  </div>');

      out.push('  <div>');
      out.push('    <div class="rg-sh-sc-km">');
      out.push('      <span class="rg-sh-sc-km-cur">' + cur.toFixed(1) + '<span class="rg-sh-sc-km-max"> / ' + life + 'k</span></span>');
      out.push('    </div>');
      out.push('    <div class="rg-sh-sc-bar"><div class="rg-sh-sc-bar-fill ' + statusTone + '" style="width:' + barPct + '%;"></div></div>');
      out.push('    <div class="rg-sh-sc-meta">' + linked.length + '회 · ' + (bestPaceSec ? '최고 ' + formatPaceQuote(bestPaceSec) : (isRetired ? '수명 완료' : '잔여 ' + rem.toFixed(0) + 'km')) + '</div>');
      out.push('    <div class="rg-sh-sc-btns">');
      out.push('      <button type="button" class="rg-sh-sc-btn share ' + (isRetired ? 'ret' : '') + '" data-sh-action="open-share-card" data-shoe-id="' + esc(s.id) + '">' + (isRetired ? '🏅 은퇴' : '📸 공유') + '</button>');
      out.push('      <button type="button" class="rg-sh-sc-btn manage" data-sh-action="open-manage" data-shoe-id="' + esc(s.id) + '">관리</button>');
      out.push('    </div>');
      out.push('  </div>');
      out.push('</div>');
    }
    out.push('</div>');
    return out.join('');
  }

  function normalizeShoeSearch(str) {
    return String(str || '')
      .toLowerCase()
      .replace(/[\s\-_·]/g, '')
      .replace(/부스터/g, '부스트')
      .replace(/hyperboost/g, '하이퍼부스트')
      .replace(/adidas/g, '아디다스')
      .replace(/nike/g, '나이키')
      .replace(/asics/g, '아식스')
      .replace(/hoka/g, '호카')
      .replace(/newbalance/g, '뉴발란스')
      .replace(/saucony/g, '써코니')
      .replace(/brooks/g, '브룩스')
      .replace(/puma/g, '푸마')
      .replace(/mizuno/g, '미즈노')
      .replace(/edge/g, '엣지')
      .replace(/슈블/g, '슈퍼블라스트')
      .replace(/노블/g, '노바블라스트')
      .replace(/에보/g, 'evo');
  }

  function matchesShoeQuery(item, rawQuery) {
    var q = String(rawQuery || '').trim();
    if (!q) return true;
    var normHay = normalizeShoeSearch(item.brand + ' ' + item.model + ' ' + item.category + ' ' + (item.note || ''));
    // 공백으로 여러 단어 입력 시 모두 포함되는지 검사 (띄어쓰기 무관)
    var tokens = q.split(/\s+/).filter(Boolean);
    for (var i = 0; i < tokens.length; i++) {
      var nt = normalizeShoeSearch(tokens[i]);
      if (nt && normHay.indexOf(nt) === -1) return false;
    }
    return true;
  }

  function isNonCarbonDaily(item) {
    if (!item) return false;
    if (item.category === '레이싱(카본)') return false;
    var note = String(item.note || '');
    var hasNoPlate = note.indexOf('노카본') !== -1 || note.indexOf('노플레이트') !== -1 || note.indexOf('플레이트 없이') !== -1;
    if (hasNoPlate) return true;
    if (note.indexOf('카본') !== -1) return false;
    return item.category === '데일리' || item.category === '맥스쿠션' || item.category === '템포';
  }

  function renderCatalogResultsHtml(weightAdj) {
    var filtered = catalog.filter(function (item) {
      if (uiState.catalogBrand !== '전체' && item.brand !== uiState.catalogBrand) return false;
      if (uiState.catalogCategory === '2026 NEW') {
        if (item.releaseTag !== '2026 NEW') return false;
      } else if (uiState.catalogCategory === '노카본·데일리') {
        if (!isNonCarbonDaily(item)) return false;
      } else if (uiState.catalogCategory !== '전체' && item.category !== uiState.catalogCategory) {
        return false;
      }
      return matchesShoeQuery(item, uiState.catalogQuery);
    });

    var out = [];
    out.push('<div class="rg-sh-db-footer">');
    out.push('  <span>검색 결과 <strong>' + filtered.length + '</strong>종 / 전체 ' + catalog.length + '종</span>');
    out.push('  <span>' + (catalogMeta.syncedAt ? '동기화 ' + catalogMeta.syncedAt : 'DB ' + catalogMeta.updatedAt) + '</span>');
    out.push('</div>');

    if (!filtered.length) {
      out.push('<div class="rg-sh-empty" style="padding:24px 12px;"><div style="font-weight:700;margin-bottom:8px;">조건에 맞는 모델이 없어요</div><button type="button" class="rg-sh-btn rg-sh-btn-primary" data-sh-action="open-add-custom">직접 입력으로 추가</button></div>');
      return out.join('');
    }

    out.push('<div class="rg-sh-list">');
    for (var i = 0; i < filtered.length; i++) {
      var item = filtered[i];
      var adjLife = getCatalogEffectiveLife(item);
      out.push('<div class="rg-sh-cat-card">');
      out.push('  <div class="rg-sh-thumb-box">' + renderDetailedShoeSvg(item) + '</div>');
      out.push('  <div style="min-width:0;flex:1;">');
      out.push('    <div class="rg-sh-badges">');
      out.push('      <span class="rg-sh-badge rg-sh-badge-brand">' + esc(item.brand) + '</span>');
      out.push('      <span class="rg-sh-badge rg-sh-badge-cat">' + esc(item.category) + '</span>');
      if (isNonCarbonDaily(item)) out.push('<span class="rg-sh-badge rg-sh-badge-noncarbon">노카본·데일리</span>');
      if (item.releaseTag === '2026 NEW') out.push('<span class="rg-sh-badge rg-sh-badge-new">2026 NEW</span>');
      out.push('    </div>');
      out.push('    <div style="font-size:14px;font-weight:800;color:var(--text,#111827);">' + esc(item.model) + '</div>');
      out.push('    <div class="rg-sh-cat-note">' + esc(item.note) + ' · 권장 ' + adjLife + 'km' + (weightAdj.factor !== 1 ? ' (' + weightAdj.badge + ')' : '') + '</div>');
      out.push('  </div>');
      out.push('  <button type="button" class="rg-sh-btn rg-sh-btn-primary" style="padding:8px 11px;font-size:12px;flex-shrink:0;" data-sh-action="quick-add-catalog" data-cat-id="' + esc(item.id) + '">+ 담기</button>');
      out.push('</div>');
    }
    out.push('</div>');
    return out.join('');
  }

  function renderCatalogView(weightAdj) {
    var out = [];
    out.push('<input type="search" class="rg-sh-search" id="rg-sh-cat-search" placeholder="브랜드·모델명 검색 (예: 하이퍼부스트, 알파플라이, 슈퍼블라스트)" value="' + esc(uiState.catalogQuery) + '">');

    // 브랜드 칩
    out.push('<div class="rg-sh-chips">');
    var brandOptions = ['전체'].concat(BRANDS);
    for (var b = 0; b < brandOptions.length; b++) {
      var br = brandOptions[b];
      out.push('<button type="button" class="rg-sh-chip ' + (uiState.catalogBrand === br ? 'active' : '') + '" data-sh-action="filter-brand" data-val="' + esc(br) + '">' + esc(br) + '</button>');
    }
    out.push('</div>');

    // 카테고리 칩
    out.push('<div class="rg-sh-chips">');
    var catOptions = ['전체', '노카본·데일리', '2026 NEW'].concat(CATEGORIES);
    for (var c = 0; c < catOptions.length; c++) {
      var ct = catOptions[c];
      out.push('<button type="button" class="rg-sh-chip ' + (uiState.catalogCategory === ct ? 'active' : '') + '" data-sh-action="filter-cat" data-val="' + esc(ct) + '">' + esc(ct) + '</button>');
    }
    out.push('</div>');

    // 검색 결과만 부분 갱신하는 전용 컨테이너 (한글 조합 IME 깨짐 원천 방지!)
    out.push('<div id="rg-sh-cat-results">');
    out.push(renderCatalogResultsHtml(weightAdj));
    out.push('</div>');
    return out.join('');
  }

  function bindSlotEvents(slot) {
    var searchEl = slot.querySelector('#rg-sh-cat-search');
    if (searchEl) {
      var updateCatalogResults = function () {
        uiState.catalogQuery = searchEl.value || '';
        var resBox = slot.querySelector('#rg-sh-cat-results');
        if (resBox) {
          resBox.innerHTML = renderCatalogResultsHtml(getWeightAdjustment());
        }
      };
      searchEl.addEventListener('input', updateCatalogResults);
      searchEl.addEventListener('compositionend', updateCatalogResults);
    }

    slot.onclick = function (e) {
      var btn = e.target.closest('[data-sh-action]');
      if (!btn) return;
      var action = btn.getAttribute('data-sh-action');
      var shoeId = btn.getAttribute('data-shoe-id');
      var workoutId = btn.getAttribute('data-workout-id');
      var catId = btn.getAttribute('data-cat-id');

      if (action === 'open-add') {
        openAddShoeModal(null, null);
      } else if (action === 'open-add-custom') {
        openAddShoeModal(null, { customMode: true });
      } else if (action === 'refresh-db') {
        refreshCatalogFromServer(false);
      } else if (action === 'switch-view') {
        uiState.view = btn.getAttribute('data-view') || 'closet';
        render();
      } else if (action === 'filter-brand') {
        uiState.catalogBrand = btn.getAttribute('data-val') || '전체';
        render();
      } else if (action === 'filter-cat') {
        uiState.catalogCategory = btn.getAttribute('data-val') || '전체';
        render();
      } else if (action === 'quick-add-catalog') {
        var found = catalog.find(function (c) { return String(c.id) === String(catId); });
        if (found) openAddShoeModal(found, null);
      } else if (action === 'set-default') {
        setDefaultShoe(shoeId);
      } else if (action === 'adjust-mileage') {
        openAdjustMileageModal(shoeId);
      } else if (action === 'open-share-card') {
        openShoeShareCardModal(shoeId);
      } else if (action === 'open-manage') {
        openShoeManageModal(shoeId);
      } else if (action === 'toggle-history') {
        uiState.expandedShoeIds[shoeId] = !uiState.expandedShoeIds[shoeId];
        render();
      } else if (action === 'delete-shoe') {
        openDeleteShoeModal(shoeId);
      } else if (action === 'pick-workout-shoe') {
        var w = findWorkoutById(workoutId);
        if (w) openPostWorkoutShoeModal(w, { isChangeMode: !!w.shoeId });
      }
    };
  }

  // ---------- 신발 기본 지정 / 보정 / 삭제 ----------
  function setDefaultShoe(shoeId) {
    var R = rg();
    var shoes = getStateShoes();
    var target = null;
    for (var i = 0; i < shoes.length; i++) {
      var match = String(shoes[i].id) === String(shoeId);
      shoes[i].isDefault = match;
      if (match) target = shoes[i];
    }
    if (target && R && typeof R.save === 'function') R.save();
    emitShoeUpdated({ action: 'default', shoe: target });
    render();
    if (target) toast('★ ' + target.model + '을(를) 기본 신발로 지정했어요.');
  }

  // ---------- 신발 상세 · 관리 모달 (내 사진 등록 · 주력화 · 보정 · 기록 보기) ----------
  function openShoeManageModal(shoeId) {
    var R = rg();
    var shoe = findShoeById(shoeId);
    if (!R || typeof R.openModal !== 'function' || !shoe) return;

    normalizeAndRecalculateShoes();
    var life = getEffectiveLife(shoe);
    var cur = round1(shoe.currentMileage);
    var rem = round1(Math.max(0, life - cur));
    var pct = life > 0 ? Math.round((cur / life) * 100) : 0;
    var linked = getLinkedWorkouts(shoe.id);
    var spec = getShoeDesignSpec(shoe);

    var visualHtml = shoe.photoDataUrl
      ? '<img src="' + esc(shoe.photoDataUrl) + '" alt="' + esc(shoe.model) + '">'
      : renderDetailedShoeSvg(shoe, pct >= 100 ? '#FACC15' : '');

    var html = [
      '<div class="rg-sh-modal">',
      '  <div class="rg-sh-modal-hdr" style="justify-content:space-between;">',
      '    <div style="min-width:0;">',
      '      <h3 class="rg-sh-modal-title">' + esc(shoe.brand + ' ' + shoe.model) + '</h3>',
      '      <div class="rg-sh-modal-sub">' + esc(shoe.category || '데일리') + (shoe.nickname ? ' · ' + esc(shoe.nickname) : '') + ' · ' + cur.toFixed(1) + ' / ' + life + ' km (' + pct + '%)</div>',
      '    </div>',
      '    <button type="button" class="rg-sh-btn rg-sh-btn-ghost" style="padding:6px 10px;" id="rg-sh-mg-close">닫기</button>',
      '  </div>',
      '  <div class="rg-sh-preview-hero">',
      '    <div class="rg-sh-preview-hero-stage" id="rg-sh-mg-stage">' + visualHtml + '</div>',
      '    <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;">',
      '      <span style="color:rgba(255,255,255,0.72);font-weight:700;">' + esc(spec.brandEn) + ' · 착용 ' + linked.length + '회</span>',
      '      <span style="color:' + (pct >= 100 ? '#FACC15' : '#34D399') + ';font-weight:800;">' + (pct >= 100 ? '수명 도달 (은퇴 추천)' : '잔여 ' + rem.toFixed(1) + ' km') + '</span>',
      '    </div>',
      '  </div>',
      '  <div style="display:flex;gap:6px;">',
      '    <label class="rg-sh-btn rg-sh-btn-secondary" style="flex:1;padding:9px 10px;font-size:12px;cursor:pointer;">',
      '      📷 ' + (shoe.photoDataUrl ? '내 신발 사진 변경' : '내 실제 신발 사진 등록'),
      '      <input type="file" id="rg-sh-mg-photo" accept="image/*" style="display:none;">',
      '    </label>',
      shoe.photoDataUrl ? '    <button type="button" class="rg-sh-btn rg-sh-btn-ghost" id="rg-sh-mg-photo-del" style="padding:9px 10px;">기본 디자인</button>' : '',
      '  </div>',
      '  <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">',
      '    <button type="button" class="rg-sh-btn rg-sh-btn-primary" id="rg-sh-mg-share">' + (pct >= 100 ? '🏅 은퇴 카드 저장·공유' : '📸 자랑 카드 저장·공유') + '</button>',
      '    <button type="button" class="rg-sh-btn rg-sh-btn-secondary" id="rg-sh-mg-default">' + (shoe.isDefault ? '★ 주력화 지정됨' : '주력화 지정') + '</button>',
      '    <button type="button" class="rg-sh-btn rg-sh-btn-secondary" id="rg-sh-mg-adjust">거리 · 수명 보정</button>',
      '    <button type="button" class="rg-sh-btn rg-sh-btn-danger" id="rg-sh-mg-delete">신발 삭제</button>',
      '  </div>',
      '  <div class="rg-sh-history" style="margin-top:2px;max-height:190px;overflow-y:auto;">',
      '    <div style="font-size:12px;font-weight:800;color:var(--rg-muted,#6B7280);margin-bottom:2px;">연동된 러닝 기록 (' + linked.length + '건)</div>'
    ];

    if (!linked.length) {
      html.push('    <div style="font-size:12px;color:var(--rg-muted);text-align:center;padding:8px 0;">아직 이 신발로 연동된 러닝 기록이 없어요.</div>');
    } else {
      for (var k = 0; k < linked.length; k++) {
        var w = linked[k];
        html.push('    <div class="rg-sh-hist-row">');
        html.push('      <div style="min-width:0;">');
        html.push('        <div class="rg-sh-hist-title">' + esc(getWorkoutTitle(w)) + ' · ' + getWorkoutDist(w).toFixed(2) + ' km</div>');
        html.push('        <div class="rg-sh-hist-sub">' + esc(getWorkoutDate(w) || '-') + ' · ' + esc(getWorkoutPace(w)) + '</div>');
        html.push('      </div>');
        html.push('      <button type="button" class="rg-sh-btn rg-sh-btn-ghost" style="flex:none;padding:5px 9px;font-size:11px;" data-mg-pick-w="' + esc(w.id) + '">변경</button>');
        html.push('    </div>');
      }
    }
    html.push('  </div>');
    html.push('</div>');

    R.openModal(html.join(''));

    var closeBtn = document.getElementById('rg-sh-mg-close');
    if (closeBtn) closeBtn.onclick = function () { R.closeModal(); };

    var photoInput = document.getElementById('rg-sh-mg-photo');
    if (photoInput) {
      photoInput.onchange = function (e) {
        var f = e.target.files && e.target.files[0];
        if (!f) return;
        compressShoePhotoFile(f, function (dataUrl) {
          shoe.photoDataUrl = dataUrl;
          if (typeof R.save === 'function') R.save();
          render();
          openShoeManageModal(shoe.id);
          toast('📷 내 신발 사진이 신발장에 저장됐어요!');
        });
      };
    }

    var photoDel = document.getElementById('rg-sh-mg-photo-del');
    if (photoDel) {
      photoDel.onclick = function () {
        delete shoe.photoDataUrl;
        if (typeof R.save === 'function') R.save();
        render();
        openShoeManageModal(shoe.id);
        toast('브랜드 시그니처 디자인으로 돌아왔어요.');
      };
    }

    var shareBtn = document.getElementById('rg-sh-mg-share');
    if (shareBtn) shareBtn.onclick = function () { openShoeShareCardModal(shoe.id); };

    var defBtn = document.getElementById('rg-sh-mg-default');
    if (defBtn) defBtn.onclick = function () { setDefaultShoe(shoe.id); openShoeManageModal(shoe.id); };

    var adjBtn = document.getElementById('rg-sh-mg-adjust');
    if (adjBtn) adjBtn.onclick = function () { openAdjustMileageModal(shoe.id); };

    var delBtn = document.getElementById('rg-sh-mg-delete');
    if (delBtn) delBtn.onclick = function () { openDeleteShoeModal(shoe.id); };

    document.querySelectorAll('[data-mg-pick-w]').forEach(function (btn) {
      btn.onclick = function () {
        var w = findWorkoutById(btn.getAttribute('data-mg-pick-w'));
        if (w) openPostWorkoutShoeModal(w, { isChangeMode: true });
      };
    });
  }

  function openAdjustMileageModal(shoeId) {
    var R = rg();
    var shoe = findShoeById(shoeId);
    if (!R || !shoe) return;
    var linkedKm = sumLinkedMileage(shoe.id);
    var curKm = round1(shoe.currentMileage);
    var curLife = getEffectiveLife(shoe);

    var html = [
      '<div class="rg-sh-modal">',
      '  <div class="rg-sh-modal-hdr">',
      '    <div>',
      '      <h3 class="rg-sh-modal-title">마일리지 · 수명 보정</h3>',
      '      <div class="rg-sh-modal-sub">' + esc(shoe.brand + ' ' + shoe.model) + ' (연동 기록 ' + linkedKm.toFixed(1) + 'km)</div>',
      '    </div>',
      '  </div>',
      '  <div class="rg-sh-form-group">',
      '    <label class="rg-sh-form-lbl">현재 총 누적 거리 (km)</label>',
      '    <input type="number" step="0.1" min="0" class="rg-sh-input" id="rg-sh-adj-km" value="' + curKm + '">',
      '  </div>',
      '  <div class="rg-sh-form-group">',
      '    <label class="rg-sh-form-lbl">권장 교체 수명 (km · 비우면 체중 보정 자동)</label>',
      '    <input type="number" step="10" min="150" max="2000" class="rg-sh-input" id="rg-sh-adj-life" placeholder="자동 ' + curLife + 'km" value="' + (shoe.customLife || '') + '">',
      '  </div>',
      '  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:4px;">',
      '    <button type="button" class="rg-sh-btn rg-sh-btn-secondary" id="rg-sh-adj-cancel">취소</button>',
      '    <button type="button" class="rg-sh-btn rg-sh-btn-primary" id="rg-sh-adj-save">저장하기</button>',
      '  </div>',
      '</div>'
    ].join('');

    R.openModal(html);
    var cancelBtn = document.getElementById('rg-sh-adj-cancel');
    var saveBtn = document.getElementById('rg-sh-adj-save');
    if (cancelBtn) cancelBtn.onclick = function () { R.closeModal(); };
    if (saveBtn) {
      saveBtn.onclick = function () {
        var newTotal = Number(document.getElementById('rg-sh-adj-km').value);
        var customLifeRaw = document.getElementById('rg-sh-adj-life').value.trim();
        if (!isFinite(newTotal) || newTotal < 0) {
          toast('올바른 거리를 입력해 주세요.');
          return;
        }
        shoe.manualMileage = round2(newTotal - sumLinkedMileage(shoe.id));
        shoe.currentMileage = round2(Math.max(0, shoe.manualMileage + sumLinkedMileage(shoe.id)));
        if (customLifeRaw) {
          var cl = Math.round(Number(customLifeRaw));
          if (isFinite(cl) && cl >= 150) shoe.customLife = cl;
        } else {
          delete shoe.customLife;
        }
        shoe.maxMileage = getEffectiveLife(shoe);
        if (typeof R.save === 'function') R.save();
        emitShoeUpdated({ action: 'adjust', shoe: shoe });
        R.closeModal();
        render();
        toast('' + shoe.model + ' 마일리지(' + shoe.currentMileage.toFixed(1) + 'km) 반영 완료');
      };
    }
  }

  // ---------- 신발 자랑 / 은퇴식 카드 (1080x1350 PNG 저장 · 공유) ----------
  function parsePaceSecForShoe(w) {
    if (!w) return 0;
    if (w.avgPaceSec && isFinite(Number(w.avgPaceSec)) && Number(w.avgPaceSec) > 0) {
      return Math.round(Number(w.avgPaceSec));
    }
    var raw = String(w.avgPace || w.pace || '').trim();
    var m = raw.match(/(\d+)\s*[':분]\s*(\d{1,2})/);
    if (m) return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
    var dist = getWorkoutDist(w);
    var sec = Number(w.durationSec || w.duration || 0);
    if (dist > 0 && sec > 0) return Math.round(sec / dist);
    return 0;
  }

  function formatPaceQuote(sec) {
    if (!sec || !isFinite(sec) || sec <= 0) return '-';
    var s = Math.round(sec);
    var m = Math.floor(s / 60);
    var r = s % 60;
    return m + "'" + (r < 10 ? '0' : '') + r + '"';
  }

  function shoeRoundRect(ctx, x, y, w, h, r) {
    var rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  function drawVectorShoeArt(ctx, cx, cy, scale, accentColor, isLight) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    // Ambient glow behind shoe
    var glow = ctx.createRadialGradient(0, 10, 10, 0, 10, 175);
    glow.addColorStop(0, accentColor === '#FACC15' ? 'rgba(250,204,21,0.32)' : 'rgba(252,76,2,0.34)');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 10, 175, 0, Math.PI * 2);
    ctx.fill();

    // Ground shadow
    ctx.fillStyle = isLight ? 'rgba(15,23,42,0.14)' : 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.ellipse(0, 88, 170, 20, 0, 0, Math.PI * 2);
    ctx.fill();

    // Upper body
    ctx.beginPath();
    ctx.moveTo(-155, 22);
    ctx.bezierCurveTo(-110, 18, -76, -34, -36, -62);
    ctx.bezierCurveTo(-16, -74, 8, -50, 34, -32);
    ctx.bezierCurveTo(78, -4, 134, 4, 176, 22);
    ctx.bezierCurveTo(194, 30, 196, 52, 172, 58);
    ctx.lineTo(-142, 58);
    ctx.bezierCurveTo(-168, 58, -176, 26, -155, 22);
    ctx.closePath();
    ctx.fillStyle = isLight ? '#111827' : '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = isLight ? '#0F172A' : '#0F172A';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Thick high-stack foam midsole
    ctx.beginPath();
    ctx.moveTo(-160, 44);
    ctx.bezierCurveTo(-60, 58, 76, 62, 182, 44);
    ctx.bezierCurveTo(192, 56, 184, 74, 160, 78);
    ctx.lineTo(-146, 78);
    ctx.bezierCurveTo(-168, 78, -172, 56, -160, 44);
    ctx.closePath();
    ctx.fillStyle = accentColor;
    ctx.fill();

    // Speed stripes
    ctx.strokeStyle = isLight ? '#FFFFFF' : '#0F172A';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-54, -8);
    ctx.lineTo(54, 14);
    ctx.stroke();

    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(-34, -26);
    ctx.lineTo(36, -12);
    ctx.stroke();

    // Air pod circles
    ctx.fillStyle = 'rgba(15,23,42,0.28)';
    ctx.beginPath();
    ctx.arc(88, 62, 11, 0, Math.PI * 2);
    ctx.arc(124, 60, 9, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function exportShoeCardCanvas(canvas, shoe, cardMode, actionMode) {
    if (!canvas || !shoe) return;
    var safeModel = String(shoe.model || 'shoe').replace(/[^a-zA-Z0-9가-힣_-]+/g, '-').slice(0, 28);
    var filename = 'kkulrun-shoe-' + (cardMode === 'retire' ? 'retire-' : '') + safeModel + '.png';
    var life = getEffectiveLife(shoe);
    var curKm = round1(shoe.currentMileage);
    var shareText = cardMode === 'retire'
      ? ('🏅 ' + shoe.brand + ' ' + shoe.model + ' ' + curKm.toFixed(1) + 'km 은퇴 완료! 함께 달려줘서 고마웠어 #꿀런 #KKULRUN #러닝화은퇴')
      : ('👟 ' + shoe.brand + ' ' + shoe.model + ' 누적 ' + curKm.toFixed(1) + ' / ' + life + 'km 기록 중! #꿀런 #KKULRUN #슈오프');

    function blobToDataUrlLocal(blob) {
      return new Promise(function (resolve, reject) {
        var reader = new FileReader();
        reader.onloadend = function () { resolve(String(reader.result || '')); };
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
    }

    function sendNative(blob, mode) {
      var nat = window.RunnergizerNative;
      if (!nat) return Promise.resolve(false);
      return blobToDataUrlLocal(blob).then(function (dataUrl) {
        if (mode === 'share' && typeof nat.shareMediaDataUrl === 'function') {
          nat.shareMediaDataUrl(filename, 'image/png', dataUrl, shareText);
          return true;
        }
        if (typeof nat.beginMediaUpload === 'function' && typeof nat.appendMediaChunk === 'function' && typeof nat.finishMediaUpload === 'function') {
          var pureB64 = dataUrl.indexOf(',') !== -1 ? dataUrl.slice(dataUrl.indexOf(',') + 1) : dataUrl;
          var uid = nat.beginMediaUpload(filename, 'image/png');
          var chunk = 180000;
          for (var off = 0; off < pureB64.length; off += chunk) {
            nat.appendMediaChunk(uid, pureB64.slice(off, off + chunk));
          }
          nat.finishMediaUpload(uid, mode, shareText);
          return true;
        }
        if (mode === 'save' && typeof nat.saveMediaDataUrl === 'function') {
          nat.saveMediaDataUrl(filename, dataUrl);
          return true;
        }
        return false;
      });
    }

    canvas.toBlob(function (blob) {
      if (!blob) {
        toast('신발 카드 이미지 생성에 실패했어요.');
        return;
      }
      if (window.RunnergizerNative) {
        sendNative(blob, actionMode === 'share' ? 'share' : 'save').then(function (handled) {
          if (handled) return;
          fallbackWebSave(blob);
        }).catch(function () { fallbackWebSave(blob); });
        return;
      }
      if (actionMode === 'share' && navigator.share) {
        try {
          var file = new File([blob], filename, { type: 'image/png' });
          if (navigator.canShare && navigator.canShare({ files: [file] })) {
            navigator.share({ title: '꿀런(KKULRUN) 신발 카드', text: shareText, files: [file] })
              .then(function () { toast('신발 카드 공유 완료!'); })
              .catch(function (err) { if (!err || err.name !== 'AbortError') fallbackWebSave(blob); });
            return;
          }
        } catch (_) {}
      }
      fallbackWebSave(blob);
    }, 'image/png', 1.0);

    function fallbackWebSave(blob) {
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(function () {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }, 1000);
      if (actionMode === 'share' && navigator.clipboard) {
        navigator.clipboard.writeText(shareText).catch(function () {});
        toast('신발 카드 PNG 저장 + 공유 문구 복사 완료!');
      } else {
        toast('고화질 신발 카드 PNG(1080×1350) 저장 완료!');
      }
    }
  }

  function openShoeShareCardModal(shoeId) {
    var R = rg();
    var shoe = findShoeById(shoeId);
    if (!R || typeof R.openModal !== 'function' || !shoe) return;

    normalizeAndRecalculateShoes();
    var life = getEffectiveLife(shoe);
    var curKm = round1(shoe.currentMileage);
    var pct = life > 0 ? Math.round((curKm / life) * 100) : 0;
    var remKm = round1(Math.max(0, life - curKm));
    var linked = getLinkedWorkouts(shoe.id);

    var bestPaceSec = 0;
    var paceSum = 0;
    var paceCnt = 0;
    for (var i = 0; i < linked.length; i++) {
      var ps = parsePaceSecForShoe(linked[i]);
      if (ps > 0) {
        if (!bestPaceSec || ps < bestPaceSec) bestPaceSec = ps;
        paceSum += ps;
        paceCnt++;
      }
    }
    var avgPaceSec = paceCnt > 0 ? Math.round(paceSum / paceCnt) : 0;

    var cardState = {
      mode: pct >= 100 ? 'retire' : 'spec', // 'spec' | 'retire'
      theme: pct >= 100 ? 'gold' : 'dark',  // 'dark' | 'gold' | 'light'
      photoImg: null,
      svgImgNormal: null,
      svgImgRetire: null
    };

    function preloadShoeSvgToImg(forcedAccent, cb) {
      try {
        var svgStr = renderDetailedShoeSvg(shoe, forcedAccent);
        var dataUri = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgStr);
        var im = new Image();
        im.onload = function () { cb(im); };
        im.onerror = function () { cb(null); };
        im.src = dataUri;
      } catch (_) {
        cb(null);
      }
    }

    var html = [
      '<div class="rg-sh-modal">',
      '  <div class="rg-sh-modal-hdr" style="justify-content:space-between;">',
      '    <div>',
      '      <h3 class="rg-sh-modal-title">👟 신발 자랑 · 은퇴 카드</h3>',
      '      <div class="rg-sh-modal-sub">' + esc(shoe.brand + ' ' + shoe.model) + ' · ' + curKm.toFixed(1) + ' / ' + life + ' km</div>',
      '    </div>',
      '    <button type="button" class="rg-sh-btn rg-sh-btn-ghost" style="padding:6px 10px;" id="rg-sh-card-close">닫기</button>',
      '  </div>',
      '  <div class="rg-sh-card-stage"><canvas id="rg-sh-share-canvas" width="1080" height="1350"></canvas></div>',
      '  <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">',
      '    <button type="button" class="rg-sh-opt-btn ' + (cardState.mode === 'spec' ? 'active' : '') + '" data-sh-card-mode="spec">⚡ 마일리지 스펙표</button>',
      '    <button type="button" class="rg-sh-opt-btn ' + (cardState.mode === 'retire' ? 'active' : '') + '" data-sh-card-mode="retire">🏅 은퇴 졸업장</button>',
      '  </div>',
      '  <div class="rg-sh-opt-grid">',
      '    <button type="button" class="rg-sh-opt-btn ' + (cardState.theme === 'dark' ? 'active' : '') + '" data-sh-card-theme="dark">다크 카본</button>',
      '    <button type="button" class="rg-sh-opt-btn ' + (cardState.theme === 'gold' ? 'active' : '') + '" data-sh-card-theme="gold">골드 에디션</button>',
      '    <button type="button" class="rg-sh-opt-btn ' + (cardState.theme === 'light' ? 'active' : '') + '" data-sh-card-theme="light">클린 화이트</button>',
      '  </div>',
      '  <div style="display:flex;align-items:center;gap:6px;">',
      '    <label class="rg-sh-btn rg-sh-btn-secondary" style="flex:1;padding:9px 10px;font-size:12px;cursor:pointer;">',
      '      📷 ' + (shoe.photoDataUrl ? '내 신발 사진 변경' : '내 신발 사진 넣기 (신발장에도 저장)'),
      '      <input type="file" id="rg-sh-card-photo" accept="image/*" style="display:none;">',
      '    </label>',
      '    <button type="button" class="rg-sh-btn rg-sh-btn-ghost" id="rg-sh-card-photo-clear" style="display:' + (shoe.photoDataUrl ? 'inline-flex' : 'none') + ';padding:9px 10px;">기본 디자인</button>',
      '  </div>',
      '  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">',
      '    <button type="button" class="rg-sh-btn rg-sh-btn-primary" id="rg-sh-card-save">PNG 저장하기</button>',
      '    <button type="button" class="rg-sh-btn rg-sh-btn-secondary" style="background:#111827;color:#fff;border-color:#111827;" id="rg-sh-card-share">SNS 바로 공유</button>',
      '  </div>',
      '</div>'
    ].join('');

    R.openModal(html);

    function drawShoeCardCanvas() {
      var canvas = document.getElementById('rg-sh-share-canvas');
      if (!canvas) return;
      var ctx = canvas.getContext('2d');
      if (!ctx) return;

      var W = 1080;
      var H = 1350;
      var isRetire = cardState.mode === 'retire';
      var isLight = cardState.theme === 'light';
      var isGold = cardState.theme === 'gold';
      var sansFont = '"Montserrat", "Pretendard", "Noto Sans KR", sans-serif';

      var pal = isLight
        ? {
            bg1: '#FFFFFF', bg2: '#F1F5F9', ink: '#0F172A', sub: '#64748B',
            accent: isRetire ? '#D97706' : '#FC4C02',
            accent2: isRetire ? '#F59E0B' : '#FF8A00',
            cardBg: 'rgba(15,23,42,0.05)', cardBorder: 'rgba(15,23,42,0.12)',
            trackBg: 'rgba(15,23,42,0.1)'
          }
        : isGold
          ? {
              bg1: '#1C1508', bg2: '#0B0F17', ink: '#FFFFFF', sub: 'rgba(255,255,255,0.68)',
              accent: '#FACC15', accent2: '#F59E0B',
              cardBg: 'rgba(255,255,255,0.08)', cardBorder: 'rgba(250,204,21,0.34)',
              trackBg: 'rgba(255,255,255,0.14)'
            }
          : {
              bg1: '#0B0F17', bg2: '#1E293B', ink: '#FFFFFF', sub: 'rgba(255,255,255,0.68)',
              accent: isRetire ? '#FACC15' : '#FC4C02',
              accent2: isRetire ? '#F59E0B' : '#FF9F1C',
              cardBg: 'rgba(255,255,255,0.07)', cardBorder: 'rgba(255,255,255,0.14)',
              trackBg: 'rgba(255,255,255,0.15)'
            };

      // Background
      var grad = ctx.createLinearGradient(0, 0, W, H);
      grad.addColorStop(0, pal.bg1);
      grad.addColorStop(1, pal.bg2);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      // Decorative radial glow
      var rad = ctx.createRadialGradient(W * 0.82, H * 0.14, 30, W * 0.82, H * 0.14, 540);
      rad.addColorStop(0, isGold || isRetire ? 'rgba(250,204,21,0.22)' : 'rgba(252,76,2,0.24)');
      rad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rad;
      ctx.fillRect(0, 0, W, H);

      // Outer subtle border frame
      shoeRoundRect(ctx, 36, 36, W - 72, H - 72, 44);
      ctx.strokeStyle = pal.cardBorder;
      ctx.lineWidth = 3;
      ctx.stroke();

      // Header row
      ctx.textAlign = 'left';
      ctx.fillStyle = pal.accent;
      ctx.font = '900 30px ' + sansFont;
      ctx.fillText(isRetire ? '🏅 SHOE GRADUATION' : '👟 SHOE ARCHIVE', 84, 118);

      // Category pill
      var catText = String(shoe.category || '데일리');
      ctx.font = '800 24px ' + sansFont;
      var catW = ctx.measureText(catText).width + 44;
      shoeRoundRect(ctx, W - 84 - catW, 84, catW, 48, 24);
      ctx.fillStyle = pal.cardBg;
      ctx.fill();
      ctx.strokeStyle = pal.cardBorder;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.fillStyle = pal.ink;
      ctx.fillText(catText, W - 84 - catW / 2, 117);

      // Brand + Model Title
      ctx.textAlign = 'left';
      ctx.fillStyle = pal.sub;
      ctx.font = '800 30px ' + sansFont;
      ctx.fillText(String(shoe.brand || 'RUNNING SHOE').toUpperCase(), 84, 194);

      ctx.fillStyle = pal.ink;
      var modelName = String(shoe.model || '러닝화');
      var titleSize = modelName.length > 15 ? 52 : 64;
      ctx.font = '900 ' + titleSize + 'px ' + sansFont;
      ctx.fillText(modelName.slice(0, 22), 84, 266);

      if (shoe.nickname) {
        ctx.fillStyle = pal.accent;
        ctx.font = '700 28px ' + sansFont;
        ctx.fillText('"' + String(shoe.nickname).slice(0, 24) + '"', 84, 312);
      }

      // Visual Center Stage (Photo or Stylized Running Shoe)
      var stageX = 84;
      var stageY = shoe.nickname ? 344 : 316;
      var stageW = W - 168;
      var stageH = 420;
      ctx.save();
      shoeRoundRect(ctx, stageX, stageY, stageW, stageH, 34);
      ctx.fillStyle = pal.cardBg;
      ctx.fill();
      ctx.clip();

      if (cardState.photoImg) {
        var img = cardState.photoImg;
        var scaleCover = Math.max(stageW / img.width, stageH / img.height);
        var dw = img.width * scaleCover;
        var dh = img.height * scaleCover;
        ctx.drawImage(img, stageX + (stageW - dw) / 2, stageY + (stageH - dh) / 2, dw, dh);
        var scrim = ctx.createLinearGradient(0, stageY + stageH * 0.55, 0, stageY + stageH);
        scrim.addColorStop(0, 'rgba(0,0,0,0)');
        scrim.addColorStop(1, 'rgba(0,0,0,0.45)');
        ctx.fillStyle = scrim;
        ctx.fillRect(stageX, stageY, stageW, stageH);
      } else {
        var svgImg = isRetire ? cardState.svgImgRetire : cardState.svgImgNormal;
        if (svgImg && svgImg.width > 0) {
          var targetW = stageW * 0.86;
          var targetH = targetW * (138 / 280);
          ctx.drawImage(svgImg, stageX + (stageW - targetW) / 2, stageY + (stageH - targetH) / 2, targetW, targetH);
        } else {
          drawVectorShoeArt(ctx, W / 2, stageY + stageH / 2 + 10, 1.85, pal.accent, isLight);
        }
      }
      ctx.restore();

      shoeRoundRect(ctx, stageX, stageY, stageW, stageH, 34);
      ctx.strokeStyle = pal.cardBorder;
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // RETIRED stamp when in retirement mode
      if (isRetire) {
        ctx.save();
        ctx.translate(stageX + stageW - 148, stageY + 76);
        ctx.rotate(-0.14);
        shoeRoundRect(ctx, -124, -34, 248, 68, 16);
        ctx.fillStyle = '#FACC15';
        ctx.fill();
        ctx.fillStyle = '#111827';
        ctx.font = '900 30px ' + sansFont;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('RETIRED ' + Math.round(curKm) + 'K', 0, 2);
        ctx.restore();
        ctx.textBaseline = 'alphabetic';
      }

      // Mileage Hero & Progress Bar
      var mileY = stageY + stageH + 74;
      ctx.textAlign = 'left';
      ctx.fillStyle = pal.sub;
      ctx.font = '800 26px ' + sansFont;
      ctx.fillText('누적 마일리지', 84, mileY);

      ctx.textAlign = 'right';
      ctx.fillStyle = pal.accent;
      ctx.font = '900 34px ' + sansFont;
      ctx.fillText(curKm.toFixed(1) + ' / ' + life + ' km (' + pct + '%)', W - 84, mileY);

      var barY = mileY + 26;
      var barW = W - 168;
      var barH = 30;
      shoeRoundRect(ctx, 84, barY, barW, barH, 15);
      ctx.fillStyle = pal.trackBg;
      ctx.fill();

      var fillPct = Math.max(0.04, Math.min(1, life > 0 ? curKm / life : 0));
      var fillW = Math.max(30, barW * fillPct);
      var barGrad = ctx.createLinearGradient(84, barY, 84 + fillW, barY);
      barGrad.addColorStop(0, pal.accent);
      barGrad.addColorStop(1, pal.accent2);
      shoeRoundRect(ctx, 84, barY, fillW, barH, 15);
      ctx.fillStyle = barGrad;
      ctx.fill();

      // 3-Column Stats Cards
      var statY = barY + 64;
      var gap = 22;
      var boxW = (W - 168 - gap * 2) / 3;
      var boxH = 152;
      var stats = [
        { lbl: '함께 뛴 날', val: linked.length + '회', color: pal.ink },
        { lbl: '최고 페이스', val: formatPaceQuote(bestPaceSec), color: pal.ink },
        isRetire
          ? { lbl: '평균 페이스', val: formatPaceQuote(avgPaceSec), color: pal.accent }
          : { lbl: '남은 수명', val: remKm > 0 ? remKm.toFixed(0) + 'km' : '교체 시기', color: remKm > 0 ? '#10B981' : '#EF4444' }
      ];

      for (var sIdx = 0; sIdx < stats.length; sIdx++) {
        var bx = 84 + sIdx * (boxW + gap);
        shoeRoundRect(ctx, bx, statY, boxW, boxH, 26);
        ctx.fillStyle = pal.cardBg;
        ctx.fill();
        ctx.strokeStyle = pal.cardBorder;
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.fillStyle = pal.sub;
        ctx.font = '700 24px ' + sansFont;
        ctx.fillText(stats[sIdx].lbl, bx + boxW / 2, statY + 56);

        ctx.fillStyle = stats[sIdx].color;
        ctx.font = '900 42px ' + sansFont;
        ctx.fillText(stats[sIdx].val, bx + boxW / 2, statY + 114);
      }

      // Footer message & KKULRUN watermark
      var footY = H - 122;
      ctx.strokeStyle = pal.cardBorder;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(84, footY - 40);
      ctx.lineTo(W - 84, footY - 40);
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = pal.ink;
      ctx.font = '800 30px ' + sansFont;
      var msg = isRetire
        ? ('"함께 달린 ' + curKm.toFixed(1) + 'km, 고마웠어 내 신발!" ⚡')
        : ('오늘도 내 페이스로 꿀런 · ⚡ KKULRUN');
      ctx.fillText(msg, W / 2, footY + 6);

      ctx.fillStyle = pal.sub;
      ctx.font = '700 22px ' + sansFont;
      ctx.fillText('#꿀런  #KKULRUN  #' + String(shoe.brand || '러닝화').replace(/\s+/g, '') + '  #슈오프', W / 2, footY + 46);
    }

    drawShoeCardCanvas();
    preloadShoeSvgToImg('', function (im) {
      if (im) { cardState.svgImgNormal = im; drawShoeCardCanvas(); }
    });
    preloadShoeSvgToImg('#FACC15', function (im) {
      if (im) { cardState.svgImgRetire = im; drawShoeCardCanvas(); }
    });
    if (shoe.photoDataUrl) {
      var savedImg = new Image();
      savedImg.onload = function () {
        cardState.photoImg = savedImg;
        drawShoeCardCanvas();
      };
      savedImg.src = shoe.photoDataUrl;
    }

    var closeBtn = document.getElementById('rg-sh-card-close');
    if (closeBtn) closeBtn.onclick = function () { R.closeModal(); };

    document.querySelectorAll('[data-sh-card-mode]').forEach(function (btn) {
      btn.onclick = function () {
        cardState.mode = btn.getAttribute('data-sh-card-mode') || 'spec';
        document.querySelectorAll('[data-sh-card-mode]').forEach(function (b) {
          b.classList.toggle('active', b === btn);
        });
        drawShoeCardCanvas();
      };
    });

    document.querySelectorAll('[data-sh-card-theme]').forEach(function (btn) {
      btn.onclick = function () {
        cardState.theme = btn.getAttribute('data-sh-card-theme') || 'dark';
        document.querySelectorAll('[data-sh-card-theme]').forEach(function (b) {
          b.classList.toggle('active', b === btn);
        });
        drawShoeCardCanvas();
      };
    });

    var photoInput = document.getElementById('rg-sh-card-photo');
    var photoClear = document.getElementById('rg-sh-card-photo-clear');
    if (photoInput) {
      photoInput.onchange = function (e) {
        var file = e.target.files && e.target.files[0];
        if (!file) return;
        compressShoePhotoFile(file, function (dataUrl, img) {
          shoe.photoDataUrl = dataUrl;
          cardState.photoImg = img;
          if (typeof R.save === 'function') R.save();
          render();
          if (photoClear) photoClear.style.display = 'inline-flex';
          drawShoeCardCanvas();
          toast('📷 내 신발 사진이 카드와 신발장에 저장됐어요!');
        });
      };
    }
    if (photoClear) {
      photoClear.onclick = function () {
        delete shoe.photoDataUrl;
        cardState.photoImg = null;
        if (photoInput) photoInput.value = '';
        if (typeof R.save === 'function') R.save();
        render();
        photoClear.style.display = 'none';
        drawShoeCardCanvas();
        toast('브랜드 시그니처 디자인으로 돌아왔어요.');
      };
    }

    var saveBtn = document.getElementById('rg-sh-card-save');
    if (saveBtn) {
      saveBtn.onclick = function () {
        exportShoeCardCanvas(document.getElementById('rg-sh-share-canvas'), shoe, cardState.mode, 'save');
      };
    }
    var shareBtn = document.getElementById('rg-sh-card-share');
    if (shareBtn) {
      shareBtn.onclick = function () {
        exportShoeCardCanvas(document.getElementById('rg-sh-share-canvas'), shoe, cardState.mode, 'share');
      };
    }
  }

  function openDeleteShoeModal(shoeId) {
    var R = rg();
    var shoe = findShoeById(shoeId);
    if (!R || !shoe) return;
    var linked = getLinkedWorkouts(shoe.id);

    var html = [
      '<div class="rg-sh-modal">',
      '  <div>',
      '    <h3 class="rg-sh-modal-title">신발을 삭제할까요?</h3>',
      '    <div class="rg-sh-modal-sub" style="margin-top:6px;"><strong>' + esc(shoe.brand + ' ' + shoe.model) + '</strong> (' + round1(shoe.currentMileage).toFixed(1) + 'km)</div>',
      linked.length ? '    <div class="rg-sh-modal-sub">연결된 러닝 기록 ' + linked.length + '건은 삭제되지 않고 미지정으로 남아요.</div>' : '',
      '  </div>',
      '  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:4px;">',
      '    <button type="button" class="rg-sh-btn rg-sh-btn-secondary" id="rg-sh-del-cancel">취소</button>',
      '    <button type="button" class="rg-sh-btn rg-sh-btn-primary" style="background:#EF4444;box-shadow:none;" id="rg-sh-del-confirm">삭제</button>',
      '  </div>',
      '</div>'
    ].join('');

    R.openModal(html);
    var cancelBtn = document.getElementById('rg-sh-del-cancel');
    var confirmBtn = document.getElementById('rg-sh-del-confirm');
    if (cancelBtn) cancelBtn.onclick = function () { R.closeModal(); };
    if (confirmBtn) {
      confirmBtn.onclick = function () {
        var shoes = getStateShoes();
        R.state.shoes = shoes.filter(function (s) { return String(s.id) !== String(shoeId); });
        var workouts = getStateWorkouts();
        for (var i = 0; i < workouts.length; i++) {
          if (workouts[i] && String(workouts[i].shoeId) === String(shoeId)) {
            workouts[i].shoeId = null;
            workouts[i].shoeName = '';
          }
        }
        normalizeAndRecalculateShoes();
        if (typeof R.save === 'function') R.save();
        emitShoeUpdated({ action: 'delete', shoeId: shoeId });
        R.closeModal();
        render();
        toast('' + shoe.model + ' 삭제 완료');
      };
    }
  }

  // ---------- 신발 추가 모달 (카탈로그 검색 + 직접 입력) ----------
  function openAddShoeModal(preselectedCatalogItem, opts) {
    var R = rg();
    if (!R || typeof R.openModal !== 'function') return;
    opts = opts || {};

    var selectedItem = preselectedCatalogItem || catalog[0];
    var isCustom = !!opts.customMode;
    var pendingWorkout = opts.pendingWorkout || null;
    var modalBrand = selectedItem ? selectedItem.brand : '전체';
    var modalQuery = '';
    var weightAdj = getWeightAdjustment();
    var draftPhotoDataUrl = '';

    function buildModalListHtml() {
      var filtered = catalog.filter(function (item) {
        if (modalBrand !== '전체' && item.brand !== modalBrand) return false;
        return matchesShoeQuery(item, modalQuery);
      }).slice(0, 50);

      if (!filtered.length) {
        return '<div style="font-size:12px;color:var(--text-muted,#64748B);text-align:center;padding:12px;">검색 결과 없음 — 직접 입력 탭을 이용하세요.</div>';
      }
      var listHtml = [];
      for (var i = 0; i < filtered.length; i++) {
        var it = filtered[i];
        var active = selectedItem && selectedItem.id === it.id;
        listHtml.push('    <button type="button" class="rg-sh-catalog-opt ' + (active ? 'selected' : '') + '" data-m-cat-id="' + esc(it.id) + '">');
        listHtml.push('      <div class="rg-sh-thumb-box" style="width:62px;height:42px;">' + renderDetailedShoeSvg(it) + '</div>');
        listHtml.push('      <div style="min-width:0;flex:1;">');
        listHtml.push('        <div style="font-size:13px;font-weight:800;color:var(--text,#111827);">' + esc(it.brand + ' ' + it.model) + (it.releaseTag === '2026 NEW' ? ' <span style="color:#FC4C02;font-size:10px;">NEW</span>' : '') + '</div>');
        listHtml.push('        <div style="font-size:11px;color:var(--text-muted,#64748B);">' + esc(it.category) + ' · 권장 ' + getCatalogEffectiveLife(it) + 'km</div>');
        listHtml.push('      </div>');
        listHtml.push('      <span style="font-size:11.5px;font-weight:800;color:' + (active ? '#FC4C02' : 'var(--text-muted,#94A3B8)') + ';flex-shrink:0;">' + (active ? '선택됨' : '선택') + '</span>');
        listHtml.push('    </button>');
      }
      return listHtml.join('');
    }

    function renderModalBody() {
      var defaultAdjusted = selectedItem ? getCatalogEffectiveLife(selectedItem) : Math.round(650 * weightAdj.factor);
      var previewTarget = isCustom
        ? { brand: '나이키', model: '내 러닝화', category: '데일리' }
        : (selectedItem || { brand: '나이키', model: '러닝화', category: '데일리' });
      var previewVisual = draftPhotoDataUrl
        ? '<img src="' + esc(draftPhotoDataUrl) + '" alt="내 신발">'
        : renderDetailedShoeSvg(previewTarget);

      var html = [];
      html.push('<div class="rg-sh-modal">');
      html.push('  <div class="rg-sh-modal-hdr">');
      html.push('    <img class="rg-sh-mascot" style="width:44px;height:44px;" src="' + esc(getMascotSrc()) + '" alt="신발" onerror="this.style.display=\'none\'">');
      html.push('    <div>');
      html.push('      <h3 class="rg-sh-modal-title">새 러닝화 추가</h3>');
      html.push('      <div class="rg-sh-modal-sub">' + (pendingWorkout ? '등록 즉시 오늘 ' + getWorkoutDist(pendingWorkout).toFixed(2) + 'km가 적립돼요!' : '글로벌 ' + catalog.length + '종 DB · ' + weightAdj.deltaText) + '</div>');
      html.push('    </div>');
      html.push('  </div>');

      html.push('  <div class="rg-sh-seg">');
      html.push('    <button type="button" class="rg-sh-seg-btn ' + (!isCustom ? 'active' : '') + '" id="rg-sh-mode-cat">카탈로그 선택</button>');
      html.push('    <button type="button" class="rg-sh-seg-btn ' + (isCustom ? 'active' : '') + '" id="rg-sh-mode-custom">직접 입력</button>');
      html.push('  </div>');

      // 실시간 선택 신발 디자인 미리보기 박스
      html.push('  <div class="rg-sh-preview-hero">');
      html.push('    <div class="rg-sh-preview-hero-stage" id="rg-sh-add-preview-stage">' + previewVisual + '</div>');
      html.push('    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:12px;">');
      html.push('      <span style="font-weight:800;color:#FFFFFF;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" id="rg-sh-add-preview-label">' + (!isCustom && selectedItem ? esc(selectedItem.brand + ' ' + selectedItem.model) : '직접 입력 러닝화') + '</span>');
      html.push('      <label style="color:#FF8A00;font-weight:800;cursor:pointer;flex-shrink:0;">📷 ' + (draftPhotoDataUrl ? '사진 변경' : '내 사진') + '<input type="file" id="rg-sh-add-photo" accept="image/*" style="display:none;"></label>');
      html.push('    </div>');
      html.push('  </div>');

      if (!isCustom) {
        html.push('  <input type="search" class="rg-sh-input" id="rg-sh-m-search" placeholder="모델명 검색 (예: 하이퍼부스트, 알파플라이 4, 보스턴 13)" value="' + esc(modalQuery) + '">');
        html.push('  <div class="rg-sh-chips" id="rg-sh-m-brands">');
        var brList = ['전체'].concat(BRANDS);
        for (var b = 0; b < brList.length; b++) {
          html.push('<button type="button" class="rg-sh-chip ' + (modalBrand === brList[b] ? 'active' : '') + '" data-m-brand="' + esc(brList[b]) + '">' + esc(brList[b]) + '</button>');
        }
        html.push('  </div>');

        html.push('  <div class="rg-sh-catalog-mini" id="rg-sh-m-list">');
        html.push(buildModalListHtml());
        html.push('  </div>');
      } else {
        html.push('  <div style="display:grid;grid-template-columns:1fr 1.4fr;gap:8px;">');
        html.push('    <div class="rg-sh-form-group"><label class="rg-sh-form-lbl">브랜드</label><input type="text" class="rg-sh-input" id="rg-sh-c-brand" placeholder="예: 나이키"></div>');
        html.push('    <div class="rg-sh-form-group"><label class="rg-sh-form-lbl">모델명</label><input type="text" class="rg-sh-input" id="rg-sh-c-model" placeholder="예: 알파플라이 4"></div>');
        html.push('  </div>');
        html.push('  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">');
        html.push('    <div class="rg-sh-form-group"><label class="rg-sh-form-lbl">용도</label><select class="rg-sh-select" id="rg-sh-c-cat">' + CATEGORIES.map(function (c) { return '<option value="' + esc(c) + '">' + esc(c) + '</option>'; }).join('') + '</select></div>');
        html.push('    <div class="rg-sh-form-group"><label class="rg-sh-form-lbl">기본 수명(km)</label><input type="number" class="rg-sh-input" id="rg-sh-c-life" value="650" min="150" max="1500"></div>');
        html.push('  </div>');
      }

      html.push('  <div style="display:grid;grid-template-columns:1.2fr 1fr;gap:8px;">');
      html.push('    <div class="rg-sh-form-group"><label class="rg-sh-form-lbl">별칭 / 컬러 (선택)</label><input type="text" class="rg-sh-input" id="rg-sh-add-nick" placeholder="예: 대회용 오렌지"></div>');
      html.push('    <div class="rg-sh-form-group"><label class="rg-sh-form-lbl">기존 주행거리 (km)</label><input type="number" step="0.1" min="0" class="rg-sh-input" id="rg-sh-add-init" value="0"></div>');
      html.push('  </div>');

      if (!isCustom && selectedItem) {
        html.push('  <div style="font-size:11.5px;color:var(--text-muted,#64748B);background:var(--bg-soft,rgba(15,23,42,0.04));padding:9px 11px;border-radius:10px;">');
        html.push('    선택 모델: <strong style="color:var(--text,#111827);">' + esc(selectedItem.brand + ' ' + selectedItem.model) + '</strong> · 권장 수명 <strong style="color:#FC4C02;">' + defaultAdjusted + 'km</strong>');
        html.push('  </div>');
      }

      html.push('  <label style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:700;cursor:pointer;">');
      html.push('    <input type="checkbox" id="rg-sh-add-default" ' + (getStateShoes().length === 0 ? 'checked' : '') + '> 기본 신발로 지정');
      html.push('  </label>');

      html.push('  <div style="display:grid;grid-template-columns:1fr 1.6fr;gap:8px;">');
      html.push('    <button type="button" class="rg-sh-btn rg-sh-btn-secondary" id="rg-sh-add-cancel">취소</button>');
      html.push('    <button type="button" class="rg-sh-btn rg-sh-btn-primary" id="rg-sh-add-submit">' + (pendingWorkout ? '등록하고 마일리지 적립' : '신발장에 추가') + '</button>');
      html.push('  </div>');
      html.push('</div>');

      R.openModal(html.join(''));
      bindModalEvents();
    }

    function bindModalEvents() {
      var modeCat = document.getElementById('rg-sh-mode-cat');
      var modeCus = document.getElementById('rg-sh-mode-custom');
      if (modeCat) modeCat.onclick = function () { isCustom = false; renderModalBody(); };
      if (modeCus) modeCus.onclick = function () { isCustom = true; renderModalBody(); };

      var mSearch = document.getElementById('rg-sh-m-search');
      if (mSearch) {
        var updateModalList = function () {
          modalQuery = mSearch.value || '';
          var listBox = document.getElementById('rg-sh-m-list');
          if (listBox) listBox.innerHTML = buildModalListHtml();
        };
        mSearch.addEventListener('input', updateModalList);
        mSearch.addEventListener('compositionend', updateModalList);
      }

      var mBrands = document.getElementById('rg-sh-m-brands');
      if (mBrands) {
        mBrands.onclick = function (e) {
          var b = e.target.closest('[data-m-brand]');
          if (!b) return;
          modalBrand = b.getAttribute('data-m-brand');
          renderModalBody();
        };
      }

      var mList = document.getElementById('rg-sh-m-list');
      if (mList) {
        mList.onclick = function (e) {
          var opt = e.target.closest('[data-m-cat-id]');
          if (!opt) return;
          var id = opt.getAttribute('data-m-cat-id');
          selectedItem = catalog.find(function (c) { return String(c.id) === String(id); }) || selectedItem;
          renderModalBody();
        };
      }

      var addPhotoEl = document.getElementById('rg-sh-add-photo');
      if (addPhotoEl) {
        addPhotoEl.onchange = function (e) {
          var f = e.target.files && e.target.files[0];
          if (!f) return;
          compressShoePhotoFile(f, function (dataUrl) {
            draftPhotoDataUrl = dataUrl;
            var stg = document.getElementById('rg-sh-add-preview-stage');
            if (stg) stg.innerHTML = '<img src="' + esc(dataUrl) + '" alt="내 신발">';
            toast('📷 내 신발 사진이 적용됐어요!');
          });
        };
      }

      if (isCustom) {
        var cBrand = document.getElementById('rg-sh-c-brand');
        var cModel = document.getElementById('rg-sh-c-model');
        var cCat = document.getElementById('rg-sh-c-cat');
        var syncCustomPreview = function () {
          if (draftPhotoDataUrl) return;
          var stg = document.getElementById('rg-sh-add-preview-stage');
          var lbl = document.getElementById('rg-sh-add-preview-label');
          var bVal = cBrand ? cBrand.value.trim() : '';
          var mVal = cModel ? cModel.value.trim() : '';
          var catVal = cCat ? cCat.value : '데일리';
          if (stg) stg.innerHTML = renderDetailedShoeSvg({ brand: bVal, model: mVal, category: catVal });
          if (lbl) lbl.textContent = (bVal || mVal) ? (bVal + ' ' + mVal).trim() : '직접 입력 러닝화';
        };
        if (cBrand) cBrand.addEventListener('input', syncCustomPreview);
        if (cModel) cModel.addEventListener('input', syncCustomPreview);
        if (cCat) cCat.addEventListener('change', syncCustomPreview);
      }

      var cancelBtn = document.getElementById('rg-sh-add-cancel');
      if (cancelBtn) cancelBtn.onclick = function () { R.closeModal(); };

      var submitBtn = document.getElementById('rg-sh-add-submit');
      if (submitBtn) {
        submitBtn.onclick = function () {
          var brand, model, category, baseLife, releaseTag, note;
          if (isCustom) {
            brand = (document.getElementById('rg-sh-c-brand').value || '').trim();
            model = (document.getElementById('rg-sh-c-model').value || '').trim();
            category = document.getElementById('rg-sh-c-cat').value || '데일리';
            baseLife = Number(document.getElementById('rg-sh-c-life').value) || 650;
            releaseTag = '인기';
            note = '';
            if (!brand || !model) {
              toast('브랜드와 모델명을 입력해 주세요.');
              return;
            }
          } else {
            if (!selectedItem) {
              toast('신발 모델을 선택해 주세요.');
              return;
            }
            brand = selectedItem.brand;
            model = selectedItem.model;
            category = selectedItem.category;
            baseLife = selectedItem.defaultLife;
            releaseTag = selectedItem.releaseTag;
            note = selectedItem.note || '';
          }

          var nickname = (document.getElementById('rg-sh-add-nick').value || '').trim();
          var initKm = Math.max(0, Number(document.getElementById('rg-sh-add-init').value) || 0);
          var makeDefault = !!document.getElementById('rg-sh-add-default').checked;

          var shoes = getStateShoes();
          if (makeDefault) {
            for (var i = 0; i < shoes.length; i++) shoes[i].isDefault = false;
          }

          var newShoe = {
            id: 'shoe_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
            brand: brand,
            model: model,
            nickname: nickname,
            category: category,
            baseLife: Math.round(baseLife),
            defaultLife: Math.round(baseLife),
            releaseTag: releaseTag,
            note: note,
            manualMileage: round2(initKm),
            currentMileage: round2(initKm),
            isDefault: makeDefault || shoes.length === 0,
            addedAt: new Date().toISOString()
          };
          if (draftPhotoDataUrl) newShoe.photoDataUrl = draftPhotoDataUrl;
          newShoe.maxMileage = getEffectiveLife(newShoe);

          shoes.unshift(newShoe);
          if (typeof R.save === 'function') R.save();
          emitShoeUpdated({ action: 'add', shoe: newShoe });
          R.closeModal();

          if (pendingWorkout) {
            assignWorkoutShoe(pendingWorkout, newShoe.id);
          } else {
            uiState.view = 'closet';
            render();
            toast('' + brand + ' ' + model + ' 신발장에 추가 완료!');
          }
        };
      }
    }

    renderModalBody();
  }

  // ---------- 핵심 연동: 운동 종료 직후 신발 즉시 선택 팝업 ----------
  function openPostWorkoutShoeModal(workout, opts) {
    var R = rg();
    if (!R || typeof R.openModal !== 'function' || !workout) return;
    opts = opts || {};

    normalizeAndRecalculateShoes();
    var shoes = getStateShoes();
    var dist = getWorkoutDist(workout);
    var dateStr = getWorkoutDate(workout) || '오늘';
    var paceStr = getWorkoutPace(workout);
    var currentShoeId = workout.shoeId ? String(workout.shoeId) : null;

    var html = [];
    html.push('<div class="rg-sh-modal">');
    html.push('  <div class="rg-sh-modal-hdr">');
    html.push('    <img class="rg-sh-mascot" src="' + esc(getMascotSrc()) + '" alt="신발 선택" onerror="this.style.display=\'none\'">');
    html.push('    <div style="flex:1;min-width:0;">');
    html.push('      <div style="display:inline-block;font-size:11px;font-weight:800;color:#FC4C02;background:rgba(252,76,2,0.12);padding:3px 8px;border-radius:999px;margin-bottom:4px;">' + (opts.isChangeMode ? '러닝화 변경' : '러닝 동기화 완료!') + '</div>');
    html.push('      <h3 class="rg-sh-modal-title">오늘 뛴 <span style="color:#FC4C02;">' + dist.toFixed(2) + ' km</span>, 어떤 신발을 신으셨나요?</h3>');
    html.push('      <div class="rg-sh-modal-sub">' + esc(getWorkoutTitle(workout)) + ' · ' + esc(dateStr) + ' · 페이스 ' + esc(paceStr) + '</div>');
    html.push('    </div>');
    html.push('  </div>');

    if (!shoes.length) {
      html.push('  <div style="text-align:center;padding:18px 12px;background:var(--bg-soft,rgba(15,23,42,0.04));border-radius:14px;">');
      html.push('    <div style="font-size:14px;font-weight:800;margin-bottom:5px;">아직 등록된 러닝화가 없어요</div>');
      html.push('    <div style="font-size:12px;color:var(--text-muted,#64748B);margin-bottom:12px;">신발을 등록하면 방금 뛴 ' + dist.toFixed(2) + 'km가 바로 누적돼요!</div>');
      html.push('    <button type="button" class="rg-sh-btn rg-sh-btn-primary" style="width:100%;" id="rg-sh-pick-add-first">+ 첫 신발 등록하고 마일리지 적립</button>');
      html.push('  </div>');
      html.push('  <button type="button" class="rg-sh-btn rg-sh-btn-secondary" id="rg-sh-pick-later">나중에 등록할게요</button>');
    } else {
      var sorted = shoes.slice().sort(function (a, b) {
        if (currentShoeId && String(a.id) === currentShoeId) return -1;
        if (currentShoeId && String(b.id) === currentShoeId) return 1;
        return (b.isDefault ? 1 : 0) - (a.isDefault ? 1 : 0);
      });

      html.push('  <div class="rg-sh-pick-list" id="rg-sh-pick-list">');
      for (var i = 0; i < sorted.length; i++) {
        var s = sorted[i];
        var isCurrent = currentShoeId && String(s.id) === currentShoeId;
        var life = getEffectiveLife(s);
        var curKm = round1(s.currentMileage);
        var nextKm = isCurrent ? curKm : round1(curKm + dist);
        var nextPct = life > 0 ? Math.round((nextKm / life) * 100) : 0;
        var barClass = nextPct >= 100 ? 'danger' : (nextPct >= 85 ? 'warn' : '');

        html.push('    <button type="button" class="rg-sh-pick-item ' + (s.isDefault || isCurrent ? 'is-default' : '') + '" data-pick-shoe-id="' + esc(s.id) + '">');
        html.push('      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">');
        html.push('        <div class="rg-sh-thumb-box" style="width:62px;height:42px;">' + (s.photoDataUrl ? '<img src="' + esc(s.photoDataUrl) + '" alt="' + esc(s.model) + '">' : renderDetailedShoeSvg(s)) + '</div>');
        html.push('        <div style="min-width:0;flex:1;">');
        html.push('          <div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:3px;">');
        if (isCurrent) html.push('<span class="rg-sh-badge rg-sh-badge-default">현재 연결됨</span>');
        else if (s.isDefault) html.push('<span class="rg-sh-badge rg-sh-badge-default">주력화</span>');
        html.push('            <span class="rg-sh-badge rg-sh-badge-brand">' + esc(s.brand) + '</span>');
        html.push('            <span class="rg-sh-badge rg-sh-badge-cat">' + esc(s.category) + '</span>');
        html.push('          </div>');
        html.push('          <div style="font-size:15px;font-weight:800;color:var(--text,#111827);">' + esc(s.model) + (s.nickname ? ' <span style="font-weight:600;font-size:12px;color:var(--text-muted,#64748B);">(' + esc(s.nickname) + ')</span>' : '') + '</div>');
        html.push('        </div>');
        html.push('        <div style="text-align:right;flex-shrink:0;">');
        html.push('          <div style="font-size:13px;font-weight:900;color:#FC4C02;">' + (isCurrent ? curKm.toFixed(1) + ' km' : '+' + dist.toFixed(2) + ' km') + '</div>');
        html.push('          <div style="font-size:11px;color:var(--text-muted,#64748B);">' + curKm.toFixed(1) + (isCurrent ? '' : ' → ' + nextKm.toFixed(1)) + ' / ' + life + 'km</div>');
        html.push('        </div>');
        html.push('      </div>');
        html.push('      <div class="rg-sh-bar-bg" style="height:6px;margin-bottom:0;"><div class="rg-sh-bar-fill ' + barClass + '" style="width:' + Math.min(100, nextPct) + '%;"></div></div>');
        html.push('    </button>');
      }
      html.push('  </div>');

      html.push('  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">');
      html.push('    <button type="button" class="rg-sh-btn rg-sh-btn-secondary" id="rg-sh-pick-new">+ 새 신발 등록</button>');
      html.push('    <button type="button" class="rg-sh-btn rg-sh-btn-ghost" style="padding:11px 12px;font-size:13px;" id="rg-sh-pick-later">' + (opts.isChangeMode ? '닫기' : '나중에 선택') + '</button>');
      html.push('  </div>');
    }

    html.push('</div>');
    R.openModal(html.join(''));

    var pickList = document.getElementById('rg-sh-pick-list');
    if (pickList) {
      pickList.onclick = function (e) {
        var item = e.target.closest('[data-pick-shoe-id]');
        if (!item) return;
        var chosenId = item.getAttribute('data-pick-shoe-id');
        R.closeModal();
        assignWorkoutShoe(workout, chosenId);
      };
    }

    var addFirstBtn = document.getElementById('rg-sh-pick-add-first');
    if (addFirstBtn) {
      addFirstBtn.onclick = function () {
        openAddShoeModal(null, { pendingWorkout: workout });
      };
    }

    var addNewBtn = document.getElementById('rg-sh-pick-new');
    if (addNewBtn) {
      addNewBtn.onclick = function () {
        openAddShoeModal(null, { pendingWorkout: workout });
      };
    }

    var laterBtn = document.getElementById('rg-sh-pick-later');
    if (laterBtn) {
      laterBtn.onclick = function () {
        R.closeModal();
      };
    }
  }

  // ---------- 라이프사이클 (init / render) ----------
  function init() {
    loadInitialCatalog();
    normalizeAndRecalculateShoes();

    if (isInitialized) return;
    isInitialized = true;

    // 1. 운동 동기화 직후 신발 선택 팝업 자동 오픈
    window.addEventListener('rg:workout-synced', function (e) {
      var detail = (e && e.detail) || {};
      var workouts = getStateWorkouts();
      var workout = detail.workout || (workouts.length ? workouts[0] : null);
      normalizeAndRecalculateShoes();
      render();

      if (detail.askShoe && workout) {
        setTimeout(function () {
          openPostWorkoutShoeModal(workout, { isChangeMode: false });
        }, 140);
      }
    });

    // 2. 프로필 체중 변경·상태 변경 시 체중 보정 수명 즉시 재반영
    window.addEventListener('rg:state-changed', function () {
      normalizeAndRecalculateShoes();
      render();
    });

    // 3. 탭 이동 시 신발장 최신 상태 보장
    window.addEventListener('rg:tab-changed', function (e) {
      var detail = (e && e.detail) || {};
      if (!detail.tab || detail.tab === 'gear') {
        render();
      }
    });

    // 외부 모듈/QA에서 활용할 수 있는 공개 헬퍼 노출
    var R = rg();
    if (R) {
      R.shoes = {
        openShoePicker: openPostWorkoutShoeModal,
        assignWorkoutShoe: assignWorkoutShoe,
        refreshCatalog: refreshCatalogFromServer,
        getCatalog: function () { return catalog.slice(); },
        getEffectiveLife: getEffectiveLife,
        getShoeById: findShoeById,
        openShareCard: openShoeShareCardModal
      };
    }
  }

  // 모듈 등록 (RG 로드 전에도 안전)
  function register() {
    if (window.RG && typeof window.RG.registerModule === 'function') {
      window.RG.registerModule('shoe-mileage', { init: init, render: render });
    }
  }

  if (window.RG && typeof window.RG.registerModule === 'function') {
    register();
  } else {
    window.addEventListener('DOMContentLoaded', register);
  }
})();
