/**
 * RUNNERGIZER (러너자이져) — Core State, Event Bus, Module Registry & App Shell Controller
 * Shared Global Contract: window.RG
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

  var RG = {
    version: '2.0.0',
    state: createDefaultState(),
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
      return 'assets/mascots/' + safe + '.webp';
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
                }
                if (legacy.hasEnteredApp) def.hasEnteredApp = true;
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
        if (!Array.isArray(RG.state.shoes)) RG.state.shoes = [];
        if (!Array.isArray(RG.state.goals)) RG.state.goals = [];
        if (!Array.isArray(RG.state.completedRaces)) RG.state.completedRaces = [];
        if (!Array.isArray(RG.state.feed)) RG.state.feed = [];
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

      // Sub-tab switching for plan / gear
      if (tab === 'plan') {
        var planSub = (subTab === 'races' || subTab === 'weekly') ? subTab : (RG.state.subTabs.plan || 'weekly');
        RG.state.subTabs.plan = planSub;
        applySubTab('plan', planSub);
      } else if (tab === 'gear') {
        var gearSub = (subTab === 'shoes' || subTab === 'sync') ? subTab : ((RG.state.subTabs.gear === 'sync') ? 'sync' : 'shoes');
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
      var html =
        '<div class="rg-modal-close-row">' +
          '<div style="display:flex;align-items:center;gap:10px;">' +
            '<img src="' + RG.mascot('profile') + '" alt="프로필 마스코트" style="width:42px;height:42px;object-fit:contain;">' +
            '<div>' +
              '<h3 class="rg-modal-title">러너 프로필 설정</h3>' +
              '<div style="font-size:11.5px;color:var(--rg-muted);">신체·PB 정보는 AI 코치와 신발 수명 계산에 반영돼요</div>' +
            '</div>' +
          '</div>' +
          '<button type="button" class="rg-modal-x" id="rg-prof-close" aria-label="닫기">✕</button>' +
        '</div>' +
        '<form id="rg-profile-form" class="rg-form-grid">' +
          '<div class="rg-field full">' +
            '<label for="pf-nick">러너 별명</label>' +
            '<input id="pf-nick" class="rg-input" type="text" maxlength="16" value="' + escapeAttr(p.nickname || '러너자이져') + '" required>' +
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
            '<button type="button" id="rg-auto-pb-btn" class="rg-btn rg-btn-secondary" style="width:100%;">⚡ 연동된 러닝 기록에서 PB 자동 불러오기</button>' +
            '<div style="font-size:11px;color:var(--rg-muted);margin-top:5px;line-height:1.45;">💡 30일 이전 최고기록(예: 5월 10K)은 헬스 커넥트에서 <b>과거 데이터 접근</b>을 허용한 뒤 다시 동기화하면 자동 반영돼요.</div>' +
          '</div>' +
          '<div class="rg-field full" style="display:flex;gap:8px;margin-top:6px;">' +
            '<button type="submit" class="rg-btn rg-btn-primary" style="flex:1;">저장하기</button>' +
            '<button type="button" id="rg-replay-intro-btn" class="rg-btn rg-btn-secondary">인트로 보기</button>' +
          '</div>' +
          '<div class="rg-field full" style="text-align:center;margin-top:4px;">' +
            '<button type="button" id="rg-reset-all-btn" style="background:none;border:0;color:#9CA3AF;font-size:11.5px;text-decoration:underline;">모든 데이터 초기화 (처음부터 시작)</button>' +
          '</div>' +
        '</form>';

      RG.openModal(html);

      var closeBtn = document.getElementById('rg-prof-close');
      if (closeBtn) closeBtn.addEventListener('click', RG.closeModal);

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
            RG.toast('⚡ 연동 기록에서 최고 기록(PB)을 정확하게 갱신했어요!');
          } else {
            RG.toast('10km 이상 연동된 러닝 기록이 아직 없어요. 먼저 헬스 앱을 동기화해 주세요!');
          }
        });
      }

      var replayBtn = document.getElementById('rg-replay-intro-btn');
      if (replayBtn) {
        replayBtn.addEventListener('click', function () {
          RG.closeModal();
          RG.replayIntro();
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
            RG.save();
            RG.closeModal();
            RG.renderAll();
            RG.toast('깨끗한 초기 상태로 비웠어요 ⚡');
          }
        });
      }

      var form = document.getElementById('rg-profile-form');
      if (form) {
        form.addEventListener('submit', function (e) {
          e.preventDefault();
          RG.state.profile.nickname = (document.getElementById('pf-nick').value || '러너자이져').trim();
          RG.state.profile.weight = Number(document.getElementById('pf-weight').value) || 70;
          RG.state.profile.height = Number(document.getElementById('pf-height').value) || 175;
          RG.state.profile.age = Number(document.getElementById('pf-age').value) || 34;
          RG.state.profile.weeklyGoalKm = Number(document.getElementById('pf-wgoal').value) || 40;
          RG.state.profile.pb10k = (document.getElementById('pf-pb10k').value || '').trim();
          RG.state.profile.pbHalf = (document.getElementById('pf-pbhalf').value || '').trim();
          RG.state.profile.pbFull = (document.getElementById('pf-pbfull').value || '').trim();
          RG.save();
          RG.closeModal();
          RG.renderAll();
          RG.toast('프로필 저장 완료 ⚡');
        });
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
    if (nickEl) nickEl.textContent = (profile.nickname || '러너자이져') + '님, 오늘도 달려볼까요?';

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
        ? ('🎯 ' + goal.name + (goal.targetTime ? ' · ' + goal.targetTime : ''))
        : '🎯 목표 대회를 설정해 보세요';
    }
    if (elGoalTag) elGoalTag.textContent = formatDDay(goal.date);
  }

  /* --------------------------------------------------------------------------
     Splash Animation (0% -> 100% Battery Charge) & Welcome Transition
     -------------------------------------------------------------------------- */
  var _splashRaf = null;
  var _splashDone = false;

  function finishSplash(forceWelcome) {
    if (_splashDone && !forceWelcome) return;
    _splashDone = true;
    if (_splashRaf) cancelAnimationFrame(_splashRaf);

    var splash = document.getElementById('screen-splash');
    var welcome = document.getElementById('screen-welcome');
    var shell = document.getElementById('app-shell');

    var showWelcome = forceWelcome || !RG.state.hasEnteredApp;

    if (showWelcome) {
      if (welcome) welcome.classList.remove('rg-hidden', 'is-leaving');
      if (shell) shell.classList.add('rg-hidden');
    } else {
      if (welcome) welcome.classList.add('rg-hidden');
      if (shell) shell.classList.remove('rg-hidden');
    }

    if (splash) {
      splash.classList.add('is-leaving');
      setTimeout(function () {
        splash.classList.add('rg-hidden');
      }, 460);
    }
  }

  function runSplashAnimation(forceWelcome) {
    _splashDone = false;
    var fill = document.getElementById('splash-battery-fill');
    var cap = document.getElementById('splash-battery-cap');
    var pctNum = document.getElementById('splash-pct');
    var pctMeta = document.getElementById('splash-meta-pct');
    var bar = document.getElementById('splash-bar');
    var sub = document.getElementById('splash-sub');

    if (cap) cap.classList.remove('is-full');

    var duration = 2000;
    var startTs = null;

    function tick(ts) {
      if (!startTs) startTs = ts;
      var elapsed = ts - startTs;
      var raw = Math.min(1, elapsed / duration);
      // Ease out cubic for snappy athletic charge feel
      var eased = 1 - Math.pow(1 - raw, 2.4);
      var pct = Math.min(100, Math.round(eased * 100));

      if (fill) fill.style.height = pct + '%';
      if (bar) bar.style.width = pct + '%';
      if (pctNum) pctNum.textContent = pct + '%';
      if (pctMeta) pctMeta.textContent = pct + '%';

      if (sub) {
        if (pct < 40) sub.textContent = '지치지 않는 러너의 에너지를 충전하고 있어요';
        else if (pct < 82) sub.textContent = 'AI 코치 & 실시간 러닝 엔진 연결 중';
        else sub.textContent = '100% CHARGED! 달릴 준비 완료 ⚡';
      }

      if (pct >= 98 && cap) cap.classList.add('is-full');

      if (raw < 1 && !_splashDone) {
        _splashRaf = requestAnimationFrame(tick);
      } else if (!_splashDone) {
        setTimeout(function () {
          finishSplash(forceWelcome);
        }, 280);
      }
    }

    _splashRaf = requestAnimationFrame(tick);
  }

  /* --------------------------------------------------------------------------
     Wire Shell Events & Boot All Registered Modules
     -------------------------------------------------------------------------- */
  function bindShellControls() {
    // Skip Splash
    var skipBtn = document.getElementById('btn-skip-splash');
    if (skipBtn) {
      skipBtn.addEventListener('click', function () {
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
        RG.navigate(RG.state.activeTab || 'home');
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
    ['rg:workout-synced', 'rg:goal-changed', 'rg:shoe-updated', 'rg:plan-updated', 'rg:state-changed'].forEach(function (evName) {
      window.addEventListener(evName, function () {
        updateShellChrome();
      });
    });
  }

  function boot() {
    bindShellControls();

    // Ensure correct initial subtabs & active tab
    applySubTab('plan', (RG.state.subTabs && RG.state.subTabs.plan) || 'weekly');
    applySubTab('gear', (RG.state.subTabs && RG.state.subTabs.gear === 'sync') ? 'sync' : 'shoes');
    var initTab = RG.state.activeTab || 'home';
    document.querySelectorAll('.rg-view').forEach(function (v) {
      v.classList.toggle('is-active', v.id === 'view-' + initTab);
    });
    document.querySelectorAll('.rg-nav-item').forEach(function (b) {
      var active = b.getAttribute('data-tab') === initTab;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    updateShellChrome();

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
