/**
 * KKULRUN (꿀런) — Core State, Event Bus, Module Registry & App Shell Controller
 * Shared Global Contract: window.RG
 * (Backward-compatible localStorage key: runnergizer_state_v3)
 */
(function () {
  'use strict';

  var STORAGE_KEY = 'runnergizer_state_v3';
  var LEGACY_STORAGE_KEY = 'runnergizer_state_v2';
  var MASCOT_KEYS = ['run', 'welcome', 'coach', 'calendar', 'shoe', 'profile', 'community', 'sns', 'hero'];

  /* --------------------------------------------------------------------------
     Date & Format Helpers
     -------------------------------------------------------------------------- */
  function isoDateOffset(daysOffset) {
    var d = new Date();
    d.setDate(d.getDate() + daysOffset);
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function todayYmd() {
    return isoDateOffset(0);
  }

  function formatPace(secPerKm) {
    if (!secPerKm || !isFinite(secPerKm)) return "-'--\"";
    var s = Math.round(secPerKm);
    var min = Math.floor(s / 60);
    var rem = s % 60;
    return min + ':' + String(rem).padStart(2, '0');
  }

  function formatDuration(totalSec) {
    var s = Math.max(0, Math.round(totalSec || 0));
    var h = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    var sec = s % 60;
    if (h > 0) {
      return h + ':' + String(m).padStart(2, '0') + ':' + String(sec).padStart(2, '0');
    }
    return String(m).padStart(2, '0') + ':' + String(sec).padStart(2, '0');
  }

  function calcDDay(dateStr) {
    if (!dateStr) return null;
    var parts = String(dateStr).split('-');
    if (parts.length !== 3) return null;
    var target = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    var now = new Date();
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((target - today) / 86400000);
  }

  function formatDDay(dateStr) {
    var diff = calcDDay(dateStr);
    if (diff === null) return '목표 설정';
    if (diff > 0) return 'D-' + diff;
    if (diff === 0) return 'D-DAY';
    return 'D+' + Math.abs(diff);
  }

  function createDefaultState() {
    return {
      profile: {
        nickname: '러너',
        weight: 70,
        height: 175,
        age: 34,
        gender: 'M',
        pb10k: '',
        pbHalf: '',
        pbFull: '',
        weeklyGoalKm: 35,
        runDaysPerWeek: 4,
        trainingMode: 'single'
      },
      primaryGoal: null,
      goals: [],
      completedRaces: [],
      shoes: [],
      workouts: [],
      deletedWorkoutIds: [],
      weeklyPlan: null,
      feed: [],
      syncConfig: {
        connected: {
          samsung: false,
          apple: false,
          garmin: false,
          nrc: false,
          strava: false
        },
        lastSyncAt: null
      },
      sync: {
        activePlatform: null,
        connected: {
          samsung: false,
          apple: false,
          garmin: false,
          nrc: false,
          strava: false
        },
        lastSyncAt: null,
        lastSource: null
      },
      activeTab: 'home',
      subTabs: {
        plan: 'weekly',
        gear: 'shoes'
      },
      condition: {
        date: '',
        mood: null,
        sleepHours: null,
        hrvMs: null,
        restingHr: null,
        source: null
      },
      trainingFocus: 'everyday',
      savedRaces: [],
      onboardingDone: false,
      hasEnteredApp: false
    };
  }

  function isRealUserWorkout(w) {
    if (!w || typeof w !== 'object') return false;
    var id = String(w.id || '');
    if (id.indexOf('wk-sample-') === 0 || id.indexOf('sample-') === 0) return false;
    // 실제 기기/파일 연동 기록만 유지 (Health Connect / HealthKit / GPX / TCX / CSV)
    if (id.indexOf('hc_') === 0 || id.indexOf('hk_') === 0) return true;
    var src = String(w.source || '').toLowerCase();
    if (src === 'gpx' || src === 'tcx' || src === 'csv') return true;
    return false;
  }

  /* --------------------------------------------------------------------------
     Core RG Singleton
     -------------------------------------------------------------------------- */
  var _modules = {};
  var _moduleOrder = [];
  var _booted = false;
  var _saving = false;
  var _toastTimer = null;
  var _homeDetailsExpanded = false;
  var _obState = {
    step: 1,
    goalPick: '10k',
    trainingFocus: 'race',
    mood: null
  };

  function getTodayConditionState() {
    var today = todayYmd();
    var raw = (RG.state && RG.state.condition && typeof RG.state.condition === 'object')
      ? RG.state.condition
      : null;
    if (!raw || raw.date !== today) {
      return {
        date: today,
        mood: null,
        sleepHours: null,
        hrvMs: null,
        restingHr: null,
        source: null
      };
    }
    return {
      date: today,
      mood: raw.mood || null,
      sleepHours: raw.sleepHours != null && isFinite(Number(raw.sleepHours)) ? Number(raw.sleepHours) : null,
      hrvMs: raw.hrvMs != null && isFinite(Number(raw.hrvMs)) ? Number(raw.hrvMs) : null,
      restingHr: raw.restingHr != null && isFinite(Number(raw.restingHr)) ? Number(raw.restingHr) : null,
      source: raw.source || null
    };
  }

  function findRecentRaceWithinDays(maxDays) {
    var state = RG.state || {};
    var best = null;

    function consider(dateStr, name) {
      if (!dateStr) return;
      var diff = calcDDay(dateStr); // negative means past
      if (diff === null) return;
      var daysAgo = -diff;
      if (daysAgo >= 0 && daysAgo <= maxDays) {
        if (!best || daysAgo < best.daysAgo) {
          best = { daysAgo: daysAgo, name: name || '최근 대회', date: dateStr };
        }
      }
    }

    if (state.goals && state.goals.recentRace && state.goals.recentRace.date) {
      consider(state.goals.recentRace.date, state.goals.recentRace.name);
    }
    if (Array.isArray(state.completedRaces)) {
      state.completedRaces.forEach(function (r) {
        if (r && r.date) consider(r.date, r.name || r.title);
      });
    }
    if (state.primaryGoal && state.primaryGoal.date) {
      var pgDiff = calcDDay(state.primaryGoal.date);
      if (pgDiff !== null && pgDiff < 0 && -pgDiff <= maxDays) {
        consider(state.primaryGoal.date, state.primaryGoal.name);
      }
    }
    return best;
  }

  var RG = {
    version: '2.2.0',
    state: createDefaultState(),
    todayYmd: todayYmd,
    fmt: {
      pace: formatPace,
      duration: formatDuration,
      dDay: calcDDay,
      dDayText: formatDDay,
      km: function (v) { return (Number(v) || 0).toFixed(2); },
      dateShort: function (iso) {
        if (!iso) return '';
        var p = String(iso).split('-');
        return p.length === 3 ? (Number(p[1]) + '월 ' + Number(p[2]) + '일') : iso;
      }
    },

    mascot: function (key) {
      var safe = MASCOT_KEYS.indexOf(key) !== -1 ? key : 'run';
      if (window.RG_MASCOTS && window.RG_MASCOTS[safe]) {
        return window.RG_MASCOTS[safe];
      }
      return 'assets/mascots/' + safe + '.png';
    },

    setDailyCondition: function (mood) {
      var valid = ['good', 'normal', 'tired'];
      var nextMood = valid.indexOf(mood) !== -1 ? mood : null;
      var today = todayYmd();
      var prev = (RG.state && RG.state.condition && RG.state.condition.date === today)
        ? RG.state.condition
        : {};
      var hasHcMetrics = (prev.sleepHours != null || prev.hrvMs != null || prev.restingHr != null);
      RG.state.condition = {
        date: today,
        mood: nextMood,
        sleepHours: prev.sleepHours != null ? prev.sleepHours : null,
        hrvMs: prev.hrvMs != null ? prev.hrvMs : null,
        restingHr: prev.restingHr != null ? prev.restingHr : null,
        source: hasHcMetrics ? (prev.source || 'hc') : 'manual'
      };
      RG.save();
      RG.renderHomeConclusion();
      RG.emit('rg:condition-changed', RG.state.condition);
    },

    getDailyConclusion: function () {
      var state = RG.state || {};
      var cond = getTodayConditionState();
      var workouts = Array.isArray(state.workouts) ? state.workouts : [];
      var today = todayYmd();
      var goal = state.primaryGoal || null;
      var dDay = (goal && goal.date) ? calcDDay(goal.date) : null;
      var focus = state.trainingFocus || (goal && goal.name ? 'race' : 'everyday');

      var metricParts = [];
      if (cond.sleepHours != null) metricParts.push('수면 ' + Number(cond.sleepHours).toFixed(1) + 'h');
      if (cond.restingHr != null) metricParts.push('안정심박 ' + Math.round(cond.restingHr) + 'bpm');
      if (cond.hrvMs != null) metricParts.push('HRV ' + Math.round(cond.hrvMs) + 'ms');
      var metricsLine = metricParts.length
        ? metricParts.join(' · ')
        : '컨디션 한 번 탭하면 오늘 코칭이 바로 맞춰져요';

      var recentRace = findRecentRaceWithinDays(7);
      if (recentRace && recentRace.daysAgo <= 4) {
        return {
          headline: '완주 직후 회복 기간이에요. 오늘은 가볍게 걷거나 쉬어요.',
          detail: recentRace.name + ' 완주 후 ' + (recentRace.daysAgo === 0 ? '당일' : recentRace.daysAgo + '일차') + ' · 수분과 수면에 집중하세요.',
          badge: '회복 우선',
          tone: 'recovery',
          mascotKey: 'calendar',
          metricsLine: metricsLine
        };
      }

      if (recentRace && recentRace.daysAgo <= 7) {
        return {
          headline: '회복이 잘 되고 있어요. 20~25분 가볍게 몸만 풀어볼까요?',
          detail: recentRace.name + ' 완주 후 리커버리 조깅 · 대화 가능한 존2 페이스 권장.',
          badge: '리커버리 런',
          tone: 'recovery',
          mascotKey: 'coach',
          metricsLine: metricsLine
        };
      }

      var todayRuns = workouts.filter(function (w) { return w && w.date === today; });
      if (todayRuns.length > 0) {
        var todayKm = todayRuns.reduce(function (sum, w) { return sum + Number(w.distanceKm || w.distance || 0); }, 0);
        return {
          headline: '오늘 ' + todayKm.toFixed(1) + 'km 완주 완료. 스트레칭 후 편히 쉬세요.',
          detail: '수분 보충과 5분 하체 스트레칭으로 내일 컨디션을 지켜요.',
          badge: '오늘 완료',
          tone: 'go',
          mascotKey: 'welcome',
          metricsLine: metricsLine
        };
      }

      if ((cond.sleepHours != null && cond.sleepHours < 6) || cond.mood === 'tired') {
        var sleepNote = (cond.sleepHours != null && cond.sleepHours < 6)
          ? '수면 ' + Number(cond.sleepHours).toFixed(1) + '시간 · 오늘 거리를 70%로 줄여 회복 조깅으로 조정했어요.'
          : '피곤 컨디션 반영 · 오늘 거리를 70%로 줄여 존2 회복 조깅으로 자동 조정했어요.';
        return {
          headline: '피곤한 날이에요. 거리를 줄여 존2로 살살 뛰거나 쉬어도 좋아요.',
          detail: sleepNote,
          badge: '컨디션 조절',
          tone: 'easy',
          mascotKey: 'coach',
          metricsLine: metricsLine
        };
      }

      if (cond.mood === 'good' || (cond.sleepHours != null && cond.sleepHours >= 7.2 && cond.mood !== 'normal')) {
        var goDetail = (goal && goal.name && dDay !== null && dDay >= 0)
          ? goal.name + ' ' + formatDDay(goal.date) + ' · 후반 1~2km만 리듬을 살짝 올려보세요.'
          : '컨디션이 좋은 날이에요. 5분 워밍업 후 리듬감 있게 달려보세요.';
        return {
          headline: '컨디션 최상! 오늘 계획대로 경쾌하게 달려볼까요?',
          detail: goDetail,
          badge: '최상 컨디션',
          tone: 'go',
          mascotKey: 'run',
          metricsLine: metricsLine
        };
      }

      if (focus === 'everyday') {
        return {
          headline: '오늘도 부담 없이, 편한 호흡으로 가볍게 뛰어보세요.',
          detail: workouts.length
            ? '대화할 수 있는 존2 페이스가 지구력과 회복에 가장 좋아요.'
            : '기기를 연동하거나 가볍게 뛰고 첫 기록을 남겨 보세요.',
          badge: '일상 즐런',
          tone: 'easy',
          mascotKey: 'run',
          metricsLine: metricsLine
        };
      }

      if (goal && goal.name && dDay !== null && dDay >= 0) {
        return {
          headline: goal.name + ' ' + formatDDay(goal.date) + ' · 오늘 예정된 리듬을 차분히 쌓아보세요.',
          detail: '컨디션을 선택하면 오늘 목표 거리와 강도가 즉시 조절됩니다.',
          badge: '대회 준비',
          tone: 'go',
          mascotKey: 'coach',
          metricsLine: metricsLine
        };
      }

      return {
        headline: '편한 존2 호흡으로 오늘 러닝을 시작해 보세요.',
        detail: '컨디션을 선택하면 오늘 목표 거리와 강도가 바로 맞춰져요.',
        badge: '오늘의 추천',
        tone: 'easy',
        mascotKey: 'coach',
        metricsLine: metricsLine
      };
    },

    computeReadinessScores: function () {
      var cond = getTodayConditionState();
      var state = RG.state || {};
      var workouts = Array.isArray(state.workouts) ? state.workouts : [];
      var now = new Date();
      var todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate());

      // 1. Sleep Score (0..100) from Health Connect sleepHours + optional deep/REM stages
      var hasSleep = (cond.sleepHours != null && Number.isFinite(Number(cond.sleepHours)));
      var sleepScore = null;
      var sleepLabel = '미연동';
      var sleepSub = '';
      if (hasSleep) {
        var h = Number(cond.sleepHours);
        if (h >= 7.2 && h <= 8.8) sleepScore = 92;
        else if (h >= 6.5) sleepScore = Math.round(80 + (h - 6.5) * 16);
        else if (h >= 5.5) sleepScore = Math.round(66 + (h - 5.5) * 14);
        else if (h >= 4.5) sleepScore = Math.round(52 + (h - 4.5) * 14);
        else if (h > 8.8) sleepScore = Math.max(76, Math.round(92 - (h - 8.8) * 6));
        else sleepScore = Math.max(38, Math.round(40 + h * 2.5));

        var deepMin = Number(cond.deepMin || 0);
        var remMin = Number(cond.remMin || 0);
        if ((deepMin + remMin) > 0 && h > 0) {
          var qualityPct = ((deepMin + remMin) / (h * 60)) * 100;
          if (qualityPct >= 35) sleepScore += 5;
          else if (qualityPct < 20) sleepScore -= 4;
        }
        sleepScore = Math.max(35, Math.min(99, Math.round(sleepScore)));
        sleepLabel = sleepScore >= 85 ? '꿀잠' : (sleepScore >= 70 ? '양호' : '부족');
        sleepSub = h.toFixed(1) + '시간';
      }

      // 2. Energy Score (0..100) combining sleep + recent race/3-day load + RHR/HRV + mood
      var energy = hasSleep ? Math.round(sleepScore * 0.55 + 36) : 78;

      var completedRaces = Array.isArray(state.completedRaces) ? state.completedRaces : [];
      var recentRaceDays = null;
      var recentRaceDist = 0;
      completedRaces.forEach(function (r) {
        if (!r || !r.date) return;
        var p = String(r.date).split('-');
        if (p.length !== 3) return;
        var rd = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
        var diff = Math.round((todayMid - rd) / 86400000);
        if (diff >= 0 && diff <= 6 && (recentRaceDays === null || diff < recentRaceDays)) {
          recentRaceDays = diff;
          recentRaceDist = Number(r.distanceKm || 10);
        }
      });
      if (recentRaceDays !== null) {
        var racePenalty = recentRaceDist >= 30 ? Math.max(8, 26 - recentRaceDays * 4)
          : (recentRaceDist >= 18 ? Math.max(5, 18 - recentRaceDays * 3) : Math.max(3, 12 - recentRaceDays * 2));
        energy -= racePenalty;
      }

      var load3dKm = 0;
      workouts.forEach(function (w) {
        if (!w || !w.date) return;
        var p = String(w.date).split('-');
        if (p.length !== 3) return;
        var wd = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
        var diff = Math.round((todayMid - wd) / 86400000);
        if (diff >= 0 && diff <= 2) load3dKm += Number(w.distanceKm || w.distance || 0);
      });
      if (recentRaceDays === null && load3dKm > 15) {
        energy -= Math.min(18, Math.round((load3dKm - 15) * 0.6));
      }

      if (cond.restingHr != null) {
        var rhr = Number(cond.restingHr);
        if (rhr <= 54) energy += 4;
        else if (rhr >= 68) energy -= 6;
      }
      if (cond.hrvMs != null) {
        var hrv = Number(cond.hrvMs);
        if (hrv >= 60) energy += 5;
        else if (hrv < 35) energy -= 7;
      }

      if (cond.mood === 'good') energy += 10;
      else if (cond.mood === 'tired') energy -= 14;

      var hasEnergy = hasSleep || workouts.length > 0 || recentRaceDays !== null ||
        cond.restingHr != null || cond.hrvMs != null || Boolean(cond.mood);

      if (!hasEnergy) {
        return {
          energyScore: null,
          energyLabel: '측정 대기',
          energySub: '연동·체크 필요',
          hasEnergy: false,
          sleepScore: sleepScore,
          sleepLabel: sleepLabel,
          sleepSub: sleepSub,
          hasSleep: hasSleep
        };
      }

      energy = Math.max(32, Math.min(99, Math.round(energy)));
      var energyLabel = energy >= 82 ? '충만' : (energy >= 66 ? '양호' : '회복 중');
      var energySub = hasSleep
        ? '수면·활동 반영'
        : (recentRaceDays !== null
          ? '완주 회복 반영'
          : (workouts.length > 0 ? '활동·컨디션 반영' : '컨디션 체크 반영'));

      return {
        energyScore: energy,
        energyLabel: energyLabel,
        energySub: energySub,
        hasEnergy: true,
        sleepScore: sleepScore,
        sleepLabel: sleepLabel,
        sleepSub: sleepSub,
        hasSleep: hasSleep
      };
    },

    renderHomeConclusion: function () {
      var container = document.getElementById('rg-home-conclusion');
      if (!container) return;

      var c = RG.getDailyConclusion();
      var cond = getTodayConditionState();
      var state = RG.state || {};
      var workouts = Array.isArray(state.workouts) ? state.workouts : [];
      var focus = state.trainingFocus || ((state.primaryGoal && state.primaryGoal.name) ? 'race' : 'everyday');
      var todayStr = todayYmd();
      var dayNames = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];
      var todayDow = dayNames[new Date().getDay()];

      // 오늘의 훈련 계획 찾기
      var planDays = (state.weeklyPlan && Array.isArray(state.weeklyPlan.days)) ? state.weeklyPlan.days : [];
      var todayPlan = null;
      var planWeekTargetKm = 0;
      for (var i = 0; i < planDays.length; i++) {
        if (!planDays[i]) continue;
        planWeekTargetKm += Number(planDays[i].distanceKm || 0);
        if (planDays[i].date === todayStr) todayPlan = planDays[i];
      }

      // 이번 주 실제 거리 계산
      var now = new Date();
      var weekAgo = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
      var weeklyKm = 0;
      workouts.forEach(function (w) {
        if (!w || !w.date) return;
        var parts = String(w.date).split('-');
        if (parts.length === 3) {
          var wd = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
          if (wd >= weekAgo) weeklyKm += Number(w.distanceKm || w.distance || 0);
        }
      });
      var goalKm = planWeekTargetKm > 0 ? planWeekTargetKm : Number((state.profile && state.profile.weeklyGoalKm) || 25);
      var weekPct = goalKm > 0 ? Math.min(100, Math.round((weeklyKm / goalKm) * 100)) : 0;

      // 오늘의 훈련 정보 (플랜 + 컨디션 실시간 연동)
      var isRestDay = Boolean(todayPlan && (todayPlan.type === 'rest' || !(Number(todayPlan.distanceKm) > 0)));
      var isCompleted = Boolean(todayPlan && todayPlan.completed);
      var isTiredAdjust = !isRestDay && !isCompleted && (cond.mood === 'tired' || (cond.sleepHours != null && cond.sleepHours < 6));
      var baseDist = todayPlan ? Number(todayPlan.distanceKm || 0) : 5.0;
      var effectiveDist = isTiredAdjust ? Math.max(2.0, Math.round(baseDist * 0.7 * 2) / 2) : baseDist;
      var heroTitle = isTiredAdjust
        ? '회복 위주 가벼운 조깅 (강도 조절)'
        : (todayPlan ? (todayPlan.title || '오늘의 훈련') : (focus === 'everyday' ? '가벼운 일상 즐런' : '오늘의 추천 러닝'));
      var heroDistNum = isRestDay
        ? '휴식'
        : effectiveDist.toFixed(effectiveDist % 1 === 0 ? 0 : 1);
      var heroDistUnit = isRestDay ? '' : 'km';
      var heroPace = isTiredAdjust
        ? '대화 가능한 편한 페이스'
        : ((todayPlan && todayPlan.paceText && todayPlan.paceText !== '휴식')
            ? todayPlan.paceText
            : (isRestDay ? '스트레칭 · 회복' : "6'00\"~6'30\"/km"));
      var heroZone = isTiredAdjust
        ? ('Z1~Z2 · 기존 ' + baseDist.toFixed(baseDist % 1 === 0 ? 0 : 1) + 'km → ' + heroDistNum + 'km 감량')
        : ((todayPlan && todayPlan.hrZone)
            ? todayPlan.hrZone
            : (isRestDay ? '완전 휴식 또는 가벼운 걷기' : 'Z2 · 대화 가능한 편한 호흡'));

      var chipsHtml = '';
      if (cond.restingHr != null || cond.hrvMs != null) {
        var chips = [];
        if (cond.restingHr != null) chips.push('<span class="st-metric-chip">안정심박 ' + Math.round(cond.restingHr) + ' bpm</span>');
        if (cond.hrvMs != null) chips.push('<span class="st-metric-chip">HRV ' + Math.round(cond.hrvMs) + ' ms</span>');
        chipsHtml = '<div class="st-chip-row">' + chips.join('') + '</div>';
      }

      var scores = RG.computeReadinessScores();
      var energyVal = scores.hasEnergy
        ? ('<span class="st-tile-val st-num">' + scores.energyScore + '점 · ' + escapeHtml(scores.energyLabel) + '</span>')
        : '<span class="st-tile-val">측정 대기 · 연동</span>';
      var sleepVal = scores.hasSleep
        ? ('<span class="st-tile-val st-num">' + scores.sleepScore + '점 · ' + escapeHtml(scores.sleepLabel) + '</span>')
        : '<span class="st-tile-val">미연동 · 연결</span>';

      var moods = [
        { id: 'tired', label: '피곤' },
        { id: 'normal', label: '보통' },
        { id: 'good', label: '최고' }
      ];

      var ctaLabel = isCompleted ? '오늘 훈련 완료됨' : (isRestDay ? '오늘 휴식 체크' : '오늘 훈련 완료');

      container.innerHTML =
        '<section class="st-band st-home-hero-band">' +
          '<div class="st-home-head">' +
            '<div class="st-home-head-left">' +
              '<img src="' + escapeAttr(RG.mascot(c.mascotKey || 'run')) + '" alt="달리는 꿀런 마스코트" class="st-mascot-avatar">' +
              '<div>' +
                '<span class="st-eyebrow">오늘의 훈련 · ' + escapeHtml(todayDow) + '</span>' +
                '<h1 class="st-headline-md">' + escapeHtml(heroTitle) + '</h1>' +
              '</div>' +
            '</div>' +
            '<button type="button" id="rg-home-open-plan" class="st-link-btn">' +
              '<span>전체 플랜</span>' +
              '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>' +
            '</button>' +
          '</div>' +

          '<div class="st-telemetry-row">' +
            '<div>' +
              '<span class="st-label-muted">목표 거리</span>' +
              '<div class="st-telemetry-dist">' +
                '<span class="st-display-num">' + escapeHtml(heroDistNum) + '</span>' +
                (heroDistUnit ? '<span class="st-display-unit">' + heroDistUnit + '</span>' : '') +
              '</div>' +
            '</div>' +
            '<div class="st-telemetry-right">' +
              '<span class="st-label-muted">목표 페이스 · 심박존</span>' +
              '<span class="st-telemetry-pace st-num">' + escapeHtml(heroPace) + '</span>' +
              '<span class="st-telemetry-zone st-num">' + escapeHtml(heroZone) + '</span>' +
            '</div>' +
          '</div>' +

          '<p class="st-body-prompt">' + escapeHtml(c.headline) + '</p>' +

          '<button type="button" id="rg-home-complete-btn" class="st-btn-primary' + (isCompleted ? ' is-done' : '') + '">' +
            '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>' +
            '<span>' + escapeHtml(ctaLabel) + '</span>' +
          '</button>' +

          '<div class="st-cond-block">' +
            '<div class="st-cond-head">' +
              '<span class="st-label-muted">오늘 컨디션 1탭 체크</span>' +
              '<span class="st-label-muted st-num">이번 주 ' + weeklyKm.toFixed(1) + ' / ' + goalKm.toFixed(1) + ' km (' + weekPct + '%)</span>' +
            '</div>' +
            '<div class="st-cond-grid" role="group" aria-label="오늘 컨디션 선택">' +
              moods.map(function (m) {
                var active = cond.mood === m.id;
                return '<button type="button" class="st-cond-btn' + (active ? ' is-active' : '') + '" aria-pressed="' + (active ? 'true' : 'false') + '" data-cond-mood="' + m.id + '">' + m.label + '</button>';
              }).join('') +
            '</div>' +
            chipsHtml +
          '</div>' +

          '<details class="st-accordion st-home-accordion"' + (_homeDetailsExpanded ? ' open' : '') + '>' +
            '<summary class="st-accordion-summary" id="rg-toggle-home-detail">' +
              '<span>코칭 가이드 · 에너지/수면 지표 자세히 보기</span>' +
              '<svg class="st-chevron" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>' +
            '</summary>' +
            '<div class="st-accordion-body">' +
              '<p class="st-body-sm">' + escapeHtml(c.detail) + '</p>' +
              '<div class="st-score-tiles">' +
                '<button type="button" class="st-score-tile" id="rg-open-energy-sync">' +
                  '<span class="st-label-muted">에너지 점수</span>' +
                  energyVal +
                '</button>' +
                '<button type="button" class="st-score-tile" id="rg-open-sleep-sync">' +
                  '<span class="st-label-muted">수면 점수</span>' +
                  sleepVal +
                '</button>' +
              '</div>' +
              '<div class="st-focus-switch-row">' +
                '<span class="st-body-sm">현재 모드: <strong>' + (focus === 'everyday' ? '일상 즐런' : '대회 준비') + '</strong></span>' +
                '<button type="button" id="rg-toggle-focus-pill" class="st-inline-action">' +
                  (focus === 'everyday' ? '대회 준비로 전환' : '일상 즐런으로 전환') +
                '</button>' +
              '</div>' +
            '</div>' +
          '</details>' +
        '</section>';

      // 전체 플랜 이동
      var openPlanBtn = container.querySelector('#rg-home-open-plan');
      if (openPlanBtn) {
        openPlanBtn.addEventListener('click', function () {
          RG.navigate('plan', 'weekly');
        });
      }

      // 오늘 훈련 완료 토글
      var completeBtn = container.querySelector('#rg-home-complete-btn');
      if (completeBtn) {
        completeBtn.addEventListener('click', function () {
          if (todayPlan) {
            todayPlan.completed = !todayPlan.completed;
            RG.save();
            RG.emit('rg:plan-updated', { date: todayStr, completed: todayPlan.completed });
            RG.renderAll();
            RG.toast(todayPlan.completed ? '오늘 훈련 완료! 멋지게 해냈어요.' : '오늘 훈련 완료 표시를 해제했어요.');
          } else {
            RG.navigate('plan', 'weekly');
            RG.toast('주간 플랜에서 오늘 훈련을 확인해 보세요!');
          }
        });
      }

      // 에너지/수면 타일 클릭 -> 기기연동 이동
      var energySyncBtn = container.querySelector('#rg-open-energy-sync');
      if (energySyncBtn) {
        energySyncBtn.addEventListener('click', function () {
          RG.navigate('gear', 'sync');
          RG.toast('워치를 연동하거나 오늘 컨디션을 체크하면 에너지 점수가 계산돼요!');
        });
      }
      var sleepSyncBtn = container.querySelector('#rg-open-sleep-sync');
      if (sleepSyncBtn) {
        sleepSyncBtn.addEventListener('click', function () {
          RG.navigate('gear', 'sync');
          RG.toast('삼성헬스·애플건강 기록을 연동하면 수면 점수가 자동 반영돼요!');
        });
      }

      // 컨디션 1탭 체크
      container.querySelectorAll('[data-cond-mood]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var m = btn.getAttribute('data-cond-mood');
          RG.setDailyCondition(m);
          var msg = m === 'tired'
            ? '피곤한 날엔 무리하지 말고 가볍게 가자!'
            : (m === 'good' ? '최상 컨디션 반영! 오늘 계획대로 달려봐요!' : '보통 컨디션 반영! 존2 리듬으로 편하게 가요.');
          RG.toast(msg);
        });
      });

      // 일상 즐런 / 대회 준비 모드 전환
      var focusBtn = container.querySelector('#rg-toggle-focus-pill');
      if (focusBtn) {
        focusBtn.addEventListener('click', function () {
          var nextFocus = focus === 'everyday' ? 'race' : 'everyday';
          RG.state.trainingFocus = nextFocus;
          RG.save();
          RG.renderAll();
          RG.toast(nextFocus === 'everyday' ? '일상 즐런 모드로 전환했어요!' : '대회 준비 모드로 전환했어요!');
        });
      }

      // 아코디언 열림 상태 기억
      var accEl = container.querySelector('.st-home-accordion');
      if (accEl) {
        accEl.addEventListener('toggle', function () {
          _homeDetailsExpanded = accEl.open;
        });
      }

      if (typeof RG.syncHomeWidget === 'function') {
        RG.syncHomeWidget();
      }
    },

    syncHomeWidget: function () {
      try {
        if (!window.RunnergizerNative || typeof window.RunnergizerNative.updateHomeWidget !== 'function') {
          return;
        }
        var c = RG.getDailyConclusion();
        var state = RG.state || {};
        var goal = state.primaryGoal || null;
        var focus = state.trainingFocus || (goal && goal.name ? 'race' : 'everyday');
        var dDay = (goal && goal.date) ? calcDDay(goal.date) : null;
        var ddayLabel = focus === 'everyday'
          ? '일상 즐런'
          : (dDay !== null
              ? ((goal && goal.name ? (goal.name.slice(0, 7) + ' ') : '') + (dDay > 0 ? 'D-' + dDay : (dDay === 0 ? 'D-DAY' : 'D+' + Math.abs(dDay))))
              : '목표 설정');

        var todayStr = todayYmd();
        var days = (state.weeklyPlan && Array.isArray(state.weeklyPlan.days)) ? state.weeklyPlan.days : [];
        var todayPlan = null;
        for (var i = 0; i < days.length; i++) {
          if (days[i] && days[i].date === todayStr) {
            todayPlan = days[i];
            break;
          }
        }

        var workoutTitle = '오늘 훈련 확인하기';
        var workoutMeta = '앱 열기 →';
        if (todayPlan) {
          if (todayPlan.type === 'rest' || !(Number(todayPlan.distanceKm) > 0)) {
            workoutTitle = (todayPlan.completed ? '✓ ' : '') + (todayPlan.title || '완전 휴식 & 회복');
            workoutMeta = todayPlan.completed ? '완료' : '휴식일';
          } else {
            workoutTitle = (todayPlan.completed ? '✓ 완료 · ' : '') + (todayPlan.title || '오늘 훈련');
            var distStr = Number(todayPlan.distanceKm).toFixed(Number(todayPlan.distanceKm) % 1 === 0 ? 0 : 1) + 'km';
            var paceStr = (todayPlan.paceText && todayPlan.paceText !== '휴식') ? String(todayPlan.paceText).replace('/km', '') : '';
            workoutMeta = paceStr ? (distStr + ' · ' + paceStr) : distStr;
          }
        }

        var headline = (c && c.headline) ? String(c.headline) : '오늘도 내 페이스로 즐겁게 꿀런!';
        var badgeText = (c && c.badge) ? String(c.badge) : '오늘의 컨디션';

        var workouts = Array.isArray(state.workouts) ? state.workouts : [];
        var now = new Date();
        var weekAgo = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
        var weeklyKm = 0;
        workouts.forEach(function (w) {
          if (!w || !w.date) return;
          var parts = String(w.date).split('-');
          if (parts.length === 3) {
            var wd = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
            if (wd >= weekAgo) weeklyKm += Number(w.distanceKm || w.distance || 0);
          }
        });
        var scores = RG.computeReadinessScores();
        var cond = getTodayConditionState();
        var weekKmStr = weeklyKm.toFixed(1) + ' km';
        var energyStr = scores.hasEnergy ? (scores.energyScore + '점 · ' + scores.energyLabel) : '측정 대기';
        var sleepStr = (cond && cond.sleepHours != null)
          ? (Number(cond.sleepHours).toFixed(1) + 'h')
          : (scores.hasSleep ? (scores.sleepScore + '점') : '미연동');

        window.RunnergizerNative.updateHomeWidget(
          headline,
          workoutTitle,
          workoutMeta,
          ddayLabel,
          badgeText,
          weekKmStr,
          energyStr,
          sleepStr
        );
      } catch (_) {}
    },

    openOnboardingModal: function () {
      var overlay = document.getElementById('rg-onboarding-modal');
      if (!overlay) return;
      _obState = {
        step: 1,
        goalPick: RG.state.trainingFocus === 'everyday' ? 'everyday' : '10k',
        trainingFocus: RG.state.trainingFocus || 'race',
        mood: getTodayConditionState().mood || null
      };
      overlay.classList.remove('rg-hidden');
      document.body.style.overflow = 'hidden';
      renderOnboardingStep();
    },

    closeOnboardingModal: function (markDone) {
      var overlay = document.getElementById('rg-onboarding-modal');
      if (overlay) {
        overlay.classList.add('rg-hidden');
        overlay.innerHTML = '';
      }
      document.body.style.overflow = '';
      if (markDone) {
        RG.state.onboardingDone = true;
        RG.state.hasEnteredApp = true;
        RG.save();
        RG.renderAll();
      }
    },

    load: function () {
      var def = createDefaultState();
      try {
        var raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) {
          // v2 데이터가 있으면 가짜 샘플은 모두 제거하고 실제 기기 연동 기록만 안전 이전
          var legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
          if (legacyRaw) {
            try {
              var legacy = JSON.parse(legacyRaw);
              if (legacy && typeof legacy === 'object') {
                var realWorkouts = Array.isArray(legacy.workouts)
                  ? legacy.workouts.filter(isRealUserWorkout)
                  : [];
                var realShoes = Array.isArray(legacy.shoes)
                  ? legacy.shoes.filter(function (s) {
                      return s && s.id !== 'shoe-asics-sb2' && s.id !== 'shoe-nike-af3';
                    })
                  : [];
                def.workouts = realWorkouts;
                def.shoes = realShoes;
                if (legacy.profile && legacy.profile.nickname && legacy.profile.nickname !== '러너자이져') {
                  def.profile = Object.assign({}, def.profile, legacy.profile);
                }
                if (legacy.primaryGoal && legacy.primaryGoal.id !== 'race-daegu-2027') {
                  def.primaryGoal = legacy.primaryGoal;
                  def.trainingFocus = 'race';
                }
                if (legacy.hasEnteredApp) def.hasEnteredApp = true;
                if (def.hasEnteredApp || def.workouts.length > 0) def.onboardingDone = true;
              }
            } catch (_) {}
          }
          RG.state = def;
          try { localStorage.setItem(STORAGE_KEY, JSON.stringify(RG.state)); } catch (_) {}
          return RG.state;
        }
        var parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') {
          RG.state = def;
          return RG.state;
        }
        RG.state = Object.assign({}, def, parsed);
        RG.state.profile = Object.assign({}, def.profile, parsed.profile || {});
        RG.state.subTabs = Object.assign({}, def.subTabs, parsed.subTabs || {});
        RG.state.condition = Object.assign({}, def.condition, parsed.condition || {});
        RG.state.syncConfig = Object.assign({}, def.syncConfig, parsed.syncConfig || {});
        RG.state.syncConfig.connected = Object.assign(
          {},
          def.syncConfig.connected,
          (parsed.syncConfig && parsed.syncConfig.connected) || {}
        );
        RG.state.sync = Object.assign({}, def.sync, parsed.sync || {});
        RG.state.sync.connected = Object.assign(
          {},
          def.sync.connected,
          (parsed.sync && parsed.sync.connected) || {}
        );
        if (!Array.isArray(RG.state.workouts)) RG.state.workouts = [];
        // APK/ZIP 등 잘못 들어온 비러닝 파일 기록 자동 정리
        var _beforeLen = RG.state.workouts.length;
        RG.state.workouts = RG.state.workouts.filter(function (w) {
          if (!w) return false;
          var t = String(w.title || '').trim();
          return !/\.(apk|zip|rar|7z|pdf|jpg|jpeg|png|webp|mp4|mov|exe|msi|bin)$/i.test(t);
        });
        if (RG.state.workouts.length !== _beforeLen) {
          try { localStorage.setItem(STORAGE_KEY, JSON.stringify(RG.state)); } catch (_) {}
        }
        if (!Array.isArray(RG.state.shoes)) RG.state.shoes = [];
        if (!Array.isArray(RG.state.deletedWorkoutIds)) RG.state.deletedWorkoutIds = [];
        if (!Array.isArray(RG.state.goals)) RG.state.goals = [];
        if (!Array.isArray(RG.state.completedRaces)) RG.state.completedRaces = [];
        if (!Array.isArray(RG.state.feed)) RG.state.feed = [];
        if (!Array.isArray(RG.state.savedRaces)) RG.state.savedRaces = [];
        if (parsed.trainingFocus === 'race' || parsed.trainingFocus === 'everyday') {
          RG.state.trainingFocus = parsed.trainingFocus;
        } else {
          RG.state.trainingFocus = (RG.state.primaryGoal && RG.state.primaryGoal.name) ? 'race' : 'everyday';
        }
        if (typeof parsed.onboardingDone === 'boolean') {
          RG.state.onboardingDone = parsed.onboardingDone;
        } else {
          RG.state.onboardingDone = Boolean(RG.state.hasEnteredApp || RG.state.workouts.length > 0);
        }
        if (RG.state.subTabs && RG.state.subTabs.gear === 'ideas') RG.state.subTabs.gear = 'shoes';
      } catch (e) {
        console.warn('[RG] load fallback to defaults:', e);
        RG.state = def;
      }
      return RG.state;
    },

    save: function (silent) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(RG.state));
      } catch (e) {
        console.warn('[RG] localStorage save failed:', e);
      }
      updateShellChrome();
      if (!silent && !_saving) {
        _saving = true;
        try {
          window.dispatchEvent(new CustomEvent('rg:state-changed', { detail: { state: RG.state } }));
        } finally {
          _saving = false;
        }
      }
    },

    emit: function (eventName, detail) {
      window.dispatchEvent(new CustomEvent(eventName, { detail: detail || {} }));
    },

    toast: function (msg) {
      var el = document.getElementById('rg-toast');
      if (!el) return;
      var textEl = el.querySelector('.rg-toast-text');
      if (textEl) textEl.textContent = String(msg || '');
      else el.textContent = String(msg || '');
      el.classList.add('is-show');
      if (_toastTimer) clearTimeout(_toastTimer);
      _toastTimer = setTimeout(function () {
        el.classList.remove('is-show');
      }, 2600);
    },

    openModal: function (html) {
      var root = document.getElementById('rg-modal-root');
      if (!root) return;
      root.innerHTML =
        '<div class="rg-modal-backdrop" data-rg-close="1"></div>' +
        '<div class="rg-modal-sheet" role="dialog" aria-modal="true">' +
          '<div class="rg-modal-handle"></div>' +
          '<div class="rg-modal-body">' + (html || '') + '</div>' +
        '</div>';
      root.classList.add('is-open');
      document.body.style.overflow = 'hidden';

      root.querySelectorAll('[data-rg-close]').forEach(function (el) {
        el.addEventListener('click', function () { RG.closeModal(); });
      });
    },

    closeModal: function () {
      var root = document.getElementById('rg-modal-root');
      if (!root) return;
      root.classList.remove('is-open');
      root.innerHTML = '';
      document.body.style.overflow = '';
    },

    navigate: function (tab, subTab) {
      var validTabs = ['home', 'plan', 'coach', 'sns', 'gear'];
      if (validTabs.indexOf(tab) === -1) tab = 'home';

      RG.state.activeTab = tab;

      // Sub-tab switching for plan / gear (카테고리 진입 시 항상 첫 페이지 표시)
      if (tab === 'plan') {
        var planSub = (subTab === 'races' || subTab === 'weekly') ? subTab : 'weekly';
        RG.state.subTabs.plan = planSub;
        applySubTab('plan', planSub);
      } else if (tab === 'gear') {
        var gearSub = (subTab === 'shoes' || subTab === 'sync') ? subTab : 'shoes';
        RG.state.subTabs.gear = gearSub;
        applySubTab('gear', gearSub);
      }

      // Activate view
      document.querySelectorAll('.rg-view').forEach(function (v) {
        v.classList.toggle('is-active', v.id === 'view-' + tab);
      });

      // Activate bottom nav item
      document.querySelectorAll('.rg-nav-item').forEach(function (btn) {
        var active = btn.getAttribute('data-tab') === tab;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
      });

      window.scrollTo({ top: 0, behavior: 'instant' });
      var mainEl = document.querySelector('.rg-main');
      if (mainEl) mainEl.scrollTop = 0;
      RG.save(true);
      RG.renderAll();
      RG.emit('rg:tab-changed', { tab: tab, subTab: subTab || RG.state.subTabs[tab] || null });
    },

    registerModule: function (name, mod) {
      if (!name || !mod) return;
      _modules[name] = mod;
      if (_moduleOrder.indexOf(name) === -1) _moduleOrder.push(name);

      if (_booted) {
        safeRun(name, 'init', mod.init);
        safeRun(name, 'render', mod.render);
      }
    },

    renderAll: function () {
      updateShellChrome();
      RG.renderHomeConclusion();
      for (var i = 0; i < _moduleOrder.length; i++) {
        var name = _moduleOrder[i];
        var mod = _modules[name];
        if (mod && typeof mod.render === 'function') {
          safeRun(name, 'render', mod.render);
        }
      }
    },

    syncPersonalBestsFromWorkouts: function (nativePbs, forceOverwrite) {
      if (!RG.state || !RG.state.profile) return { updated: false };
      var workouts = Array.isArray(RG.state.workouts) ? RG.state.workouts : [];

      function parseSecStr(val) {
        if (!val) return Infinity;
        var parts = String(val).trim().split(':').map(function (n) { return parseInt(n, 10); });
        if (parts.some(function (n) { return isNaN(n); })) return Infinity;
        if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
        if (parts.length === 2) return parts[0] * 60 + parts[1];
        return Infinity;
      }

      var prev10k = parseSecStr(RG.state.profile.pb10k);
      var prevHalf = parseSecStr(RG.state.profile.pbHalf);
      var prevFull = parseSecStr(RG.state.profile.pbFull);

      // 1순위: 실제 해당 종목 거리대 완주 기록 (Health Connect 전체 기간 PB + 로컬 워크아웃)
      var real10k = Infinity;
      var realHalf = Infinity;
      var realFull = Infinity;

      if (nativePbs && typeof nativePbs === 'object') {
        if (nativePbs.pb10kSec > 1200 && nativePbs.pb10kSec < real10k) real10k = Math.round(nativePbs.pb10kSec);
        if (nativePbs.pbHalfSec > 3000 && nativePbs.pbHalfSec < realHalf) realHalf = Math.round(nativePbs.pbHalfSec);
        if (nativePbs.pbFullSec > 6600 && nativePbs.pbFullSec < realFull) realFull = Math.round(nativePbs.pbFullSec);
      }

      workouts.forEach(function (w) {
        if (!w) return;
        var dist = Number(w.distanceKm || w.distance || 0);
        var dur = Number(w.durationSec || w.duration || 0);
        if (dist >= 9.95 && dist <= 11.2 && dur > 1200) {
          var s10 = dist > 10.0 ? Math.round(dur * (10.0 / dist)) : Math.round(dur);
          if (s10 < real10k) real10k = s10;
        }
        if (dist >= 21.0 && dist <= 22.5 && dur > 3000) {
          var sHalf = dist > 21.0975 ? Math.round(dur * (21.0975 / dist)) : Math.round(dur);
          if (sHalf < realHalf) realHalf = sHalf;
        }
        if (dist >= 42.0 && dist <= 44.0 && dur > 6600) {
          var sFull = dist > 42.195 ? Math.round(dur * (42.195 / dist)) : Math.round(dur);
          if (sFull < realFull) realFull = sFull;
        }
      });

      // 2순위(보조): 해당 종목 실측 완주 기록이 전혀 없을 때만 장거리 스플릿에서 연속 구간 추정
      var split10k = Infinity;
      var splitHalf = Infinity;
      if (!isFinite(real10k) || !isFinite(realHalf)) {
        workouts.forEach(function (w) {
          if (!w || !Array.isArray(w.splits) || w.splits.length < 10) return;
          var pArr = w.splits.map(function (s) { return Number(s && s.paceSec) || 0; });
          if (!pArr.every(function (v) { return v > 140 && v < 1000; })) return;
          if (!isFinite(real10k)) {
            for (var i = 0; i <= pArr.length - 10; i++) {
              var sum10 = 0;
              for (var k = 0; k < 10; k++) sum10 += pArr[i + k];
              if (sum10 > 1200 && sum10 < split10k) split10k = Math.round(sum10);
            }
          }
          if (!isFinite(realHalf) && pArr.length >= 21) {
            for (var j = 0; j <= pArr.length - 21; j++) {
              var sum21 = 0;
              for (var m = 0; m < 21; m++) sum21 += pArr[j + m];
              var extra = (pArr[j + 20] || 330) * 0.0975;
              var total21 = Math.round(sum21 + extra);
              if (total21 > 3000 && total21 < splitHalf) splitHalf = total21;
            }
          }
        });
      }

      var cand10k = isFinite(real10k) ? real10k : split10k;
      var candHalf = isFinite(realHalf) ? realHalf : splitHalf;
      var candFull = realFull;

      var final10k = isFinite(cand10k) ? (forceOverwrite ? cand10k : Math.min(prev10k, cand10k)) : prev10k;
      var finalHalf = isFinite(candHalf) ? (forceOverwrite ? candHalf : Math.min(prevHalf, candHalf)) : prevHalf;
      var finalFull = isFinite(candFull) ? (forceOverwrite ? candFull : Math.min(prevFull, candFull)) : prevFull;

      var updated = false;
      if (isFinite(final10k) && final10k !== prev10k) {
        RG.state.profile.pb10k = formatDuration(final10k);
        updated = true;
      }
      if (isFinite(finalHalf) && finalHalf !== prevHalf) {
        RG.state.profile.pbHalf = formatDuration(finalHalf);
        updated = true;
      }
      if (isFinite(finalFull) && finalFull !== prevFull) {
        RG.state.profile.pbFull = formatDuration(finalFull);
        updated = true;
      }
      if (updated) RG.save(true);
      return { updated: updated, pb10k: RG.state.profile.pb10k, pbHalf: RG.state.profile.pbHalf, pbFull: RG.state.profile.pbFull };
    },

    openProfileModal: function () {
      var p = RG.state.profile || {};
      var themeMode = (RG.state && RG.state.theme === 'dark') ? 'dark' : 'light';
      var html =
        '<div class="rg-modal-close-row">' +
          '<div style="display:flex;align-items:center;gap:10px;">' +
            '<img src="' + RG.mascot('profile') + '" alt="프로필 마스코트" style="width:42px;height:42px;object-fit:contain;">' +
            '<div>' +
              '<h3 class="rg-modal-title">꿀런 프로필 설정</h3>' +
              '<div style="font-size:11.5px;color:var(--rg-muted);">신체·PB 정보는 오늘의 코칭과 신발 수명 계산에 반영돼요</div>' +
            '</div>' +
          '</div>' +
          '<button type="button" class="rg-modal-x" id="rg-prof-close" aria-label="닫기">✕</button>' +
        '</div>' +
        '<form id="rg-profile-form" class="rg-form-grid">' +
          '<div class="rg-field full">' +
            '<label>화면 테마 (라이트 / 나이트 모드)</label>' +
            '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:4px;">' +
              '<button type="button" class="rg-btn ' + (themeMode === 'light' ? 'rg-btn-primary' : 'rg-btn-secondary') + '" data-pf-theme="light" style="height:38px;font-size:12.5px;">라이트 모드</button>' +
              '<button type="button" class="rg-btn ' + (themeMode === 'dark' ? 'rg-btn-primary' : 'rg-btn-secondary') + '" data-pf-theme="dark" style="height:38px;font-size:12.5px;">다크 모드</button>' +
            '</div>' +
          '</div>' +
          '<div class="rg-field full">' +
            '<label for="pf-nick">러너 별명</label>' +
            '<input id="pf-nick" class="rg-input" type="text" maxlength="16" value="' + escapeAttr(p.nickname || '러너') + '" required>' +
          '</div>' +
          '<div class="rg-field">' +
            '<label for="pf-weight">체중 (kg)</label>' +
            '<input id="pf-weight" class="rg-input" type="number" step="0.5" min="35" max="150" value="' + (p.weight || 70) + '">' +
          '</div>' +
          '<div class="rg-field">' +
            '<label for="pf-height">키 (cm)</label>' +
            '<input id="pf-height" class="rg-input" type="number" min="130" max="220" value="' + (p.height || 175) + '">' +
          '</div>' +
          '<div class="rg-field">' +
            '<label for="pf-age">나이 (세)</label>' +
            '<input id="pf-age" class="rg-input" type="number" min="12" max="90" value="' + (p.age || 34) + '">' +
          '</div>' +
          '<div class="rg-field">' +
            '<label for="pf-wgoal">주간 목표 (km)</label>' +
            '<input id="pf-wgoal" class="rg-input" type="number" step="1" min="1" value="' + (p.weeklyGoalKm || 35) + '">' +
          '</div>' +
          '<div class="rg-field">' +
            '<label for="pf-pb10k">10K PB</label>' +
            '<input id="pf-pb10k" class="rg-input" type="text" placeholder="연동 시 자동 입력" value="' + escapeAttr(p.pb10k || '') + '">' +
          '</div>' +
          '<div class="rg-field">' +
            '<label for="pf-pbhalf">하프 PB</label>' +
            '<input id="pf-pbhalf" class="rg-input" type="text" placeholder="연동 시 자동 입력" value="' + escapeAttr(p.pbHalf || '') + '">' +
          '</div>' +
          '<div class="rg-field full">' +
            '<label for="pf-pbfull">풀코스 PB</label>' +
            '<input id="pf-pbfull" class="rg-input" type="text" placeholder="연동 시 자동 입력" value="' + escapeAttr(p.pbFull || '') + '">' +
          '</div>' +
          '<div class="rg-field full">' +
            '<button type="button" id="rg-auto-pb-btn" class="rg-btn rg-btn-secondary" style="width:100%;">연동된 러닝 기록에서 PB 자동 불러오기</button>' +
            '<div style="font-size:11px;color:var(--rg-muted);margin-top:5px;line-height:1.45;">30일 이전 최고기록(예: 5월 10K)은 헬스 커넥트에서 <b>과거 데이터 접근</b>을 허용한 뒤 다시 동기화하면 자동 반영돼요.</div>' +
          '</div>' +
          '<div class="rg-field full" style="display:flex;gap:8px;margin-top:6px;">' +
            '<button type="submit" class="rg-btn rg-btn-primary" style="flex:1;">저장하기</button>' +
            '<button type="button" id="rg-replay-onboarding-btn" class="rg-btn rg-btn-secondary">초기 설정</button>' +
            '<button type="button" id="rg-replay-intro-btn" class="rg-btn rg-btn-ghost">인트로</button>' +
          '</div>' +
          '<div class="rg-field full" style="margin-top:4px;">' +
            '<button type="button" id="rg-open-privacy-btn" class="rg-btn rg-btn-ghost" style="width:100%;font-size:12px;">개인정보처리방침 · 건강 데이터 동의 관리</button>' +
          '</div>' +
          '<div class="rg-field full" style="text-align:center;margin-top:4px;">' +
            '<button type="button" id="rg-reset-all-btn" style="background:none;border:0;color:#9CA3AF;font-size:11.5px;text-decoration:underline;">모든 데이터 초기화 (처음부터 시작)</button>' +
          '</div>' +
        '</form>';

      RG.openModal(html);

      var closeBtn = document.getElementById('rg-prof-close');
      if (closeBtn) closeBtn.addEventListener('click', RG.closeModal);

      document.querySelectorAll('[data-pf-theme]').forEach(function (tBtn) {
        tBtn.addEventListener('click', function () {
          var nextMode = tBtn.getAttribute('data-pf-theme') === 'dark' ? 'dark' : 'light';
          RG.setTheme(nextMode);
          RG.closeModal();
          RG.openProfileModal();
          RG.toast(nextMode === 'dark' ? '나이트 모드로 전환했어요!' : '라이트 모드로 전환했어요!');
        });
      });

      var autoPbBtn = document.getElementById('rg-auto-pb-btn');
      if (autoPbBtn) {
        autoPbBtn.addEventListener('click', function () {
          var res = RG.syncPersonalBestsFromWorkouts(null, true);
          var el10 = document.getElementById('pf-pb10k');
          var elH = document.getElementById('pf-pbhalf');
          var elF = document.getElementById('pf-pbfull');
          if (el10 && res.pb10k) el10.value = res.pb10k;
          if (elH && res.pbHalf) elH.value = res.pbHalf;
          if (elF && res.pbFull) elF.value = res.pbFull;
          if (res.pb10k || res.pbHalf || res.pbFull) {
            RG.toast('연동 기록에서 최고 기록(PB)을 정확하게 갱신했어요!');
          } else {
            RG.toast('10km 이상 연동된 러닝 기록이 아직 없어요. 먼저 헬스 앱을 동기화해 주세요!');
          }
        });
      }

      var replayObBtn = document.getElementById('rg-replay-onboarding-btn');
      if (replayObBtn) {
        replayObBtn.addEventListener('click', function () {
          RG.closeModal();
          RG.openOnboardingModal();
        });
      }

      var replayBtn = document.getElementById('rg-replay-intro-btn');
      if (replayBtn) {
        replayBtn.addEventListener('click', function () {
          RG.closeModal();
          RG.replayIntro();
        });
      }

      var privacyBtn = document.getElementById('rg-open-privacy-btn');
      if (privacyBtn) {
        privacyBtn.addEventListener('click', function () {
          RG.closeModal();
          RG.openPrivacyModal({ requireConsent: false });
        });
      }

      var resetBtn = document.getElementById('rg-reset-all-btn');
      if (resetBtn) {
        resetBtn.addEventListener('click', function () {
          if (window.confirm('저장된 모든 기록과 설정을 비우고 처음 상태로 시작할까요?')) {
            localStorage.removeItem(STORAGE_KEY);
            localStorage.removeItem(LEGACY_STORAGE_KEY);
            RG.state = createDefaultState();
            RG.state.hasEnteredApp = true;
            RG.state.onboardingDone = true;
            RG.save();
            RG.closeModal();
            RG.renderAll();
            RG.toast('깨끗한 초기 상태로 비웠어요');
          }
        });
      }

      var form = document.getElementById('rg-profile-form');
      if (form) {
        form.addEventListener('submit', function (e) {
          e.preventDefault();
          RG.state.profile.nickname = (document.getElementById('pf-nick').value || '러너').trim();
          RG.state.profile.weight = Number(document.getElementById('pf-weight').value) || 70;
          RG.state.profile.height = Number(document.getElementById('pf-height').value) || 175;
          RG.state.profile.age = Number(document.getElementById('pf-age').value) || 34;
          RG.state.profile.weeklyGoalKm = Number(document.getElementById('pf-wgoal').value) || 35;
          RG.state.profile.pb10k = (document.getElementById('pf-pb10k').value || '').trim();
          RG.state.profile.pbHalf = (document.getElementById('pf-pbhalf').value || '').trim();
          RG.state.profile.pbFull = (document.getElementById('pf-pbfull').value || '').trim();
          RG.save();
          RG.closeModal();
          RG.renderAll();
          RG.toast('프로필 저장 완료');
        });
      }
    },

    applyTheme: function (mode) {
      var next = mode === 'dark' ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', next);
      var metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) {
        metaTheme.setAttribute('content', next === 'dark' ? '#0B0F17' : '#FFFFFF');
      }
      var btn = document.getElementById('rg-theme-toggle-btn');
      if (btn) {
        btn.innerHTML = next === 'dark'
          ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>'
          : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
        btn.setAttribute('title', next === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환');
        btn.setAttribute('aria-label', next === 'dark' ? '라이트 모드 전환' : '다크 모드 전환');
      }
    },

    setTheme: function (mode) {
      var next = mode === 'dark' ? 'dark' : 'light';
      if (RG.state) RG.state.theme = next;
      RG.applyTheme(next);
      RG.save(true);
    },

    toggleTheme: function () {
      var cur = (RG.state && RG.state.theme === 'dark') ? 'dark' : 'light';
      var next = cur === 'dark' ? 'light' : 'dark';
      RG.setTheme(next);
      RG.toast(next === 'dark' ? '다크 모드로 전환했어요.' : '라이트 모드로 전환했어요.');
    },

    /* ------------------------------------------------------------------------
       운동 기록 수정 · 삭제 (삼성헬스/워치 오작동 기록 영구 제외 포함)
       ------------------------------------------------------------------------ */
    getWorkoutSig: function (w) {
      if (!w) return '';
      var d = String(w.date || '').slice(0, 10);
      var km = (Number(w.distanceKm || w.distance || 0)).toFixed(2);
      var dur = Math.round(Number(w.durationSec || w.duration || 0));
      return d + '|' + km + '|' + dur;
    },

    isWorkoutDeleted: function (w) {
      if (!w || !RG.state || !Array.isArray(RG.state.deletedWorkoutIds)) return false;
      var del = RG.state.deletedWorkoutIds;
      if (!del.length) return false;
      var id = w.id ? String(w.id) : '';
      var hcId = w.hcSessionId ? String(w.hcSessionId) : '';
      var sig = RG.getWorkoutSig(w);
      return (id && del.indexOf(id) !== -1) ||
             (hcId && del.indexOf(hcId) !== -1) ||
             (sig && del.indexOf('sig:' + sig) !== -1);
    },

    deleteWorkout: function (workoutId) {
      if (!workoutId || !RG.state || !Array.isArray(RG.state.workouts)) return false;
      var idx = RG.state.workouts.findIndex(function (x) { return x && String(x.id) === String(workoutId); });
      if (idx === -1) return false;
      var target = RG.state.workouts[idx];
      var label = (target.customLabel || target.title || '러닝 기록') + ' (' + Number(target.distanceKm || target.distance || 0).toFixed(2) + 'km)';
      if (!window.confirm(label + ' 기록을 삭제할까요?\n삭제한 기록은 기기 재동기화 시에도 다시 불러오지 않습니다.')) {
        return false;
      }
      if (!Array.isArray(RG.state.deletedWorkoutIds)) RG.state.deletedWorkoutIds = [];
      if (target.id && RG.state.deletedWorkoutIds.indexOf(String(target.id)) === -1) {
        RG.state.deletedWorkoutIds.push(String(target.id));
      }
      if (target.hcSessionId && RG.state.deletedWorkoutIds.indexOf(String(target.hcSessionId)) === -1) {
        RG.state.deletedWorkoutIds.push(String(target.hcSessionId));
      }
      var sig = RG.getWorkoutSig(target);
      if (sig && RG.state.deletedWorkoutIds.indexOf('sig:' + sig) === -1) {
        RG.state.deletedWorkoutIds.push('sig:' + sig);
      }
      RG.state.workouts.splice(idx, 1);
      RG.save();
      RG.emit('rg:workout-synced', { deletedId: workoutId });
      RG.renderAll();
      RG.toast('운동 기록을 삭제했어요.');
      return true;
    },

    openWorkoutEditModal: function (workoutId) {
      if (!workoutId || !RG.state || !Array.isArray(RG.state.workouts)) return;
      var w = RG.state.workouts.find(function (x) { return x && String(x.id) === String(workoutId); });
      if (!w) return;

      var curTitle = w.customLabel || w.title || '러닝 기록';
      var curDate = String(w.date || todayYmd()).slice(0, 10);
      var curDist = Number(w.distanceKm || w.distance || 0).toFixed(2);
      var curDurStr = formatDuration(Number(w.durationSec || w.duration || 0));
      var curHr = w.avgHr ? String(Math.round(Number(w.avgHr))) : '';

      var html =
        '<div class="rg-modal-close-row">' +
          '<div>' +
            '<h3 class="rg-modal-title">운동 기록 수정</h3>' +
            '<div style="font-size:12px;color:var(--rg-muted);margin-top:2px;">거리·시간·제목을 고치면 평균 페이스가 자동 계산됩니다</div>' +
          '</div>' +
          '<button type="button" class="rg-modal-x" id="rg-we-close" aria-label="닫기">✕</button>' +
        '</div>' +
        '<form id="rg-we-form" class="rg-form-grid" style="margin-top:12px;">' +
          '<div class="rg-field full">' +
            '<label for="rg-we-title">기록 제목</label>' +
            '<input id="rg-we-title" class="rg-input" type="text" value="' + escapeAttr(curTitle) + '" required />' +
          '</div>' +
          '<div class="rg-field">' +
            '<label for="rg-we-date">날짜</label>' +
            '<input id="rg-we-date" class="rg-input" type="date" value="' + escapeAttr(curDate) + '" required />' +
          '</div>' +
          '<div class="rg-field">' +
            '<label for="rg-we-dist">거리 (km)</label>' +
            '<input id="rg-we-dist" class="rg-input" type="number" step="0.01" min="0.1" max="250" value="' + escapeAttr(curDist) + '" required />' +
          '</div>' +
          '<div class="rg-field">' +
            '<label for="rg-we-dur">시간 (분:초 또는 시:분:초)</label>' +
            '<input id="rg-we-dur" class="rg-input" type="text" value="' + escapeAttr(curDurStr) + '" placeholder="34:25" required />' +
          '</div>' +
          '<div class="rg-field">' +
            '<label for="rg-we-hr">평균 심박 (bpm · 선택)</label>' +
            '<input id="rg-we-hr" class="rg-input" type="number" min="40" max="230" value="' + escapeAttr(curHr) + '" placeholder="145" />' +
          '</div>' +
          '<div class="rg-field full" style="display:flex;gap:8px;margin-top:6px;">' +
            '<button type="button" id="rg-we-delete" class="rg-btn rg-btn-ghost" style="color:var(--rg-red);border-color:var(--rg-border);">이 기록 삭제</button>' +
            '<button type="submit" class="rg-btn rg-btn-primary" style="flex:1;">수정 저장</button>' +
          '</div>' +
        '</form>';

      RG.openModal(html);

      var closeBtn = document.getElementById('rg-we-close');
      if (closeBtn) closeBtn.addEventListener('click', function () { RG.closeModal(); });

      var delBtn = document.getElementById('rg-we-delete');
      if (delBtn) {
        delBtn.addEventListener('click', function () {
          if (RG.deleteWorkout(workoutId)) {
            RG.closeModal();
          }
        });
      }

      var form = document.getElementById('rg-we-form');
      if (form) {
        form.addEventListener('submit', function (e) {
          e.preventDefault();
          var nextTitle = (document.getElementById('rg-we-title').value || '러닝 기록').trim();
          var nextDate = (document.getElementById('rg-we-date').value || curDate).trim();
          var nextDist = Math.max(0.1, Number(document.getElementById('rg-we-dist').value) || 0);
          var rawDur = (document.getElementById('rg-we-dur').value || '').trim();
          var durParts = rawDur.split(':').map(function (n) { return parseInt(n, 10); });
          var nextDurSec = Number(w.durationSec || w.duration || 0);
          if (!durParts.some(isNaN)) {
            if (durParts.length === 3) nextDurSec = durParts[0] * 3600 + durParts[1] * 60 + durParts[2];
            else if (durParts.length === 2) nextDurSec = durParts[0] * 60 + durParts[1];
          }
          var nextHrVal = Number(document.getElementById('rg-we-hr').value);

          w.title = nextTitle;
          w.customLabel = nextTitle;
          w.date = nextDate;
          w.distanceKm = Number(nextDist.toFixed(2));
          w.distance = w.distanceKm;
          w.durationSec = Math.max(10, Math.round(nextDurSec));
          w.duration = w.durationSec;
          w.avgPaceSec = Math.round(w.durationSec / w.distanceKm);
          w.avgPace = formatPace(w.avgPaceSec);
          w.pace = w.avgPace;
          w.avgHr = (isFinite(nextHrVal) && nextHrVal >= 40) ? Math.round(nextHrVal) : null;

          RG.state.workouts.sort(function (a, b) {
            return String(b.date || '').localeCompare(String(a.date || ''));
          });
          RG.save();
          RG.emit('rg:workout-synced', { editedId: workoutId });
          RG.closeModal();
          RG.renderAll();
          RG.toast('운동 기록을 수정했어요.');
        });
      }
    },

    hasHealthConsent: function () {
      return Boolean(RG.state && RG.state.healthConsent && RG.state.healthConsent.accepted);
    },

    ensureHealthConsent: function (onApproved) {
      if (RG.hasHealthConsent()) {
        if (typeof onApproved === 'function') onApproved();
        return;
      }
      RG.openPrivacyModal({
        requireConsent: true,
        onApproved: onApproved
      });
    },

    openPrivacyModal: function (opts) {
      opts = opts || {};
      var requireConsent = Boolean(opts.requireConsent);
      var consent = (RG.state && RG.state.healthConsent) || null;
      var accepted = Boolean(consent && consent.accepted);
      var acceptedDate = (consent && consent.acceptedAt) ? String(consent.acceptedAt).slice(0, 10) : '';
      var policyUrl = 'https://bym2320-web.github.io/runnergizer/privacy.html';

      var statusBadge = accepted
        ? '<span style="display:inline-block;padding:3px 9px;border-radius:999px;background:#ECFDF5;color:#059669;font-size:11px;font-weight:800;">동의 완료' + (acceptedDate ? ' (' + escapeHtml(acceptedDate) + ')' : '') + '</span>'
        : '<span style="display:inline-block;padding:3px 9px;border-radius:999px;background:#FFF7ED;color:#C2410C;font-size:11px;font-weight:800;">동의 대기</span>';

      var consentBoxHtml = requireConsent
        ? '<label style="display:flex;align-items:flex-start;gap:9px;padding:12px;border-radius:12px;background:#FFF7ED;border:1.5px solid #FDBA74;cursor:pointer;margin-top:12px;font-size:12.5px;line-height:1.5;color:#7C2D12;font-weight:700;">' +
            '<input type="checkbox" id="rg-consent-check" style="margin-top:3px;width:18px;height:18px;accent-color:#FC4C02;flex-shrink:0;">' +
            '<span>[필수] 위 건강 데이터(민감정보) 읽기 및 기기 내 저장·처리에 별도 동의합니다.</span>' +
          '</label>' +
          '<div style="display:flex;gap:8px;margin-top:12px;">' +
            '<button type="button" id="rg-consent-cancel" class="rg-btn rg-btn-ghost" style="flex:0.8;">나중에</button>' +
            '<button type="button" id="rg-consent-agree" class="rg-btn rg-btn-primary" style="flex:1.4;opacity:0.5;" disabled>동의하고 연동하기</button>' +
          '</div>'
        : '<div style="display:flex;gap:8px;margin-top:14px;">' +
            (accepted
              ? '<button type="button" id="rg-consent-revoke" class="rg-btn rg-btn-ghost" style="flex:1;color:#DC2626;">건강 데이터 동의 철회</button>'
              : '<button type="button" id="rg-consent-accept-now" class="rg-btn rg-btn-primary" style="flex:1;">건강 데이터 이용 동의</button>') +
            '<button type="button" id="rg-privacy-ok" class="rg-btn rg-btn-secondary" style="flex:0.8;">닫기</button>' +
          '</div>';

      var html =
        '<div class="rg-modal-head">' +
          '<h3 class="rg-modal-title">' + (requireConsent ? '건강 데이터 동의' : '개인정보 · 건강 데이터 안내') + '</h3>' +
          '<button type="button" class="rg-modal-x" id="rg-privacy-x" aria-label="닫기">✕</button>' +
        '</div>' +
        '<div style="display:flex;flex-direction:column;gap:10px;font-size:12.5px;line-height:1.55;color:#374151;">' +
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
            '<span style="font-weight:800;color:#111827;">민감정보(건강 데이터) 처리 안내</span>' +
            statusBadge +
          '</div>' +
          '<div style="padding:11px 12px;border-radius:12px;background:#F9FAFB;border:1px solid #E5E7EB;">' +
            '<b>• 읽는 항목:</b> 러닝 거리·시간·페이스·심박·케이던스·칼로리·고도·GPS 경로(선택) 및 수면·HRV·안정심박(선택)<br>' +
            '<b>• 이용 목적:</b> 3초 컨디션 브리핑, 주간 플랜 달성 체크, 신발 마일리지 계산, SNS 카드 생성<br>' +
            '<b>• 보관 위치:</b> <b>내 스마트폰 내부에만 저장</b> (외부 서버 무단 전송·광고·제3자 판매 일절 없음)<br>' +
            '<b>• 철회 방법:</b> Android 헬스 커넥트 설정 또는 프로필 초기화로 언제든 중단·삭제 가능' +
          '</div>' +
          '<div style="padding:10px 12px;border-radius:12px;background:#F3F4F6;font-size:11.5px;color:#4B5563;">' +
            '※ 꿀런의 점수·가이드는 <b>의료적 진단이나 치료가 아닌 러닝 컨디션 참고 정보</b>입니다. 통증이나 이상 증상이 있으면 전문 의료진과 상담해 주세요.' +
          '</div>' +
          '<a href="' + escapeAttr(policyUrl) + '" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:9px 12px;border-radius:10px;border:1px solid #E5E7EB;background:#FFFFFF;color:#FC4C02;font-weight:800;font-size:12px;text-decoration:none;">' +
            '개인정보처리방침 전문 보기 ↗' +
          '</a>' +
        '</div>' +
        consentBoxHtml;

      RG.openModal(html);

      var xBtn = document.getElementById('rg-privacy-x');
      if (xBtn) xBtn.addEventListener('click', RG.closeModal);

      if (requireConsent) {
        var chk = document.getElementById('rg-consent-check');
        var agreeBtn = document.getElementById('rg-consent-agree');
        var cancelBtn = document.getElementById('rg-consent-cancel');
        if (chk && agreeBtn) {
          chk.addEventListener('change', function () {
            agreeBtn.disabled = !chk.checked;
            agreeBtn.style.opacity = chk.checked ? '1' : '0.5';
          });
          agreeBtn.addEventListener('click', function () {
            if (!chk.checked) return;
            RG.state.healthConsent = {
              accepted: true,
              version: '2026-12-09',
              acceptedAt: new Date().toISOString()
            };
            RG.save(true);
            RG.closeModal();
            RG.toast('건강 데이터 이용 동의가 저장되었어요!');
            if (typeof opts.onApproved === 'function') opts.onApproved();
          });
        }
        if (cancelBtn) cancelBtn.addEventListener('click', RG.closeModal);
      } else {
        var okBtn = document.getElementById('rg-privacy-ok');
        if (okBtn) okBtn.addEventListener('click', RG.closeModal);
        var revokeBtn = document.getElementById('rg-consent-revoke');
        if (revokeBtn) {
          revokeBtn.addEventListener('click', function () {
            if (window.confirm('건강 데이터 연동 동의를 철회할까요? (기존 기기 내 기록은 유지되며, 다음 연동 시 다시 동의를 확인합니다.)')) {
              RG.state.healthConsent = {
                accepted: false,
                version: '2026-12-09',
                revokedAt: new Date().toISOString()
              };
              RG.save(true);
              RG.closeModal();
              RG.toast('건강 데이터 동의를 철회했어요. 헬스 커넥트 권한도 설정에서 해제할 수 있어요.');
            }
          });
        }
        var acceptNowBtn = document.getElementById('rg-consent-accept-now');
        if (acceptNowBtn) {
          acceptNowBtn.addEventListener('click', function () {
            RG.closeModal();
            RG.openPrivacyModal({ requireConsent: true });
          });
        }
      }
    },

    replayIntro: function () {
      var welcome = document.getElementById('screen-welcome');
      var splash = document.getElementById('screen-splash');
      if (welcome) {
        welcome.classList.remove('rg-hidden', 'is-leaving');
      }
      if (splash) {
        splash.classList.remove('rg-hidden', 'is-leaving');
        runSplashAnimation(true);
      }
    }
  };

  function escapeAttr(str) {
    return String(str || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* --------------------------------------------------------------------------
     1분 컷 온보딩 모달 렌더러 (#rg-onboarding-modal)
     -------------------------------------------------------------------------- */
  function renderOnboardingStep() {
    var overlay = document.getElementById('rg-onboarding-modal');
    if (!overlay) return;

    var step = _obState.step;
    var dotsHtml = [1, 2, 3].map(function (n) {
      var cls = n === step ? ' is-active' : (n < step ? ' is-done' : '');
      return '<span class="rg-ob-dot' + cls + '"></span>';
    }).join('');

    var bodyHtml = '';
    if (step === 1) {
      var choices = [
        { id: '10k', ico: '', name: '10K 입문 · 기록 단축', desc: '주 3회 부담 없이 10K 완주·기록 도전', tag: '인기', focus: 'race', km: 25, days: 3 },
        { id: 'everyday', ico: '', name: '목표 없이 일상 즐런', desc: '대회 부담 ZERO · 건강과 기분을 위한 존2 러닝', tag: '부담 ZERO', focus: 'everyday', km: 20, days: 3 },
        { id: 'half', ico: '', name: '하프 마라톤 (21.1K)', desc: '주 4회 지구력·지속주 밸런스 플랜', tag: '', focus: 'race', km: 35, days: 4 },
        { id: 'full', ico: '', name: '풀 마라톤 (42.195K)', desc: '장거리 LSD와 컨디션 관리 집중 플랜', tag: '', focus: 'race', km: 50, days: 4 }
      ];
      bodyHtml =
        '<div class="rg-ob-head">' +
          '<img src="' + escapeAttr(RG.mascot('welcome')) + '" alt="꿀런" class="rg-ob-mascot">' +
          '<div>' +
            '<div class="rg-ob-step-tag">STEP 1 / 3 · 나의 꿀런 스타일</div>' +
            '<h3 class="rg-ob-title">치타 말고, 나만의 페이스를 골라볼까요?</h3>' +
            '<p class="rg-ob-sub">완주 후 맛있는 한 끼를 위한 가벼운 시작! 목표는 언제든 바꿀 수 있어요.</p>' +
          '</div>' +
        '</div>' +
        '<div class="rg-ob-choice-list">' +
          choices.map(function (ch) {
            var sel = _obState.goalPick === ch.id ? ' is-selected' : '';
            return '<button type="button" class="rg-ob-choice' + sel + '" data-ob-goal="' + ch.id + '">' +
              '<div class="rg-ob-choice-left">' +
                '<span class="rg-ob-choice-ico">' + ch.ico + '</span>' +
                '<div>' +
                  '<div class="rg-ob-choice-name">' + ch.name + '</div>' +
                  '<div class="rg-ob-choice-desc">' + ch.desc + '</div>' +
                '</div>' +
              '</div>' +
              (ch.tag ? '<span class="rg-ob-choice-tag">' + ch.tag + '</span>' : '') +
            '</button>';
          }).join('') +
        '</div>' +
        '<div class="rg-ob-actions">' +
          '<button type="button" class="rg-ob-primary" id="rg-ob-next-1">다음으로 →</button>' +
        '</div>';
    } else if (step === 2) {
      bodyHtml =
        '<div class="rg-ob-head">' +
          '<img src="' + escapeAttr(RG.mascot('coach')) + '" alt="꿀런" class="rg-ob-mascot">' +
          '<div>' +
            '<div class="rg-ob-step-tag">STEP 2 / 3 · 워치 · 헬스 앱 연결</div>' +
            '<h3 class="rg-ob-title">어떤 워치를 쓰든 한곳에 모아드릴게요!</h3>' +
            '<p class="rg-ob-sub">러닝 기록과 어제 꿀잠 여부를 알면 오늘 뛸지 쉴지 3초 만에 딱 짚어드려요.</p>' +
          '</div>' +
        '</div>' +
        '<div class="rg-ob-watch-box">' +
          '<div class="rg-ob-watch-pills">' +
            '<span class="rg-ob-watch-pill">삼성헬스</span>' +
            '<span class="rg-ob-watch-pill">가민 커넥트</span>' +
            '<span class="rg-ob-watch-pill">애플워치</span>' +
            '<span class="rg-ob-watch-pill">스트라바</span>' +
            '<span class="rg-ob-watch-pill">NRC</span>' +
          '</div>' +
          '<div style="font-size:12px;color:var(--rg-muted);line-height:1.5;">' +
            '안드로이드는 <b>헬스 커넥트</b>로 한 번에 연결돼요. 모든 건강 데이터는 내 폰 안에만 안전하게 저장됩니다.' +
          '</div>' +
        '</div>' +
        '<div class="rg-ob-actions">' +
          '<button type="button" class="rg-ob-primary" id="rg-ob-connect-hc">헬스 커넥트 바로 연결하기</button>' +
          '<button type="button" class="rg-ob-secondary" id="rg-ob-next-2">나중에 연결할게요 →</button>' +
        '</div>';
    } else {
      var moodItems = [
        { id: 'tired', emoji: '', label: '피곤해요' },
        { id: 'normal', emoji: '', label: '보통이에요' },
        { id: 'good', emoji: '', label: '최고예요!' }
      ];
      bodyHtml =
        '<div class="rg-ob-head">' +
          '<img src="' + escapeAttr(RG.mascot('run')) + '" alt="꿀런" class="rg-ob-mascot">' +
          '<div>' +
            '<div class="rg-ob-step-tag">STEP 3 / 3 · 오늘 컨디션 3초 체크</div>' +
            '<h3 class="rg-ob-title">솔직하게! 지금 몸 상태 어때요?</h3>' +
            '<p class="rg-ob-sub">피곤하면 오늘 훈련 내가 말려줄게요. 탭 한 번이면 바로 시작!</p>' +
          '</div>' +
        '</div>' +
        '<div class="rg-ob-mood-grid">' +
          moodItems.map(function (m) {
            var sel = _obState.mood === m.id ? ' is-selected' : '';
            return '<button type="button" class="rg-ob-mood-card' + sel + '" data-ob-mood="' + m.id + '">' +
              '<span class="rg-ob-mood-emoji">' + m.emoji + '</span>' +
              '<span class="rg-ob-mood-label">' + m.label + '</span>' +
            '</button>';
          }).join('') +
        '</div>' +
        '<div class="rg-ob-actions">' +
          '<button type="button" class="rg-ob-primary" id="rg-ob-finish">꿀런 시작하기!</button>' +
        '</div>';
    }

    overlay.innerHTML =
      '<div class="rg-onboarding-card">' +
        '<div class="rg-ob-top">' +
          '<div class="rg-ob-dots">' + dotsHtml + '</div>' +
          '<button type="button" class="rg-ob-skip" id="rg-ob-skip-all">건너뛰기</button>' +
        '</div>' +
        bodyHtml +
      '</div>';

    var skipBtn = overlay.querySelector('#rg-ob-skip-all');
    if (skipBtn) {
      skipBtn.addEventListener('click', function () {
        RG.closeOnboardingModal(true);
      });
    }

    if (step === 1) {
      overlay.querySelectorAll('[data-ob-goal]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var id = btn.getAttribute('data-ob-goal');
          _obState.goalPick = id;
          _obState.trainingFocus = (id === 'everyday') ? 'everyday' : 'race';
          renderOnboardingStep();
        });
      });
      var next1 = overlay.querySelector('#rg-ob-next-1');
      if (next1) {
        next1.addEventListener('click', function () {
          var presetMap = {
            '10k': { focus: 'race', km: 25, days: 3 },
            'everyday': { focus: 'everyday', km: 20, days: 3 },
            'half': { focus: 'race', km: 35, days: 4 },
            'full': { focus: 'race', km: 50, days: 4 }
          };
          var p = presetMap[_obState.goalPick] || presetMap['everyday'];
          RG.state.trainingFocus = p.focus;
          if (RG.state.profile) {
            RG.state.profile.weeklyGoalKm = p.km;
            RG.state.profile.runDaysPerWeek = p.days;
          }
          RG.save(true);
          _obState.step = 2;
          renderOnboardingStep();
        });
      }
    } else if (step === 2) {
      var hcBtn = overlay.querySelector('#rg-ob-connect-hc');
      if (hcBtn) {
        hcBtn.addEventListener('click', function () {
          RG.ensureHealthConsent(function () {
            try {
              if (window.RunnergizerNative && typeof window.RunnergizerNative.syncTodayRuns === 'function') {
                window.RunnergizerNative.syncTodayRuns('samsung');
              } else if (window.RGSyncEngine && typeof window.RGSyncEngine.runRealtimeSync === 'function') {
                window.RGSyncEngine.runRealtimeSync();
              } else {
                RG.toast('앱의 [신발·더보기 → 기기연동]에서 언제든 연결할 수 있어요!');
              }
            } catch (_) {}
            _obState.step = 3;
            renderOnboardingStep();
          });
        });
      }
      var next2 = overlay.querySelector('#rg-ob-next-2');
      if (next2) {
        next2.addEventListener('click', function () {
          _obState.step = 3;
          renderOnboardingStep();
        });
      }
    } else {
      overlay.querySelectorAll('[data-ob-mood]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          _obState.mood = btn.getAttribute('data-ob-mood');
          renderOnboardingStep();
        });
      });
      var finishBtn = overlay.querySelector('#rg-ob-finish');
      if (finishBtn) {
        finishBtn.addEventListener('click', function () {
          RG.state.onboardingDone = true;
          RG.state.hasEnteredApp = true;
          if (_obState.mood) {
            RG.setDailyCondition(_obState.mood);
          } else {
            RG.save();
          }
          RG.closeOnboardingModal(false);
          RG.navigate('home');
          RG.toast('꿀런 준비 완료! 오늘도 내 페이스로 즐겁게 달려봐요!');
        });
      }
    }
  }

  function safeRun(modName, fnName, fn) {
    if (typeof fn !== 'function') return;
    try {
      fn();
    } catch (err) {
      console.error('[RG] Module "' + modName + '" ' + fnName + '() error:', err);
    }
  }

  function applySubTab(group, sub) {
    var btns = document.querySelectorAll('[data-sub-group="' + group + '"]');
    btns.forEach(function (b) {
      b.classList.toggle('is-active', b.getAttribute('data-subtab') === sub);
    });
    var slots = document.querySelectorAll('[data-slot-group="' + group + '"]');
    slots.forEach(function (s) {
      s.classList.toggle('is-active', s.getAttribute('data-subslot') === sub);
    });
  }

  /* --------------------------------------------------------------------------
     Shell Header & Home Hero Live Sync
     -------------------------------------------------------------------------- */
  function updateShellChrome() {
    var state = RG.state || {};
    var goal = state.primaryGoal || {};
    var profile = state.profile || {};
    var workouts = Array.isArray(state.workouts) ? state.workouts : [];

    // Header D-Day pill
    var headerDday = document.getElementById('rg-header-dday');
    if (headerDday) {
      headerDday.textContent = formatDDay(goal.date);
    }

    // Home Hero Greeting & Stats
    var nickEl = document.getElementById('rg-hero-nick');
    if (nickEl) nickEl.textContent = (profile.nickname || '러너') + '님, 오늘도 기분 좋게 달려볼까요?';

    // Weekly km (last 7 days)
    var now = new Date();
    var weekAgo = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
    var weeklyKm = 0;
    workouts.forEach(function (w) {
      if (!w || !w.date) return;
      var parts = String(w.date).split('-');
      if (parts.length === 3) {
        var wd = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
        if (wd >= weekAgo) weeklyKm += Number(w.distanceKm || w.distance || 0);
      }
    });

    var latest = workouts[0];
    var elWeek = document.getElementById('rg-hero-week-km');
    var elPace = document.getElementById('rg-hero-last-pace');
    var elCount = document.getElementById('rg-hero-run-count');
    var elGoalName = document.getElementById('rg-hero-goal-name');
    var elGoalTag = document.getElementById('rg-hero-goal-dday');

    if (elWeek) elWeek.innerHTML = weeklyKm.toFixed(1) + '<span class="rg-hero-stat-unit">km</span>';
    if (elPace) elPace.textContent = latest ? (latest.avgPace || formatPace(latest.avgPaceSec)) : "-'--\"";
    if (elCount) elCount.innerHTML = workouts.length + '<span class="rg-hero-stat-unit">회</span>';
    if (elGoalName) {
      elGoalName.textContent = goal.name
        ? ('' + goal.name + (goal.targetTime ? ' · ' + goal.targetTime : ''))
        : '목표 대회를 설정해 보세요';
    }
    if (elGoalTag) elGoalTag.textContent = formatDDay(goal.date);
  }

  /* --------------------------------------------------------------------------
     Fast Splash Animation & 1-Minute Onboarding / Welcome Transition
     -------------------------------------------------------------------------- */
  var _splashRaf = null;
  var _splashDone = false;
  var _splashBlobUrl = null;

  function stopSplashVideo() {
    ['rg-splash-video', 'rg-splash-video-bg'].forEach(function (id) {
      var v = document.getElementById(id);
      if (v) {
        try { v.pause(); } catch (_) {}
      }
    });
    if (_splashBlobUrl) {
      try { URL.revokeObjectURL(_splashBlobUrl); } catch (_) {}
      _splashBlobUrl = null;
    }
  }

  function finishSplash(forceWelcome) {
    if (_splashDone && !forceWelcome) return;
    _splashDone = true;
    if (_splashRaf) cancelAnimationFrame(_splashRaf);
    stopSplashVideo();

    var splash = document.getElementById('screen-splash');
    var welcome = document.getElementById('screen-welcome');
    var shell = document.getElementById('app-shell');

    if (forceWelcome) {
      if (welcome) welcome.classList.remove('rg-hidden', 'is-leaving');
      if (shell) shell.classList.add('rg-hidden');
    } else {
      if (welcome) welcome.classList.add('rg-hidden');
      if (shell) shell.classList.remove('rg-hidden');
      if (!RG.state.onboardingDone) {
        RG.openOnboardingModal();
      }
    }

    if (splash) {
      splash.classList.add('is-leaving');
      setTimeout(function () {
        splash.classList.add('rg-hidden');
      }, 280);
    }
  }

  function startSplashHdVideo(splash, vid) {
    if (!splash || !vid) return;
    var bgVid = document.getElementById('rg-splash-video-bg');
    var vids = bgVid ? [vid, bgVid] : [vid];
    splash.classList.add('has-intro-video');

    vids.forEach(function (v) {
      v.classList.remove('is-ready');
      v.muted = true;
      v.playsInline = true;
      v.setAttribute('playsinline', '');
      v.setAttribute('webkit-playsinline', '');
    });

    function revealVideo(v) {
      if (v && !v.classList.contains('is-ready')) {
        v.classList.add('is-ready');
      }
    }

    function attachAndPlay(srcUrl) {
      vids.forEach(function (v) {
        v.src = srcUrl;
        v.defaultPlaybackRate = 2.0;
        v.playbackRate = 2.0;
        v.onplaying = function () { revealVideo(v); };
        v.ontimeupdate = function () {
          if (v.currentTime > 0) revealVideo(v);
        };
        v.onloadedmetadata = function () {
          try {
            v.playbackRate = 2.0;
            if (v.duration && v.duration > 6) v.currentTime = 0.8;
          } catch (_) {}
        };
        v.load();
        try {
          var p = v.play();
          if (p && typeof p.then === 'function') {
            p.then(function () {
              try { v.playbackRate = 2.0; } catch (_) {}
              revealVideo(v);
            }).catch(function () {});
          }
        } catch (_) {}
      });
    }

    vid.onerror = function () {
      splash.classList.remove('has-intro-video');
    };

    if (typeof fetch === 'function' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      fetch('assets/intro.mp4')
        .then(function (res) {
          if (!res.ok) throw new Error('status ' + res.status);
          return res.blob();
        })
        .then(function (blob) {
          if (_splashDone) return;
          if (_splashBlobUrl) {
            try { URL.revokeObjectURL(_splashBlobUrl); } catch (_) {}
          }
          _splashBlobUrl = URL.createObjectURL(blob);
          attachAndPlay(_splashBlobUrl);
        })
        .catch(function () {
          if (_splashDone) return;
          attachAndPlay('assets/intro.mp4');
        });
    } else {
      attachAndPlay('assets/intro.mp4');
    }
  }

  function runSplashAnimation(forceWelcome) {
    _splashDone = false;
    var splash = document.getElementById('screen-splash');
    var vid = document.getElementById('rg-splash-video');
    var pctMeta = document.getElementById('splash-meta-pct');
    var bar = document.getElementById('splash-bar');
    var sub = document.getElementById('splash-sub');

    var hasVideoEl = Boolean(splash && vid);
    if (hasVideoEl) {
      startSplashHdVideo(splash, vid);
    } else if (splash) {
      splash.classList.remove('has-intro-video');
    }

    var isReturning = !forceWelcome && Boolean(RG.state.onboardingDone || RG.state.hasEnteredApp);
    var duration = hasVideoEl ? (isReturning ? 4200 : 4500) : (isReturning ? 1220 : 1380);
    var startTs = null;

    function tick(ts) {
      if (!startTs) startTs = ts;
      var elapsed = ts - startTs;
      var raw = Math.min(1, elapsed / duration);
      var eased = 1 - Math.pow(1 - raw, 2.2);
      var pct = Math.min(100, Math.round(eased * 100));

      if (bar) bar.style.width = pct + '%';
      if (pctMeta) pctMeta.textContent = pct + '%';

      if (sub) {
        if (pct < 72) sub.textContent = '오늘의 꿀페이스를 준비하고 있어요';
        else sub.textContent = '준비 완료! 내 페이스로 달려볼까요';
      }

      if (raw < 1 && !_splashDone) {
        _splashRaf = requestAnimationFrame(tick);
      } else if (!_splashDone) {
        setTimeout(function () {
          finishSplash(forceWelcome);
        }, 120);
      }
    }

    _splashRaf = requestAnimationFrame(tick);
  }

  /* --------------------------------------------------------------------------
     Wire Shell Events & Boot All Registered Modules
     -------------------------------------------------------------------------- */
  function bindShellControls() {
    // Skip Splash (버튼 또는 스플래시 화면 어디든 탭하면 즉시 건너뛰기)
    var skipBtn = document.getElementById('btn-skip-splash');
    if (skipBtn) {
      skipBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        finishSplash(false);
      });
    }
    var splashScreenEl = document.getElementById('screen-splash');
    if (splashScreenEl) {
      splashScreenEl.addEventListener('click', function () {
        finishSplash(false);
      });
    }

    // Enter App from Welcome
    var enterBtn = document.getElementById('btn-enter-app');
    if (enterBtn) {
      enterBtn.addEventListener('click', function () {
        RG.state.hasEnteredApp = true;
        RG.save(true);
        var welcome = document.getElementById('screen-welcome');
        var shell = document.getElementById('app-shell');
        if (shell) shell.classList.remove('rg-hidden');
        if (welcome) {
          welcome.classList.add('is-leaving');
          setTimeout(function () {
            welcome.classList.add('rg-hidden');
          }, 320);
        }
        RG.navigate('home');
      });
    }

    // Bottom Tab Bar
    document.querySelectorAll('.rg-nav-item').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var tab = btn.getAttribute('data-tab');
        RG.navigate(tab);
      });
    });

    // Sub-tab Segmented Controls
    document.querySelectorAll('.rg-seg-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var group = btn.getAttribute('data-sub-group');
        var sub = btn.getAttribute('data-subtab');
        RG.navigate(group, sub);
      });
    });

    // Header Brand Logo -> Home
    var brandBtn = document.getElementById('rg-brand-home');
    if (brandBtn) {
      brandBtn.addEventListener('click', function () {
        RG.navigate('home');
      });
    }

    // Header D-Day Pill & Home Goal Bar -> Plan / Races
    var ddayBtn = document.getElementById('rg-header-dday-btn');
    if (ddayBtn) {
      ddayBtn.addEventListener('click', function () {
        RG.navigate('plan', 'races');
      });
    }
    var heroGoalBar = document.getElementById('rg-hero-goal-bar');
    if (heroGoalBar) {
      heroGoalBar.addEventListener('click', function () {
        RG.navigate('plan', 'races');
      });
    }

    // Theme Toggle Button (Header /)
    var themeBtn = document.getElementById('rg-theme-toggle-btn');
    if (themeBtn) {
      themeBtn.addEventListener('click', function () {
        RG.toggleTheme();
      });
    }

    // Profile Avatar Button
    var profBtn = document.getElementById('rg-profile-btn');
    if (profBtn) {
      profBtn.addEventListener('click', function () {
        RG.openProfileModal();
      });
    }

    // ESC closes modal
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') RG.closeModal();
    });

    // Global Event Bus Sync Listeners
    ['rg:workout-synced', 'rg:goal-changed', 'rg:shoe-updated', 'rg:plan-updated', 'rg:state-changed', 'rg:condition-changed'].forEach(function (evName) {
      window.addEventListener(evName, function () {
        updateShellChrome();
        RG.renderHomeConclusion();
      });
    });
    window.addEventListener('rg:tab-changed', function (e) {
      if (e && e.detail && e.detail.tab === 'home') {
        RG.renderHomeConclusion();
      }
    });
  }

  function boot() {
    try {
      RG.applyTheme((RG.state && RG.state.theme === 'dark') ? 'dark' : 'light');
    } catch (e) {
      console.error('[RG] applyTheme error:', e);
    }
    try {
      bindShellControls();
    } catch (e) {
      console.error('[RG] bindShellControls error:', e);
    }

    // 앱 실행 시 항상 홈 화면과 각 카테고리의 첫 페이지로 시작
    try {
      RG.state.activeTab = 'home';
      RG.state.subTabs = { plan: 'weekly', gear: 'shoes' };
      applySubTab('plan', 'weekly');
      applySubTab('gear', 'shoes');
      var initTab = 'home';
      document.querySelectorAll('.rg-view').forEach(function (v) {
        v.classList.toggle('is-active', v.id === 'view-' + initTab);
      });
      document.querySelectorAll('.rg-nav-item').forEach(function (b) {
        var active = b.getAttribute('data-tab') === initTab;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-selected', active ? 'true' : 'false');
      });

      updateShellChrome();
      RG.renderHomeConclusion();
    } catch (e) {
      console.error('[RG] shell init error:', e);
    }

    // Mark booted & init/render all registered modules
    _booted = true;
    for (var i = 0; i < _moduleOrder.length; i++) {
      var name = _moduleOrder[i];
      safeRun(name, 'init', _modules[name].init);
    }
    for (var j = 0; j < _moduleOrder.length; j++) {
      var name2 = _moduleOrder[j];
      safeRun(name2, 'render', _modules[name2].render);
    }

    // Re-render Home Open-Canvas Hero once weeklyPlan & modules have populated state
    try {
      RG.renderHomeConclusion();
    } catch (e) {
      console.error('[RG] renderHomeConclusion error:', e);
    }

    // Run Splash Screen
    runSplashAnimation(false);
  }

  RG.load();
  window.RG = RG;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
