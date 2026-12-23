/**
 * KKULRUN (꿀런) — 주간 러닝 플랜 & 일상 즐런 / 10K·하프·풀 주기화 엔진
 *
 * 마운트 슬롯:
 *  - #slot-home-today-plan : 홈 화면 오늘의 러닝 1장 압축 카드
 *  - #slot-plan-weekly     : 플랜·대회 탭의 주간 플랜 메인 뷰
 *
 * 이벤트 연동:
 *  - 수신: rg:goal-changed, rg:workout-synced, rg:state-changed, rg:condition-changed, rg:tab-changed
 *  - 발행: rg:plan-updated
 */
(function () {
  'use strict';

  var DAY_NAMES = ['월', '화', '수', '목', '금', '토', '일'];
  var ROADMAP_STEPS = [
    { key: 'base', label: '베이스', range: 'D-57+' },
    { key: 'build', label: '빌드업', range: 'D-29~56' },
    { key: 'peak', label: '특화', range: 'D-22~28' },
    { key: 'taper', label: '테이퍼링', range: 'D-8~21' },
    { key: 'race', label: 'D-Day', range: 'D-0~7' }
  ];

  var TYPE_META = {
    interval: { badge: '인터벌', color: '#EF4444', bg: 'rgba(239, 68, 68, 0.12)' },
    tempo:    { badge: '템포',   color: '#FC4C02', bg: 'rgba(252, 76, 2, 0.13)' },
    rp:       { badge: 'RP 특화', color: '#D97706', bg: 'rgba(217, 119, 6, 0.13)' },
    lsd:      { badge: 'LSD',    color: '#2563EB', bg: 'rgba(37, 99, 235, 0.12)' },
    easy:     { badge: '조깅',   color: '#10B981', bg: 'rgba(16, 185, 129, 0.12)' },
    shakeout: { badge: '셰이크아웃', color: '#06B6D4', bg: 'rgba(6, 182, 212, 0.13)' },
    race:     { badge: '대회일', color: '#FC4C02', bg: 'rgba(252, 76, 2, 0.18)' },
    rest:     { badge: '휴식',   color: '#64748B', bg: 'rgba(100, 116, 139, 0.12)' }
  };

  var uiState = {
    initialized: false,
    rendering: false,
    homeGuideOpen: false,
    selectedDayIdx: null,
    showAllDays: false,
    expandedDayIdx: null,
    swapSourceIdx: null,
    showControlsPanel: false,
    showZonesPanel: false,
    calYear: new Date().getFullYear(),
    calMonth: new Date().getMonth(), // 0..11
    selectedCalDate: null,
    calSplitsOpenId: null
  };

  var boundSlots = new WeakSet();

  /* =========================================================================
   * 1. 날짜 · 포맷 · 파싱 유틸리티
   * ========================================================================= */

  function escHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function pad2(n) {
    return n < 10 ? '0' + n : '' + n;
  }

  function toDateStr(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function getTodayDate() {
    var now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }

  function parseLocalDate(input) {
    if (!input) return null;
    if (input instanceof Date) {
      return isNaN(input.getTime())
        ? null
        : new Date(input.getFullYear(), input.getMonth(), input.getDate());
    }
    var m = String(input).match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) {
      return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    }
    var d = new Date(input);
    return isNaN(d.getTime()) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }

  function addDays(dateObj, days) {
    return new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate() + days);
  }

  // 월요일 = 0, 화 = 1, ..., 일 = 6
  function getMondayDayIdx(dateObj) {
    var jsDay = dateObj.getDay(); // 0=일, 1=월 ... 6=토
    return jsDay === 0 ? 6 : jsDay - 1;
  }

  function getWeekMonday(dateObj) {
    return addDays(dateObj, -getMondayDayIdx(dateObj));
  }

  function formatShortMD(dateStr) {
    var d = parseLocalDate(dateStr);
    if (!d) return '';
    return (d.getMonth() + 1) + '/' + pad2(d.getDate());
  }

  function roundPace5(secPerKm) {
    if (!isFinite(secPerKm) || secPerKm <= 0) return 330;
    return Math.round(secPerKm / 5) * 5;
  }

  function formatPace(secPerKm) {
    if (!isFinite(secPerKm) || secPerKm <= 0) return "5'30\"/km";
    var total = Math.round(secPerKm);
    var min = Math.floor(total / 60);
    var sec = total % 60;
    return min + "'" + pad2(sec) + '"/km';
  }

  function formatPaceRange(fastSec, slowSec) {
    var f = roundPace5(Math.min(fastSec, slowSec));
    var s = roundPace5(Math.max(fastSec, slowSec));
    if (s <= f) s = f + 15;
    return Math.floor(f / 60) + "'" + pad2(f % 60) + '"~' + Math.floor(s / 60) + "'" + pad2(s % 60) + '"';
  }

  function roundHalf(val) {
    return Math.max(0, Math.round(val * 2) / 2);
  }

  function formatKm(val) {
    var n = Number(val) || 0;
    if (n === 0) return '0 km';
    return (Math.round(n * 10) % 10 === 0 ? n.toFixed(0) : n.toFixed(1)) + ' km';
  }

  /* =========================================================================
   * 2. 목표 대회 · 페이스 · 심박존 · D-Day 주기화 엔진
   * ========================================================================= */

  function getTrainingFocus() {
    var state = (window.RG && window.RG.state) || {};
    if (state.trainingFocus === 'race' || state.trainingFocus === 'everyday') {
      return state.trainingFocus;
    }
    var hasPrimary = !!(state.primaryGoal && (state.primaryGoal.name || state.primaryGoal.raceName || state.primaryGoal.title || state.primaryGoal.date)) ||
                     !!(state.goals && state.goals.primary);
    return hasPrimary ? 'race' : 'everyday';
  }

  function getTodayCondition() {
    var state = (window.RG && window.RG.state) || {};
    var cond = state.condition;
    if (!cond || typeof cond !== 'object') return null;
    var todayStr = toDateStr(getTodayDate());
    if (cond.date !== todayStr) return null;
    return cond;
  }

  function buildConditionBannerHtml(cond) {
    if (!cond) return '';
    var sleep = (cond.sleepHours != null && isFinite(Number(cond.sleepHours))) ? Number(cond.sleepHours) : null;
    var hrv = (cond.hrvMs != null && isFinite(Number(cond.hrvMs))) ? Math.round(Number(cond.hrvMs)) : null;
    var rhr = (cond.restingHr != null && isFinite(Number(cond.restingHr))) ? Math.round(Number(cond.restingHr)) : null;
    var mood = cond.mood || null;
    var isLowSleep = sleep !== null && sleep < 6;
    var isTired = mood === 'tired';

    var metaParts = [];
    if (sleep !== null) metaParts.push('수면 ' + sleep.toFixed(1) + '시간');
    if (rhr !== null) metaParts.push('안정심박 ' + rhr + 'bpm');
    if (hrv !== null) metaParts.push('HRV ' + hrv + 'ms');
    var metaLine = metaParts.length ? '<div class="rg-wp-cond-meta">' + escHtml(metaParts.join(' · ')) + '</div>' : '';

    if (isLowSleep || isTired) {
      var reason = isLowSleep
        ? '수면 부족(' + sleep.toFixed(1) + '시간)'
        : '피곤 컨디션 반영';
      return [
        '<div class="rg-wp-cond-banner tired">',
        '  <div class="rg-wp-cond-title">' + escHtml(reason) + ' · 오늘 거리를 70%로 줄여 존2 회복 조깅을 권장해요.</div>',
        metaLine,
        '</div>'
      ].join('');
    }
    if (mood === 'good') {
      return [
        '<div class="rg-wp-cond-banner good">',
        '  <div class="rg-wp-cond-title">컨디션 최상 · 후반 1~2km만 페이스를 살짝 올려보세요.</div>',
        metaLine,
        '</div>'
      ].join('');
    }
    if (mood === 'normal' || metaParts.length) {
      return [
        '<div class="rg-wp-cond-banner normal">',
        '  <div class="rg-wp-cond-title">컨디션 보통 · 예정된 페이스대로 편안하게 달려보세요.</div>',
        metaLine,
        '</div>'
      ].join('');
    }
    return '';
  }

  function getPostRaceRecommendations(recentRace, currentGoal) {
    var all = [];
    if (window.RG && window.RG.races && typeof window.RG.races.getAll === 'function') {
      all = window.RG.races.getAll();
    } else if (Array.isArray(window.RG_RACES)) {
      all = window.RG_RACES;
    }
    if (!Array.isArray(all) || !all.length) return [];

    var today = getTodayDate();
    var candidates = [];
    var fallbackCandidates = [];

    for (var i = 0; i < all.length; i++) {
      var r = all[i];
      if (!r || !r.date || !r.name) continue;
      if (recentRace && r.date === recentRace.date && r.name === recentRace.name) continue;
      if (currentGoal && currentGoal.hasUserGoal && r.id === currentGoal.id) continue;
      var dists = Array.isArray(r.distances) ? r.distances : [];
      var has10kOrHalf = dists.indexOf('10K') !== -1 || dists.indexOf('하프') !== -1;
      if (!has10kOrHalf) continue;
      if (r.region === '해외') continue;

      var rd = parseLocalDate(r.date);
      if (!rd) continue;
      var dDay = Math.round((rd.getTime() - today.getTime()) / 86400000);
      if (dDay < 21) continue;

      var item = Object.assign({}, r, { _dDay: dDay });
      if (dDay >= 28 && dDay <= 84) {
        candidates.push(item);
      } else if (dDay > 84 && dDay <= 150) {
        fallbackCandidates.push(item);
      }
    }

    var pool = candidates.length >= 2 ? candidates : candidates.concat(fallbackCandidates);
    pool.sort(function (a, b) {
      var aPref = (a.distances && a.distances.indexOf('10K') !== -1 ? 1 : 0) + (a.isMajor ? 2 : 0) + (a.status === '접수중' ? 2 : 0);
      var bPref = (b.distances && b.distances.indexOf('10K') !== -1 ? 1 : 0) + (b.isMajor ? 2 : 0) + (b.status === '접수중' ? 2 : 0);
      if (bPref !== aPref) return bPref - aPref;
      return a._dDay - b._dDay;
    });

    return pool.slice(0, 3);
  }

  function parseGoalDistanceKm(goal) {
    if (!goal) return 10;
    if (typeof goal.distanceKm === 'number' && goal.distanceKm > 0) return goal.distanceKm;
    var raw = String(goal.distance || goal.category || goal.course || '10K').trim().toUpperCase();
    if (raw.indexOf('풀') !== -1 || raw.indexOf('FULL') !== -1 || raw === '42.195' || raw === '42K') return 42.195;
    if (raw.indexOf('하프') !== -1 || raw.indexOf('HALF') !== -1 || raw === '21.1' || raw === '21.0975' || raw === '21K') return 21.0975;
    if (raw.indexOf('10') !== -1) return 10;
    if (raw.indexOf('5') !== -1 && raw.indexOf('15') === -1 && raw.indexOf('25') === -1 && raw.indexOf('50') === -1) return 5;
    var num = parseFloat(raw.replace(/[^0-9.]/g, ''));
    return isFinite(num) && num >= 3 ? num : 10;
  }

  function getDistanceLabel(distKm) {
    if (distKm >= 40) return '풀코스(42.2K)';
    if (distKm >= 20) return '하프(21.1K)';
    if (distKm >= 9) return '10K';
    if (distKm >= 4) return '5K';
    return distKm + 'K';
  }

  function parseTargetTimeSec(goal, distKm) {
    var raw = goal && (goal.targetTime || goal.goalTime || goal.time);
    if (typeof raw === 'number' && raw > 60) return raw;
    if (typeof raw === 'string' && raw.trim()) {
      var s = raw.trim();
      // H:MM:SS or MM:SS
      var colonParts = s.split(':').map(function (p) { return parseInt(p, 10); });
      if (colonParts.length === 3 && colonParts.every(function (n) { return !isNaN(n); })) {
        return colonParts[0] * 3600 + colonParts[1] * 60 + colonParts[2];
      }
      if (colonParts.length === 2 && colonParts.every(function (n) { return !isNaN(n); })) {
        // 풀/하프인데 3:45 처럼 시간:분으로 입력한 경우 구분
        if (distKm >= 20 && colonParts[0] <= 7) {
          return colonParts[0] * 3600 + colonParts[1] * 60;
        }
        return colonParts[0] * 60 + colonParts[1];
      }
      // "3시간 45분" / "48분"
      var hMatch = s.match(/(\d+)\s*시간/);
      var mMatch = s.match(/(\d+)\s*분/);
      var sMatch = s.match(/(\d+)\s*초/);
      if (hMatch || mMatch || sMatch) {
        return (hMatch ? parseInt(hMatch[1], 10) * 3600 : 0) +
               (mMatch ? parseInt(mMatch[1], 10) * 60 : 0) +
               (sMatch ? parseInt(sMatch[1], 10) : 0);
      }
    }
    // 거리별 현실적인 기본 목표 기록
    if (distKm >= 40) return 3 * 3600 + 55 * 60; // 3:55:00
    if (distKm >= 20) return 1 * 3600 + 50 * 60; // 1:50:00
    if (distKm >= 9) return 50 * 60;             // 50:00
    return 25 * 60;                              // 25:00
  }

  function formatDuration(sec) {
    var total = Math.max(60, Math.round(sec));
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    if (h > 0) return h + ':' + pad2(m) + ':' + pad2(s);
    return m + ':' + pad2(s);
  }

  function getNormalizedGoal() {
    var state = (window.RG && window.RG.state) || {};
    var raw = state.primaryGoal || null;
    var today = getTodayDate();
    var fallbackDate = toDateStr(addDays(today, 42));
    var hasUserGoal = !!(raw && (raw.name || raw.raceName || raw.title || raw.date));

    var distKm = parseGoalDistanceKm(raw);
    var targetSec = parseTargetTimeSec(raw, distKm);
    var dateStr = (raw && (raw.date || raw.raceDate)) || fallbackDate;
    var goalDate = parseLocalDate(dateStr) || addDays(today, 42);
    var dDay = Math.round((goalDate.getTime() - today.getTime()) / 86400000);

    return {
      hasUserGoal: hasUserGoal,
      id: (raw && raw.id) || 'default-goal-10k',
      name: (raw && (raw.name || raw.raceName || raw.title)) || '나만의 10K 러닝 목표',
      date: toDateStr(goalDate),
      goalDate: goalDate,
      dDay: dDay,
      distKm: distKm,
      distLabel: getDistanceLabel(distKm),
      targetSec: targetSec,
      targetTime: formatDuration(targetSec)
    };
  }

  /**
   * D-Day 기반 과학적 주기화 단계 자동 판정
   * - D-57 이상: 기초 유산소 베이스기 (Zone 2 볼륨 확장)
   * - D-29 ~ D-56: 빌드업 & 역치 강화기 (템포런·인터벌·장거리 LSD 점진 증량)
   * - D-22 ~ D-28: 피크 특화기 (실전 레이스 페이스 RP 적응)
   * - D-15 ~ D-21: 테이퍼링 1단계 (볼륨 80%, 장거리 15km 이하 제한)
   * - D-8  ~ D-14: 테이퍼링 2단계 (볼륨 60%, 장거리 LSD 금지, RP 감각 유지)
   * - D-0  ~ D-7 : 레이스 위크 (볼륨 40%, 셰이크아웃 + 카보로딩 안내)
   */
  function getPeriodizationStage(dDay) {
    if (dDay >= 57) {
      return {
        id: 'base',
        name: '기초 유산소 베이스기',
        shortName: '베이스',
        roadmapIdx: 0,
        volumeRatio: 0.85,
        maxLongKm: 24,
        allowLSD: true,
        color: '#10B981',
        summary: 'Zone 2 유산소 모세혈관 확장 · 무리 없는 주행거리 기반 다지기'
      };
    }
    if (dDay >= 29) {
      return {
        id: 'build',
        name: '빌드업 & 역치 강화기',
        shortName: '빌드업',
        roadmapIdx: 1,
        volumeRatio: 1.00,
        maxLongKm: 30,
        allowLSD: true,
        color: '#FC4C02',
        summary: '템포런·인터벌·장거리 LSD 점진 증량 · 젖산 역치(LT) 끌어올리기'
      };
    }
    if (dDay >= 22) {
      return {
        id: 'peak',
        name: '피크 특화기',
        shortName: '특화',
        roadmapIdx: 2,
        volumeRatio: 1.05,
        maxLongKm: 32,
        allowLSD: true,
        color: '#D97706',
        summary: '실전 레이스 페이스(RP) 집중 적응 · 대회 페이스 감각 각인'
      };
    }
    if (dDay >= 15) {
      return {
        id: 'taper1',
        name: '테이퍼링 1단계',
        shortName: '테이퍼링',
        roadmapIdx: 3,
        volumeRatio: 0.80,
        maxLongKm: 15, // 필수 제한: 장거리 15km 이하
        allowLSD: true,
        color: '#2563EB',
        summary: '볼륨 80% 감량 · 장거리 15km 이하 제한 · 강도 유지 & 피로 해소 시작'
      };
    }
    if (dDay >= 8) {
      return {
        id: 'taper2',
        name: '테이퍼링 2단계',
        shortName: '테이퍼링',
        roadmapIdx: 3,
        volumeRatio: 0.60,
        maxLongKm: 10,
        allowLSD: false, // 필수 제한: 장거리 LSD 금지
        color: '#7C3AED',
        summary: '볼륨 60% 감량 · 장거리 LSD 금지 · 짧은 RP 자극으로 레이스 감각 유지'
      };
    }
    if (dDay >= 0) {
      return {
        id: 'raceweek',
        name: '레이스 위크',
        shortName: 'D-Day',
        roadmapIdx: 4,
        volumeRatio: 0.40,
        maxLongKm: 6,
        allowLSD: false,
        color: '#FC4C02',
        summary: '볼륨 40% 초경량 · 셰이크아웃 러닝 + 카보로딩으로 에너지 100% 충전'
      };
    }
    return {
      id: 'recovery',
      name: '리커버리 회복기',
      shortName: '베이스',
      roadmapIdx: 0,
      volumeRatio: 0.55,
      maxLongKm: 12,
      allowLSD: false,
      color: '#06B6D4',
      summary: '완주 후 근섬유 회복 우선 · 가벼운 Zone 1~2 회복 조깅 & 다음 목표 설정'
    };
  }

  /**
   * 목표 기록 기반 5대 과학적 훈련 페이스 자동 산출 (Riegel + Daniels VDOT 근사)
   */
  function computeTrainingPaces(goal) {
    var distKm = goal.distKm;
    var targetSec = goal.targetSec;
    var racePaceSec = targetSec / distKm;

    // Riegel 공식으로 등가 마라톤 시간/페이스 산출
    var eqMarathonSec = targetSec * Math.pow(42.195 / distKm, 1.06);
    var mpSec = eqMarathonSec / 42.195;

    // 과도한 입력에 대한 안전 클램프 (2'45" ~ 9'00"/km) + 실전 보기 편한 5초 단위(0·5초) 반올림
    mpSec = roundPace5(Math.max(165, Math.min(540, mpSec)));
    racePaceSec = roundPace5(Math.max(155, Math.min(540, racePaceSec)));

    var ltSec = roundPace5(mpSec * 0.935);       // 젖산 역치 (Threshold LT)
    var intSec = roundPace5(ltSec * 0.915);      // VO2max 인터벌
    var easyFast = roundPace5(mpSec * 1.12);
    var easySlow = Math.max(easyFast + 15, roundPace5(mpSec * 1.18));
    var lsdFast = roundPace5(mpSec * 1.09);
    var lsdSlow = Math.max(lsdFast + 15, roundPace5(mpSec * 1.15));

    return {
      rpSec: racePaceSec,
      mpSec: mpSec,
      ltSec: ltSec,
      intSec: intSec,
      easySec: roundPace5((easyFast + easySlow) / 2),
      lsdSec: roundPace5((lsdFast + lsdSlow) / 2),
      rp: formatPace(racePaceSec),
      mp: formatPace(mpSec),
      lt: formatPace(ltSec),
      interval: formatPace(intSec),
      easy: formatPaceRange(easyFast, easySlow) + '/km',
      lsd: formatPaceRange(lsdFast, lsdSlow) + '/km',
      shakeout: formatPaceRange(easySlow, easySlow + 20) + '/km'
    };
  }

  /**
   * 나이 기반 5대 심박존 (Z1~Z5) 자동 산출
   */
  function computeHeartRateZones() {
    var profile = (window.RG && window.RG.state && window.RG.state.profile) || {};
    var rawAge = Number(profile.age);
    var age = (isFinite(rawAge) && rawAge >= 12 && rawAge <= 90) ? Math.round(rawAge) : 35;
    var maxHR = Math.max(130, Math.round(220 - age));

    return {
      age: age,
      maxHR: maxHR,
      Z1: { code: 'Z1', name: '회복',     min: Math.round(maxHR * 0.50), max: Math.round(maxHR * 0.60), color: '#64748B' },
      Z2: { code: 'Z2', name: '유산소',   min: Math.round(maxHR * 0.60), max: Math.round(maxHR * 0.70), color: '#10B981' },
      Z3: { code: 'Z3', name: '템포/RP',  min: Math.round(maxHR * 0.70), max: Math.round(maxHR * 0.80), color: '#D97706' },
      Z4: { code: 'Z4', name: '역치(LT)', min: Math.round(maxHR * 0.80), max: Math.round(maxHR * 0.90), color: '#FC4C02' },
      Z5: { code: 'Z5', name: 'VO2max',  min: Math.round(maxHR * 0.90), max: maxHR,                       color: '#EF4444' }
    };
  }

  function hrText(zones, code) {
    var z = zones[code] || zones.Z2;
    return z.min + '~' + z.max + ' bpm';
  }

  /* =========================================================================
   * 3. 주간 플랜 생성기 (주기화 단계 × 빈도 3~6회 × 종목 거리)
   * ========================================================================= */

  function getBaseWeeklyKm(distKm, freq, focus) {
    var table;
    if (focus === 'everyday') {
      table = { 3: 15, 4: 21, 5: 26, 6: 31 };
      return table[freq] || table[4];
    }
    if (distKm >= 40) {
      table = { 3: 36, 4: 46, 5: 56, 6: 66 };
    } else if (distKm >= 20) {
      table = { 3: 26, 4: 34, 5: 42, 6: 50 };
    } else if (distKm >= 9) {
      table = { 3: 18, 4: 24, 5: 30, 6: 36 };
    } else {
      table = { 3: 14, 4: 19, 5: 24, 6: 29 };
    }
    return table[freq] || table[4];
  }

  // 요일별 역할 배치 (월=0, 화=1, 수=2, 목=3, 금=4, 토=5, 일=6)
  function getWeeklySlotsPattern(stageId, freq) {
    var f = Math.max(3, Math.min(6, Number(freq) || 4));
    var patterns = {
      everyday: {
        3: ['rest', 'everyday_z2', 'rest', 'everyday_fun', 'rest', 'rest', 'everyday_weekend'],
        4: ['rest', 'everyday_z2', 'rest', 'everyday_fun', 'rest', 'everyday_stretch', 'everyday_weekend'],
        5: ['rest', 'everyday_z2', 'everyday_stretch', 'everyday_fun', 'rest', 'everyday_z2', 'everyday_weekend'],
        6: ['everyday_stretch', 'everyday_z2', 'everyday_fun', 'everyday_z2', 'rest', 'everyday_stretch', 'everyday_weekend']
      },
      base: {
        3: ['rest', 'easy', 'rest', 'easy_stride', 'rest', 'rest', 'lsd'],
        4: ['rest', 'easy', 'rest', 'easy_stride', 'rest', 'easy_short', 'lsd'],
        5: ['rest', 'easy', 'easy_short', 'easy_stride', 'rest', 'easy_short', 'lsd'],
        6: ['easy_rec', 'easy', 'easy_short', 'easy_stride', 'rest', 'easy', 'lsd']
      },
      build: {
        3: ['rest', 'interval', 'rest', 'tempo', 'rest', 'rest', 'lsd'],
        4: ['rest', 'interval', 'rest', 'tempo', 'rest', 'easy_short', 'lsd'],
        5: ['rest', 'interval', 'easy_short', 'tempo', 'rest', 'easy_short', 'lsd'],
        6: ['easy_rec', 'interval', 'easy_short', 'tempo', 'rest', 'easy', 'lsd']
      },
      peak: {
        3: ['rest', 'tempo', 'rest', 'rp', 'rest', 'rest', 'lsd_rp'],
        4: ['rest', 'interval_short', 'rest', 'rp', 'rest', 'easy_short', 'lsd_rp'],
        5: ['rest', 'interval_short', 'easy_short', 'rp', 'rest', 'easy_short', 'lsd_rp'],
        6: ['easy_rec', 'interval_short', 'easy_short', 'rp', 'rest', 'easy', 'lsd_rp']
      },
      taper1: {
        3: ['rest', 'tempo_short', 'rest', 'rp_short', 'rest', 'rest', 'lsd_cap15'],
        4: ['rest', 'tempo_short', 'rest', 'rp_short', 'rest', 'easy_short', 'lsd_cap15'],
        5: ['rest', 'tempo_short', 'easy_short', 'rp_short', 'rest', 'easy_short', 'lsd_cap15'],
        6: ['easy_rec', 'tempo_short', 'easy_short', 'rp_short', 'rest', 'easy_short', 'lsd_cap15']
      },
      taper2: {
        3: ['rest', 'rp_sharp', 'rest', 'easy_stride', 'rest', 'rest', 'rp_feel'],
        4: ['rest', 'rp_sharp', 'rest', 'easy_stride', 'rest', 'easy_short', 'rp_feel'],
        5: ['rest', 'rp_sharp', 'easy_short', 'easy_stride', 'rest', 'easy_short', 'rp_feel'],
        6: ['easy_rec', 'rp_sharp', 'easy_short', 'easy_stride', 'rest', 'easy_short', 'rp_feel']
      },
      raceweek: {
        3: ['rest', 'rp_mini', 'rest', 'shakeout', 'rest', 'shakeout_pre', 'rest'],
        4: ['rest', 'rp_mini', 'rest', 'shakeout', 'rest', 'shakeout_pre', 'easy_rec'],
        5: ['easy_rec', 'rp_mini', 'rest', 'shakeout', 'rest', 'shakeout_pre', 'easy_rec'],
        6: ['easy_rec', 'rp_mini', 'easy_rec', 'shakeout', 'rest', 'shakeout_pre', 'easy_rec']
      },
      recovery: {
        3: ['rest', 'easy_rec', 'rest', 'easy_short', 'rest', 'rest', 'easy'],
        4: ['rest', 'easy_rec', 'rest', 'easy_short', 'rest', 'easy_rec', 'easy'],
        5: ['rest', 'easy_rec', 'easy_rec', 'easy_short', 'rest', 'easy_rec', 'easy'],
        6: ['easy_rec', 'easy_rec', 'easy_short', 'easy_short', 'rest', 'easy_rec', 'easy']
      }
    };
    var map = patterns[stageId] || patterns.build;
    return (map[f] || map[4]).slice();
  }

  function getRoleWeight(role) {
    var w = {
      rest: 0,
      easy_rec: 0.70,
      easy_short: 0.85,
      easy: 1.05,
      easy_stride: 1.05,
      interval: 1.05,
      interval_short: 0.95,
      tempo: 1.15,
      tempo_short: 0.95,
      rp: 1.25,
      rp_short: 1.00,
      rp_sharp: 0.90,
      rp_feel: 1.20,
      rp_mini: 1.05,
      shakeout: 0.85,
      shakeout_pre: 0.65,
      lsd: 1.95,
      lsd_rp: 2.05,
      lsd_cap15: 1.45,
      everyday_z2: 0.95,
      everyday_fun: 1.05,
      everyday_stretch: 0.75,
      everyday_weekend: 1.45
    };
    return w[role] != null ? w[role] : 1.0;
  }

  function buildSessionFromRole(role, km, paces, zones, stage, goal) {
    var dist = roundHalf(km);
    if (role !== 'rest' && dist < 3) dist = 3;

    // 테이퍼링 1단계 장거리 15km 이하 엄격 제한
    if (stage.id === 'taper1' && (role === 'lsd_cap15' || role === 'lsd')) {
      dist = Math.min(dist, 15);
    }
    // 테이퍼링 2단계 장거리 LSD 금지 & 단일 세션 10km 이하 제한
    if (stage.id === 'taper2' && role !== 'rest') {
      dist = Math.min(dist, 10);
    }
    // 레이스 위크 경량 제한
    if (stage.id === 'raceweek' && role !== 'rest' && role !== 'race') {
      dist = Math.min(dist, 6);
    }

    switch (role) {
      case 'rest':
        return {
          type: 'rest',
          badge: TYPE_META.rest.badge,
          title: '완전 휴식 & 회복',
          distanceKm: 0,
          paceText: '휴식',
          hrZone: 'Z1',
          hrRange: hrText(zones, 'Z1'),
          guide: {
            warmup: '폼롤러·발목·고관절 가동성 풀기 10분',
            main: '러닝 휴무 — 근섬유 회복 & 20~30분 가벼운 산책 권장',
            cooldown: '충분한 수분·단백질 섭취 및 7시간 이상 숙면'
          }
        };

      case 'easy_rec':
        return {
          type: 'easy',
          badge: TYPE_META.easy.badge,
          title: '회복 조깅 (Recovery)',
          distanceKm: dist,
          paceText: paces.shakeout,
          hrZone: 'Z1',
          hrRange: hrText(zones, 'Z1'),
          guide: {
            warmup: '가벼운 걷기 3분 + 동적 스트레칭 5분',
            main: dist + 'km 매우 편안하게 대화 가능한 속도로 회복 조깅 (Z1~Z2)',
            cooldown: '걷기 3분 + 종아리·허벅지 정적 스트레칭 5분'
          }
        };

      case 'easy_short':
      case 'easy':
        return {
          type: 'easy',
          badge: TYPE_META.easy.badge,
          title: 'Zone 2 유산소 조깅',
          distanceKm: dist,
          paceText: paces.easy,
          hrZone: 'Z2',
          hrRange: hrText(zones, 'Z2'),
          guide: {
            warmup: '관절 풀기 5분 + 첫 1km는 천천히 심박 올리기',
            main: dist + 'km 동안 ' + paces.easy + ' 유지, 심박 Z2(' + hrText(zones, 'Z2') + ') 집중',
            cooldown: '마지막 500m 감속 걷기 + 하체 스트레칭 5분'
          }
        };

      case 'easy_stride':
        return {
          type: 'easy',
          badge: TYPE_META.easy.badge,
          title: '이지런 + 질주(Strides) 4회',
          distanceKm: dist,
          paceText: paces.easy,
          hrZone: 'Z2',
          hrRange: hrText(zones, 'Z2'),
          guide: {
            warmup: '동적 스트레칭 5분 + 편안한 조깅 1km',
            main: dist + 'km Z2 조깅 후 마지막에 100m 경쾌한 질주 × 4회 (회복 걷기 1분)',
            cooldown: '천천히 걷기 3분 + 햄스트링·둔근 스트레칭'
          }
        };

      case 'everyday_z2': {
        var mins = Math.max(25, Math.min(40, Math.round(dist * 6.5)));
        return {
          type: 'easy',
          badge: '존2 슬로우',
          title: '존2 편한 대화 페이스 조깅 (' + mins + '분)',
          distanceKm: dist,
          paceText: paces.easy,
          hrZone: 'Z2',
          hrRange: hrText(zones, 'Z2'),
          guide: {
            warmup: '가벼운 걷기 3분 + 발목·고관절 톡톡 풀기 5분',
            main: '옆 사람과 웃으며 대화할 수 있는 속도로 ' + mins + '분(' + dist + 'km) 슬로우 조깅!',
            cooldown: '천천히 걸으며 호흡 고르기 3분 + 종아리·허벅지 스트레칭 5분'
          }
        };
      }

      case 'everyday_fun': {
        var funDist = Math.max(4, Math.min(8, dist));
        return {
          type: 'easy',
          badge: '즐런 5K+',
          title: '퇴근 후 가벼운 즐런 (' + funDist + 'km)',
          distanceKm: funDist,
          paceText: paces.easy,
          hrZone: 'Z2',
          hrRange: hrText(zones, 'Z2'),
          guide: {
            warmup: '목·어깨 긴장 풀고 동적 스트레칭 5분',
            main: '기록 부담 없이 ' + funDist + 'km 기분 좋게 달리기 · 마지막 100m 경쾌하게 2번만!',
            cooldown: '미지근한 물 한 잔 + 폼롤러 5분으로 오늘 하루 마무리'
          }
        };
      }

      case 'everyday_stretch':
        return {
          type: 'shakeout',
          badge: '회복·스트레칭',
          title: '가벼운 리프레시 조깅 + 스트레칭',
          distanceKm: Math.min(dist, 4.5),
          paceText: paces.shakeout,
          hrZone: 'Z1',
          hrRange: hrText(zones, 'Z1'),
          guide: {
            warmup: '고관절·발목 원 그리기 5분',
            main: Math.min(dist, 4.5) + 'km(약 25분) 땀만 살짝 날 정도로 천천히 몸 풀기',
            cooldown: '전신 스트레칭 10분 · 뻐근한 부위 천천히 늘려주기'
          }
        };

      case 'everyday_weekend': {
        var wkDist = Math.max(5, Math.min(10, dist));
        return {
          type: 'lsd',
          badge: '주말 즐런',
          title: '주말 여유 5K~10K 즐런 (' + wkDist + 'km)',
          distanceKm: wkDist,
          paceText: paces.easy,
          hrZone: 'Z2',
          hrRange: hrText(zones, 'Z2'),
          guide: {
            warmup: '좋아하는 플레이리스트 틀고 가볍게 5분 워밍업',
            main: wkDist + 'km를 내 페이스대로 여유롭게 완주! 중간에 경치 보며 물 한 모금 OK',
            cooldown: '완주 후 맛있는 브런치/단백질 챙기고 찰칵 인증 남기기'
          }
        };
      }

      case 'interval':
      case 'interval_short': {
        var isShortCourse = goal && goal.distKm <= 10.5;
        var reps = role === 'interval_short'
          ? (isShortCourse ? 3 : 4)
          : (isShortCourse ? Math.max(3, Math.min(5, Math.round(dist - 2))) : Math.max(4, Math.min(7, Math.round((dist - 3) / 1.2))));
        return {
          type: 'interval',
          badge: TYPE_META.interval.badge,
          title: isShortCourse ? ('10K 스피드 인터벌 (800m × ' + reps + ')') : ('VO2max 인터벌 (1km × ' + reps + ')'),
          distanceKm: dist,
          paceText: paces.interval,
          hrZone: 'Z5',
          hrRange: hrText(zones, 'Z5'),
          guide: {
            warmup: '조깅 1.5km + 질주 80m 2회로 심박·근육 예열',
            main: (isShortCourse ? '800m' : '1km') + ' × ' + reps + '회 @ ' + paces.interval + ' (세트 사이 2분 천천히 조깅 회복)',
            cooldown: '회복 조깅 1km + 호흡 안정 및 종아리 스트레칭'
          }
        };
      }

      case 'tempo':
      case 'tempo_short': {
        var tempoCore = goal && goal.distKm <= 10.5
          ? Math.max(2.5, Math.min(5, roundHalf(dist - 2)))
          : Math.max(3, roundHalf(dist - 3));
        return {
          type: 'tempo',
          badge: TYPE_META.tempo.badge,
          title: '젖산 역치(LT) 템포런',
          distanceKm: dist,
          paceText: paces.lt,
          hrZone: 'Z4',
          hrRange: hrText(zones, 'Z4'),
          guide: {
            warmup: '동적 스트레칭 5분 + 이지 조깅 1.5km (Z2)',
            main: tempoCore + 'km 연속 ' + paces.lt + ' 일정 유지 (약간 숨 차지만 리듬 유지, Z4)',
            cooldown: '쿨다운 조깅 1km + 하체 스트레칭 5분'
          }
        };
      }

      case 'rp':
      case 'rp_short':
      case 'rp_sharp':
      case 'rp_feel':
      case 'rp_mini': {
        var rpCore = role === 'rp_mini'
          ? 2
          : Math.max(3, roundHalf(dist - 2));
        var labelMap = {
          rp: '실전 레이스 페이스(RP) 특화',
          rp_short: '테이퍼 RP 리듬 유지런',
          rp_sharp: 'RP 감각 자극런 (테이퍼 2단계)',
          rp_feel: '주말 RP 감각 유지 (LSD 대체)',
          rp_mini: '레이스 위크 RP 2km 리허설'
        };
        return {
          type: 'rp',
          badge: TYPE_META.rp.badge,
          title: labelMap[role] || '실전 RP 특화런',
          distanceKm: dist,
          paceText: paces.rp,
          hrZone: 'Z3',
          hrRange: hrText(zones, 'Z3'),
          guide: {
            warmup: '이지 조깅 1.5km + 가벼운 발목 탄성 드릴',
            main: rpCore + 'km를 목표 대회 페이스 ' + paces.rp + '로 정확히 크루징 (오버페이스 금지)',
            cooldown: '천천히 조깅 1km + 호흡 정리 및 수분 보충'
          }
        };
      }

      case 'lsd':
      case 'lsd_rp':
      case 'lsd_cap15': {
        var isCap15 = role === 'lsd_cap15';
        var isPeakRp = role === 'lsd_rp';
        var title = isCap15
          ? '테이퍼 1단계 미들 롱런 (15km↓)'
          : (isPeakRp ? '피크 장거리 LSD + 후반 RP' : '주말 유산소 장거리 LSD');
        var mainDesc = isPeakRp
          ? roundHalf(dist * 0.7) + 'km ' + paces.lsd + ' 후 마지막 ' + roundHalf(dist * 0.3) + 'km ' + paces.rp + ' 마무리'
          : dist + 'km 동안 ' + paces.lsd + ' 일정 유지 (중간 급수·에너지젤 실전 테스트)';
        return {
          type: 'lsd',
          badge: TYPE_META.lsd.badge,
          title: title,
          distanceKm: dist,
          paceText: isPeakRp ? paces.lsd + ' → ' + paces.rp : paces.lsd,
          hrZone: 'Z2',
          hrRange: hrText(zones, 'Z2'),
          guide: {
            warmup: '출발 전 탄수화물 가볍게 섭취 + 첫 2km는 느리게 워밍업',
            main: mainDesc,
            cooldown: '걷기 5분 + 전해질·탄수화물 즉시 보충 & 냉찜질'
          }
        };
      }

      case 'shakeout':
      case 'shakeout_pre':
        return {
          type: 'shakeout',
          badge: TYPE_META.shakeout.badge,
          title: role === 'shakeout_pre' ? '대회 직전 셰이크아웃 + 카보로딩' : '레이스 위크 셰이크아웃 조깅',
          distanceKm: dist,
          paceText: paces.shakeout,
          hrZone: 'Z1',
          hrRange: hrText(zones, 'Z1'),
          guide: {
            warmup: '가벼운 관절 풀기 5분 (땀만 살짝 날 정도)',
            main: dist + 'km 초경량 조깅 + 마지막 80m 가벼운 질주 2회로 다리 긴장 풀기',
            cooldown: '정적 스트레칭 금지, 가볍게 털고 탄수화물·수분 집중 충전!'
          }
        };

      case 'race':
        return {
          type: 'race',
          badge: TYPE_META.race.badge,
          title: goal.name + ' 실전 레이스!',
          distanceKm: roundHalf(goal.distKm),
          paceText: paces.rp,
          hrZone: 'Z3',
          hrRange: hrText(zones, 'Z3'),
          guide: {
            warmup: '출발 3시간 전 탄수화물 식사 + 출발 20분 전 가벼운 조깅 5분',
            main: '전반 ' + paces.rp + ' 침착하게 유지 (초반 오버페이스 주의) · 5km마다 급수',
            cooldown: '결승선 통과 후 10분 걷기 + 전해질·단백질 회복식!'
          }
        };

      default:
        return buildSessionFromRole('easy', dist, paces, zones, stage, goal);
    }
  }

  /**
   * 최근 14일 내 완주한 대회 또는 풀/하프 장거리 기록 자동 감지
   * - 1순위: 대회 탭에서 '완주 대회 등록'한 최근 대회
   * - 2순위: 헬스 앱/GPX에서 동기화된 풀코스(40km+) · 하프(20km+) 실제 완주 기록
   * 다음 목표 대회가 2~3개월 뒤여도 어제 뛴 대회의 피로를 반영해 자동으로 회복기 플랜으로 전환!
   */
  function detectRecentCompletedRace() {
    var state = (window.RG && window.RG.state) || {};
    var today = getTodayDate();
    var best = null;

    function consider(name, dateStr, distKm) {
      var d = parseLocalDate(dateStr);
      if (!d) return;
      var daysSince = Math.round((today.getTime() - d.getTime()) / 86400000);
      if (daysSince < 0 || daysSince > 14) return;
      var recType = distKm >= 40 ? 'full' : (distKm >= 20 ? 'half' : '10k');
      var windowDays = recType === 'full' ? 14 : (recType === 'half' ? 7 : 3);
      var restDays = recType === 'full' ? 3 : (recType === 'half' ? 2 : 1);
      if (daysSince > windowDays) return;
      if (!best || distKm > best.distanceKm || (distKm === best.distanceKm && daysSince < best.daysSince)) {
        best = {
          name: name || (recType === 'full' ? '풀마라톤 완주' : (recType === 'half' ? '하프마라톤 완주' : '10K 대회 완주')),
          date: toDateStr(d),
          distanceKm: Math.round(distKm * 100) / 100,
          daysSince: daysSince,
          recType: recType,
          restDaysTotal: restDays,
          recoveryWindowDays: windowDays
        };
      }
    }

    var completedRaces = Array.isArray(state.completedRaces) ? state.completedRaces : [];
    completedRaces.forEach(function (r) {
      if (!r || !r.date) return;
      var km = Number(r.distanceKm) || parseGoalDistanceKm(r);
      consider(r.name, r.date, km);
    });

    var workouts = Array.isArray(state.workouts) ? state.workouts : [];
    workouts.forEach(function (w) {
      if (!w) return;
      var km = extractWorkoutKm(w);
      if (km < 20) return;
      var ds = extractWorkoutDateStr(w);
      if (!ds) return;
      var label = km >= 40 ? ('풀코스 완주 (' + km.toFixed(2) + 'km)') : ('하프·장거리 완주 (' + km.toFixed(1) + 'km)');
      consider(w.title && w.title.indexOf('마라톤') !== -1 ? w.title : label, ds, km);
    });

    return best;
  }

  function makeGoalSignature(goal, stage, freq, mode, recentRace, focus) {
    var recSig = recentRace ? (recentRace.date + ':' + Math.round(recentRace.distanceKm) + ':' + recentRace.daysSince) : 'none';
    return ['v5s', focus || 'race', goal.id, goal.name, goal.date, goal.distKm, goal.targetTime, stage.id, freq, mode || 'single', recSig].join('|');
  }

  function buildDaySessions(role, plannedKm, paces, zones, stage, goal, trainingMode) {
    var mainSession = buildSessionFromRole(role, plannedKm, paces, zones, stage, goal);
    if (role === 'rest' || role === 'race') {
      return [Object.assign({ slot: 'single', slotLabel: role === 'race' ? '레이스' : '휴식', completed: false, completedKm: 0, manualUnchecked: false }, mainSession)];
    }

    // 2부 훈련(오전·오후 병행) 모드:
    // 장거리(LSD)·레이스위크·회복기는 부상 방지를 위해 1회 유지,
    // 포인트 훈련일(인터벌·템포·RP)과 7km 이상 볼륨 데이는 오전(가벼운 유산소) + 오후(본훈련) 2부 자동 구성
    var isDoubleEligible =
      trainingMode === 'double' &&
      stage.id !== 'raceweek' &&
      stage.id !== 'recovery' &&
      role !== 'lsd' &&
      role !== 'lsd_rp' &&
      role !== 'lsd_cap15' &&
      role !== 'easy_rec' &&
      role !== 'shakeout' &&
      role !== 'shakeout_pre' &&
      plannedKm >= 6.5;

    if (!isDoubleEligible) {
      return [Object.assign({ slot: 'single', slotLabel: '1회 훈련', completed: false, completedKm: 0, manualUnchecked: false }, mainSession)];
    }

    return splitSessionIntoAmPm(mainSession, paces, zones, stage, goal);
  }

  function splitSessionIntoAmPm(mainSession, paces, zones, stage, goal) {
    var totalKm = Math.max(6, Number(mainSession.distanceKm) || 8);
    // 오전 35% (최소 3km, 최대 6km) + 오후 65% (최소 4km)
    var amKm = roundHalf(Math.max(3, Math.min(6, totalKm * 0.35)));
    var pmKm = roundHalf(Math.max(3.5, totalKm - amKm));

    var isQuality = (mainSession.type === 'interval' || mainSession.type === 'tempo' || mainSession.type === 'rp');
    var amSession = {
      slot: 'am',
      slotLabel: '오전',
      type: 'easy',
      badge: '오전 조깅',
      title: isQuality ? '오전 셰이크아웃 조깅 (컨디션 깨우기)' : '오전 Zone 2 유산소 조깅',
      distanceKm: amKm,
      paceText: isQuality ? paces.shakeout : paces.easy,
      hrZone: isQuality ? 'Z1' : 'Z2',
      hrRange: hrText(zones, isQuality ? 'Z1' : 'Z2'),
      guide: {
        warmup: '기상 후 물 1컵 + 발목·고관절 가볍게 풀기 5분',
        main: amKm + 'km 편안한 호흡으로 혈류 순환 (오후 훈련을 위해 힘 아끼기)',
        cooldown: '가볍게 걷기 3분 + 수분·탄수화물 보충'
      },
      completed: false,
      completedKm: 0,
      manualUnchecked: false
    };

    var pmSession = {
      slot: 'pm',
      slotLabel: '오후',
      type: mainSession.type,
      badge: mainSession.badge,
      title: mainSession.title,
      distanceKm: pmKm,
      paceText: mainSession.paceText,
      hrZone: mainSession.hrZone,
      hrRange: mainSession.hrRange,
      guide: mainSession.guide,
      completed: false,
      completedKm: 0,
      manualUnchecked: false
    };

    return [amSession, pmSession];
  }

  function syncDaySummaryFromSessions(day) {
    if (!day) return;
    if (!Array.isArray(day.sessions) || day.sessions.length === 0) {
      day.sessions = [{
        slot: 'single',
        slotLabel: day.type === 'rest' ? '휴식' : '1회 훈련',
        type: day.type || 'easy',
        badge: day.badge || '조깅',
        title: day.title || '러닝',
        distanceKm: Number(day.distanceKm) || 0,
        paceText: day.paceText || '휴식',
        hrZone: day.hrZone || 'Z2',
        hrRange: day.hrRange || '',
        guide: day.guide || { warmup: '', main: '', cooldown: '' },
        completed: Boolean(day.completed),
        completedKm: Number(day.completedKm) || 0,
        manualUnchecked: Boolean(day.manualUnchecked)
      }];
    }
    var totalKm = 0;
    var doneKm = 0;
    var activeCount = 0;
    var doneCount = 0;
    for (var i = 0; i < day.sessions.length; i++) {
      var s = day.sessions[i];
      totalKm += Number(s.distanceKm) || 0;
      if (s.type !== 'rest') {
        activeCount++;
        if (s.completed) {
          doneCount++;
          doneKm += Number(s.completedKm || s.distanceKm) || 0;
        }
      } else if (s.completed) {
        doneCount++;
      }
    }
    var primary = day.sessions.length > 1 ? day.sessions[1] : day.sessions[0];
    day.distanceKm = roundHalf(totalKm);
    day.completedKm = Math.round(doneKm * 100) / 100;
    day.completed = activeCount > 0 ? (doneCount >= activeCount) : (doneCount > 0);
    day.type = primary.type;
    day.badge = day.sessions.length > 1 ? ('2부 · ' + primary.badge) : primary.badge;
    day.title = day.sessions.length > 1 ? ('오전·오후 2부 (' + primary.title + ')') : primary.title;
    day.paceText = primary.paceText;
    day.hrZone = primary.hrZone;
    day.hrRange = primary.hrRange;
    day.guide = primary.guide;
  }

  function generateWeeklyPlan(freqOverride, modeOverride) {
    var state = (window.RG && window.RG.state) || {};
    var prev = state.weeklyPlan || {};
    var defaultFreq = (state.profile && state.profile.runDaysPerWeek) || 4;
    var freq = Number(freqOverride || prev.frequency || defaultFreq);
    if (!isFinite(freq) || freq < 3 || freq > 6) freq = 4;

    var defaultMode = (state.profile && state.profile.trainingMode) || 'single';
    var trainingMode = modeOverride || prev.trainingMode || defaultMode;
    if (trainingMode !== 'double') trainingMode = 'single';
    if (state.profile) state.profile.trainingMode = trainingMode;

    var goal = getNormalizedGoal();
    var focus = getTrainingFocus();
    var recentRace = detectRecentCompletedRace();
    var stage = focus === 'everyday'
      ? {
          id: 'everyday',
          name: '일상 즐런 모드',
          shortName: '즐런',
          roadmapIdx: 0,
          volumeRatio: 1.0,
          maxLongKm: 10,
          allowLSD: false,
          color: '#10B981',
          summary: '목표 대회가 없어도 괜찮아! 주 3~4회 존2로 꾸준히 뛰는 게 최고야'
        }
      : getPeriodizationStage(goal.dDay);
    if (recentRace) {
      stage = {
        id: 'recovery',
        name: '대회 완주 후 회복기 (D+' + recentRace.daysSince + ')',
        shortName: '회복기',
        roadmapIdx: 0,
        volumeRatio: recentRace.daysSince <= 7 ? 0.38 : 0.58,
        maxLongKm: recentRace.daysSince <= 7 ? 6 : 10,
        allowLSD: false,
        color: '#06B6D4',
        summary: recentRace.name + ' 완주 축하해! 지금은 무리하지 말고 푹 쉬며 회복하자'
      };
    }
    var paces = computeTrainingPaces(goal);
    var zones = computeHeartRateZones();

    var today = getTodayDate();
    var monday = getWeekMonday(today);
    var weekStartStr = toDateStr(monday);

    var baseKm = getBaseWeeklyKm(goal.distKm, freq, focus);
    // 2부 병행 모드는 하루에 나눠 뛰므로 총 주간 볼륨을 15% 효율 증량 (회복기/즐런모드에는 증량 안 함)
    var modeScale = (!recentRace && focus !== 'everyday' && trainingMode === 'double') ? 1.15 : 1.0;
    var targetWeeklyKm = roundHalf(baseKm * stage.volumeRatio * modeScale);

    var roles = getWeeklySlotsPattern(stage.id, freq);

    // 최근 완주 대회가 있는 경우: 완주 직후(풀 3일 / 하프 2일 / 10K 1일)는 강제 완전 휴식, 이후 1주일간은 초경량 회복 조깅만 배치!
    if (recentRace) {
      var raceDateObj = parseLocalDate(recentRace.date);
      if (raceDateObj) {
        for (var rIdx = 0; rIdx < 7; rIdx++) {
          var dayDateObj = addDays(monday, rIdx);
          var diffAfterRace = Math.round((dayDateObj.getTime() - raceDateObj.getTime()) / 86400000);
          if (diffAfterRace >= 1 && diffAfterRace <= recentRace.restDaysTotal) {
            roles[rIdx] = 'rest';
          } else if (diffAfterRace > recentRace.restDaysTotal && diffAfterRace <= 7) {
            // D+4~D+7: 휴식과 초경량 회복 조깅 교차
            roles[rIdx] = (diffAfterRace % 2 === 0) ? 'easy_rec' : 'rest';
          } else if (diffAfterRace > 7 && diffAfterRace <= 14) {
            // 2주차 회복기: 가벼운 Z1~Z2 조깅과 휴식만 유지
            if (roles[rIdx] !== 'rest') {
              roles[rIdx] = (rIdx === 6) ? 'easy' : 'easy_rec';
            }
          }
        }
      }
    }

    // 레이스 위크(D-0~D-7)이고 실제 대회 날짜가 이번 주(월~일)에 포함되면 해당 요일을 대회일로 지정
    var raceDayIdx = -1;
    for (var i = 0; i < 7; i++) {
      if (toDateStr(addDays(monday, i)) === goal.date) {
        raceDayIdx = i;
        break;
      }
    }
    if (stage.id === 'raceweek' && raceDayIdx !== -1) {
      roles[raceDayIdx] = 'race';
      if (raceDayIdx > 0) {
        roles[raceDayIdx - 1] = 'shakeout_pre';
      }
      // 대회 이후 요일은 회복 휴식
      for (var after = raceDayIdx + 1; after < 7; after++) {
        roles[after] = 'rest';
      }
    }

    // 비대회 훈련 요일의 가중치 합 계산
    var totalWeight = 0;
    for (var wIdx = 0; wIdx < 7; wIdx++) {
      if (roles[wIdx] !== 'rest' && roles[wIdx] !== 'race') {
        totalWeight += getRoleWeight(roles[wIdx]);
      }
    }

    var workoutsMap = getWorkoutsByDateMap();
    var completedDates = Object.assign({}, prev.completedDates || {});
    var days = [];
    var sumTargetKm = 0;

    for (var dIdx = 0; dIdx < 7; dIdx++) {
      var dateObj = addDays(monday, dIdx);
      var dateStr = toDateStr(dateObj);
      var role = roles[dIdx];
      var plannedKm = 0;
      if (role === 'race') {
        plannedKm = roundHalf(goal.distKm);
      } else if (role !== 'rest' && totalWeight > 0) {
        plannedKm = targetWeeklyKm * (getRoleWeight(role) / totalWeight);
      }

      var sessions = buildDaySessions(role, plannedKm, paces, zones, stage, goal, trainingMode);
      if (recentRace && role === 'rest') {
        var rDateObj = parseLocalDate(recentRace.date);
        var dAfter = rDateObj ? Math.round((dateObj.getTime() - rDateObj.getTime()) / 86400000) : 0;
        if (dAfter >= 1 && dAfter <= recentRace.restDaysTotal) {
          sessions[0].title = '대회 완주 후 완전 휴식 (D+' + dAfter + ')';
          sessions[0].guide = {
            warmup: '무리한 러닝 금지! 가벼운 산책 15분 + 발목·종아리 부드럽게 풀기',
            main: recentRace.name + ' 완주 후 손상된 근섬유·관절을 회복하는 핵심 휴식일입니다',
            cooldown: '탄수화물·단백질·전해질 충분히 보충하고 7~8시간 숙면하세요'
          };
        }
      }
      if (recentRace && role === 'easy_rec' && sessions[0]) {
        sessions[0].distanceKm = Math.min(sessions[0].distanceKm, 5);
        sessions[0].title = '대회 후 초경량 회복 조깅 (' + sessions[0].distanceKm + 'km)';
      }
      var daySync = workoutsMap[dateStr] || null;
      if (daySync) {
        if (sessions.length > 1) {
          if (daySync.amKm > 0) {
            sessions[0].completed = true;
            sessions[0].completedKm = daySync.amKm;
          }
          if (daySync.pmKm > 0) {
            sessions[1].completed = true;
            sessions[1].completedKm = daySync.pmKm;
          }
        } else if (daySync.km > 0) {
          sessions[0].completed = true;
          sessions[0].completedKm = daySync.km;
        }
      } else if (completedDates[dateStr]) {
        sessions.forEach(function (s) {
          s.completed = true;
          s.completedKm = s.distanceKm;
        });
      }

      var dayObj = {
        dayIdx: dIdx,
        date: dateStr,
        sessions: sessions
      };
      syncDaySummaryFromSessions(dayObj);
      days.push(dayObj);
      sumTargetKm += dayObj.distanceKm;
    }

    var plan = {
      frequency: freq,
      trainingMode: trainingMode,
      trainingFocus: focus,
      weekStart: weekStartStr,
      goalSignature: makeGoalSignature(goal, stage, freq, trainingMode, recentRace, focus),
      stageId: stage.id,
      recentRace: recentRace,
      dDay: goal.dDay,
      targetKm: roundHalf(sumTargetKm),
      days: days,
      completedDates: completedDates,
      generatedAt: new Date().toISOString()
    };

    if (window.RG && window.RG.state) {
      window.RG.state.weeklyPlan = plan;
      if (typeof window.RG.save === 'function') {
        window.RG.save(true);
      }
    }
    return plan;
  }

  function ensureWeeklyPlan(forceRegenerate) {
    var state = (window.RG && window.RG.state) || {};
    var plan = state.weeklyPlan;
    var goal = getNormalizedGoal();
    var focus = getTrainingFocus();
    var recentRace = detectRecentCompletedRace();
    var stage = recentRace
      ? { id: 'recovery' }
      : (focus === 'everyday' ? { id: 'everyday' } : getPeriodizationStage(goal.dDay));
    var todayWeekStart = toDateStr(getWeekMonday(getTodayDate()));
    var curMode = (plan && plan.trainingMode) || (state.profile && state.profile.trainingMode) || 'single';

    var needsRegen =
      forceRegenerate ||
      !plan ||
      !Array.isArray(plan.days) ||
      plan.days.length !== 7 ||
      plan.weekStart !== todayWeekStart ||
      plan.goalSignature !== makeGoalSignature(goal, stage, plan.frequency || 4, curMode, recentRace, focus);

    if (needsRegen) {
      plan = generateWeeklyPlan(plan && plan.frequency, curMode);
    } else {
      for (var i = 0; i < plan.days.length; i++) {
        syncDaySummaryFromSessions(plan.days[i]);
      }
      syncPlanWithWorkouts(plan);
    }
    return plan;
  }

  /* =========================================================================
   * 4. 운동 기록 연동 · 주간 충전율 계산
   * ========================================================================= */

  function extractWorkoutDateStr(w) {
    if (!w) return null;
    var raw = w.date || w.startDate || w.startTime || w.createdAt;
    var d = parseLocalDate(raw);
    return d ? toDateStr(d) : null;
  }

  function extractWorkoutKm(w) {
    if (!w) return 0;
    var val = Number(w.distance != null ? w.distance : (w.distanceKm != null ? w.distanceKm : 0));
    return isFinite(val) && val > 0 ? val : 0;
  }

  function extractWorkoutHour(w) {
    if (!w) return 12;
    var t = String(w.startTime || w.time || '').trim();
    var m = t.match(/^(\d{1,2}):(\d{2})/);
    if (m) return parseInt(m[1], 10);
    if (w.date && String(w.date).indexOf('T') !== -1) {
      var d = new Date(w.date);
      if (!isNaN(d.getTime())) return d.getHours();
    }
    return 12;
  }

  function getWorkoutsByDateMap() {
    var map = {};
    var workouts = (window.RG && window.RG.state && Array.isArray(window.RG.state.workouts))
      ? window.RG.state.workouts
      : [];
    for (var i = 0; i < workouts.length; i++) {
      var w = workouts[i];
      var ds = extractWorkoutDateStr(w);
      if (!ds) continue;
      var km = extractWorkoutKm(w);
      var hr = extractWorkoutHour(w);
      if (!map[ds]) {
        map[ds] = { km: 0, amKm: 0, pmKm: 0, count: 0, title: w.customLabel || w.title || w.name || '러닝 기록', items: [] };
      }
      map[ds].km = Math.round((map[ds].km + km) * 100) / 100;
      if (hr < 12) {
        map[ds].amKm = Math.round((map[ds].amKm + km) * 100) / 100;
      } else {
        map[ds].pmKm = Math.round((map[ds].pmKm + km) * 100) / 100;
      }
      map[ds].count += 1;
      map[ds].items.push(w);
    }
    return map;
  }

  function syncPlanWithWorkouts(plan) {
    if (!plan || !Array.isArray(plan.days)) return;
    var wMap = getWorkoutsByDateMap();
    if (!plan.completedDates) plan.completedDates = {};
    var changed = false;

    for (var i = 0; i < plan.days.length; i++) {
      var day = plan.days[i];
      syncDaySummaryFromSessions(day);
      var rec = wMap[day.date];
      if (!rec || rec.km <= 0) continue;

      if (day.sessions.length > 1) {
        var am = day.sessions[0];
        var pm = day.sessions[1];
        if (!am.manualUnchecked && rec.amKm > 0 && (!am.completed || am.completedKm !== rec.amKm)) {
          am.completed = true;
          am.completedKm = rec.amKm;
          changed = true;
        }
        if (!pm.manualUnchecked && rec.pmKm > 0 && (!pm.completed || pm.completedKm !== rec.pmKm)) {
          pm.completed = true;
          pm.completedKm = rec.pmKm;
          changed = true;
        }
      } else {
        var s = day.sessions[0];
        if (!s.manualUnchecked && (!s.completed || s.completedKm !== rec.km)) {
          s.completed = true;
          s.completedKm = rec.km;
          changed = true;
        }
      }
      if (changed) {
        syncDaySummaryFromSessions(day);
        plan.completedDates[day.date] = { km: Math.max(rec.km, day.completedKm), title: day.title };
      }
    }
    if (changed && window.RG && typeof window.RG.save === 'function') {
      window.RG.save(true);
    }
  }

  function computeWeeklyCharge(plan) {
    var targetKm = 0;
    var completedKm = 0;
    var doneSessions = 0;
    var totalSessions = 0;
    var wMap = getWorkoutsByDateMap();

    for (var i = 0; i < plan.days.length; i++) {
      var d = plan.days[i];
      syncDaySummaryFromSessions(d);
      var rec = wMap[d.date];
      for (var j = 0; j < d.sessions.length; j++) {
        var s = d.sessions[j];
        targetKm += Number(s.distanceKm) || 0;
        if (s.type !== 'rest') totalSessions += 1;

        var slotRealKm = 0;
        if (!s.manualUnchecked && rec) {
          if (d.sessions.length > 1) {
            slotRealKm = s.slot === 'am' ? rec.amKm : rec.pmKm;
          } else {
            slotRealKm = rec.km;
          }
        }

        if (slotRealKm > 0) {
          completedKm += slotRealKm;
          if (s.type !== 'rest') doneSessions += 1;
        } else if (s.completed) {
          completedKm += Number(s.completedKm || s.distanceKm) || 0;
          if (s.type !== 'rest') doneSessions += 1;
        }
      }
    }

    targetKm = Math.round(targetKm * 10) / 10;
    completedKm = Math.round(completedKm * 10) / 10;
    var rawPct = targetKm > 0 ? Math.round((completedKm / targetKm) * 100) : 0;
    var barPct = Math.min(100, Math.max(0, rawPct));

    return {
      targetKm: targetKm,
      completedKm: completedKm,
      pct: rawPct,
      barPct: barPct,
      doneSessions: doneSessions,
      totalSessions: totalSessions
    };
  }

  /* =========================================================================
   * 5. 인터랙션 액션 (완료 체크 / 요일 맞교환 / 빈도 변경 / 자동 생성)
   * ========================================================================= */

  function emitPlanUpdated(reason) {
    try {
      window.dispatchEvent(new CustomEvent('rg:plan-updated', {
        detail: { reason: reason || 'updated', plan: window.RG && window.RG.state && window.RG.state.weeklyPlan }
      }));
    } catch (e) { /* noop */ }
  }

  function toast(msg) {
    if (window.RG && typeof window.RG.toast === 'function') {
      window.RG.toast(msg);
    }
  }

  function toggleDayComplete(dayIdx, sessionIdx) {
    var plan = ensureWeeklyPlan(false);
    var day = plan.days[dayIdx];
    if (!day) return;
    syncDaySummaryFromSessions(day);
    if (!plan.completedDates) plan.completedDates = {};

    if (typeof sessionIdx === 'number' && !isNaN(sessionIdx) && day.sessions[sessionIdx]) {
      var sess = day.sessions[sessionIdx];
      sess.completed = !sess.completed;
      sess.manualUnchecked = !sess.completed;
      sess.completedKm = sess.completed ? (sess.completedKm > 0 ? sess.completedKm : sess.distanceKm) : 0;
      syncDaySummaryFromSessions(day);
      if (day.completedKm > 0 || day.completed) {
        plan.completedDates[day.date] = { km: day.completedKm, title: day.title };
      } else {
        delete plan.completedDates[day.date];
      }
      toast(sess.completed
        ? ('' + DAY_NAMES[dayIdx] + '요일 ' + sess.slotLabel + ' 오운완!')
        : (DAY_NAMES[dayIdx] + '요일 ' + sess.slotLabel + ' 체크 해제'));
    } else {
      var nextDone = !day.completed;
      day.sessions.forEach(function (s) {
        s.completed = nextDone;
        s.manualUnchecked = !nextDone;
        s.completedKm = nextDone ? (s.completedKm > 0 ? s.completedKm : s.distanceKm) : 0;
      });
      syncDaySummaryFromSessions(day);
      if (day.completed) {
        plan.completedDates[day.date] = { km: day.completedKm, title: day.title };
        toast('' + DAY_NAMES[dayIdx] + '요일 [' + day.title + '] 완료!');
      } else {
        delete plan.completedDates[day.date];
        toast(DAY_NAMES[dayIdx] + '요일 완료 체크 해제');
      }
    }

    if (window.RG && typeof window.RG.save === 'function') {
      window.RG.save(true);
    }
    emitPlanUpdated('toggle-complete');
    render();
  }

  function toggleDayDoubleSplit(dayIdx) {
    var plan = ensureWeeklyPlan(false);
    var day = plan.days[dayIdx];
    if (!day) return;
    syncDaySummaryFromSessions(day);
    var goal = getNormalizedGoal();
    var stage = getPeriodizationStage(goal.dDay);
    var paces = computeTrainingPaces(goal);
    var zones = computeHeartRateZones();

    if (day.sessions.length > 1) {
      // 2부(오전·오후) -> 1회 훈련으로 통합
      var pm = day.sessions[1];
      var mergedKm = roundHalf(day.distanceKm);
      var merged = Object.assign({}, pm, {
        slot: 'single',
        slotLabel: '1회 훈련',
        distanceKm: mergedKm,
        completed: day.completed,
        completedKm: day.completedKm
      });
      day.sessions = [merged];
      syncDaySummaryFromSessions(day);
      toast(DAY_NAMES[dayIdx] + '요일을 하루 1회 훈련(' + formatKm(mergedKm) + ')으로 합쳤어요');
    } else {
      var cur = day.sessions[0];
      if (cur.type === 'rest') {
        // 휴식일에 가벼운 2부 대신 1회 회복 조깅 추가 안내
        toast('휴식일은 회복을 권장해요. 다른 요일과 ⇄ 맞교환 후 2부로 나눌 수 있어요!');
        return;
      }
      day.sessions = splitSessionIntoAmPm(cur, paces, zones, stage, goal);
      syncDaySummaryFromSessions(day);
      toast('/' + DAY_NAMES[dayIdx] + '요일을 오전·오후 2부 훈련으로 나눴어요!');
    }

    if (window.RG && typeof window.RG.save === 'function') {
      window.RG.save(true);
    }
    emitPlanUpdated('toggle-day-double');
    render();
  }

  function swapDays(idxA, idxB) {
    if (idxA === idxB || idxA < 0 || idxB < 0 || idxA > 6 || idxB > 6) {
      uiState.swapSourceIdx = null;
      render();
      return;
    }
    var plan = ensureWeeklyPlan(false);
    var a = plan.days[idxA];
    var b = plan.days[idxB];
    if (!a || !b) return;

    var tmpSessions = a.sessions;
    a.sessions = b.sessions;
    b.sessions = tmpSessions;
    var tmpBackup = a.restBackup || null;
    a.restBackup = b.restBackup || null;
    b.restBackup = tmpBackup;
    syncDaySummaryFromSessions(a);
    syncDaySummaryFromSessions(b);

    uiState.swapSourceIdx = null;
    if (window.RG && typeof window.RG.save === 'function') {
      window.RG.save(true);
    }
    emitPlanUpdated('swap-days');
    toast('⇄ ' + DAY_NAMES[idxA] + '요일 ↔ ' + DAY_NAMES[idxB] + '요일 일정이 맞교환되었습니다');
    render();
  }

  function recalcPlanTargetKm(plan) {
    if (!plan || !Array.isArray(plan.days)) return;
    var sum = 0;
    for (var i = 0; i < plan.days.length; i++) {
      syncDaySummaryFromSessions(plan.days[i]);
      sum += Number(plan.days[i].distanceKm) || 0;
    }
    plan.targetKm = roundHalf(sum);
  }

  function toggleDayRest(dayIdx) {
    var plan = ensureWeeklyPlan(false);
    var day = plan.days[dayIdx];
    if (!day) return;
    syncDaySummaryFromSessions(day);
    if (!plan.completedDates) plan.completedDates = {};

    if (day.type === 'rest' && Array.isArray(day.restBackup) && day.restBackup.length > 0) {
      // 휴식 전환 전 원래 훈련으로 복구
      day.sessions = day.restBackup.map(function (s) { return Object.assign({}, s); });
      delete day.restBackup;
      syncDaySummaryFromSessions(day);
      recalcPlanTargetKm(plan);
      toast(DAY_NAMES[dayIdx] + '요일 원래 훈련(' + day.badge + ')으로 복구했어요!');
    } else if (day.type !== 'rest') {
      // 약속·피로 시 휴식으로 전환 (원래 세션 백업 보관)
      var zones = computeHeartRateZones();
      day.restBackup = day.sessions.map(function (s) {
        return Object.assign({}, s, { completed: false, completedKm: 0, manualUnchecked: false });
      });
      day.sessions = [{
        slot: 'single',
        slotLabel: '휴식',
        type: 'rest',
        badge: '휴식 전환',
        title: '오늘 하루 푹 쉬기 (휴식 전환)',
        distanceKm: 0,
        paceText: '휴식',
        hrZone: 'Z1',
        hrRange: hrText(zones, 'Z1'),
        guide: {
          warmup: '바쁜 일정이나 피로가 쌓였을 때 쉬는 것도 훌륭한 훈련입니다',
          main: '오늘은 러닝 휴식! 10분 가벼운 스트레칭과 충분한 수분 섭취',
          cooldown: '푹 자고 컨디션을 회복한 뒤 다음 훈련일에 가볍게 이어가세요'
        },
        completed: false,
        completedKm: 0,
        manualUnchecked: true
      }];
      delete plan.completedDates[day.date];
      syncDaySummaryFromSessions(day);
      recalcPlanTargetKm(plan);
      toast(DAY_NAMES[dayIdx] + '요일을 휴식으로 전환했어요. 푹 쉬고 다음에 달려요!');
    } else {
      toast('이미 휴식일이에요! 다른 요일과 ⇄ 맞교환할 수 있어요.');
      return;
    }

    if (window.RG && typeof window.RG.save === 'function') {
      window.RG.save(true);
    }
    emitPlanUpdated('toggle-day-rest');
    render();
  }

  function setFrequency(freq) {
    var f = Number(freq);
    if (f < 3 || f > 6) return;
    var plan = (window.RG && window.RG.state && window.RG.state.weeklyPlan) || {};
    uiState.swapSourceIdx = null;
    generateWeeklyPlan(f, plan.trainingMode || 'single');
    emitPlanUpdated('frequency-change');
    toast('주 ' + f + '회 스케줄로 재구성했습니다');
    render();
  }

  function setTrainingMode(mode) {
    var m = mode === 'double' ? 'double' : 'single';
    var plan = (window.RG && window.RG.state && window.RG.state.weeklyPlan) || {};
    uiState.swapSourceIdx = null;
    generateWeeklyPlan(plan.frequency || 4, m);
    emitPlanUpdated('mode-change');
    toast(m === 'double'
      ? '/오전·오후 2부 병행 플랜으로 구성했어요! (장거리·휴식일은 1회 유지)'
      : '1일 1회 집중 훈련 플랜으로 전환했어요');
    render();
  }

  function setTrainingFocus(nextFocus) {
    var focus = nextFocus === 'everyday' ? 'everyday' : 'race';
    if (window.RG && window.RG.state) {
      window.RG.state.trainingFocus = focus;
    }
    var plan = (window.RG && window.RG.state && window.RG.state.weeklyPlan) || {};
    uiState.swapSourceIdx = null;
    generateWeeklyPlan(plan.frequency || 4, plan.trainingMode || 'single');
    if (window.RG && typeof window.RG.save === 'function') {
      window.RG.save();
    }
    emitPlanUpdated('focus-change');
    toast(focus === 'everyday'
      ? '일상 즐런 모드로 전환했어! 부담 없이 존2로 꾸준히 뛰자'
      : '대회 준비 모드로 전환했어! 목표에 맞춰 알차게 달려보자');
    render();
  }

  function setNextRaceFromRec(raceId) {
    var all = [];
    if (window.RG && window.RG.races && typeof window.RG.races.getAll === 'function') {
      all = window.RG.races.getAll();
    } else if (Array.isArray(window.RG_RACES)) {
      all = window.RG_RACES;
    }
    var race = all.find(function (r) { return r && String(r.id) === String(raceId); });
    if (!race) return;

    var dists = Array.isArray(race.distances) ? race.distances : ['10K'];
    var pickedDist = dists.indexOf('10K') !== -1 ? '10K' : (dists.indexOf('하프') !== -1 ? '하프' : dists[0]);
    var defaultTime = pickedDist === '10K' ? '0:50:00' : (pickedDist === '하프' ? '1:50:00' : '3:55:00');

    if (window.RG && window.RG.races && typeof window.RG.races.applyPrimaryGoal === 'function') {
      window.RG.races.applyPrimaryGoal(race, pickedDist, defaultTime);
    } else if (window.RG && window.RG.state) {
      var distKm = pickedDist === '10K' ? 10 : (pickedDist === '하프' ? 21.0975 : 42.195);
      var sec = pickedDist === '10K' ? 3000 : (pickedDist === '하프' ? 6600 : 14100);
      window.RG.state.primaryGoal = {
        id: race.id,
        raceId: race.id,
        name: race.name,
        date: race.date,
        region: race.region || '수도권',
        venue: race.venue || '',
        distance: pickedDist,
        distanceKm: distKm,
        targetTime: defaultTime,
        targetSec: sec,
        updatedAt: new Date().toISOString()
      };
      window.RG.state.trainingFocus = 'race';
      if (typeof window.RG.save === 'function') window.RG.save();
      window.dispatchEvent(new CustomEvent('rg:goal-changed', { detail: { goal: window.RG.state.primaryGoal } }));
    }
    toast('[' + race.name + ' ' + pickedDist + '] 다음 목표로 설정 완료! 푹 회복하고 같이 준비하자');
    render();
  }

  function autoGeneratePlan() {
    var plan = (window.RG && window.RG.state && window.RG.state.weeklyPlan) || {};
    var focus = getTrainingFocus();
    var goal = getNormalizedGoal();
    var stage = getPeriodizationStage(goal.dDay);
    uiState.swapSourceIdx = null;
    generateWeeklyPlan(plan.frequency || 4, plan.trainingMode || 'single');
    emitPlanUpdated('ai-generate');
    if (focus === 'everyday') {
      toast('이번 주 일상 즐런 루틴 새로 만들었어! 편하게 달려보자');
    } else {
      var dLabel = goal.dDay >= 0 ? 'D-' + goal.dDay : 'D+' + Math.abs(goal.dDay);
      toast('' + dLabel + ' ' + stage.name + ' 맞춤 주간 플랜 생성 완료!');
    }
    render();
  }

  function handleWorkoutSynced(detail) {
    var plan = ensureWeeklyPlan(false);
    syncPlanWithWorkouts(plan);
    emitPlanUpdated('workout-synced');
    render();
  }

  function handleGoalChanged() {
    var prev = (window.RG && window.RG.state && window.RG.state.weeklyPlan) || {};
    uiState.swapSourceIdx = null;
    var goal = getNormalizedGoal();
    var stage = getPeriodizationStage(goal.dDay);
    generateWeeklyPlan(prev.frequency || 4, prev.trainingMode || 'single');
    emitPlanUpdated('goal-changed');
    var dLabel = goal.dDay >= 0 ? 'D-' + goal.dDay : 'D+' + Math.abs(goal.dDay);
    toast('목표 반영: ' + dLabel + ' · ' + stage.name + ' 주간 플랜 갱신');
    render();
  }

  /* =========================================================================
   * 6. 스코프 CSS 스타일 주입 (Strava Orange #FC4C02 중심 모던 러닝앱 톤)
   * ========================================================================= */

  function injectStyles() {
    if (document.getElementById('rg-weekly-plan-styles')) return;
    var style = document.createElement('style');
    style.id = 'rg-weekly-plan-styles';
    style.textContent = [
      '.rg-wp-wrap { font-family: var(--rg-font-sans, "Pretendard", -apple-system, BlinkMacSystemFont, sans-serif); color: var(--rg-ink, #111827); }',
      '.rg-wp-num { font-family: var(--rg-font-display, "Montserrat", "Pretendard", sans-serif); font-variant-numeric: tabular-nums; }',

      /* 홈 화면 압축 카드 */
      '.rg-wp-home-card { background: var(--rg-surface, #FFFFFF); border-radius: 20px; padding: 18px; border: 1px solid var(--rg-border-soft, rgba(17,24,39,0.06)); box-shadow: var(--rg-shadow-sm, 0 4px 14px rgba(11,15,23,0.06)); position: relative; overflow: hidden; }',
      '.rg-wp-home-card::before { content: ""; position: absolute; top: 0; left: 0; right: 0; height: 3px; background: linear-gradient(90deg, #FC4C02 0%, #FF8A3D 100%); }',
      '.rg-wp-home-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; }',
      '.rg-wp-home-kicker { display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 700; color: var(--rg-muted, #6B7280); }',
      '.rg-wp-pill { display: inline-flex; align-items: center; gap: 4px; padding: 3px 9px; border-radius: 999px; font-size: 11px; font-weight: 800; letter-spacing: -0.01em; white-space: nowrap; }',
      '.rg-wp-pill-orange { background: var(--rg-orange-soft, rgba(252,76,2,0.12)); color: var(--rg-orange, #FC4C02); }',
      '.rg-wp-pill-dark { background: var(--rg-dark-2, #141B29); color: #FFFFFF; }',
      '.rg-wp-home-title-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; margin-bottom: 12px; }',
      '.rg-wp-home-title { font-size: 18px; font-weight: 800; letter-spacing: -0.02em; line-height: 1.25; margin: 0; color: var(--rg-ink, #111827); }',
      '.rg-wp-home-sub { font-size: 12px; color: var(--rg-muted, #6B7280); margin-top: 3px; }',
      '.rg-wp-home-metrics { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 14px; }',
      '.rg-wp-metric-box { background: var(--rg-bg, #F5F6F8); border-radius: 12px; padding: 9px 10px; }',
      '.rg-wp-metric-label { font-size: 10px; font-weight: 600; color: var(--rg-muted, #6B7280); margin-bottom: 2px; }',
      '.rg-wp-metric-val { font-size: 14px; font-weight: 800; color: var(--rg-ink, #111827); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',

      /* 에너지 충전율 배터리 바 */
      '.rg-wp-battery-wrap { margin-bottom: 14px; }',
      '.rg-wp-battery-head { display: flex; justify-content: space-between; align-items: center; font-size: 11px; font-weight: 700; margin-bottom: 6px; }',
      '.rg-wp-battery-track { position: relative; height: 10px; border-radius: 999px; background: rgba(17,24,39,0.08); overflow: hidden; }',
      '.rg-wp-battery-track.dark { background: rgba(255,255,255,0.14); height: 11px; }',
      '.rg-wp-battery-fill { height: 100%; border-radius: 999px; background: linear-gradient(90deg, #FC4C02 0%, #FF7A1A 60%, #FFB020 100%); transition: width 0.45s cubic-bezier(0.22,1,0.36,1); box-shadow: 0 0 12px rgba(252,76,2,0.45); }',

      '.rg-wp-home-actions { display: flex; align-items: center; gap: 8px; }',
      '.rg-wp-btn { border: none; border-radius: 12px; font-family: inherit; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 5px; transition: transform 0.12s ease, opacity 0.15s ease, background 0.15s ease; }',
      '.rg-wp-btn:active { transform: scale(0.97); }',
      '.rg-wp-btn-check { flex: 1; padding: 10px 12px; font-size: 13px; background: var(--rg-orange, #FC4C02); color: #FFFFFF; }',
      '.rg-wp-btn-check.done { background: var(--rg-green-soft, rgba(16,185,129,0.14)); color: #059669; }',
      '.rg-wp-btn-ghost { padding: 10px 12px; font-size: 12px; background: var(--rg-bg, #F5F6F8); color: var(--rg-ink, #111827); }',
      '.rg-wp-link-btn { background: none; border: none; color: var(--rg-orange, #FC4C02); font-size: 12px; font-weight: 700; cursor: pointer; padding: 2px 4px; font-family: inherit; }',

      /* 3줄 핵심 가이드 박스 */
      '.rg-wp-guide { margin-top: 12px; padding: 12px 13px; border-radius: 13px; background: rgba(252,76,2,0.05); border: 1px solid rgba(252,76,2,0.14); display: flex; flex-direction: column; gap: 7px; }',
      '.rg-wp-guide-row { display: flex; align-items: flex-start; gap: 8px; font-size: 12px; line-height: 1.45; }',
      '.rg-wp-guide-tag { flex-shrink: 0; font-size: 10px; font-weight: 800; padding: 2px 6px; border-radius: 6px; background: #FFFFFF; color: #FC4C02; border: 1px solid rgba(252,76,2,0.2); min-width: 44px; text-align: center; }',

      /* 플랜 탭 히어로 (주기화 & D-Day 로드맵) */
      '.rg-wp-hero { background: linear-gradient(145deg, #161922 0%, #232838 100%); color: #FFFFFF; border-radius: 22px; padding: 20px 18px; margin-bottom: 14px; position: relative; overflow: hidden; box-shadow: 0 12px 28px rgba(15,23,42,0.16); }',
      '.rg-wp-hero::after { content: ""; position: absolute; right: -40px; top: -40px; width: 160px; height: 160px; border-radius: 50%; background: radial-gradient(circle, rgba(252,76,2,0.32) 0%, rgba(252,76,2,0) 70%); pointer-events: none; }',
      '.rg-wp-hero-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 14px; position: relative; z-index: 1; }',
      '.rg-wp-hero-left { display: flex; align-items: center; gap: 11px; min-width: 0; }',
      '.rg-wp-mascot { width: 48px; height: 48px; object-fit: contain; flex-shrink: 0; filter: drop-shadow(0 4px 10px rgba(0,0,0,0.35)); }',
      '.rg-wp-goal-name { font-size: 15px; font-weight: 800; color: #FFFFFF; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 190px; }',
      '.rg-wp-goal-meta { font-size: 11px; color: rgba(255,255,255,0.68); margin-top: 2px; }',
      '.rg-wp-dday-box { text-align: right; flex-shrink: 0; }',
      '.rg-wp-dday-num { font-size: 28px; font-weight: 900; color: #FC4C02; line-height: 1; letter-spacing: -0.03em; }',
      '.rg-wp-dday-edit { font-size: 11px; color: rgba(255,255,255,0.65); background: rgba(255,255,255,0.1); border: none; border-radius: 999px; padding: 3px 8px; margin-top: 5px; cursor: pointer; font-family: inherit; }',

      '.rg-wp-stage-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; position: relative; z-index: 1; }',
      '.rg-wp-stage-badge { display: inline-flex; align-items: center; gap: 5px; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 800; background: #FC4C02; color: #FFFFFF; }',
      '.rg-wp-stage-desc { font-size: 11.5px; color: rgba(255,255,255,0.82); line-height: 1.4; }',

      /* 5단계 D-Day 타임라인 미니 로드맵 */
      '.rg-wp-roadmap { display: grid; grid-template-columns: repeat(5, 1fr); gap: 4px; margin: 14px 0 16px; position: relative; z-index: 1; }',
      '.rg-wp-rm-step { display: flex; flex-direction: column; align-items: center; position: relative; }',
      '.rg-wp-rm-line { position: absolute; top: 9px; left: -50%; width: 100%; height: 2px; background: rgba(255,255,255,0.16); z-index: 0; }',
      '.rg-wp-rm-step:first-child .rg-wp-rm-line { display: none; }',
      '.rg-wp-rm-step.past .rg-wp-rm-line, .rg-wp-rm-step.active .rg-wp-rm-line { background: #FC4C02; }',
      '.rg-wp-rm-dot { width: 18px; height: 18px; border-radius: 50%; background: #2D3345; border: 2px solid rgba(255,255,255,0.22); z-index: 1; display: flex; align-items: center; justify-content: center; font-size: 9px; font-weight: 900; color: transparent; }',
      '.rg-wp-rm-step.past .rg-wp-rm-dot { background: #FC4C02; border-color: #FC4C02; color: #FFFFFF; }',
      '.rg-wp-rm-step.active .rg-wp-rm-dot { background: #FC4C02; border-color: #FFD1BA; box-shadow: 0 0 0 4px rgba(252,76,2,0.32); color: #FFFFFF; }',
      '.rg-wp-rm-label { font-size: 10.5px; font-weight: 700; color: rgba(255,255,255,0.5); margin-top: 5px; }',
      '.rg-wp-rm-step.active .rg-wp-rm-label { color: #FFFFFF; font-weight: 800; }',
      '.rg-wp-rm-step.past .rg-wp-rm-label { color: rgba(255,255,255,0.78); }',
      '.rg-wp-rm-range { font-size: 9px; color: rgba(255,255,255,0.38); }',

      /* 레이스 위크 카보로딩 배너 */
      '.rg-wp-carbo { background: linear-gradient(135deg, rgba(252,76,2,0.10) 0%, rgba(255,176,32,0.12) 100%); border: 1px solid rgba(252,76,2,0.25); border-radius: 16px; padding: 13px 14px; margin-bottom: 14px; }',
      '.rg-wp-carbo-title { font-size: 13px; font-weight: 800; color: #C2410C; margin-bottom: 7px; display: flex; align-items: center; gap: 6px; }',
      '.rg-wp-carbo-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }',
      '.rg-wp-carbo-item { background: rgba(255,255,255,0.85); border-radius: 10px; padding: 8px; font-size: 11px; line-height: 1.35; }',
      '.rg-wp-carbo-item b { display: block; color: #FC4C02; margin-bottom: 2px; font-size: 11px; }',

      /* 컨트롤 바 (빈도 + AI 생성 + 페이스/심박존 토글) */
      '.rg-wp-controls { background: var(--rg-surface, #FFFFFF); border-radius: 16px; padding: 12px 14px; border: 1px solid var(--rg-border-soft, rgba(17,24,39,0.06)); box-shadow: var(--rg-shadow-xs, 0 1px 2px rgba(11,15,23,0.04)); margin-bottom: 14px; }',
      '.rg-wp-ctrl-collapse-head { width: 100%; border: none; background: transparent; padding: 2px 0; display: flex; align-items: center; justify-content: space-between; gap: 8px; cursor: pointer; font-family: inherit; text-align: left; }',
      '.rg-wp-ctrl-collapse-title { font-size: 13px; font-weight: 800; color: var(--rg-ink, #111827); }',
      '.rg-wp-ctrl-collapse-sub { font-size: 11px; font-weight: 600; color: var(--rg-muted, #6B7280); margin-top: 2px; }',
      '.rg-wp-ctrl-body { margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--rg-border-soft, rgba(17,24,39,0.06)); }',
      '.rg-wp-ctrl-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; flex-wrap: wrap; }',
      '.rg-wp-freq-group { display: flex; gap: 5px; }',
      '.rg-wp-freq-btn { border: 1px solid var(--rg-border, #E5E7EB); background: var(--rg-bg, #F5F6F8); color: var(--rg-muted, #4B5563); border-radius: 10px; padding: 6px 10px; font-size: 12px; font-weight: 700; cursor: pointer; font-family: inherit; transition: all 0.15s; }',
      '.rg-wp-freq-btn.active { background: var(--rg-dark-2, #141B29); color: #FFFFFF; border-color: var(--rg-dark-2, #141B29); }',
      '.rg-wp-ai-btn { width: 100%; padding: 12px 16px; border-radius: 13px; border: none; background: linear-gradient(90deg, #FC4C02 0%, #FF6B1A 100%); color: #FFFFFF; font-size: 14px; font-weight: 800; cursor: pointer; font-family: inherit; box-shadow: var(--rg-shadow-orange, 0 6px 16px rgba(252,76,2,0.28)); display: flex; align-items: center; justify-content: center; gap: 6px; }',
      '.rg-wp-ai-btn:active { transform: scale(0.98); }',

      /* 페이스 · 심박존 레퍼런스 패널 */
      '.rg-wp-zones-toggle { width: 100%; margin-top: 10px; padding: 8px 10px; border-radius: 10px; border: 1px dashed var(--rg-border, #D1D5DB); background: transparent; color: var(--rg-muted, #4B5563); font-size: 12px; font-weight: 700; cursor: pointer; font-family: inherit; display: flex; align-items: center; justify-content: space-between; }',
      '.rg-wp-zones-panel { margin-top: 10px; display: flex; flex-direction: column; gap: 10px; }',
      '.rg-wp-zone-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 5px; }',
      '.rg-wp-zone-chip { background: var(--rg-bg, #F5F6F8); border-radius: 10px; padding: 7px 5px; text-align: center; }',
      '.rg-wp-zone-chip-k { font-size: 10px; font-weight: 800; color: var(--rg-orange, #FC4C02); }',
      '.rg-wp-zone-chip-v { font-size: 10.5px; font-weight: 700; color: var(--rg-ink, #111827); margin-top: 2px; line-height: 1.25; }',
      '.rg-wp-zone-chip-s { font-size: 9.5px; color: var(--rg-muted, #6B7280); margin-top: 1px; }',

      /* 맞교환 안내 배너 */
      '.rg-wp-swap-banner { display: flex; align-items: center; justify-content: space-between; gap: 8px; background: #FFF4EE; border: 1.5px solid #FC4C02; color: #C2410C; border-radius: 14px; padding: 10px 13px; margin-bottom: 10px; font-size: 12.5px; font-weight: 700; }',
      '.rg-wp-swap-cancel { border: none; background: #FC4C02; color: #FFFFFF; border-radius: 8px; padding: 5px 10px; font-size: 11px; font-weight: 800; cursor: pointer; font-family: inherit; }',

      /* 월~일 가로 7일 스트립 + 선택 요일 1장 집중 카드 */
      '.rg-wp-section-title { display: flex; align-items: center; justify-content: space-between; margin: 14px 2px 10px; font-size: 14px; font-weight: 800; }',
      '.rg-wp-week-strip { display: grid; grid-template-columns: repeat(7, 1fr); gap: 5px; margin-bottom: 10px; }',
      '.rg-wp-strip-day { border: 1.5px solid var(--rg-border-soft, rgba(17,24,39,0.08)); background: var(--rg-surface, #FFFFFF); border-radius: 13px; padding: 7px 2px; display: flex; flex-direction: column; align-items: center; gap: 2px; cursor: pointer; font-family: inherit; transition: all 0.14s ease; }',
      '.rg-wp-strip-day:active { transform: scale(0.95); }',
      '.rg-wp-strip-day.is-selected { border-color: #FC4C02; background: rgba(252,76,2,0.09); box-shadow: 0 3px 10px rgba(252,76,2,0.14); }',
      '.rg-wp-strip-day.is-today:not(.is-selected) { border-color: rgba(17,24,39,0.28); }',
      '.rg-wp-strip-day.is-swap-src { border: 2px dashed #FC4C02; background: rgba(252,76,2,0.14); }',
      '.rg-wp-strip-dow { font-size: 10.5px; font-weight: 700; color: var(--rg-muted, #6B7280); line-height: 1.1; }',
      '.rg-wp-strip-day.is-selected .rg-wp-strip-dow { color: #FC4C02; font-weight: 900; }',
      '.rg-wp-strip-num { font-size: 13.5px; font-weight: 900; color: var(--rg-ink, #111827); line-height: 1.15; }',
      '.rg-wp-strip-km { font-size: 9.5px; font-weight: 800; color: var(--rg-muted, #6B7280); line-height: 1.1; white-space: nowrap; }',
      '.rg-wp-strip-day.is-done .rg-wp-strip-km { color: #059669; }',
      '.rg-wp-strip-dot { width: 6px; height: 6px; border-radius: 50%; margin-top: 2px; }',
      '.rg-wp-days-list { display: flex; flex-direction: column; gap: 9px; }',
      '.rg-wp-day-card { background: var(--rg-surface, #FFFFFF); border-radius: 16px; padding: 13px 14px; border: 1.5px solid var(--rg-border-soft, rgba(17,24,39,0.06)); box-shadow: var(--rg-shadow-xs, 0 1px 2px rgba(11,15,23,0.04)); transition: border-color 0.15s, box-shadow 0.15s, transform 0.12s; }',
      '.rg-wp-day-card.today { border-color: #FC4C02; box-shadow: 0 4px 16px rgba(252,76,2,0.12); }',
      '.rg-wp-day-card.completed { background: linear-gradient(135deg, #FFFFFF 0%, rgba(16,185,129,0.05) 100%); }',
      '.rg-wp-day-card.swap-source { border: 2px dashed #FC4C02; background: #FFF7F3; }',
      '.rg-wp-day-card.swap-target { cursor: pointer; border-color: rgba(252,76,2,0.45); }',
      '.rg-wp-day-card.swap-target:hover { background: #FFF7F3; }',
      '.rg-wp-day-main { display: flex; align-items: center; gap: 11px; }',
      '.rg-wp-day-datecol { width: 42px; flex-shrink: 0; text-align: center; padding: 6px 0; border-radius: 11px; background: var(--rg-bg, #F5F6F8); }',
      '.rg-wp-day-card.today .rg-wp-day-datecol { background: #FC4C02; color: #FFFFFF; }',
      '.rg-wp-day-dow { font-size: 13px; font-weight: 800; line-height: 1.1; }',
      '.rg-wp-day-md { font-size: 10px; opacity: 0.72; margin-top: 2px; }',
      '.rg-wp-day-body { flex: 1; min-width: 0; cursor: pointer; }',
      '.rg-wp-day-badges { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; margin-bottom: 3px; }',
      '.rg-wp-today-chip { font-size: 9.5px; font-weight: 900; padding: 2px 6px; border-radius: 6px; background: var(--rg-dark-2, #141B29); color: #FFFFFF; letter-spacing: 0.02em; }',
      '.rg-wp-day-title { font-size: 14px; font-weight: 800; color: var(--rg-ink, #111827); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '.rg-wp-day-meta { font-size: 11.5px; color: var(--rg-muted, #6B7280); margin-top: 2px; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }',
      '.rg-wp-day-actions { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }',
      '.rg-wp-icon-btn { width: 32px; height: 32px; border-radius: 10px; border: 1px solid var(--rg-border, #E5E7EB); background: var(--rg-bg, #F5F6F8); color: var(--rg-muted, #4B5563); display: inline-flex; align-items: center; justify-content: center; font-size: 14px; cursor: pointer; transition: all 0.15s; }',
      '.rg-wp-icon-btn.swap-active { background: #FC4C02; color: #FFFFFF; border-color: #FC4C02; }',
      '.rg-wp-check-circle { width: 32px; height: 32px; border-radius: 50%; border: 2px solid rgba(17,24,39,0.18); background: #FFFFFF; color: transparent; display: inline-flex; align-items: center; justify-content: center; font-size: 14px; font-weight: 900; cursor: pointer; transition: all 0.15s; }',
      '.rg-wp-check-circle.done { background: #FC4C02; border-color: #FC4C02; color: #FFFFFF; box-shadow: 0 3px 10px rgba(252,76,2,0.3); }',

      /* 월간 완료 미니 닷 캘린더 */
      '.rg-wp-cal-card { background: var(--rg-surface, #FFFFFF); border-radius: 18px; padding: 16px; border: 1px solid var(--rg-border-soft, rgba(17,24,39,0.06)); box-shadow: var(--rg-shadow-xs, 0 1px 2px rgba(11,15,23,0.04)); margin-top: 16px; }',
      '.rg-wp-cal-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }',
      '.rg-wp-cal-nav { display: flex; align-items: center; gap: 8px; }',
      '.rg-wp-cal-navbtn { width: 28px; height: 28px; border-radius: 8px; border: 1px solid var(--rg-border, #E5E7EB); background: var(--rg-bg, #F5F6F8); cursor: pointer; font-weight: 800; color: var(--rg-ink, #111827); }',
      '.rg-wp-cal-month { font-size: 14px; font-weight: 800; }',
      '.rg-wp-cal-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 4px; text-align: center; }',
      '.rg-wp-cal-dow { font-size: 10.5px; font-weight: 700; color: var(--rg-muted, #6B7280); padding-bottom: 5px; }',
      '.rg-wp-cal-cell { position: relative; padding: 6px 2px 8px; border-radius: 10px; font-size: 12px; font-weight: 600; cursor: pointer; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; border: 1.5px solid transparent; }',
      '.rg-wp-cal-cell.empty { cursor: default; }',
      '.rg-wp-cal-cell.today { border-color: var(--rg-dark-2, #141B29); font-weight: 900; }',
      '.rg-wp-cal-cell.selected { background: rgba(252,76,2,0.09); border-color: #FC4C02; }',
      '.rg-wp-cal-cell.done-day { background: rgba(252,76,2,0.12); color: #C2410C; font-weight: 800; }',
      '.rg-wp-cal-cell.race-day { background: linear-gradient(135deg, #FC4C02 0%, #FF8A3D 100%); color: #FFFFFF; font-weight: 900; }',
      '.rg-wp-cal-dots { display: flex; align-items: center; justify-content: center; gap: 2px; height: 6px; }',
      '.rg-wp-dot { width: 6px; height: 6px; border-radius: 50%; }',
      '.rg-wp-dot-done { background: #FC4C02; }',
      '.rg-wp-dot-plan { border: 1.5px solid #FC4C02; background: transparent; }',
      '.rg-wp-dot-race { background: #FFD700; }',
      '.rg-wp-cal-legend { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--rg-border-soft, rgba(17,24,39,0.06)); font-size: 11px; color: var(--rg-muted, #6B7280); flex-wrap: wrap; }',
      '.rg-wp-legend-items { display: flex; align-items: center; gap: 10px; }',
      '.rg-wp-legend-item { display: inline-flex; align-items: center; gap: 4px; }',
      '.rg-wp-cal-detail { margin-top: 12px; padding: 13px; border-radius: 14px; background: var(--rg-bg, #F5F6F8); border: 1px solid var(--rg-border-soft, rgba(17,24,39,0.08)); font-size: 12px; display: flex; flex-direction: column; gap: 10px; }',
      '.rg-wp-cal-detail-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }',
      '.rg-wp-cal-detail-date { font-size: 13.5px; font-weight: 900; color: var(--rg-ink, #111827); display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }',
      '.rg-wp-cal-goal-banner { padding: 9px 11px; border-radius: 11px; background: linear-gradient(135deg, rgba(252,76,2,0.12) 0%, rgba(255,138,61,0.14) 100%); border: 1px solid rgba(252,76,2,0.28); color: #C2410C; font-weight: 800; font-size: 12px; }',
      '.rg-wp-cal-wcard { background: var(--rg-surface, #FFFFFF); border-radius: 13px; padding: 12px; border: 1px solid var(--rg-border-soft, rgba(17,24,39,0.06)); box-shadow: 0 2px 6px rgba(15,23,42,0.04); display: flex; flex-direction: column; gap: 9px; }',
      '.rg-wp-cal-wtop { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }',
      '.rg-wp-cal-wtitle { font-size: 13.5px; font-weight: 800; color: var(--rg-ink, #111827); line-height: 1.3; }',
      '.rg-wp-cal-wsub { font-size: 11px; color: var(--rg-muted, #6B7280); margin-top: 2px; }',
      '.rg-wp-cal-wdist { font-size: 19px; font-weight: 900; color: #FC4C02; line-height: 1.05; text-align: right; white-space: nowrap; }',
      '.rg-wp-cal-wdur { font-size: 11px; font-weight: 700; color: var(--rg-muted, #6B7280); text-align: right; margin-top: 2px; }',
      '.rg-wp-cal-metrics { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }',
      '.rg-wp-cal-mbox { background: var(--rg-bg, #F5F6F8); border-radius: 10px; padding: 7px 8px; }',
      '.rg-wp-cal-mlabel { font-size: 10px; font-weight: 700; color: var(--rg-muted, #6B7280); margin-bottom: 2px; }',
      '.rg-wp-cal-mval { font-size: 12.5px; font-weight: 800; color: var(--rg-ink, #111827); white-space: nowrap; }',
      '.rg-wp-cal-mextra { font-size: 11px; color: var(--rg-muted, #4B5563); background: rgba(252,76,2,0.05); border-radius: 9px; padding: 7px 9px; line-height: 1.45; }',
      '.rg-wp-cal-splits-toggle { width: 100%; border: 1px dashed var(--rg-border, #D1D5DB); background: transparent; border-radius: 9px; padding: 6px 9px; font-size: 11px; font-weight: 700; color: var(--rg-muted, #4B5563); cursor: pointer; font-family: inherit; display: flex; align-items: center; justify-content: space-between; }',
      '.rg-wp-cal-splits-list { display: flex; flex-direction: column; gap: 4px; max-height: 190px; overflow-y: auto; padding-right: 2px; }',
      '.rg-wp-cal-split-row { display: grid; grid-template-columns: 44px 1fr 56px 46px; gap: 6px; align-items: center; padding: 4px 8px; border-radius: 8px; background: var(--rg-bg, #F5F6F8); font-size: 11px; }',
      '.rg-wp-cal-empty { font-size: 12px; color: var(--rg-muted, #6B7280); padding: 4px 2px; line-height: 1.5; }',

      /* 오전·오후 2부 세션 UI */
      '.rg-wp-sessions-stack { margin-top: 10px; display: flex; flex-direction: column; gap: 7px; }',
      '.rg-wp-sess-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 9px 11px; border-radius: 12px; background: var(--rg-bg, #F5F6F8); border: 1px solid var(--rg-border-soft, rgba(17,24,39,0.06)); }',
      '.rg-wp-sess-row.done { background: rgba(16,185,129,0.09); border-color: rgba(16,185,129,0.28); }',
      '.rg-wp-sess-left { min-width: 0; flex: 1; }',
      '.rg-wp-sess-top { display: flex; align-items: center; gap: 6px; margin-bottom: 2px; flex-wrap: wrap; }',
      '.rg-wp-slot-chip { font-size: 10.5px; font-weight: 800; padding: 2px 7px; border-radius: 999px; background: #FFFFFF; color: var(--rg-ink, #111827); border: 1px solid var(--rg-border, #E5E7EB); }',
      '.rg-wp-sess-title { font-size: 13px; font-weight: 800; color: var(--rg-ink, #111827); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '.rg-wp-sess-meta { font-size: 11px; color: var(--rg-muted, #6B7280); margin-top: 2px; }',
      '.rg-wp-split-btn { height: 30px; padding: 0 8px; border-radius: 9px; border: 1px solid var(--rg-border, #E5E7EB); background: #FFFFFF; color: var(--rg-muted, #4B5563); font-size: 10.5px; font-weight: 800; cursor: pointer; white-space: nowrap; }',
      '.rg-wp-split-btn.is-double { border-color: rgba(252,76,2,0.35); background: rgba(252,76,2,0.08); color: #FC4C02; }',
      '.rg-wp-split-btn.is-rest { border-color: rgba(100,116,139,0.32); background: rgba(100,116,139,0.08); color: #475569; }',
      '.rg-wp-split-btn.is-restore { border-color: rgba(16,185,129,0.35); background: rgba(16,185,129,0.1); color: #059669; }',

      /* 대회 준비 / 일상 즐런 모드 토글 */
      '.rg-wp-focus-toggle { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding: 4px; border-radius: 15px; background: var(--rg-surface-2, #F3F4F6); border: 1px solid var(--rg-border, #E5E7EB); margin-bottom: 12px; }',
      '.rg-wp-focus-btn { border: none; border-radius: 11px; padding: 9px 8px; font-size: 12.5px; font-weight: 800; cursor: pointer; font-family: inherit; background: transparent; color: var(--rg-muted, #6B7280); transition: all 0.16s ease; }',
      '.rg-wp-focus-btn.active { background: var(--rg-surface, #FFFFFF); color: #FC4C02; box-shadow: 0 2px 8px rgba(15,23,42,0.08); }',
      '.rg-wp-focus-btn.active.everyday { color: #059669; }',

      /* 컨디션 연동 배너 */
      '.rg-wp-cond-banner { margin: 10px 0 12px; padding: 10px 12px; border-radius: 13px; font-size: 12px; line-height: 1.45; border: 1px solid transparent; }',
      '.rg-wp-cond-banner.tired { background: #FFF7ED; border-color: #FDBA74; color: #9A3412; }',
      '.rg-wp-cond-banner.good { background: #ECFDF5; border-color: #6EE7B7; color: #065F46; }',
      '.rg-wp-cond-banner.normal { background: #F8FAFC; border-color: #E2E8F0; color: #334155; }',
      '.rg-wp-cond-title { font-weight: 800; }',
      '.rg-wp-cond-meta { font-size: 11px; opacity: 0.82; margin-top: 3px; font-weight: 600; }',

      /* 완주 후 다음 목표 추천 카드 */
      '.rg-wp-next-rec { background: var(--rg-surface, #FFFFFF); border: 1.5px solid rgba(252,76,2,0.28); border-radius: 18px; padding: 14px; margin-bottom: 14px; box-shadow: 0 6px 18px rgba(252,76,2,0.08); }',
      '.rg-wp-next-rec-head { font-size: 14px; font-weight: 900; color: var(--rg-ink, #111827); margin-bottom: 4px; }',
      '.rg-wp-next-rec-sub { font-size: 11.5px; color: var(--rg-muted, #6B7280); margin-bottom: 10px; }',
      '.rg-wp-next-rec-list { display: flex; flex-direction: column; gap: 8px; }',
      '.rg-wp-next-rec-item { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 11px; border-radius: 13px; background: var(--rg-bg, #F8FAFC); border: 1px solid var(--rg-border-soft, rgba(17,24,39,0.06)); }',
      '.rg-wp-next-rec-name { font-size: 13px; font-weight: 800; color: var(--rg-ink, #111827); }',
      '.rg-wp-next-rec-meta { font-size: 11px; color: var(--rg-muted, #6B7280); margin-top: 2px; }',
      '.rg-wp-next-rec-btn { flex-shrink: 0; border: none; border-radius: 10px; padding: 8px 10px; background: #FC4C02; color: #FFFFFF; font-size: 11.5px; font-weight: 800; cursor: pointer; font-family: inherit; white-space: nowrap; }',

      /* 일상 즐런 히어로 변형 */
      '.rg-wp-hero.is-everyday { background: linear-gradient(145deg, #0F2922 0%, #154234 65%, #1D4D3B 100%); }',
      '.rg-wp-hero.is-everyday::after { background: radial-gradient(circle, rgba(16,185,129,0.34) 0%, rgba(16,185,129,0) 70%); }',

      '@media (max-width: 390px) {',
      '  .rg-wp-zone-grid { grid-template-columns: repeat(3, 1fr); }',
      '  .rg-wp-carbo-grid { grid-template-columns: 1fr; }',
      '}'
    ].join('\n');
    document.head.appendChild(style);
  }

  /* =========================================================================
   * 7. 렌더링: 홈 화면 압축 카드 (#slot-home-today-plan)
   * ========================================================================= */

  function renderHomeTodayCard() {
    var slot = document.getElementById('slot-home-today-plan');
    if (!slot) return;

    var plan = ensureWeeklyPlan(false);
    var goal = getNormalizedGoal();
    var focus = getTrainingFocus();
    var todayCond = getTodayCondition();
    var condBannerHtml = buildConditionBannerHtml(todayCond);
    var recentRace = plan.recentRace || detectRecentCompletedRace();
    var stage = recentRace
      ? {
          id: 'recovery',
          name: '대회 완주 후 회복기 (D+' + recentRace.daysSince + ')',
          shortName: '회복기',
          roadmapIdx: 0,
          color: '#06B6D4',
          summary: recentRace.name + ' 완주 축하해! 지금은 푹 쉬며 회복하자'
        }
      : (focus === 'everyday'
        ? {
            id: 'everyday',
            name: '일상 즐런 모드',
            shortName: '즐런',
            roadmapIdx: 0,
            color: '#10B981',
            summary: '목표 대회가 없어도 괜찮아! 주 3~4회 존2로 꾸준히 뛰는 게 최고야'
          }
        : getPeriodizationStage(goal.dDay));
    var charge = computeWeeklyCharge(plan);
    var todayIdx = getMondayDayIdx(getTodayDate());
    var todaySession = plan.days[todayIdx] || plan.days[0];
    var meta = TYPE_META[todaySession.type] || TYPE_META.easy;
    var dLabel = focus === 'everyday'
      ? '즐런'
      : (goal.dDay > 0 ? 'D-' + goal.dDay : (goal.dDay === 0 ? 'D-DAY' : 'D+' + Math.abs(goal.dDay)));

    var guideHtml = uiState.homeGuideOpen
      ? [
          '<div class="rg-wp-guide">',
          '  <div class="rg-wp-guide-row"><span class="rg-wp-guide-tag">워밍업</span><span>' + escHtml(todaySession.guide.warmup) + '</span></div>',
          '  <div class="rg-wp-guide-row"><span class="rg-wp-guide-tag">본훈련</span><span>' + escHtml(todaySession.guide.main) + '</span></div>',
          '  <div class="rg-wp-guide-row"><span class="rg-wp-guide-tag">쿨다운</span><span>' + escHtml(todaySession.guide.cooldown) + '</span></div>',
          '</div>'
        ].join('')
      : '';

    var isDoubleToday = Array.isArray(todaySession.sessions) && todaySession.sessions.length > 1;
    var homeSessionsHtml = isDoubleToday
      ? '<div class="rg-wp-sessions-stack" style="margin-bottom:14px;">' +
          todaySession.sessions.map(function (s, sIdx) {
            return [
              '<div class="rg-wp-sess-row ' + (s.completed ? 'done' : '') + '">',
              '  <div class="rg-wp-sess-left">',
              '    <div class="rg-wp-sess-top">',
              '      <span class="rg-wp-slot-chip">' + escHtml(s.slotLabel) + '</span>',
              '      <span class="rg-wp-sess-title">' + escHtml(s.title) + '</span>',
              '    </div>',
              '    <div class="rg-wp-sess-meta rg-wp-num">' + escHtml(formatKm(s.distanceKm)) + ' · ' + escHtml(s.paceText) + ' · ' + escHtml(s.hrZone) + ' (' + escHtml(s.hrRange) + ')</div>',
              '  </div>',
              '  <button type="button" class="rg-wp-check-circle ' + (s.completed ? 'done' : '') + '" data-wp-action="toggle-session-complete" data-day-idx="' + todayIdx + '" data-sess-idx="' + sIdx + '" title="' + escHtml(s.slotLabel) + ' 완료 체크">✓</button>',
              '</div>'
            ].join('');
          }).join('') +
        '</div>'
      : [
          '    <div class="rg-wp-home-metrics">',
          '      <div class="rg-wp-metric-box">',
          '        <div class="rg-wp-metric-label">목표 거리</div>',
          '        <div class="rg-wp-metric-val rg-wp-num">' + (todaySession.distanceKm > 0 ? escHtml(formatKm(todaySession.distanceKm)) : '휴식') + '</div>',
          '      </div>',
          '      <div class="rg-wp-metric-box">',
          '        <div class="rg-wp-metric-label">목표 페이스</div>',
          '        <div class="rg-wp-metric-val rg-wp-num">' + escHtml(todaySession.paceText) + '</div>',
          '      </div>',
          '      <div class="rg-wp-metric-box">',
          '        <div class="rg-wp-metric-label">심박존 (' + escHtml(todaySession.hrZone) + ')</div>',
          '        <div class="rg-wp-metric-val rg-wp-num" style="font-size:12.5px;">' + escHtml(todaySession.hrRange) + '</div>',
          '      </div>',
          '    </div>'
        ].join('');

    slot.innerHTML = [
      '<div class="rg-wp-wrap">',
      '  <div class="rg-wp-home-card">',
      '    <div class="rg-wp-home-top">',
      '      <div class="rg-wp-home-kicker">',
      '        <span>오늘의 훈련 · ' + DAY_NAMES[todayIdx] + '요일</span>',
      '        <span class="rg-wp-pill" style="background:' + meta.bg + ';color:' + meta.color + ';">' + escHtml(todaySession.badge) + '</span>',
      '      </div>',
      '      <div style="display:flex;align-items:center;gap:6px;">',
      '        <span class="rg-wp-pill rg-wp-pill-orange rg-wp-num">' + escHtml(dLabel) + '</span>',
      '        <button type="button" class="rg-wp-link-btn" data-wp-action="goto-plan">전체 플랜 →</button>',
      '      </div>',
      '    </div>',
      '    <div class="rg-wp-home-title-row">',
      '      <div>',
      '        <h3 class="rg-wp-home-title">' + escHtml(todaySession.title) + '</h3>',
      '        <div class="rg-wp-home-sub">' + (focus === 'everyday' ? '일상 즐런 · 존2 루틴' : escHtml(goal.name)) + (isDoubleToday ? ' · 총 ' + escHtml(formatKm(todaySession.distanceKm)) : '') + '</div>',
      '      </div>',
      '    </div>',
      homeSessionsHtml,
      '    <div class="rg-wp-battery-wrap">',
      '      <div class="rg-wp-battery-head">',
      '        <span>이번 주 달성률</span>',
      '        <span class="rg-wp-num" style="color:#FC4C02;">' + charge.completedKm.toFixed(1) + ' / ' + charge.targetKm.toFixed(1) + ' km (' + charge.pct + '%)</span>',
      '      </div>',
      '      <div class="rg-wp-battery-track">',
      '        <div class="rg-wp-battery-fill" style="width:' + charge.barPct + '%;"></div>',
      '      </div>',
      '    </div>',
      '    <div class="rg-wp-home-actions">',
      '      <button type="button" class="rg-wp-btn rg-wp-btn-check ' + (todaySession.completed ? 'done' : '') + '" data-wp-action="toggle-complete" data-day-idx="' + todayIdx + '">',
      '        ' + (todaySession.completed ? '✓ 완료됨' : (todaySession.type === 'rest' ? '✓ 휴식 완료' : '✓ 오늘 훈련 완료')),
      '      </button>',
      (todaySession.type !== 'rest' && !todaySession.completed)
        ? '      <button type="button" class="rg-wp-btn rg-wp-btn-ghost" data-wp-action="toggle-day-rest" data-day-idx="' + todayIdx + '" style="white-space:nowrap;">휴식 전환</button>'
        : (todaySession.type === 'rest' && Array.isArray(todaySession.restBackup) && todaySession.restBackup.length > 0
            ? '      <button type="button" class="rg-wp-btn rg-wp-btn-ghost" data-wp-action="toggle-day-rest" data-day-idx="' + todayIdx + '" style="white-space:nowrap;color:#059669;">훈련 복구</button>'
            : ''),
      '      <button type="button" class="rg-wp-btn rg-wp-btn-ghost" data-wp-action="toggle-home-guide" style="white-space:nowrap;">',
      '        ' + (uiState.homeGuideOpen ? '접기 ▴' : '가이드 ▾'),
      '      </button>',
      '    </div>',
      guideHtml,
      '  </div>',
      '</div>'
    ].join('');

    bindSlotEvents(slot);
    if (window.RG && typeof window.RG.syncHomeWidget === 'function') {
      window.RG.syncHomeWidget();
    }
  }

  /* =========================================================================
   * 8. 렌더링: 플랜 탭 주간 플랜 메인 뷰 (#slot-plan-weekly)
   * ========================================================================= */

  function renderMonthlyCalendar(plan, goal) {
    var year = uiState.calYear;
    var month = uiState.calMonth; // 0..11
    var firstDay = new Date(year, month, 1);
    var daysInMonth = new Date(year, month + 1, 0).getDate();
    var startOffset = getMondayDayIdx(firstDay); // 월요일 시작
    var todayStr = toDateStr(getTodayDate());

    var wMap = getWorkoutsByDateMap();
    var planByDate = {};
    for (var i = 0; i < plan.days.length; i++) {
      planByDate[plan.days[i].date] = plan.days[i];
    }

    var monthDoneDays = 0;
    var monthDoneKm = 0;
    var cellsHtml = '';

    for (var b = 0; b < startOffset; b++) {
      cellsHtml += '<div class="rg-wp-cal-cell empty"></div>';
    }

    for (var dayNum = 1; dayNum <= daysInMonth; dayNum++) {
      var ds = year + '-' + pad2(month + 1) + '-' + pad2(dayNum);
      var synced = wMap[ds];
      var planDay = planByDate[ds];
      var savedDone = plan.completedDates && plan.completedDates[ds];
      var isDone = !!((synced && synced.km > 0) || (planDay && planDay.completed) || savedDone);
      var isScheduled = !!(planDay && planDay.type !== 'rest' && !isDone);
      var isRace = ds === goal.date;
      var isToday = ds === todayStr;
      var isSelected = ds === uiState.selectedCalDate;

      if (isDone) {
        monthDoneDays += 1;
        var dayKm = synced ? synced.km : (savedDone ? Number(savedDone.km || 0) : (planDay ? Number(planDay.completedKm || planDay.distanceKm || 0) : 0));
        monthDoneKm += dayKm;
      }

      var cls = ['rg-wp-cal-cell'];
      if (isRace) cls.push('race-day');
      else if (isDone) cls.push('done-day');
      if (isToday) cls.push('today');
      if (isSelected) cls.push('selected');

      var dots = '';
      if (isRace) dots += '<span class="rg-wp-dot rg-wp-dot-race"></span>';
      else if (isDone) dots += '<span class="rg-wp-dot rg-wp-dot-done"></span>';
      else if (isScheduled) dots += '<span class="rg-wp-dot rg-wp-dot-plan"></span>';

      cellsHtml += [
        '<div class="' + cls.join(' ') + '" data-wp-action="select-cal-date" data-date="' + ds + '">',
        '  <span class="rg-wp-num">' + dayNum + '</span>',
        '  <span class="rg-wp-cal-dots">' + dots + '</span>',
        '</div>'
      ].join('');
    }

    // 선택된 날짜 상세 운동 기록 카드
    var detailHtml = '';
    if (uiState.selectedCalDate) {
      var sel = uiState.selectedCalDate;
      var selDateObj = parseLocalDate(sel);
      var selDow = selDateObj ? DAY_NAMES[getMondayDayIdx(selDateObj)] : '';
      var selDateTitle = selDateObj
        ? (selDateObj.getFullYear() + '년 ' + (selDateObj.getMonth() + 1) + '월 ' + selDateObj.getDate() + '일 (' + selDow + ')')
        : formatShortMD(sel);
      var selSync = wMap[sel];
      var selPlan = planByDate[sel];
      var selSaved = plan.completedDates && plan.completedDates[sel];
      var shoesList = (window.RG && window.RG.state && Array.isArray(window.RG.state.shoes)) ? window.RG.state.shoes : [];

      var blocks = [];
      if (sel === goal.date) {
        blocks.push('<div class="rg-wp-cal-goal-banner">목표 대회일 · ' + escHtml(goal.name) + ' (' + escHtml(goal.distLabel) + ' · 목표 ' + escHtml(goal.targetTime) + ')</div>');
      }

      if (selSync && Array.isArray(selSync.items) && selSync.items.length > 0) {
        selSync.items.forEach(function (w, idx) {
          var wId = String(w.id || (sel + '_' + idx));
          var wTitle = w.customLabel || w.title || w.name || '러닝 기록';
          var wDist = extractWorkoutKm(w);
          var wDurSec = Number(w.durationSec || w.duration || 0);
          var wDurText = w.durationText || (wDurSec > 0 ? formatDuration(wDurSec) : '-');
          var wPace = w.avgPace || w.pace || (w.avgPaceSec ? formatPace(w.avgPaceSec).replace('/km', '') : "-'--\"");
          var paceDisplay = String(wPace).indexOf('/km') !== -1 ? String(wPace) : (String(wPace) + '/km');
          var avgHr = Number(w.avgHr || 0);
          var maxHr = Number(w.maxHr || 0);
          var hrDisplay = avgHr > 0 ? (Math.round(avgHr) + ' bpm' + (maxHr > 0 ? ' (최대 ' + Math.round(maxHr) + ')' : '')) : '-';
          var cad = Number(w.cadence || 0);
          var cal = Number(w.calories || 0);
          var ele = Number(w.elevationGain || w.elevation || 0);
          var srcName = w.sourceName || w.source || '동기화';
          var timePart = w.startTime || w.time || '';
          var gpsTag = (w.hasGps || (Array.isArray(w.gpsTrack) && w.gpsTrack.length >= 2)) ? ' ·GPS' : '';
          var shoeObj = w.shoeId ? shoesList.find(function (sh) { return sh && sh.id === w.shoeId; }) : null;
          var shoeName = shoeObj ? (shoeObj.brand ? (shoeObj.brand + ' ' + shoeObj.name) : shoeObj.name) : '';

          var metricBoxes = [
            '<div class="rg-wp-cal-mbox"><div class="rg-wp-cal-mlabel">평균 페이스</div><div class="rg-wp-cal-mval rg-wp-num">' + escHtml(paceDisplay) + '</div></div>',
            '<div class="rg-wp-cal-mbox"><div class="rg-wp-cal-mlabel">운동 시간</div><div class="rg-wp-cal-mval rg-wp-num">' + escHtml(wDurText) + '</div></div>',
            '<div class="rg-wp-cal-mbox"><div class="rg-wp-cal-mlabel">평균 심박</div><div class="rg-wp-cal-mval rg-wp-num">' + escHtml(avgHr > 0 ? (Math.round(avgHr) + ' bpm') : '-') + '</div></div>',
            '<div class="rg-wp-cal-mbox"><div class="rg-wp-cal-mlabel">케이던스</div><div class="rg-wp-cal-mval rg-wp-num">' + escHtml(cad > 0 ? (Math.round(cad) + ' spm') : '-') + '</div></div>',
            '<div class="rg-wp-cal-mbox"><div class="rg-wp-cal-mlabel">칼로리</div><div class="rg-wp-cal-mval rg-wp-num">' + escHtml(cal > 0 ? (Math.round(cal).toLocaleString() + ' kcal') : '-') + '</div></div>',
            '<div class="rg-wp-cal-mbox"><div class="rg-wp-cal-mlabel">상승 고도</div><div class="rg-wp-cal-mval rg-wp-num">' + escHtml(ele > 0 ? ('+' + Math.round(ele) + ' m') : '-') + '</div></div>'
          ].join('');

          var extraParts = [];
          if (maxHr > 0) extraParts.push('최대 심박 ' + Math.round(maxHr) + ' bpm');
          if (shoeName) extraParts.push('' + shoeName);
          if (w.memo) extraParts.push('' + w.memo);
          var extraHtml = extraParts.length
            ? '<div class="rg-wp-cal-mextra">' + escHtml(extraParts.join(' · ')) + '</div>'
            : '';

          var splitsHtml = '';
          if (Array.isArray(w.splits) && w.splits.length > 0) {
            var isSplitsOpen = uiState.calSplitsOpenId === wId;
            splitsHtml = [
              '<button type="button" class="rg-wp-cal-splits-toggle" data-wp-action="toggle-cal-splits" data-workout-id="' + escHtml(wId) + '">',
              '  <span>구간별(1km) 페이스·심박 (' + w.splits.length + '구간)</span>',
              '  <span>' + (isSplitsOpen ? '접기 ▴' : '펼치기 ▾') + '</span>',
              '</button>',
              isSplitsOpen
                ? '<div class="rg-wp-cal-splits-list">' +
                    w.splits.map(function (sp, spIdx) {
                      var spPace = sp.pace || formatPace(sp.paceSec || 0).replace('/km', '');
                      var spHr = Number(sp.hr || 0) > 0 ? (Math.round(sp.hr) + 'bpm') : '-';
                      var spEle = Number(sp.eleDiff || 0);
                      var spEleTxt = spEle !== 0 ? ((spEle > 0 ? '+' : '') + spEle + 'm') : '-';
                      return '<div class="rg-wp-cal-split-row rg-wp-num"><b>' + (sp.km || (spIdx + 1)) + 'km</b><span>' + escHtml(spPace) + '/km</span><span>' + escHtml(spHr) + '</span><span style="text-align:right;color:var(--rg-muted,#6B7280);">' + escHtml(spEleTxt) + '</span></div>';
                    }).join('') +
                  '</div>'
                : ''
            ].join('');
          }

          blocks.push([
            '<div class="rg-wp-cal-wcard">',
            '  <div class="rg-wp-cal-wtop">',
            '    <div style="min-width:0;flex:1;">',
            '      <div class="rg-wp-cal-wtitle">' + escHtml(wTitle) + '</div>',
            '      <div class="rg-wp-cal-wsub rg-wp-num">' + escHtml((timePart ? timePart + ' · ' : '') + srcName + gpsTag) + '</div>',
            '    </div>',
            '    <div>',
            '      <div class="rg-wp-cal-wdist rg-wp-num">' + wDist.toFixed(2) + ' km</div>',
            '      <div class="rg-wp-cal-wdur rg-wp-num">' + escHtml(wDurText) + '</div>',
            '    </div>',
            '  </div>',
            '  <div class="rg-wp-cal-metrics">' + metricBoxes + '</div>',
            extraHtml,
            splitsHtml,
            w.id ? ('  <div class="st-wk-actions"><button type="button" class="st-wk-btn" data-wp-action="edit-workout" data-workout-id="' + escHtml(w.id) + '">수정</button><button type="button" class="st-wk-btn is-danger" data-wp-action="delete-workout" data-workout-id="' + escHtml(w.id) + '">삭제</button></div>') : '',
            '</div>'
          ].join(''));
        });
      } else if (selSaved) {
        blocks.push([
          '<div class="rg-wp-cal-wcard">',
          '  <div class="rg-wp-cal-wtop">',
          '    <div><div class="rg-wp-cal-wtitle">' + escHtml(selSaved.title || '훈련 완료') + '</div><div class="rg-wp-cal-wsub">수동 완료 체크 기록</div></div>',
          '    <div class="rg-wp-cal-wdist rg-wp-num">' + Number(selSaved.km || 0).toFixed(1) + ' km</div>',
          '  </div>',
          '</div>'
        ].join(''));
      } else if (selPlan) {
        blocks.push([
          '<div class="rg-wp-cal-wcard">',
          '  <div class="rg-wp-cal-wtop">',
          '    <div>',
          '      <div class="rg-wp-cal-wtitle">' + (selPlan.type === 'rest' ? '휴식일' : ('예정 · ' + escHtml(selPlan.title))) + '</div>',
          '      <div class="rg-wp-cal-wsub rg-wp-num">' + (selPlan.distanceKm > 0 ? (escHtml(selPlan.paceText) + ' · ' + escHtml(selPlan.hrZone) + ' (' + escHtml(selPlan.hrRange) + ')') : '회복 휴무 · 스트레칭 & 수분 보충') + '</div>',
          '    </div>',
          selPlan.distanceKm > 0 ? ('    <div class="rg-wp-cal-wdist rg-wp-num">' + escHtml(formatKm(selPlan.distanceKm)) + '</div>') : '',
          '  </div>',
          '</div>'
        ].join(''));
      } else if (sel !== goal.date) {
        blocks.push('<div class="rg-wp-cal-empty">이날 기록이 없어요.</div>');
      }

      var headerBadge = (selSync && selSync.km > 0)
        ? '<span class="rg-wp-pill rg-wp-pill-orange rg-wp-num">총 ' + selSync.km.toFixed(2) + 'km · ' + selSync.count + '건</span>'
        : '';

      detailHtml = [
        '<div class="rg-wp-cal-detail">',
        '  <div class="rg-wp-cal-detail-head">',
        '    <div class="rg-wp-cal-detail-date rg-wp-num"><span>' + escHtml(selDateTitle) + '</span>' + headerBadge + '</div>',
        '    <button type="button" class="rg-wp-link-btn" data-wp-action="clear-cal-date">닫기</button>',
        '  </div>',
        blocks.join(''),
        '</div>'
      ].join('');
    }

    return [
      '<div class="rg-wp-cal-card">',
      '  <div class="rg-wp-cal-head">',
      '    <div class="rg-wp-cal-nav">',
      '      <button type="button" class="rg-wp-cal-navbtn" data-wp-action="cal-prev" aria-label="이전 달">‹</button>',
      '      <span class="rg-wp-cal-month rg-wp-num">' + year + '년 ' + (month + 1) + '월</span>',
      '      <button type="button" class="rg-wp-cal-navbtn" data-wp-action="cal-next" aria-label="다음 달">›</button>',
      '    </div>',
      '    <span class="rg-wp-pill rg-wp-pill-orange rg-wp-num">완주 ' + monthDoneDays + '일 · ' + monthDoneKm.toFixed(1) + 'km</span>',
      '  </div>',
      '  <div class="rg-wp-cal-grid">',
      DAY_NAMES.map(function (n) { return '<div class="rg-wp-cal-dow">' + n + '</div>'; }).join(''),
      cellsHtml,
      '  </div>',
      detailHtml,
      '  <div class="rg-wp-cal-legend">',
      '    <div class="rg-wp-legend-items">',
      '      <span class="rg-wp-legend-item"><span class="rg-wp-dot rg-wp-dot-done"></span>완주</span>',
      '      <span class="rg-wp-legend-item"><span class="rg-wp-dot rg-wp-dot-plan"></span>예정</span>',
      '      <span class="rg-wp-legend-item"><span class="rg-wp-dot rg-wp-dot-race"></span>목표 대회</span>',
      '    </div>',
      '    <span>날짜를 탭해 상세 확인</span>',
      '  </div>',
      '</div>'
    ].join('');
  }

  function renderPlanWeeklyView() {
    var slot = document.getElementById('slot-plan-weekly');
    if (!slot) return;

    var plan = ensureWeeklyPlan(false);
    var goal = getNormalizedGoal();
    var focus = getTrainingFocus();
    var todayCond = getTodayCondition();
    var condBannerHtml = buildConditionBannerHtml(todayCond);
    var recentRace = plan.recentRace || detectRecentCompletedRace();
    var stage = recentRace
      ? {
          id: 'recovery',
          name: '대회 완주 후 회복기 (D+' + recentRace.daysSince + ')',
          shortName: '회복기',
          roadmapIdx: 0,
          color: '#06B6D4',
          summary: recentRace.name + ' 완주 축하해! 지금은 푹 쉬며 회복하자'
        }
      : (focus === 'everyday'
        ? {
            id: 'everyday',
            name: '일상 즐런 모드',
            shortName: '즐런',
            roadmapIdx: 0,
            color: '#10B981',
            summary: '목표 대회가 없어도 괜찮아! 주 3~4회 존2로 꾸준히 뛰는 게 최고야'
          }
        : getPeriodizationStage(goal.dDay));
    var paces = computeTrainingPaces(goal);
    var zones = computeHeartRateZones();
    var charge = computeWeeklyCharge(plan);
    var todayIdx = getMondayDayIdx(getTodayDate());
    var dLabel = goal.dDay > 0 ? 'D-' + goal.dDay : (goal.dDay === 0 ? 'D-DAY' : 'D+' + Math.abs(goal.dDay));
    var mascotSrc = (window.RG && typeof window.RG.mascot === 'function') ? window.RG.mascot('calendar') : 'assets/mascots/calendar.png';

    // 0) 모드 전환 토글 (대회 준비 모드 vs 일상 즐런 모드)
    var focusToggleHtml = [
      '<div class="rg-wp-focus-toggle" role="tablist" aria-label="플랜 모드 전환">',
      '  <button type="button" class="rg-wp-focus-btn ' + (focus === 'race' ? 'active' : '') + '" data-wp-action="set-focus" data-focus="race">대회 준비 모드</button>',
      '  <button type="button" class="rg-wp-focus-btn everyday ' + (focus === 'everyday' ? 'active' : '') + '" data-wp-action="set-focus" data-focus="everyday">일상 즐런 모드</button>',
      '</div>'
    ].join('');

    // 완주 후 다음 대회 추천 카드 (아직 미래의 다음 목표 대회가 설정되지 않았을 때만 표시)
    var hasFutureNextGoal = Boolean(
      goal && goal.hasUserGoal && goal.dDay > 0 &&
      (!recentRace || !recentRace.date || goal.date > recentRace.date)
    );
    var postRaceRecHtml = '';
    if (recentRace && !hasFutureNextGoal) {
      var recList = getPostRaceRecommendations(recentRace, goal);
      if (recList.length) {
        postRaceRecHtml = [
          '<div class="rg-wp-next-rec">',
          '  <div class="rg-wp-next-rec-head">완주 축하해! 다음 목표는 어때?</div>',
          '  <div class="rg-wp-next-rec-sub">회복 끝나고 딱 준비하기 좋은 4~12주 뒤 인기 10K · 하프 대회야</div>',
          '  <div class="rg-wp-next-rec-list">',
          recList.map(function (r) {
            var dStr = 'D-' + r._dDay;
            var distsTxt = Array.isArray(r.distances) ? r.distances.filter(function (d) { return d === '10K' || d === '하프' || d === '풀'; }).join('·') : '10K';
            return [
              '<div class="rg-wp-next-rec-item">',
              '  <div style="min-width:0;flex:1;">',
              '    <div class="rg-wp-next-rec-name">' + escHtml(r.name) + '</div>',
              '    <div class="rg-wp-next-rec-meta rg-wp-num">' + escHtml(r.date) + ' (' + escHtml(dStr) + ') · ' + escHtml(r.region) + ' · ' + escHtml(distsTxt) + '</div>',
              '  </div>',
              '  <button type="button" class="rg-wp-next-rec-btn" data-wp-action="set-next-race" data-race-id="' + escHtml(r.id) + '">다음 목표로 설정</button>',
              '</div>'
            ].join('');
          }).join(''),
          '  </div>',
          '</div>'
        ].join('');
      }
    }

    // 1) D-Day 타임라인 5단계 미니 로드맵
    var roadmapHtml = ROADMAP_STEPS.map(function (step, idx) {
      var cls = idx < stage.roadmapIdx ? 'past' : (idx === stage.roadmapIdx ? 'active' : '');
      var dotMark = idx < stage.roadmapIdx ? '✓' : (idx === stage.roadmapIdx ? '●' : '');
      return [
        '<div class="rg-wp-rm-step ' + cls + '">',
        '  <div class="rg-wp-rm-line"></div>',
        '  <div class="rg-wp-rm-dot">' + dotMark + '</div>',
        '  <div class="rg-wp-rm-label">' + step.label + '</div>',
        '  <div class="rg-wp-rm-range rg-wp-num">' + step.range + '</div>',
        '</div>'
      ].join('');
    }).join('');

    // 2) 대회 직후 회복기 자동 보호 배너 또는 레이스 위크 카보로딩 안내
    var carboHtml = recentRace
      ? [
          '<div class="rg-wp-carbo" style="background:linear-gradient(135deg,#ECFEFF 0%,#F0FDF4 100%);border-color:#67E8F9;color:#0E7490;">',
          '  <div class="rg-wp-carbo-title" style="color:#0F766E;">' + escHtml(recentRace.name) + ' 완주 감지 (D+' + recentRace.daysSince + ') · 회복기 자동 적용!</div>',
          '  <div style="font-size:12px;line-height:1.5;color:#155E75;">다음 목표(' + escHtml(goal.name) + ')가 있어도 대회 직후 무리한 훈련을 막기 위해 <b>완주 후 ' + recentRace.restDaysTotal + '일 완전 휴식 + 초경량 회복 조깅</b>으로 자동 전환했어요. 충분히 회복한 뒤 다음 주부터 천천히 빌드업하세요!</div>',
          '</div>'
        ].join('')
      : (stage.id === 'raceweek'
      ? [
          '<div class="rg-wp-carbo">',
          '  <div class="rg-wp-carbo-title">🍝 레이스 위크 카보로딩 & 컨디션 가이드</div>',
          '  <div class="rg-wp-carbo-grid">',
          '    <div class="rg-wp-carbo-item"><b>D-3 ~ D-1</b>탄수화물 비중 70% (밥·면·떡), 기름진 음식·과식 피하기</div>',
          '    <div class="rg-wp-carbo-item"><b>수분·전해질</b>하루 2L 이상 조금씩 자주 섭취, 이온음료로 미네랄 충전</div>',
          '    <div class="rg-wp-carbo-item"><b>대회 당일</b>출발 3시간 전 익숙한 식사, 새 신발·새 에너지젤 금지</div>',
          '  </div>',
          '</div>'
        ].join('')
      : '');

    // 3) 빈도 선택 버튼 (주 3~6회)
    var freqBtns = [3, 4, 5, 6].map(function (f) {
      return '<button type="button" class="rg-wp-freq-btn ' + (plan.frequency === f ? 'active' : '') + '" data-wp-action="set-freq" data-freq="' + f + '">주 ' + f + '회</button>';
    }).join('');

    // 4) 과학적 페이스 & 심박존 패널
    var zonesPanelHtml = uiState.showZonesPanel
      ? [
          '<div class="rg-wp-zones-panel">',
          '  <div>',
          '    <div style="font-size:11px;font-weight:800;color:var(--rg-muted,#6B7280);margin-bottom:6px;">목표 기록(' + escHtml(goal.distLabel + ' ' + goal.targetTime) + ') 산출 훈련 페이스</div>',
          '    <div class="rg-wp-zone-grid">',
          '      <div class="rg-wp-zone-chip"><div class="rg-wp-zone-chip-k">Easy</div><div class="rg-wp-zone-chip-v rg-wp-num">' + escHtml(paces.easy.replace('/km', '')) + '</div><div class="rg-wp-zone-chip-s">조깅</div></div>',
          '      <div class="rg-wp-zone-chip"><div class="rg-wp-zone-chip-k">LSD</div><div class="rg-wp-zone-chip-v rg-wp-num">' + escHtml(paces.lsd.replace('/km', '')) + '</div><div class="rg-wp-zone-chip-s">장거리</div></div>',
          '      <div class="rg-wp-zone-chip"><div class="rg-wp-zone-chip-k">RP</div><div class="rg-wp-zone-chip-v rg-wp-num">' + escHtml(paces.rp.replace('/km', '')) + '</div><div class="rg-wp-zone-chip-s">레이스</div></div>',
          '      <div class="rg-wp-zone-chip"><div class="rg-wp-zone-chip-k">LT</div><div class="rg-wp-zone-chip-v rg-wp-num">' + escHtml(paces.lt.replace('/km', '')) + '</div><div class="rg-wp-zone-chip-s">역치</div></div>',
          '      <div class="rg-wp-zone-chip"><div class="rg-wp-zone-chip-k">INT</div><div class="rg-wp-zone-chip-v rg-wp-num">' + escHtml(paces.interval.replace('/km', '')) + '</div><div class="rg-wp-zone-chip-s">인터벌</div></div>',
          '    </div>',
          '  </div>',
          '  <div>',
          '    <div style="font-size:11px;font-weight:800;color:var(--rg-muted,#6B7280);margin-bottom:6px;">나이 기반 심박존 (만 ' + zones.age + '세 · 최대심박 ' + zones.maxHR + ' bpm)</div>',
          '    <div class="rg-wp-zone-grid">',
          ['Z1', 'Z2', 'Z3', 'Z4', 'Z5'].map(function (zk) {
            var z = zones[zk];
            return '<div class="rg-wp-zone-chip"><div class="rg-wp-zone-chip-k" style="color:' + z.color + ';">' + z.code + '</div><div class="rg-wp-zone-chip-v rg-wp-num">' + z.min + '~' + z.max + '</div><div class="rg-wp-zone-chip-s">' + z.name + '</div></div>';
          }).join(''),
          '    </div>',
          '  </div>',
          '</div>'
        ].join('')
      : '';

    // 5) 맞교환 배너
    var swapBannerHtml = uiState.swapSourceIdx !== null
      ? [
          '<div class="rg-wp-swap-banner">',
          '  <span>⇄ <b>' + DAY_NAMES[uiState.swapSourceIdx] + '요일(' + escHtml(plan.days[uiState.swapSourceIdx].badge) + ')</b>과 맞교환할 요일을 선택하세요</span>',
          '  <button type="button" class="rg-wp-swap-cancel" data-wp-action="cancel-swap">취소</button>',
          '</div>'
        ].join('')
      : '';

    // 6) 월~일 가로 7일 스트립 + 선택 요일 1장 집중 카드 (전체 보기 토글 지원)
    var activeDayIdx = (uiState.selectedDayIdx != null && uiState.selectedDayIdx >= 0 && uiState.selectedDayIdx < 7)
      ? uiState.selectedDayIdx
      : todayIdx;

    function buildDayCardHtml(day, idx) {
      syncDaySummaryFromSessions(day);
      var meta = TYPE_META[day.type] || TYPE_META.easy;
      var isToday = idx === todayIdx;
      var isExpanded = uiState.expandedDayIdx === idx;
      var isSwapSrc = uiState.swapSourceIdx === idx;
      var isSwapMode = uiState.swapSourceIdx !== null;
      var isDouble = day.sessions.length > 1;
      var canSplit = day.type !== 'rest' && day.type !== 'race';
      var canRest = day.type !== 'rest' && day.type !== 'race';
      var canRestore = day.type === 'rest' && Array.isArray(day.restBackup) && day.restBackup.length > 0;

      var cardCls = ['rg-wp-day-card'];
      if (isToday) cardCls.push('today');
      if (day.completed) cardCls.push('completed');
      if (isSwapSrc) cardCls.push('swap-source');
      else if (isSwapMode) cardCls.push('swap-target');

      var subSessionsHtml = isDouble
        ? '<div class="rg-wp-sessions-stack">' +
            day.sessions.map(function (s, sIdx) {
              return [
                '<div class="rg-wp-sess-row ' + (s.completed ? 'done' : '') + '">',
                '  <div class="rg-wp-sess-left">',
                '    <div class="rg-wp-sess-top">',
                '      <span class="rg-wp-slot-chip">' + escHtml(s.slotLabel) + '</span>',
                '      <span class="rg-wp-sess-title">' + escHtml(s.title) + '</span>',
                '    </div>',
                '    <div class="rg-wp-sess-meta rg-wp-num">' + escHtml(formatKm(s.distanceKm)) + ' · ' + escHtml(s.paceText) + ' · ' + escHtml(s.hrZone) + ' (' + escHtml(s.hrRange) + ')</div>',
                '  </div>',
                '  <button type="button" class="rg-wp-check-circle ' + (s.completed ? 'done' : '') + '" data-wp-action="toggle-session-complete" data-day-idx="' + idx + '" data-sess-idx="' + sIdx + '" title="' + escHtml(s.slotLabel) + ' 완료 체크">✓</button>',
                '</div>'
              ].join('');
            }).join('') +
          '</div>'
        : '';

      var guideBlock = isExpanded
        ? [
            '<div class="rg-wp-guide">',
            '  <div class="rg-wp-guide-row"><span class="rg-wp-guide-tag">워밍업</span><span>' + escHtml(day.guide.warmup) + '</span></div>',
            '  <div class="rg-wp-guide-row"><span class="rg-wp-guide-tag">본훈련</span><span>' + escHtml(day.guide.main) + '</span></div>',
            '  <div class="rg-wp-guide-row"><span class="rg-wp-guide-tag">쿨다운</span><span>' + escHtml(day.guide.cooldown) + '</span></div>',
            '</div>'
          ].join('')
        : '';

      return [
        '<div class="' + cardCls.join(' ') + '" data-day-card="' + idx + '">',
        '  <div class="rg-wp-day-main">',
        '    <div class="rg-wp-day-datecol">',
        '      <div class="rg-wp-day-dow">' + DAY_NAMES[idx] + '</div>',
        '      <div class="rg-wp-day-md rg-wp-num">' + escHtml(formatShortMD(day.date)) + '</div>',
        '    </div>',
        '    <div class="rg-wp-day-body" data-wp-action="' + (isSwapMode && !isSwapSrc ? 'exec-swap' : 'toggle-day-guide') + '" data-day-idx="' + idx + '">',
        '      <div class="rg-wp-day-badges">',
        '        <span class="rg-wp-pill" style="background:' + meta.bg + ';color:' + meta.color + ';">' + escHtml(day.badge) + '</span>',
        isToday ? '        <span class="rg-wp-today-chip">TODAY</span>' : '',
        isSwapSrc ? '        <span class="rg-wp-pill rg-wp-pill-orange">이동 선택됨</span>' : '',
        '      </div>',
        '      <div class="rg-wp-day-title">' + escHtml(day.title) + '</div>',
        '      <div class="rg-wp-day-meta rg-wp-num">',
        day.distanceKm > 0
          ? (isDouble
              ? '<span>총 ' + escHtml(formatKm(day.distanceKm)) + '</span><span>·</span><span>' + escHtml(formatKm(day.sessions[0].distanceKm)) + ' + ' + escHtml(formatKm(day.sessions[1].distanceKm)) + '</span>'
              : '<span>' + escHtml(formatKm(day.distanceKm)) + '</span><span>·</span><span>' + escHtml(day.paceText) + '</span><span>·</span><span>' + escHtml(day.hrZone) + '</span>')
          : '<span>회복 휴무 · 스트레칭 & 수분 보충</span>',
        '      </div>',
        '    </div>',
        '    <div class="rg-wp-day-actions">',
        canRest ? '      <button type="button" class="rg-wp-split-btn is-rest" data-wp-action="toggle-day-rest" data-day-idx="' + idx + '" title="약속·피로 시 휴식으로 전환">휴식</button>' : '',
        canRestore ? '      <button type="button" class="rg-wp-split-btn is-restore" data-wp-action="toggle-day-rest" data-day-idx="' + idx + '" title="원래 훈련으로 복구">복구</button>' : '',
        canSplit ? '      <button type="button" class="rg-wp-split-btn ' + (isDouble ? 'is-double' : '') + '" data-wp-action="toggle-day-double" data-day-idx="' + idx + '" title="오전·오후 2부 전환">' + (isDouble ? '1회' : '+2부') + '</button>' : '',
        '      <button type="button" class="rg-wp-icon-btn ' + (isSwapSrc ? 'swap-active' : '') + '" data-wp-action="start-or-exec-swap" data-day-idx="' + idx + '" title="요일 맞교환">⇄</button>',
        !isDouble ? '      <button type="button" class="rg-wp-check-circle ' + (day.completed ? 'done' : '') + '" data-wp-action="toggle-complete" data-day-idx="' + idx + '" title="완료 체크">✓</button>' : '',
        '    </div>',
        '  </div>',
        isToday && condBannerHtml ? condBannerHtml : '',
        subSessionsHtml,
        guideBlock,
        '</div>'
      ].join('');
    }

    var weekStripHtml = '<div class="rg-wp-week-strip" role="tablist" aria-label="이번 주 요일 선택">' +
      plan.days.map(function (day, idx) {
        syncDaySummaryFromSessions(day);
        var meta = TYPE_META[day.type] || TYPE_META.easy;
        var dObj = parseLocalDate(day.date);
        var dNum = dObj ? dObj.getDate() : (idx + 1);
        var isSel = !uiState.showAllDays && idx === activeDayIdx;
        var isToday = idx === todayIdx;
        var isSwapSrc = uiState.swapSourceIdx === idx;
        var isSwapMode = uiState.swapSourceIdx !== null;
        var sCls = ['rg-wp-strip-day'];
        if (isSel) sCls.push('is-selected');
        if (isToday) sCls.push('is-today');
        if (day.completed) sCls.push('is-done');
        if (isSwapSrc) sCls.push('is-swap-src');
        var dotColor = day.completed ? '#10B981' : (day.type === 'rest' ? '#CBD5E1' : meta.color);
        var kmShort = day.completed
          ? '✓'
          : (day.distanceKm > 0 ? (Math.round(day.distanceKm * 10) % 10 === 0 ? day.distanceKm.toFixed(0) : day.distanceKm.toFixed(1)) + 'k' : '휴식');
        return [
          '<button type="button" class="' + sCls.join(' ') + '" data-wp-action="' + (isSwapMode && !isSwapSrc ? 'exec-swap' : 'select-week-day') + '" data-day-idx="' + idx + '">',
          '  <span class="rg-wp-strip-dow">' + DAY_NAMES[idx] + '</span>',
          '  <span class="rg-wp-strip-num rg-wp-num">' + dNum + '</span>',
          '  <span class="rg-wp-strip-dot" style="background:' + dotColor + ';"></span>',
          '  <span class="rg-wp-strip-km rg-wp-num">' + escHtml(kmShort) + '</span>',
          '</button>'
        ].join('');
      }).join('') +
    '</div>';

    var daysHtml = uiState.showAllDays
      ? plan.days.map(function (day, idx) { return buildDayCardHtml(day, idx); }).join('')
      : buildDayCardHtml(plan.days[activeDayIdx], activeDayIdx);

    var heroInnerHtml = focus === 'everyday' && !recentRace
      ? [
          '  <div class="rg-wp-hero is-everyday">',
          '    <div class="rg-wp-hero-head">',
          '      <div class="rg-wp-hero-left">',
          '        <img class="rg-wp-mascot" src="' + escHtml(mascotSrc) + '" alt="꿀런 캐릭터" onerror="this.style.display=\'none\'">',
          '        <div style="min-width:0;">',
          '          <div class="rg-wp-goal-name">일상 즐런 루틴</div>',
          '          <div class="rg-wp-goal-meta">기록 압박 ZERO · 존2 슬로우 조깅 & 5K~10K 즐런</div>',
          '        </div>',
          '      </div>',
          '      <div class="rg-wp-dday-box">',
          '        <div class="rg-wp-dday-num" style="color:#6EE7B7;font-size:22px;">즐런</div>',
          '        <button type="button" class="rg-wp-dday-edit" data-wp-action="goto-races">대회 구경</button>',
          '      </div>',
          '    </div>',
          '    <div class="rg-wp-stage-row">',
          '      <span class="rg-wp-stage-badge" style="background:#10B981;">꿀런 친구 한마디</span>',
          '      <span class="rg-wp-stage-desc">목표 대회가 없어도 괜찮아! 주 3~4회 존2로 꾸준히 뛰는 게 최고야</span>',
          '    </div>',
          '    <div class="rg-wp-battery-wrap" style="margin-bottom:0;">',
          '      <div class="rg-wp-battery-head" style="color:rgba(255,255,255,0.9);">',
          '        <span>🍯 이번 주 즐런 달성률 (' + charge.doneSessions + '/' + charge.totalSessions + '회)</span>',
          '        <span class="rg-wp-num" style="color:#6EE7B7;">' + charge.completedKm.toFixed(1) + ' / ' + charge.targetKm.toFixed(1) + ' km · ' + charge.pct + '%</span>',
          '      </div>',
          '      <div class="rg-wp-battery-track dark">',
          '        <div class="rg-wp-battery-fill" style="width:' + charge.barPct + '%;background:linear-gradient(90deg,#10B981,#34D399);"></div>',
          '      </div>',
          '    </div>',
          '  </div>'
        ].join('')
      : [
          '  <div class="rg-wp-hero">',
          '    <div class="rg-wp-hero-head">',
          '      <div class="rg-wp-hero-left">',
          '        <img class="rg-wp-mascot" src="' + escHtml(mascotSrc) + '" alt="꿀런 달력 캐릭터" onerror="this.style.display=\'none\'">',
          '        <div style="min-width:0;">',
          '          <div class="rg-wp-goal-name">' + escHtml(goal.name) + '</div>',
          '          <div class="rg-wp-goal-meta rg-wp-num">' + escHtml(goal.date) + ' · ' + escHtml(goal.distLabel) + ' · 목표 ' + escHtml(goal.targetTime) + '</div>',
          '        </div>',
          '      </div>',
          '      <div class="rg-wp-dday-box">',
          '        <div class="rg-wp-dday-num rg-wp-num">' + escHtml(dLabel) + '</div>',
          '        <button type="button" class="rg-wp-dday-edit" data-wp-action="goto-races">목표 변경</button>',
          '      </div>',
          '    </div>',
          '    <div class="rg-wp-stage-row">',
          '      <span class="rg-wp-stage-badge">' + escHtml(stage.name) + '</span>',
          '      <span class="rg-wp-stage-desc">' + escHtml(stage.summary) + '</span>',
          '    </div>',
          '    <div class="rg-wp-roadmap">' + roadmapHtml + '</div>',
          '    <div class="rg-wp-battery-wrap" style="margin-bottom:0;">',
          '      <div class="rg-wp-battery-head" style="color:rgba(255,255,255,0.9);">',
          '        <span>🍯 이번 주 꿀런 달성률 (' + charge.doneSessions + '/' + charge.totalSessions + '세션)</span>',
          '        <span class="rg-wp-num" style="color:#FFB020;">' + charge.completedKm.toFixed(1) + ' / ' + charge.targetKm.toFixed(1) + ' km · ' + charge.pct + '%</span>',
          '      </div>',
          '      <div class="rg-wp-battery-track dark">',
          '        <div class="rg-wp-battery-fill" style="width:' + charge.barPct + '%;"></div>',
          '      </div>',
          '    </div>',
          '  </div>'
        ].join('');

    slot.innerHTML = [
      '<div class="rg-wp-wrap">',
      focusToggleHtml,
      heroInnerHtml,
      carboHtml,
      postRaceRecHtml,

      '  <div class="rg-wp-controls">',
      '    <button type="button" class="rg-wp-ctrl-collapse-head" data-wp-action="toggle-controls">',
      '      <div>',
      '        <div class="rg-wp-ctrl-collapse-title">플랜 설정 · 페이스 · 심박존</div>',
      '        <div class="rg-wp-ctrl-collapse-sub">주 ' + plan.frequency + '회 · ' + (focus === 'everyday' ? '일상 즐런' : (plan.trainingMode === 'double' ? '오전·오후 2부' : '1일 1회')) + ' · 맞춤 재구성</div>',
      '      </div>',
      '      <span class="rg-wp-pill rg-wp-pill-orange">' + (uiState.showControlsPanel ? '접기 ▴' : '열기 ▾') + '</span>',
      '    </button>',
      uiState.showControlsPanel
        ? [
            '    <div class="rg-wp-ctrl-body">',
            '      <div class="rg-wp-ctrl-top">',
            '        <span style="font-size:12.5px;font-weight:800;">주간 러닝 횟수</span>',
            '        <div class="rg-wp-freq-group">' + freqBtns + '</div>',
            '      </div>',
            focus !== 'everyday'
              ? [
                  '      <div class="rg-wp-ctrl-top">',
                  '        <span style="font-size:12.5px;font-weight:800;">하루 훈련 방식</span>',
                  '        <div class="rg-wp-freq-group">',
                  '          <button type="button" class="rg-wp-freq-btn ' + (plan.trainingMode !== 'double' ? 'active' : '') + '" data-wp-action="set-mode" data-mode="single">1일 1회</button>',
                  '          <button type="button" class="rg-wp-freq-btn ' + (plan.trainingMode === 'double' ? 'active' : '') + '" data-wp-action="set-mode" data-mode="double">오전·오후 2부</button>',
                '        </div>',
                '      </div>'
              ].join('')
              : '',
            '      <button type="button" class="rg-wp-ai-btn" data-wp-action="ai-generate">' + (focus === 'everyday' ? '이번 주 즐런 루틴 새로 짜기' : '맞춤 주간 플랜 생성') + '</button>',
            '      <button type="button" class="rg-wp-zones-toggle" data-wp-action="toggle-zones">',
            '        <span>목표 페이스 · 심박존(Z1~Z5) 보기</span>',
            '        <span>' + (uiState.showZonesPanel ? '▴' : '▾') + '</span>',
            '      </button>',
            zonesPanelHtml,
            '    </div>'
          ].join('')
        : '',
      '  </div>',

      '  <div class="rg-wp-section-title">',
      '    <span>이번 주 훈련 스케줄</span>',
      '    <button type="button" class="rg-wp-link-btn" data-wp-action="toggle-all-days">' + (uiState.showAllDays ? '1일 집중 보기 ▴' : '전체 7일 보기 ▾') + '</button>',
      '  </div>',
      swapBannerHtml,
      weekStripHtml,
      '  <div class="rg-wp-days-list">' + daysHtml + '</div>',

      renderMonthlyCalendar(plan, goal),
      '</div>'
    ].join('');

    bindSlotEvents(slot);
    if (window.RG && typeof window.RG.syncHomeWidget === 'function') {
      window.RG.syncHomeWidget();
    }
  }

  /* =========================================================================
   * 9. 이벤트 위임 & 모듈 라이프사이클
   * ========================================================================= */

  function bindSlotEvents(slot) {
    if (!slot || boundSlots.has(slot)) return;
    boundSlots.add(slot);

    slot.addEventListener('click', function (e) {
      var target = e.target.closest('[data-wp-action]');
      if (!target || !slot.contains(target)) return;

      var action = target.getAttribute('data-wp-action');
      var dayIdx = parseInt(target.getAttribute('data-day-idx'), 10);

      switch (action) {
        case 'toggle-complete':
          e.stopPropagation();
          toggleDayComplete(dayIdx);
          break;

        case 'toggle-session-complete':
          e.stopPropagation();
          toggleDayComplete(dayIdx, parseInt(target.getAttribute('data-sess-idx'), 10));
          break;

        case 'toggle-day-double':
          e.stopPropagation();
          toggleDayDoubleSplit(dayIdx);
          break;

        case 'toggle-day-rest':
          e.stopPropagation();
          toggleDayRest(dayIdx);
          break;

        case 'set-mode':
          setTrainingMode(target.getAttribute('data-mode'));
          break;

        case 'set-focus':
          setTrainingFocus(target.getAttribute('data-focus'));
          break;

        case 'set-next-race':
          setNextRaceFromRec(target.getAttribute('data-race-id'));
          break;

        case 'toggle-home-guide':
          uiState.homeGuideOpen = !uiState.homeGuideOpen;
          renderHomeTodayCard();
          break;

        case 'goto-plan':
          if (window.RG && typeof window.RG.navigate === 'function') {
            window.RG.navigate('plan', 'weekly');
          }
          break;

        case 'goto-races':
          if (window.RG && typeof window.RG.navigate === 'function') {
            window.RG.navigate('plan', 'races');
          }
          break;

        case 'set-freq':
          setFrequency(target.getAttribute('data-freq'));
          break;

        case 'ai-generate':
          autoGeneratePlan();
          break;

        case 'edit-workout':
          if (window.RG && typeof window.RG.openWorkoutEditModal === 'function') {
            window.RG.openWorkoutEditModal(target.getAttribute('data-workout-id'));
          }
          break;

        case 'delete-workout':
          if (window.RG && typeof window.RG.deleteWorkout === 'function') {
            window.RG.deleteWorkout(target.getAttribute('data-workout-id'));
          }
          break;

        case 'toggle-controls':
          uiState.showControlsPanel = !uiState.showControlsPanel;
          renderPlanWeeklyView();
          break;

        case 'toggle-zones':
          uiState.showZonesPanel = !uiState.showZonesPanel;
          renderPlanWeeklyView();
          break;

        case 'select-week-day':
          uiState.selectedDayIdx = dayIdx;
          uiState.showAllDays = false;
          renderPlanWeeklyView();
          break;

        case 'toggle-all-days':
          uiState.showAllDays = !uiState.showAllDays;
          renderPlanWeeklyView();
          break;

        case 'toggle-day-guide':
          uiState.expandedDayIdx = uiState.expandedDayIdx === dayIdx ? null : dayIdx;
          renderPlanWeeklyView();
          break;

        case 'start-or-exec-swap':
          e.stopPropagation();
          if (uiState.swapSourceIdx === null) {
            uiState.swapSourceIdx = dayIdx;
            renderPlanWeeklyView();
          } else if (uiState.swapSourceIdx === dayIdx) {
            uiState.swapSourceIdx = null;
            renderPlanWeeklyView();
          } else {
            swapDays(uiState.swapSourceIdx, dayIdx);
          }
          break;

        case 'exec-swap':
          if (uiState.swapSourceIdx !== null) {
            swapDays(uiState.swapSourceIdx, dayIdx);
          }
          break;

        case 'cancel-swap':
          uiState.swapSourceIdx = null;
          renderPlanWeeklyView();
          break;

        case 'cal-prev':
          uiState.calMonth -= 1;
          if (uiState.calMonth < 0) {
            uiState.calMonth = 11;
            uiState.calYear -= 1;
          }
          uiState.selectedCalDate = null;
          renderPlanWeeklyView();
          break;

        case 'cal-next':
          uiState.calMonth += 1;
          if (uiState.calMonth > 11) {
            uiState.calMonth = 0;
            uiState.calYear += 1;
          }
          uiState.selectedCalDate = null;
          renderPlanWeeklyView();
          break;

        case 'select-cal-date': {
          var ds = target.getAttribute('data-date');
          uiState.selectedCalDate = uiState.selectedCalDate === ds ? null : ds;
          uiState.calSplitsOpenId = null;
          renderPlanWeeklyView();
          break;
        }

        case 'toggle-cal-splits': {
          var wId = target.getAttribute('data-workout-id');
          uiState.calSplitsOpenId = uiState.calSplitsOpenId === wId ? null : wId;
          renderPlanWeeklyView();
          break;
        }

        case 'clear-cal-date':
          uiState.selectedCalDate = null;
          uiState.calSplitsOpenId = null;
          renderPlanWeeklyView();
          break;
      }
    });
  }

  function init() {
    if (uiState.initialized) return;
    uiState.initialized = true;

    injectStyles();
    ensureWeeklyPlan(false);

    window.addEventListener('rg:goal-changed', function () {
      handleGoalChanged();
    });

    window.addEventListener('rg:workout-synced', function (ev) {
      handleWorkoutSynced(ev && ev.detail);
    });

    window.addEventListener('rg:state-changed', function () {
      render();
    });

    window.addEventListener('rg:condition-changed', function () {
      render();
    });

    window.addEventListener('rg:tab-changed', function (ev) {
      var tab = ev && ev.detail && ev.detail.tab;
      if (!tab || tab === 'home' || tab === 'plan') {
        render();
      }
    });
  }

  function render() {
    if (uiState.rendering) return;
    uiState.rendering = true;
    try {
      injectStyles();
      renderHomeTodayCard();
      renderPlanWeeklyView();
    } finally {
      uiState.rendering = false;
    }
  }

  function register() {
    if (window.RG && typeof window.RG.registerModule === 'function') {
      window.RG.registerModule('weekly-plan', {
        init: init,
        render: render
      });
    }
  }

  if (window.RG && typeof window.RG.registerModule === 'function') {
    register();
  } else {
    document.addEventListener('DOMContentLoaded', register);
  }
})();
