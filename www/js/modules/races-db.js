/**
 * KKULRUN (꿀런) — 전국 마라톤 대회 & 접수 티켓팅 알림 매니저 (races-db.js)
 * - 마운트: #slot-plan-races
 * - 대한민국 1월~12월 전국 마라톤 + 해외 7대 메이저 (117개 팩트체크 내장 + korea-races.json 실시간 동기화)
 * - 접수 시작일(regOpenDate) 배지 + 1-tap 접수 D-1·당일 알림 예약 (RG.state.savedRaces)
 * - 목표 대회 원탭 설정 -> RG.state.primaryGoal + RG.save() + rg:goal-changed 이벤트 발행
 * - 나만의 대회 / 자율 챌린지 직접 추가 모달 지원
 */
(function () {
  'use strict';

  const MODULE_NAME = 'race-manager';
  const SLOT_ID = 'slot-plan-races';
  const LIVE_FEED_URL = 'https://raw.githubusercontent.com/bym2320-web/runnergizer/main/www/data/korea-races.json';
  const PAGES_FEED_URL = 'https://bym2320-web.github.io/runnergizer/data/korea-races.json';
  const DEFAULT_FEED_URL = 'data/korea-races.json';
  const STORAGE_KEY = 'rg_races_manager_v1';
  const FEED_SCHEMA_VERSION = '2026.12.verified-v1';

  const REGIONS = ['전체', '수도권', '강원', '충청', '영남', '호남', '제주', '해외'];
  const DISTANCES = ['전체', '10K', '하프', '풀', '5K', '트레일'];
  const VALID_REGIONS = ['수도권', '강원', '충청', '영남', '호남', '제주', '해외'];
  const VALID_DISTANCES = ['풀', '하프', '10K', '5K', '트레일'];
  const VALID_STATUSES = ['접수중', '접수예정', '마감'];
  const WEEKDAYS_KO = ['일', '월', '화', '수', '목', '금', '토'];

  const DISTANCE_KM = {
    '풀': 42.195,
    '하프': 21.0975,
    '10K': 10,
    '5K': 5,
    '트레일': 21.0975
  };

  const TIME_PRESETS = {
    '풀': [
      { label: 'Sub-3', time: '2:59:00' },
      { label: '3시간 30분', time: '3:30:00' },
      { label: 'Sub-4', time: '3:59:00' },
      { label: '4시간 30분', time: '4:30:00' }
    ],
    '하프': [
      { label: '1시간 30분', time: '1:30:00' },
      { label: '1시간 45분', time: '1:45:00' },
      { label: '2시간 00분', time: '2:00:00' },
      { label: '2시간 15분', time: '2:15:00' }
    ],
    '10K': [
      { label: '40분 컷', time: '0:40:00' },
      { label: '45분', time: '0:45:00' },
      { label: '50분', time: '0:50:00' },
      { label: '60분 완주', time: '1:00:00' }
    ],
    '5K': [
      { label: '20분 컷', time: '0:20:00' },
      { label: '25분', time: '0:25:00' },
      { label: '30분', time: '0:30:00' },
      { label: '35분 완주', time: '0:35:00' }
    ]
  };

  /* ==========================================================================
     1. 공식 확정 대회 전용 (추정·미확정 임의 일정 없음 — 매일 오전 8시 자동 갱신 피드 사용)
     ========================================================================== */
  const BUILTIN_RACES = [];

  /* ==========================================================================
     2. 내부 상태 (필터, 동기화 메타, 커스텀 대회)
     ========================================================================== */
  const ui = {
    viewMode: 'upcoming', // 'upcoming' | 'completed'
    month: 0, // 0 = 전체, 1..12 = 해당 월
    region: '전체',
    distance: '전체',
    query: '',
    onlyMajor: false,
    onlyOpen: false,
    onlyRegSoon: false,
    onlySaved: false,
    sortBy: 'dday', // 'dday' | 'month'
    syncing: false,
    showFeedSettings: false,
    initialized: false
  };

  const store = {
    feedRaces: [],
    customRaces: [],
    feedUrl: LIVE_FEED_URL,
    lastSyncedAt: null,
    feedUpdatedAt: null,
    syncSource: '마라톤온라인 공식 등록 (매일 오전 8시 자동 확인)'
  };

  /* ==========================================================================
     3. 유틸리티 함수
     ========================================================================== */
  function computeDynamicStatus(dateStr, regOpenStr, regCloseStr, fallbackStatus) {
    const raceDiff = calcDDay(dateStr);
    if (raceDiff != null && raceDiff < 0) return '마감';
    const closeDiff = regCloseStr ? calcDDay(regCloseStr) : null;
    if (closeDiff != null && closeDiff < 0) return '마감';
    const openDiff = regOpenStr ? calcDDay(regOpenStr) : null;
    if (openDiff != null && openDiff > 0) return '접수예정';
    if (openDiff != null && (closeDiff == null || closeDiff >= 0)) return '접수중';
    if (closeDiff != null && closeDiff >= 0) return '접수중';
    return VALID_STATUSES.includes(fallbackStatus) ? fallbackStatus : '접수예정';
  }

  function cloneRace(r) {
    const dateStr = String(r.date || '');
    const regOpen = r.regOpenDate ? String(r.regOpenDate) : '';
    const regClose = r.regCloseDate ? String(r.regCloseDate) : '';
    const dynamicStatus = r.isCustom
      ? (VALID_STATUSES.includes(r.status) ? r.status : '접수예정')
      : computeDynamicStatus(dateStr, regOpen, regClose, r.status);
    return {
      id: String(r.id),
      name: String(r.name),
      date: dateStr,
      regOpenDate: regOpen,
      regCloseDate: regClose,
      regPeriod: r.regPeriod ? String(r.regPeriod) : '',
      month: Number(r.month) || extractMonth(dateStr),
      region: VALID_REGIONS.includes(r.region) ? r.region : '수도권',
      venue: String(r.venue || ''),
      organizer: r.organizer ? String(r.organizer) : '',
      rawCourses: r.rawCourses ? String(r.rawCourses) : '',
      distances: Array.isArray(r.distances) && r.distances.length ? r.distances.slice() : ['10K'],
      status: dynamicStatus,
      url: String(r.url || ''),
      sourceName: r.sourceName ? String(r.sourceName) : '',
      sourceUrl: r.sourceUrl ? String(r.sourceUrl) : '',
      verified: Boolean(r.verified !== false && !r.isCustom),
      isMajor: Boolean(r.isMajor),
      isCustom: Boolean(r.isCustom)
    };
  }

  function extractMonth(dateStr) {
    if (!dateStr || typeof dateStr !== 'string') return 1;
    const parts = dateStr.split('-');
    const m = parseInt(parts[1], 10);
    return m >= 1 && m <= 12 ? m : 1;
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeUrl(url) {
    if (!url || typeof url !== 'string') return '';
    const trimmed = url.trim();
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    return '';
  }

  function parseDateLocal(dateStr) {
    if (!dateStr || typeof dateStr !== 'string') return null;
    const m = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }

  function calcDDay(dateStr) {
    const target = parseDateLocal(dateStr);
    if (!target) return null;
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((target.getTime() - today.getTime()) / 86400000);
  }

  function formatDDayLabel(diff) {
    if (diff == null || isNaN(diff)) return '일정 미정';
    if (diff === 0) return 'D-DAY';
    if (diff > 0) return 'D-' + diff;
    return 'D+' + Math.abs(diff);
  }

  function formatDatePretty(dateStr) {
    const d = parseDateLocal(dateStr);
    if (!d) return dateStr || '-';
    const y = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const wd = WEEKDAYS_KO[d.getDay()];
    return `${y}.${mm}.${dd} (${wd})`;
  }

  function formatSyncTime(isoStr) {
    if (!isoStr) return '동기화 전';
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return '방금 전';
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${mm}.${dd} ${hh}:${mi}`;
  }

  function normalizeDistance(raw) {
    if (!raw) return '10K';
    const s = String(raw).toLowerCase();
    if (s.includes('풀') || s.includes('full') || s.includes('42')) return '풀';
    if (s.includes('하프') || s.includes('half') || s.includes('21')) return '하프';
    if (s.includes('10')) return '10K';
    if (s.includes('5')) return '5K';
    return '10K';
  }

  function parseTimeToParts(timeStr, distKey) {
    const fallback = (TIME_PRESETS[distKey] && TIME_PRESETS[distKey][1].time) || '3:45:00';
    const src = (timeStr && String(timeStr).trim()) || fallback;
    const nums = src.split(':').map(function (n) { return Math.max(0, parseInt(n, 10) || 0); });
    if (nums.length === 3) {
      return { h: nums[0], m: Math.min(59, nums[1]), s: Math.min(59, nums[2]) };
    }
    if (nums.length === 2) {
      // 10K/5K 등에서 "48:00" 형태면 분:초로 해석, 풀/하프에서 "3:45" 형태면 시:분으로 해석
      if ((distKey === '10K' || distKey === '5K') && nums[0] >= 12) {
        return { h: 0, m: Math.min(59, nums[0]), s: Math.min(59, nums[1]) };
      }
      return { h: nums[0], m: Math.min(59, nums[1]), s: 0 };
    }
    return { h: 3, m: 45, s: 0 };
  }

  function partsToTimeStr(h, m, s) {
    const hh = Math.max(0, parseInt(h, 10) || 0);
    const mm = Math.min(59, Math.max(0, parseInt(m, 10) || 0));
    const ss = Math.min(59, Math.max(0, parseInt(s, 10) || 0));
    return `${hh}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  }

  function partsToSeconds(h, m, s) {
    return (Math.max(0, parseInt(h, 10) || 0) * 3600) +
      (Math.max(0, parseInt(m, 10) || 0) * 60) +
      Math.max(0, parseInt(s, 10) || 0);
  }

  function calcPaceStr(totalSec, distKey) {
    const km = DISTANCE_KM[distKey] || 42.195;
    if (!totalSec || totalSec <= 0 || !km) return '--:--';
    const secPerKm = Math.round(totalSec / km);
    const pm = Math.floor(secPerKm / 60);
    const ps = secPerKm % 60;
    return `${pm}:${String(ps).padStart(2, '0')}`;
  }

  function getMascotSrc(key) {
    if (window.RG && typeof window.RG.mascot === 'function') {
      return window.RG.mascot(key);
    }
    return `assets/mascots/${key}.webp`;
  }

  function notify(msg) {
    if (window.RG && typeof window.RG.toast === 'function') {
      window.RG.toast(msg);
    }
  }

  /* ==========================================================================
     4. 영속화 (RG.state + localStorage 안전 연동)
     ========================================================================== */
  function loadLocalMeta() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.customRaces)) {
          store.customRaces = parsed.customRaces.map(function (r) {
            return Object.assign(cloneRace(r), { isCustom: true });
          });
        }
        if (parsed.feedVersion === FEED_SCHEMA_VERSION && Array.isArray(parsed.feedRaces) && parsed.feedRaces.length > 0) {
          store.feedRaces = parsed.feedRaces.map(cloneRace);
        } else {
          store.feedRaces = [];
        }
        if (parsed.feedUrl && typeof parsed.feedUrl === 'string' && parsed.feedUrl !== DEFAULT_FEED_URL) {
          store.feedUrl = parsed.feedUrl;
        }
        if (parsed.lastSyncedAt) {
          store.lastSyncedAt = parsed.lastSyncedAt;
        }
        if (parsed.feedUpdatedAt) {
          store.feedUpdatedAt = parsed.feedUpdatedAt;
        }
        if (parsed.syncSource) {
          store.syncSource = parsed.syncSource;
        }
      }
    } catch (e) {
      // localStorage 접근 불가 시 내장 폴백 유지
    }

    // RG.state에 customRaces가 저장돼 있는 경우 병합
    if (window.RG && window.RG.state && Array.isArray(window.RG.state.customRaces)) {
      const merged = mergeRaceArrays(store.customRaces, window.RG.state.customRaces);
      store.customRaces = merged.map(function (r) { return Object.assign(r, { isCustom: true }); });
    }
  }

  function saveLocalMeta() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        feedVersion: FEED_SCHEMA_VERSION,
        customRaces: store.customRaces,
        feedRaces: store.feedRaces,
        feedUrl: store.feedUrl,
        lastSyncedAt: store.lastSyncedAt,
        feedUpdatedAt: store.feedUpdatedAt,
        syncSource: store.syncSource
      }));
    } catch (e) {
      // ignore quota error
    }
    if (window.RG && window.RG.state) {
      window.RG.state.customRaces = store.customRaces.slice();
      if (typeof window.RG.save === 'function') {
        window.RG.save(true);
      }
    }
  }

  function mergeRaceArrays(baseList, incomingList) {
    const map = new Map();
    baseList.forEach(function (r) {
      if (r && r.id && r.name) map.set(String(r.id), cloneRace(r));
    });
    incomingList.forEach(function (r) {
      if (r && r.id && r.name) map.set(String(r.id), cloneRace(r));
    });
    return Array.from(map.values());
  }

  function getAllRaces() {
    const map = new Map();
    store.feedRaces.forEach(function (r) { map.set(r.id, r); });
    store.customRaces.forEach(function (r) { map.set(r.id, Object.assign({}, r, { isCustom: true })); });
    return Array.from(map.values());
  }

  function getPrimaryGoal() {
    const g = window.RG && window.RG.state && window.RG.state.primaryGoal;
    if (!g || (!g.name && !g.raceName)) return null;
    const dist = normalizeDistance(g.distance || (g.distanceKm ? String(g.distanceKm) : '풀'));
    const parts = parseTimeToParts(g.targetTime, dist);
    const totalSec = g.targetSec || partsToSeconds(parts.h, parts.m, parts.s);
    const timeStr = g.targetTime || partsToTimeStr(parts.h, parts.m, parts.s);
    return {
      id: g.id || g.raceId || '',
      raceId: g.raceId || g.id || '',
      name: g.name || g.raceName,
      date: g.date || g.raceDate || '',
      venue: g.venue || g.location || '',
      region: g.region || '',
      distance: dist,
      distanceKm: g.distanceKm || DISTANCE_KM[dist] || 42.195,
      targetTime: timeStr,
      targetSec: totalSec,
      targetPace: g.targetPace || calcPaceStr(totalSec, dist),
      url: g.url || '',
      isMajor: Boolean(g.isMajor),
      isCustom: Boolean(g.isCustom)
    };
  }

  function normalizeRaceName(name) {
    return String(name || '')
      .replace(/^20\d{2}\s*/g, '')
      .replace(/국제/g, '')
      .replace(/[\s()·\-]/g, '')
      .toLowerCase();
  }

  function getSavedRaces() {
    if (!window.RG || !window.RG.state) return [];
    if (!Array.isArray(window.RG.state.savedRaces)) window.RG.state.savedRaces = [];
    return window.RG.state.savedRaces;
  }

  function isSavedRace(raceId) {
    if (!raceId) return false;
    return getSavedRaces().includes(String(raceId));
  }

  function toggleRaceAlert(race) {
    if (!race || !race.id || !window.RG || !window.RG.state) return;
    const saved = getSavedRaces();
    const idStr = String(race.id);
    const idx = saved.indexOf(idStr);
    const nat = window.RunnergizerNative;

    if (idx >= 0) {
      saved.splice(idx, 1);
      window.RG.state.savedRaces = saved;
      if (typeof window.RG.save === 'function') window.RG.save();
      if (nat && typeof nat.cancelRaceAlert === 'function') {
        try {
          nat.cancelRaceAlert(idStr);
        } catch (e) {}
      }
      notify('접수 알림을 해제했어요');
    } else {
      saved.unshift(idStr);
      window.RG.state.savedRaces = saved;
      if (typeof window.RG.save === 'function') window.RG.save();
      if (nat && typeof nat.scheduleRaceAlert === 'function') {
        try {
          const alertDate = race.regOpenDate || race.date;
          const alertBody = `${race.name} 접수 오픈 예정! 꿀런에서 티켓팅 놓치지 마세요 🐷`;
          nat.scheduleRaceAlert(idStr, race.name, alertDate, alertBody);
        } catch (e) {}
      }
      notify(`🔔 [${race.name}] 접수 D-1·당일 알림 예약! (하루 최대 2건 제한)`);
    }
    render();
  }

  function formatRegBadge(race) {
    if (!race || !race.regOpenDate) return null;
    const regDiff = calcDDay(race.regOpenDate);
    const md = String(race.regOpenDate).slice(5).replace('-', '.');
    if (regDiff == null) return null;
    if (regDiff > 0) {
      return {
        text: `🎟️ 접수 ${race.regOpenDate} (D-${regDiff})`,
        cls: regDiff <= 14 ? 'reg-urgent' : 'reg-upcoming'
      };
    }
    if (regDiff === 0) {
      return {
        text: '🎟️ 오늘 접수 오픈! 🔥',
        cls: 'reg-urgent'
      };
    }
    if (race.status === '접수중') {
      const periodTxt = race.regPeriod ? ` (${race.regPeriod})` : ` (${md} 오픈)`;
      return {
        text: `🎟️ 접수 중${periodTxt}`,
        cls: 'reg-open'
      };
    }
    if (race.status === '마감') {
      const periodTxt = race.regPeriod ? ` (${race.regPeriod})` : ` (${md})`;
      return {
        text: `🎟️ 접수 마감${periodTxt}`,
        cls: 'reg-closed'
      };
    }
    return {
      text: `🎟️ 접수 기간: ${race.regPeriod || race.regOpenDate}`,
      cls: 'reg-upcoming'
    };
  }

  function getCompletedRaces() {
    if (!window.RG || !window.RG.state) return [];
    if (!Array.isArray(window.RG.state.completedRaces)) window.RG.state.completedRaces = [];
    return window.RG.state.completedRaces;
  }

  function isCompletedRace(race) {
    if (!race) return false;
    return getCompletedRaces().some(function (x) {
      return x && (x.id === race.id || (x.date === race.date && x.name === race.name));
    });
  }

  function findWorkoutForRaceDate(dateStr) {
    if (!dateStr || !window.RG || !window.RG.state || !Array.isArray(window.RG.state.workouts)) return null;
    const target = parseDateLocal(dateStr);
    if (!target) return null;
    let best = null;
    let bestDiff = 99;
    window.RG.state.workouts.forEach(function (w) {
      if (!w || !w.date) return;
      const wd = parseDateLocal(String(w.date).slice(0, 10));
      if (!wd) return;
      const diff = Math.abs(Math.round((wd.getTime() - target.getTime()) / 86400000));
      if (diff <= 1) {
        const wKm = Number(w.distanceKm || w.distance || 0);
        if (!best || diff < bestDiff || (diff === bestDiff && wKm > Number(best.distanceKm || best.distance || 0))) {
          best = w;
          bestDiff = diff;
        }
      }
    });
    return best;
  }

  function formatRacePaceFromFinish(finishTime, distKm) {
    if (!finishTime || !distKm || distKm <= 0) return '';
    const parts = String(finishTime).trim().split(':').map(function (n) { return parseInt(n, 10); });
    if (parts.some(isNaN)) return '';
    let sec = 0;
    if (parts.length === 3) sec = parts[0] * 3600 + parts[1] * 60 + parts[2];
    else if (parts.length === 2) sec = parts[0] * 60 + parts[1];
    if (sec <= 0) return '';
    const pSec = Math.round(sec / distKm);
    return Math.floor(pSec / 60) + ':' + String(pSec % 60).padStart(2, '0') + '/km';
  }

  function openCompletedRaceModal(seed) {
    if (!window.RG || typeof window.RG.openModal !== 'function') return;
    const existing = seed && seed.id
      ? getCompletedRaces().find(function (x) { return x && (x.id === seed.id || (x.date === seed.date && x.name === seed.name)); })
      : null;
    const item = existing || seed || {};
    const matchedWk = item.date ? findWorkoutForRaceDate(item.date) : null;
    const defaultDist = item.distance || (item.distances && item.distances.includes('하프') ? '하프' : (item.distances && item.distances[0]) || '10K');
    const defaultFinish = item.finishTime || (matchedWk && matchedWk.durationSec && window.RG.fmt ? window.RG.fmt.duration(matchedWk.durationSec) : '');
    const defaultDate = item.date || new Date().toISOString().slice(0, 10);

    const html = `
      <div class="rg-modal-close-row">
        <div>
          <h3 class="rg-modal-title">${existing ? '참가 대회 기록 수정' : '참가한 대회 기록 남기기'}</h3>
          <div style="font-size:12px;color:var(--rg-muted);margin-top:2px;">대회 정보와 완주 기록을 저장해 언제든 다시 볼 수 있어요</div>
        </div>
        <button type="button" class="rg-modal-x" id="rgr-comp-close" aria-label="닫기">✕</button>
      </div>
      <form id="rgr-comp-form" class="rg-form-grid" style="margin-top:12px;">
        <div class="rg-field full">
          <label for="rgr-comp-name">대회명</label>
          <input id="rgr-comp-name" class="rg-input" type="text" value="${escapeHtml(item.name || '')}" placeholder="예: 2026 서울마라톤" required />
        </div>
        <div class="rg-field">
          <label for="rgr-comp-date">대회 날짜</label>
          <input id="rgr-comp-date" class="rg-input" type="date" value="${escapeHtml(defaultDate)}" required />
        </div>
        <div class="rg-field">
          <label for="rgr-comp-dist">참가 종목</label>
          <select id="rgr-comp-dist" class="rg-input">
            ${['5K', '10K', '하프', '풀', '트레일'].map(function (d) {
              return `<option value="${d}" ${defaultDist === d ? 'selected' : ''}>${d}</option>`;
            }).join('')}
          </select>
        </div>
        <div class="rg-field">
          <label for="rgr-comp-time">완주 기록 (예: 1:48:20 또는 49:30)</label>
          <input id="rgr-comp-time" class="rg-input" type="text" value="${escapeHtml(defaultFinish)}" placeholder="0:52:10" />
        </div>
        <div class="rg-field">
          <label for="rgr-comp-venue">장소 (선택)</label>
          <input id="rgr-comp-venue" class="rg-input" type="text" value="${escapeHtml(item.venue || item.region || '')}" placeholder="여의도 / 광화문" />
        </div>
        <div class="rg-field full">
          <label for="rgr-comp-memo">한줄 메모 (선택)</label>
          <input id="rgr-comp-memo" class="rg-input" type="text" value="${escapeHtml(item.memo || '')}" placeholder="예: 후반 페이스 유지 성공, 개인 최고 기록" />
        </div>
        <div class="rg-field full" style="display:flex;gap:8px;margin-top:6px;">
          ${existing ? '<button type="button" id="rgr-comp-del" class="rg-btn rg-btn-ghost" style="color:var(--rg-red);">삭제</button>' : ''}
          <button type="submit" class="rg-btn rg-btn-primary" style="flex:1;">기록 저장</button>
        </div>
      </form>
    `;

    window.RG.openModal(html);

    const closeBtn = document.getElementById('rgr-comp-close');
    if (closeBtn) closeBtn.addEventListener('click', function () { window.RG.closeModal(); });

    const delBtn = document.getElementById('rgr-comp-del');
    if (delBtn && existing) {
      delBtn.addEventListener('click', function () {
        deleteCompletedRace(existing.id);
        window.RG.closeModal();
      });
    }

    const form = document.getElementById('rgr-comp-form');
    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        const name = (document.getElementById('rgr-comp-name').value || '').trim();
        const date = (document.getElementById('rgr-comp-date').value || '').trim();
        const dist = document.getElementById('rgr-comp-dist').value || '10K';
        const finishTime = (document.getElementById('rgr-comp-time').value || '').trim();
        const venue = (document.getElementById('rgr-comp-venue').value || '').trim();
        const memo = (document.getElementById('rgr-comp-memo').value || '').trim();
        if (!name || !date) return;

        const list = getCompletedRaces();
        const id = (existing && existing.id) || (item.id) || ('comp-' + Date.now());
        const distKm = DISTANCE_KM[dist] || 10;
        const entry = {
          id: id,
          name: name,
          date: date,
          distance: dist,
          distanceKm: distKm,
          finishTime: finishTime,
          pace: formatRacePaceFromFinish(finishTime, distKm),
          venue: venue,
          memo: memo
        };

        const idx = list.findIndex(function (x) { return x && x.id === id; });
        if (idx >= 0) list[idx] = entry;
        else list.unshift(entry);

        list.sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')); });
        if (typeof window.RG.save === 'function') window.RG.save();
        window.dispatchEvent(new CustomEvent('rg:goal-changed', { detail: { completedRaces: list } }));
        window.RG.closeModal();
        ui.viewMode = 'completed';
        render();
        notify('참가 대회 기록을 저장했어요.');
      });
    }
  }

  function deleteCompletedRace(id) {
    const list = getCompletedRaces();
    const idx = list.findIndex(function (x) { return x && x.id === id; });
    if (idx === -1) return;
    if (!window.confirm('이 참가 대회 기록을 삭제할까요?')) return;
    list.splice(idx, 1);
    if (typeof window.RG.save === 'function') window.RG.save();
    window.dispatchEvent(new CustomEvent('rg:goal-changed', { detail: { completedRaces: list } }));
    render();
    notify('참가 대회 기록을 삭제했어요.');
  }

  function toggleCompletedRace(race) {
    if (!race || !window.RG || !window.RG.state) return;
    openCompletedRaceModal(race);
  }

  function isRacePrimaryGoal(race) {
    const goal = getPrimaryGoal();
    if (!goal) return false;
    if (goal.id && race.id && goal.id === race.id) return true;
    if (goal.date && race.date && goal.date === race.date) {
      const a = normalizeRaceName(goal.name);
      const b = normalizeRaceName(race.name);
      if (a && b && (a === b || a.includes(b) || b.includes(a))) return true;
    }
    return false;
  }

  function applyPrimaryGoal(race, distance, targetTimeStr) {
    const dist = normalizeDistance(distance);
    const km = DISTANCE_KM[dist] || 42.195;
    const parts = parseTimeToParts(targetTimeStr, dist);
    const normTime = partsToTimeStr(parts.h, parts.m, parts.s);
    const totalSec = partsToSeconds(parts.h, parts.m, parts.s);
    const pace = calcPaceStr(totalSec, dist);

    const existing = (window.RG && window.RG.state && window.RG.state.primaryGoal) || {};
    const goal = Object.assign({}, existing, {
      id: race.id || ('custom-' + Date.now()),
      raceId: race.id || ('custom-' + Date.now()),
      name: race.name,
      date: race.date,
      month: race.month || extractMonth(race.date),
      venue: race.venue || '',
      region: race.region || '수도권',
      distance: dist,
      distanceKm: km,
      targetTime: normTime,
      targetSec: totalSec,
      targetPace: pace,
      url: race.url || '',
      isMajor: Boolean(race.isMajor),
      isCustom: Boolean(race.isCustom),
      updatedAt: new Date().toISOString()
    });

    if (window.RG && window.RG.state) {
      window.RG.state.primaryGoal = goal;
      window.RG.state.trainingFocus = 'race';
      if (!Array.isArray(window.RG.state.goals)) {
        window.RG.state.goals = [];
      }
      const idx = window.RG.state.goals.findIndex(function (x) {
        return x && (x.id === goal.id || (x.name === goal.name && x.date === goal.date));
      });
      if (idx >= 0) {
        window.RG.state.goals[idx] = Object.assign({}, goal);
      } else {
        window.RG.state.goals.unshift(Object.assign({}, goal));
      }
      if (typeof window.RG.save === 'function') {
        window.RG.save();
      }
    }

    window.dispatchEvent(new CustomEvent('rg:goal-changed', { detail: { goal: goal } }));
    return goal;
  }

  /* ==========================================================================
     5. 실시간 공식 확정 JSON 피드 자동 동기화 (GitHub 매일 오전 8시 자동 갱신 -> 로컬 폴백)
     ========================================================================== */
  async function syncRaces(customUrl, silent) {
    const requested = (customUrl && customUrl.trim()) || store.feedUrl || LIVE_FEED_URL;
    const candidates = requested === LIVE_FEED_URL
      ? [LIVE_FEED_URL, PAGES_FEED_URL, DEFAULT_FEED_URL]
      : [requested, LIVE_FEED_URL, DEFAULT_FEED_URL];

    ui.syncing = true;
    updateSyncStatusDom();

    try {
      let data = null;
      let usedUrl = requested;
      let lastErr = null;

      for (let i = 0; i < candidates.length; i++) {
        const cand = candidates[i];
        try {
          const sep = cand.includes('?') ? '&' : '?';
          const res = await fetch(`${cand}${sep}t=${Date.now()}`, { cache: 'no-store' });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const parsed = await res.json();
          const listCheck = Array.isArray(parsed) ? parsed : (Array.isArray(parsed && parsed.races) ? parsed.races : null);
          if (listCheck && listCheck.length > 0) {
            data = parsed;
            usedUrl = cand;
            break;
          }
        } catch (err) {
          lastErr = err;
        }
      }

      if (!data) {
        throw lastErr || new Error('공식 대회 피드를 불러오지 못했습니다.');
      }

      const rawList = Array.isArray(data) ? data : data.races;
      const prevIds = new Set(store.feedRaces.map(function (r) { return r.id; }));
      const validIncoming = rawList
        .filter(function (r) { return r && r.id && r.name && r.date; })
        .map(cloneRace);

      if (!validIncoming.length) {
        throw new Error('파싱 가능한 공식 대회 항목이 없습니다.');
      }

      let addedCount = 0;
      validIncoming.forEach(function (r) {
        if (!prevIds.has(r.id)) addedCount++;
      });

      // 미확정/취소된 대회가 남지 않도록 공식 확정 피드로 깔끔히 교체!
      store.feedRaces = validIncoming;
      store.feedUrl = requested;
      store.lastSyncedAt = new Date().toISOString();
      store.feedUpdatedAt = (data && data.updatedAt) || store.lastSyncedAt;
      store.syncSource = (data && data.source) || (usedUrl === DEFAULT_FEED_URL ? '오프라인 공식 스냅샷' : '마라톤온라인 공식 등록 (매일 오전 8시 자동 확인)');
      window.RG_RACES = getAllRaces();
      saveLocalMeta();

      if (!silent) {
        const msg = addedCount > 0
          ? `✅ 공식 확정 대회 ${store.feedRaces.length}개 최신화 완료 (+${addedCount}개 신규)`
          : `✅ 공식 확정 마라톤 ${store.feedRaces.length}개 최신 상태입니다`;
        notify(msg);
      }
    } catch (err) {
      if (!silent) {
        notify(`⚠️ 실시간 확인 실패(${err.message}) — 마지막 확인 목록(${store.feedRaces.length}개) 유지`);
      }
    } finally {
      ui.syncing = false;
      render();
    }
  }

  /* ==========================================================================
     6. 필터링 & 정렬
     ========================================================================== */
  function getFilteredRaces() {
    const all = getAllRaces();
    const q = ui.query.trim().toLowerCase();

    const filtered = all.filter(function (r) {
      if (ui.month > 0 && r.month !== ui.month) return false;
      if (ui.region !== '전체' && r.region !== ui.region) return false;
      if (ui.distance !== '전체' && !r.distances.includes(ui.distance)) return false;
      if (ui.onlyMajor && !r.isMajor) return false;
      if (ui.onlyOpen && r.status !== '접수중') return false;
      if (ui.onlySaved && !isSavedRace(r.id)) return false;
      if (ui.onlyRegSoon) {
        const raceDiff = calcDDay(r.date);
        const regDiff = r.regOpenDate ? calcDDay(r.regOpenDate) : null;
        const isSoon = raceDiff != null && raceDiff >= 0 && (
          (regDiff != null && regDiff >= -7 && regDiff <= 30) ||
          r.status === '접수중'
        );
        if (!isSoon) return false;
      }
      if (q) {
        const hay = `${r.name} ${r.venue} ${r.region} ${r.date} ${r.regOpenDate || ''} ${r.distances.join(' ')} ${r.status}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const nowDate = new Date();
    const curYearMonth = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}`;

    filtered.sort(function (a, b) {
      if (ui.sortBy === 'month') {
        if (a.month !== b.month) return a.month - b.month;
        return a.date.localeCompare(b.date);
      }
      // 'dday' 순: 이번 달(예: 12월 전체) 대회는 며칠 지났어도 상단에 함께 표시하고, 이전 달 지난 대회만 뒤로 배치
      const da = calcDDay(a.date);
      const db = calcDDay(b.date);
      const aThisMonth = String(a.date || '').startsWith(curYearMonth);
      const bThisMonth = String(b.date || '').startsWith(curYearMonth);
      const aPast = da != null && da < 0 && !aThisMonth;
      const bPast = db != null && db < 0 && !bThisMonth;
      if (aPast !== bPast) return aPast ? 1 : -1;
      if (aPast && bPast) return (db || 0) - (da || 0);
      if ((da || 0) !== (db || 0)) return (da || 0) - (db || 0);
      return Number(b.isMajor) - Number(a.isMajor);
    });

    return filtered;
  }

  function getMonthCounts() {
    const counts = new Array(13).fill(0);
    const all = getAllRaces();
    all.forEach(function (r) {
      counts[0]++;
      if (r.month >= 1 && r.month <= 12) counts[r.month]++;
    });
    return counts;
  }

  /* ==========================================================================
     7. 스타일 주입 (스트라바 오렌지 #FC4C02 톤, theme.css 변수 조화)
     ========================================================================== */
  function injectStyles() {
    if (document.getElementById('rg-races-style')) return;
    const style = document.createElement('style');
    style.id = 'rg-races-style';
    style.textContent = `
      .rgr-wrap {
        display: flex;
        flex-direction: column;
        gap: 14px;
        padding-bottom: 12px;
      }

      /* 1) 나의 1차 목표 대회 히어로 카드 */
      .rgr-hero {
        position: relative;
        overflow: hidden;
        background: linear-gradient(145deg, #0D1320 0%, #192234 65%, #261812 100%);
        color: #FFFFFF;
        border-radius: var(--rg-radius-lg, 24px);
        padding: 18px;
        box-shadow: 0 12px 28px rgba(11, 15, 23, 0.18);
        border: 1px solid rgba(252, 76, 2, 0.28);
      }
      .rgr-hero::before {
        content: '';
        position: absolute;
        top: -40px;
        right: -30px;
        width: 170px;
        height: 170px;
        border-radius: 50%;
        background: radial-gradient(circle, rgba(252, 76, 2, 0.34) 0%, rgba(252, 76, 2, 0) 72%);
        pointer-events: none;
      }
      .rgr-hero-top {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
        position: relative;
        z-index: 2;
      }
      .rgr-hero-eyebrow {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 11px;
        font-weight: 800;
        letter-spacing: 0.06em;
        color: #FDBA74;
        margin-bottom: 6px;
      }
      .rgr-dday-big {
        font-family: var(--rg-font-display, 'Montserrat', sans-serif);
        font-size: 36px;
        font-weight: 900;
        line-height: 1;
        letter-spacing: -0.03em;
        background: linear-gradient(135deg, #FFFFFF 20%, #FF8A50 100%);
        -webkit-background-clip: text;
        -webkit-text-fill-color: transparent;
        background-clip: text;
      }
      .rgr-hero-mascot {
        width: 72px;
        height: 72px;
        object-fit: contain;
        flex-shrink: 0;
        filter: drop-shadow(0 8px 16px rgba(252, 76, 2, 0.32));
        animation: rgFloatSoft 3.2s ease-in-out infinite;
      }
      .rgr-hero-name {
        margin: 8px 0 3px;
        font-size: 18px;
        font-weight: 800;
        color: #FFFFFF;
        letter-spacing: -0.02em;
        position: relative;
        z-index: 2;
      }
      .rgr-hero-meta {
        font-size: 12.5px;
        color: #CBD5E1;
        display: flex;
        flex-wrap: wrap;
        gap: 6px 12px;
        position: relative;
        z-index: 2;
      }
      .rgr-hero-metrics {
        margin-top: 12px;
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 8px;
        position: relative;
        z-index: 2;
      }
      .rgr-hero-stat {
        background: rgba(255, 255, 255, 0.08);
        border: 1px solid rgba(255, 255, 255, 0.1);
        border-radius: 12px;
        padding: 8px 10px;
      }
      .rgr-hero-stat-label {
        font-size: 10.5px;
        color: #94A3B8;
        font-weight: 600;
      }
      .rgr-hero-stat-val {
        margin-top: 2px;
        font-family: var(--rg-font-display, 'Montserrat', sans-serif);
        font-size: 14px;
        font-weight: 800;
        color: #FFFFFF;
      }
      .rgr-hero-stat-val.accent {
        color: #FF7A40;
      }
      .rgr-hero-actions {
        margin-top: 12px;
        display: flex;
        gap: 8px;
        position: relative;
        z-index: 2;
      }
      .rgr-hero-btn {
        flex: 1;
        height: 38px;
        border-radius: 12px;
        border: 0;
        font-size: 12.5px;
        font-weight: 700;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        transition: transform 0.14s, background 0.18s;
      }
      .rgr-hero-btn:active { transform: scale(0.97); }
      .rgr-hero-btn.primary {
        background: var(--rg-orange, #FC4C02);
        color: #FFFFFF;
        box-shadow: 0 6px 16px rgba(252, 76, 2, 0.34);
      }
      .rgr-hero-btn.ghost {
        background: rgba(255, 255, 255, 0.12);
        color: #F8FAFC;
        border: 1px solid rgba(255, 255, 255, 0.16);
      }

      /* 2) 실시간 동기화 & 커스텀 추가 툴바 */
      .rgr-sync-bar {
        background: var(--rg-surface, #FFFFFF);
        border: 1px solid var(--rg-border-soft, rgba(17,24,39,0.06));
        border-radius: var(--rg-radius-md, 18px);
        padding: 12px 14px;
        box-shadow: var(--rg-shadow-xs, 0 1px 2px rgba(0,0,0,0.04));
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .rgr-sync-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
      }
      .rgr-sync-info {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }
      .rgr-sync-title {
        font-size: 13px;
        font-weight: 800;
        color: var(--rg-ink, #111827);
      }
      .rgr-sync-time {
        font-size: 11px;
        color: var(--rg-muted, #6B7280);
        font-weight: 600;
      }
      .rgr-sync-actions {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .rgr-pill-btn {
        height: 34px;
        padding: 0 11px;
        border-radius: 9999px;
        border: 1px solid var(--rg-border, #E5E7EB);
        background: var(--rg-surface, #FFFFFF);
        color: var(--rg-ink-2, #374151);
        font-size: 12px;
        font-weight: 700;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        white-space: nowrap;
        transition: all 0.16s ease;
      }
      .rgr-pill-btn:active { transform: scale(0.96); }
      .rgr-pill-btn.orange {
        background: var(--rg-orange-soft, #FFF3ED);
        color: var(--rg-orange, #FC4C02);
        border-color: var(--rg-orange-border, #FFD6C4);
      }
      .rgr-pill-btn.solid {
        background: var(--rg-orange, #FC4C02);
        color: #FFFFFF;
        border-color: var(--rg-orange, #FC4C02);
      }
      .rgr-pill-btn.is-spin .rgr-spin-ico {
        display: inline-block;
        animation: rgrSpin 0.8s linear infinite;
      }
      @keyframes rgrSpin {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
      }
      .rgr-feed-box {
        display: flex;
        gap: 6px;
        padding-top: 8px;
        border-top: 1px dashed var(--rg-border, #E5E7EB);
      }
      .rgr-feed-input {
        flex: 1;
        height: 36px;
        padding: 0 11px;
        border-radius: 10px;
        border: 1.5px solid var(--rg-border, #E5E7EB);
        font-size: 12px;
        font-weight: 600;
        background: var(--rg-surface-2, #F9FAFB);
        outline: none;
      }
      .rgr-feed-input:focus {
        border-color: var(--rg-orange, #FC4C02);
        background: #FFFFFF;
      }

      /* 3) 1~12월 가로 스크롤 월별 칩 + 검색 + 필터 */
      .rgr-month-strip {
        display: flex;
        gap: 7px;
        overflow-x: auto;
        padding: 2px 2px 6px;
        -webkit-overflow-scrolling: touch;
        scrollbar-width: none;
      }
      .rgr-month-strip::-webkit-scrollbar { display: none; }
      .rgr-month-chip {
        flex-shrink: 0;
        height: 36px;
        padding: 0 13px;
        border-radius: 9999px;
        border: 1.5px solid var(--rg-border, #E5E7EB);
        background: var(--rg-surface, #FFFFFF);
        color: var(--rg-ink-2, #374151);
        font-size: 12.5px;
        font-weight: 700;
        display: inline-flex;
        align-items: center;
        gap: 5px;
        transition: all 0.16s ease;
      }
      .rgr-month-chip .cnt {
        font-family: var(--rg-font-display, 'Montserrat', sans-serif);
        font-size: 11px;
        font-weight: 800;
        padding: 1px 6px;
        border-radius: 9999px;
        background: #F3F4F6;
        color: var(--rg-muted, #6B7280);
      }
      .rgr-month-chip.is-active {
        background: var(--rg-orange, #FC4C02);
        border-color: var(--rg-orange, #FC4C02);
        color: #FFFFFF;
        box-shadow: 0 4px 12px rgba(252, 76, 2, 0.28);
      }
      .rgr-month-chip.is-active .cnt {
        background: rgba(255, 255, 255, 0.24);
        color: #FFFFFF;
      }

      .rgr-filter-card {
        background: var(--rg-surface, #FFFFFF);
        border: 1px solid var(--rg-border-soft, rgba(17,24,39,0.06));
        border-radius: var(--rg-radius-md, 18px);
        padding: 12px;
        display: flex;
        flex-direction: column;
        gap: 9px;
        box-shadow: var(--rg-shadow-xs, 0 1px 2px rgba(0,0,0,0.04));
      }
      .rgr-search-wrap {
        position: relative;
        display: flex;
        align-items: center;
      }
      .rgr-search-ico {
        position: absolute;
        left: 12px;
        font-size: 14px;
        pointer-events: none;
        opacity: 0.7;
      }
      .rgr-search-input {
        width: 100%;
        height: 40px;
        padding: 0 36px 0 36px;
        border-radius: 12px;
        border: 1.5px solid var(--rg-border, #E5E7EB);
        background: var(--rg-surface-2, #F9FAFB);
        font-size: 13.5px;
        font-weight: 600;
        color: var(--rg-ink, #111827);
        outline: none;
        transition: border-color 0.16s, background 0.16s;
      }
      .rgr-search-input:focus {
        border-color: var(--rg-orange, #FC4C02);
        background: #FFFFFF;
        box-shadow: 0 0 0 3px rgba(252, 76, 2, 0.12);
      }
      .rgr-search-clear {
        position: absolute;
        right: 8px;
        width: 24px;
        height: 24px;
        border-radius: 50%;
        border: 0;
        background: #E5E7EB;
        color: #4B5563;
        font-size: 12px;
        font-weight: 800;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      .rgr-chip-row {
        display: flex;
        gap: 5px;
        overflow-x: auto;
        scrollbar-width: none;
        padding-bottom: 1px;
      }
      .rgr-chip-row::-webkit-scrollbar { display: none; }
      .rgr-mini-chip {
        flex-shrink: 0;
        height: 29px;
        padding: 0 10px;
        border-radius: 9999px;
        border: 1px solid var(--rg-border, #E5E7EB);
        background: var(--rg-surface-2, #F9FAFB);
        color: var(--rg-muted, #6B7280);
        font-size: 11.5px;
        font-weight: 700;
        transition: all 0.15s;
      }
      .rgr-mini-chip.is-active {
        background: #111827;
        border-color: #111827;
        color: #FFFFFF;
      }
      .rgr-mini-chip.is-active.orange {
        background: var(--rg-orange-soft, #FFF3ED);
        border-color: var(--rg-orange, #FC4C02);
        color: var(--rg-orange, #FC4C02);
      }

      .rgr-result-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 0 4px;
        font-size: 12px;
        color: var(--rg-muted, #6B7280);
        font-weight: 700;
      }
      .rgr-result-bar strong {
        color: var(--rg-orange, #FC4C02);
        font-family: var(--rg-font-display, 'Montserrat', sans-serif);
      }
      .rgr-sort-toggle {
        border: 0;
        background: transparent;
        color: var(--rg-ink-2, #374151);
        font-size: 12px;
        font-weight: 700;
        padding: 3px 6px;
        border-radius: 8px;
      }
      .rgr-sort-toggle:hover { background: #ECEEF2; }

      /* 4) 대회 카드 리스트 */
      .rgr-list {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .rgr-card {
        background: var(--rg-surface, #FFFFFF);
        border: 1.5px solid var(--rg-border-soft, rgba(17,24,39,0.07));
        border-radius: 18px;
        padding: 14px 15px;
        box-shadow: var(--rg-shadow-xs, 0 2px 8px rgba(11,15,23,0.04));
        transition: border-color 0.18s, transform 0.14s;
      }
      .rgr-card.is-goal {
        border-color: var(--rg-orange, #FC4C02);
        background: linear-gradient(180deg, #FFF9F6 0%, #FFFFFF 55%);
        box-shadow: 0 6px 18px rgba(252, 76, 2, 0.12);
      }
      .rgr-card-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 7px;
      }
      .rgr-badges {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 5px;
      }
      .rgr-tag {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        padding: 2px 8px;
        border-radius: 9999px;
        font-size: 10.5px;
        font-weight: 800;
      }
      .rgr-tag.major { background: #111827; color: #FACC15; }
      .rgr-tag.custom { background: #EEF2FF; color: #4F46E5; }
      .rgr-tag.open { background: var(--rg-green-soft, #ECFDF5); color: #059669; }
      .rgr-tag.soon { background: var(--rg-yellow-soft, #FFFBEB); color: #D97706; }
      .rgr-tag.closed { background: #F3F4F6; color: #6B7280; }
      .rgr-tag.region { background: #F3F4F6; color: #374151; }

      .rgr-dday-pill {
        flex-shrink: 0;
        font-family: var(--rg-font-display, 'Montserrat', sans-serif);
        font-size: 12px;
        font-weight: 900;
        padding: 3px 9px;
        border-radius: 9999px;
        background: var(--rg-orange-soft, #FFF3ED);
        color: var(--rg-orange, #FC4C02);
      }
      .rgr-dday-pill.past {
        background: #F3F4F6;
        color: #9CA3AF;
      }
      .rgr-card-name {
        margin: 0 0 4px;
        font-size: 15.5px;
        font-weight: 800;
        color: var(--rg-ink, #111827);
        letter-spacing: -0.02em;
      }
      .rgr-card-sub {
        font-size: 12px;
        color: var(--rg-muted, #6B7280);
        display: flex;
        flex-wrap: wrap;
        gap: 4px 10px;
        margin-bottom: 9px;
      }
      .rgr-dist-row {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 5px;
        margin-bottom: 11px;
      }
      .rgr-dist-pill {
        padding: 2px 8px;
        border-radius: 7px;
        font-size: 11px;
        font-weight: 800;
        background: #F3F4F6;
        color: #374151;
      }
      .rgr-dist-pill.full {
        background: #FFF3ED;
        color: #FC4C02;
      }
      .rgr-dist-pill.tenk {
        background: linear-gradient(135deg, #FC4C02, #FF7A26);
        color: #FFFFFF;
        box-shadow: 0 2px 6px rgba(252, 76, 2, 0.24);
      }
      .rgr-dist-pill.half {
        background: #EFF6FF;
        color: #1D4ED8;
      }
      .rgr-reg-row {
        margin-bottom: 9px;
      }
      .rgr-reg-badge {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 3px 9px;
        border-radius: 8px;
        font-size: 11px;
        font-weight: 800;
      }
      .rgr-reg-badge.reg-urgent {
        background: #FFF1F2;
        color: #E11D48;
        border: 1px solid #FECDD3;
      }
      .rgr-reg-badge.reg-upcoming {
        background: #FFF7ED;
        color: #C2410C;
        border: 1px solid #FED7AA;
      }
      .rgr-reg-badge.reg-open {
        background: #ECFDF5;
        color: #047857;
        border: 1px solid #A7F3D0;
      }
      .rgr-reg-badge.reg-closed {
        background: #F3F4F6;
        color: #6B7280;
        border: 1px solid #E5E7EB;
      }
      .rgr-alert-btn {
        height: 36px;
        padding: 0 10px;
        border-radius: 11px;
        border: 1.5px solid var(--rg-border, #E5E7EB);
        background: var(--rg-surface, #FFFFFF);
        color: var(--rg-ink-2, #374151);
        font-size: 11.5px;
        font-weight: 800;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 4px;
        white-space: nowrap;
        transition: all 0.14s ease;
      }
      .rgr-alert-btn:active { transform: scale(0.96); }
      .rgr-alert-btn.is-on {
        background: #FFF3ED;
        border-color: #FC4C02;
        color: #FC4C02;
      }
      .rgr-card-foot {
        display: flex;
        align-items: center;
        gap: 7px;
      }
      .rgr-goal-btn {
        flex: 1;
        height: 36px;
        border-radius: 11px;
        border: 0;
        background: linear-gradient(135deg, var(--rg-orange, #FC4C02), var(--rg-orange-light, #FF6E30));
        color: #FFFFFF;
        font-size: 12.5px;
        font-weight: 800;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        box-shadow: 0 4px 12px rgba(252, 76, 2, 0.22);
        transition: transform 0.14s;
      }
      .rgr-goal-btn:active { transform: scale(0.97); }
      .rgr-goal-btn.is-active {
        background: #111827;
        color: #FFFFFF;
        box-shadow: none;
      }
      .rgr-link-btn {
        height: 36px;
        padding: 0 11px;
        border-radius: 11px;
        border: 1px solid var(--rg-border, #E5E7EB);
        background: var(--rg-surface-2, #F9FAFB);
        color: var(--rg-ink-2, #374151);
        font-size: 12px;
        font-weight: 700;
        text-decoration: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 4px;
      }
      .rgr-del-btn {
        width: 36px;
        height: 36px;
        border-radius: 11px;
        border: 1px solid #FECACA;
        background: #FEF2F2;
        color: #DC2626;
        font-size: 14px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }

      /* 빈 상태 */
      .rgr-empty {
        text-align: center;
        padding: 32px 18px;
        background: var(--rg-surface, #FFFFFF);
        border-radius: 20px;
        border: 1px dashed var(--rg-border, #E5E7EB);
      }
      .rgr-empty img {
        width: 68px;
        height: 68px;
        margin: 0 auto 10px;
        object-fit: contain;
        opacity: 0.9;
      }
      .rgr-empty-title {
        font-size: 14.5px;
        font-weight: 800;
        color: var(--rg-ink, #111827);
        margin-bottom: 4px;
      }
      .rgr-empty-sub {
        font-size: 12.5px;
        color: var(--rg-muted, #6B7280);
        margin-bottom: 12px;
      }

      /* 모달 내부 전용 스타일 */
      .rgr-modal-dist-grid {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 7px;
        margin-top: 6px;
      }
      .rgr-modal-dist-btn {
        height: 40px;
        border-radius: 11px;
        border: 1.5px solid var(--rg-border, #E5E7EB);
        background: var(--rg-surface-2, #F9FAFB);
        color: var(--rg-ink-2, #374151);
        font-size: 13px;
        font-weight: 800;
        transition: all 0.14s;
      }
      .rgr-modal-dist-btn.is-active {
        background: var(--rg-orange, #FC4C02);
        border-color: var(--rg-orange, #FC4C02);
        color: #FFFFFF;
        box-shadow: 0 4px 12px rgba(252, 76, 2, 0.25);
      }
      .rgr-time-row {
        display: grid;
        grid-template-columns: 1fr auto 1fr auto 1fr;
        align-items: center;
        gap: 6px;
        margin-top: 6px;
      }
      .rgr-time-sep {
        font-family: var(--rg-font-display, 'Montserrat', sans-serif);
        font-weight: 900;
        font-size: 18px;
        color: var(--rg-muted, #6B7280);
      }
      .rgr-time-input {
        width: 100%;
        height: 46px;
        border-radius: 12px;
        border: 1.5px solid var(--rg-border, #E5E7EB);
        text-align: center;
        font-family: var(--rg-font-display, 'Montserrat', sans-serif);
        font-size: 19px;
        font-weight: 800;
        color: var(--rg-ink, #111827);
        background: var(--rg-surface, #FFFFFF);
        outline: none;
      }
      .rgr-time-input:focus {
        border-color: var(--rg-orange, #FC4C02);
        box-shadow: 0 0 0 3px rgba(252, 76, 2, 0.14);
      }
      .rgr-preset-row {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin-top: 10px;
      }
      .rgr-preset-btn {
        padding: 5px 10px;
        border-radius: 9999px;
        border: 1px solid var(--rg-orange-border, #FFD6C4);
        background: var(--rg-orange-soft, #FFF3ED);
        color: var(--rg-orange, #FC4C02);
        font-size: 11.5px;
        font-weight: 700;
      }
      .rgr-pace-preview {
        margin-top: 12px;
        padding: 11px 14px;
        border-radius: 14px;
        background: #111827;
        color: #FFFFFF;
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 12.5px;
        font-weight: 700;
      }
      .rgr-pace-preview strong {
        font-family: var(--rg-font-display, 'Montserrat', sans-serif);
        font-size: 16px;
        color: #FF7A40;
      }
      .rgr-check-row {
        display: flex;
        gap: 8px;
        flex-wrap: wrap;
        margin-top: 6px;
      }
      .rgr-check-pill {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 7px 12px;
        border-radius: 10px;
        border: 1.5px solid var(--rg-border, #E5E7EB);
        background: var(--rg-surface-2, #F9FAFB);
        font-size: 12.5px;
        font-weight: 700;
        cursor: pointer;
      }
      .rgr-check-pill input {
        accent-color: var(--rg-orange, #FC4C02);
      }
    `;
    document.head.appendChild(style);
  }

  /* ==========================================================================
     8. 모달: 1) 목표 대회 원탭 설정 / 수정, 2) 나만의 대회 직접 추가
     ========================================================================== */
  function openModalSafe(html) {
    if (window.RG && typeof window.RG.openModal === 'function') {
      window.RG.openModal(html);
      return;
    }
    const root = document.getElementById('rg-modal-root');
    if (!root) return;
    root.innerHTML = `
      <div class="rg-modal-backdrop" id="rgr-fallback-backdrop"></div>
      <div class="rg-modal-sheet">
        <div class="rg-modal-handle"></div>
        ${html}
      </div>
    `;
    root.classList.add('is-open');
    const bd = document.getElementById('rgr-fallback-backdrop');
    if (bd) bd.onclick = closeModalSafe;
  }

  function closeModalSafe() {
    if (window.RG && typeof window.RG.closeModal === 'function') {
      window.RG.closeModal();
      return;
    }
    const root = document.getElementById('rg-modal-root');
    if (root) {
      root.classList.remove('is-open');
      root.innerHTML = '';
    }
  }

  function openGoalModal(race) {
    const currentGoal = getPrimaryGoal();
    const isSame = currentGoal && (currentGoal.id === race.id || (currentGoal.name === race.name && currentGoal.date === race.date));
    const available = Array.isArray(race.distances) && race.distances.length ? race.distances : VALID_DISTANCES;
    let selectedDist = isSame && available.includes(currentGoal.distance)
      ? currentGoal.distance
      : (available.includes('10K') ? '10K' : (available.includes('하프') ? '하프' : available[0]));

    const initParts = parseTimeToParts(isSame ? currentGoal.targetTime : null, selectedDist);
    const diff = calcDDay(race.date);

    const html = `
      <div class="rg-modal-close-row">
        <h3 class="rg-modal-title">🎯 목표 대회 설정</h3>
        <button type="button" class="rg-modal-x" id="rgr-m-close" aria-label="닫기">✕</button>
      </div>

      <div class="rg-card-soft" style="margin-bottom:14px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <div style="font-size:15px;font-weight:800;color:#111827;">${escapeHtml(race.name)}</div>
          <span class="rgr-dday-pill">${escapeHtml(formatDDayLabel(diff))}</span>
        </div>
        <div style="font-size:12px;color:#6B7280;margin-top:4px;">
          📅 ${escapeHtml(formatDatePretty(race.date))} · 📍 ${escapeHtml(race.venue || race.region)}
        </div>
      </div>

      <div class="rg-field" style="margin-bottom:14px;">
        <label>참가 종목 선택</label>
        <div class="rgr-modal-dist-grid" id="rgr-m-dists">
          ${available.map(function (d) {
            return `<button type="button" class="rgr-modal-dist-btn ${d === selectedDist ? 'is-active' : ''}" data-dist="${escapeHtml(d)}">${escapeHtml(d)}</button>`;
          }).join('')}
        </div>
      </div>

      <div class="rg-field">
        <label>목표 완주 시간 (시 : 분 : 초)</label>
        <div class="rgr-time-row">
          <input type="number" id="rgr-m-h" class="rgr-time-input" min="0" max="12" value="${initParts.h}" aria-label="시간" />
          <span class="rgr-time-sep">:</span>
          <input type="number" id="rgr-m-m" class="rgr-time-input" min="0" max="59" value="${String(initParts.m).padStart(2, '0')}" aria-label="분" />
          <span class="rgr-time-sep">:</span>
          <input type="number" id="rgr-m-s" class="rgr-time-input" min="0" max="59" value="${String(initParts.s).padStart(2, '0')}" aria-label="초" />
        </div>
        <div class="rgr-preset-row" id="rgr-m-presets"></div>
      </div>

      <div class="rgr-pace-preview">
        <span>목표 평균 페이스</span>
        <strong id="rgr-m-pace">--:-- /km</strong>
      </div>

      <div style="display:flex;gap:8px;margin-top:16px;">
        <button type="button" class="rg-btn rg-btn-ghost" id="rgr-m-cancel" style="flex:0.45;">취소</button>
        <button type="button" class="rg-btn rg-btn-primary" id="rgr-m-save" style="flex:1;">🎯 1차 목표로 확정</button>
      </div>
    `;

    openModalSafe(html);

    const hEl = document.getElementById('rgr-m-h');
    const mEl = document.getElementById('rgr-m-m');
    const sEl = document.getElementById('rgr-m-s');
    const paceEl = document.getElementById('rgr-m-pace');
    const presetsWrap = document.getElementById('rgr-m-presets');
    const distsWrap = document.getElementById('rgr-m-dists');

    function updatePace() {
      const sec = partsToSeconds(hEl.value, mEl.value, sEl.value);
      paceEl.textContent = `${calcPaceStr(sec, selectedDist)} /km`;
    }

    function renderPresets() {
      const list = TIME_PRESETS[selectedDist] || TIME_PRESETS['풀'];
      presetsWrap.innerHTML = list.map(function (p) {
        return `<button type="button" class="rgr-preset-btn" data-time="${p.time}">${escapeHtml(p.label)} (${p.time})</button>`;
      }).join('');
      presetsWrap.querySelectorAll('.rgr-preset-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const parts = parseTimeToParts(btn.getAttribute('data-time'), selectedDist);
          hEl.value = parts.h;
          mEl.value = String(parts.m).padStart(2, '0');
          sEl.value = String(parts.s).padStart(2, '0');
          updatePace();
        });
      });
    }

    if (distsWrap) {
      distsWrap.querySelectorAll('.rgr-modal-dist-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
          selectedDist = btn.getAttribute('data-dist');
          distsWrap.querySelectorAll('.rgr-modal-dist-btn').forEach(function (b) {
            b.classList.toggle('is-active', b === btn);
          });
          const defPreset = (TIME_PRESETS[selectedDist] && TIME_PRESETS[selectedDist][1].time) || '3:45:00';
          const p = parseTimeToParts(defPreset, selectedDist);
          hEl.value = p.h;
          mEl.value = String(p.m).padStart(2, '0');
          sEl.value = String(p.s).padStart(2, '0');
          renderPresets();
          updatePace();
        });
      });
    }

    [hEl, mEl, sEl].forEach(function (el) {
      if (el) el.addEventListener('input', updatePace);
    });

    renderPresets();
    updatePace();

    const closeBtn = document.getElementById('rgr-m-close');
    const cancelBtn = document.getElementById('rgr-m-cancel');
    const saveBtn = document.getElementById('rgr-m-save');
    if (closeBtn) closeBtn.addEventListener('click', closeModalSafe);
    if (cancelBtn) cancelBtn.addEventListener('click', closeModalSafe);
    if (saveBtn) {
      saveBtn.addEventListener('click', function () {
        const sec = partsToSeconds(hEl.value, mEl.value, sEl.value);
        if (sec < 300) {
          notify('⚠️ 목표 시간을 5분 이상으로 입력해 주세요.');
          return;
        }
        const timeStr = partsToTimeStr(hEl.value, mEl.value, sEl.value);
        applyPrimaryGoal(race, selectedDist, timeStr);
        closeModalSafe();
        render();
        notify(`🎯 [${race.name}] ${selectedDist} ${timeStr} 목표 설정 완료!`);
      });
    }
  }

  function openCustomRaceModal() {
    const defaultDate = new Date(Date.now() + 45 * 86400000);
    const yyyy = defaultDate.getFullYear();
    const mm = String(defaultDate.getMonth() + 1).padStart(2, '0');
    const dd = String(defaultDate.getDate()).padStart(2, '0');
    const dateVal = `${yyyy}-${mm}-${dd}`;

    const html = `
      <div class="rg-modal-close-row">
        <h3 class="rg-modal-title">➕ 나만의 대회 · 자율 챌린지 추가</h3>
        <button type="button" class="rg-modal-x" id="rgr-c-close" aria-label="닫기">✕</button>
      </div>

      <form id="rgr-custom-form" class="rg-form-grid">
        <div class="rg-field full">
          <label for="rgr-c-name">대회 / 챌린지 이름 *</label>
          <input id="rgr-c-name" class="rg-input" type="text" placeholder="예: 한강 셀프 하프 PB 도전" required maxlength="50" />
        </div>

        <div class="rg-field">
          <label for="rgr-c-date">날짜 *</label>
          <input id="rgr-c-date" class="rg-input" type="date" value="${dateVal}" required />
        </div>

        <div class="rg-field">
          <label for="rgr-c-region">지역</label>
          <select id="rgr-c-region" class="rg-select">
            ${VALID_REGIONS.map(function (reg) {
              return `<option value="${reg}">${reg}</option>`;
            }).join('')}
          </select>
        </div>

        <div class="rg-field full">
          <label for="rgr-c-venue">장소 / 코스</label>
          <input id="rgr-c-venue" class="rg-input" type="text" placeholder="예: 반포한강공원 ~ 잠실선착장" maxlength="60" />
        </div>

        <div class="rg-field full">
          <label>종목 선택 (복수 선택 가능)</label>
          <div class="rgr-check-row">
            <label class="rgr-check-pill"><input type="checkbox" name="rgr-c-dist" value="풀" /> 풀</label>
            <label class="rgr-check-pill"><input type="checkbox" name="rgr-c-dist" value="하프" checked /> 하프</label>
            <label class="rgr-check-pill"><input type="checkbox" name="rgr-c-dist" value="10K" checked /> 10K</label>
            <label class="rgr-check-pill"><input type="checkbox" name="rgr-c-dist" value="5K" /> 5K</label>
          </div>
        </div>

        <div class="rg-field">
          <label for="rgr-c-status">상태</label>
          <select id="rgr-c-status" class="rg-select">
            <option value="접수중">접수중</option>
            <option value="접수예정">접수예정</option>
            <option value="마감">마감</option>
          </select>
        </div>

        <div class="rg-field">
          <label for="rgr-c-url">참고 링크 (선택)</label>
          <input id="rgr-c-url" class="rg-input" type="url" placeholder="https://..." />
        </div>

        <div class="rg-field full" style="margin-top:2px;">
          <label style="display:flex;align-items:center;gap:8px;font-size:13px;color:#111827;cursor:pointer;">
            <input type="checkbox" id="rgr-c-setgoal" checked style="width:16px;height:16px;accent-color:#FC4C02;" />
            저장 후 바로 나의 1차 목표 대회로 설정하기
          </label>
        </div>

        <div class="rg-field full" style="display:flex;gap:8px;margin-top:6px;">
          <button type="button" class="rg-btn rg-btn-ghost" id="rgr-c-cancel" style="flex:0.45;">취소</button>
          <button type="submit" class="rg-btn rg-btn-primary" style="flex:1;">✨ 챌린지 저장</button>
        </div>
      </form>
    `;

    openModalSafe(html);

    const closeBtn = document.getElementById('rgr-c-close');
    const cancelBtn = document.getElementById('rgr-c-cancel');
    const form = document.getElementById('rgr-custom-form');

    if (closeBtn) closeBtn.addEventListener('click', closeModalSafe);
    if (cancelBtn) cancelBtn.addEventListener('click', closeModalSafe);

    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        const name = (document.getElementById('rgr-c-name').value || '').trim();
        const date = document.getElementById('rgr-c-date').value;
        const region = document.getElementById('rgr-c-region').value;
        const venue = (document.getElementById('rgr-c-venue').value || '').trim() || '자율 러닝 코스';
        const status = document.getElementById('rgr-c-status').value;
        const url = (document.getElementById('rgr-c-url').value || '').trim();
        const setAsGoal = document.getElementById('rgr-c-setgoal').checked;

        const checkedDists = Array.from(form.querySelectorAll('input[name="rgr-c-dist"]:checked'))
          .map(function (cb) { return cb.value; });
        const distances = checkedDists.length ? checkedDists : ['10K'];

        if (!name || !date) {
          notify('⚠️ 대회 이름과 날짜를 입력해 주세요.');
          return;
        }

        const newRace = cloneRace({
          id: 'custom-' + Date.now(),
          name: name,
          date: date,
          month: extractMonth(date),
          region: region,
          venue: venue,
          distances: distances,
          status: status,
          url: safeUrl(url),
          isMajor: false,
          isCustom: true
        });

        store.customRaces.unshift(newRace);
        saveLocalMeta();
        closeModalSafe();

        if (setAsGoal) {
          openGoalModal(newRace);
        } else {
          ui.month = newRace.month;
          render();
          notify(`✨ [${newRace.name}] 일정이 추가되었습니다!`);
        }
      });
    }
  }

  /* ==========================================================================
     9. 렌더링 (전체 + 검색 시 리스트 부분 갱신으로 포커스 완벽 유지)
     ========================================================================== */
  function renderHeroHtml() {
    const goal = getPrimaryGoal();
    const mascotUrl = getMascotSrc('calendar');

    if (!goal) {
      return `
        <section class="rgr-hero">
          <div class="rgr-hero-top">
            <div>
              <div class="rgr-hero-eyebrow">MY RACE GOAL</div>
              <div class="rgr-dday-big">목표 미설정</div>
            </div>
            <img class="rgr-hero-mascot" src="${escapeHtml(mascotUrl)}" alt="꿀런 대회 캐릭터" />
          </div>
          <h3 class="rgr-hero-name">목표 대회를 선택해 보세요</h3>
          <div class="rgr-hero-meta">아래 대회 목록에서 다음 목표를 지정하면 D-Day와 훈련 플랜이 연동됩니다.</div>
        </section>
      `;
    }

    const diff = calcDDay(goal.date);
    const ddayText = formatDDayLabel(diff);

    return `
      <section class="rgr-hero">
        <div class="rgr-hero-top">
          <div>
            <div class="rgr-hero-eyebrow">나의 1차 목표 대회</div>
            <div class="rgr-dday-big">${escapeHtml(ddayText)}</div>
          </div>
          <img class="rgr-hero-mascot" src="${escapeHtml(mascotUrl)}" alt="대회 달력 마스코트" />
        </div>

        <h3 class="rgr-hero-name">${escapeHtml(goal.name)}</h3>
        <div class="rgr-hero-meta">
          <span>${escapeHtml(formatDatePretty(goal.date))}</span>
          ${goal.venue ? `<span>· ${escapeHtml(goal.venue)}</span>` : ''}
        </div>

        <div class="rgr-hero-metrics">
          <div class="rgr-hero-stat">
            <div class="rgr-hero-stat-label">목표 종목</div>
            <div class="rgr-hero-stat-val">${escapeHtml(goal.distance)}</div>
          </div>
          <div class="rgr-hero-stat">
            <div class="rgr-hero-stat-label">목표 시간</div>
            <div class="rgr-hero-stat-val accent">${escapeHtml(goal.targetTime)}</div>
          </div>
          <div class="rgr-hero-stat">
            <div class="rgr-hero-stat-label">목표 페이스</div>
            <div class="rgr-hero-stat-val">${escapeHtml(goal.targetPace)}/km</div>
          </div>
        </div>

        <div class="rgr-hero-actions">
          <button type="button" class="rgr-hero-btn primary" id="rgr-edit-goal-btn">종목·목표시간 수정</button>
          <button type="button" class="rgr-hero-btn ghost" id="rgr-go-plan-btn">주간 플랜 보기</button>
        </div>
      </section>
    `;
  }

  function renderRaceCardsHtml(list) {
    if (!list.length) {
      return `
        <div class="rgr-empty">
          <img src="${escapeHtml(getMascotSrc('calendar'))}" alt="검색 결과 없음" />
          <div class="rgr-empty-title">조건에 맞는 대회가 없어요</div>
          <div class="rgr-empty-sub">필터를 초기화하거나 나만의 자율 챌린지를 직접 등록해 보세요.</div>
          <div style="display:flex;gap:8px;justify-content:center;">
            <button type="button" class="rg-btn rg-btn-ghost rg-btn-sm" id="rgr-reset-filter-btn">필터 초기화</button>
            <button type="button" class="rg-btn rg-btn-primary rg-btn-sm" id="rgr-empty-add-btn">➕ 직접 추가</button>
          </div>
        </div>
      `;
    }

    return list.map(function (race) {
      const diff = calcDDay(race.date);
      const isPast = diff != null && diff < 0;
      const isGoal = isRacePrimaryGoal(race);
      const isAlertOn = isSavedRace(race.id);
      const regBadge = formatRegBadge(race);
      const statusCls = race.status === '접수중' ? 'open' : (race.status === '접수예정' ? 'soon' : 'closed');
      const link = safeUrl(race.url);

      return `
        <article class="rgr-card ${isGoal ? 'is-goal' : ''}" data-race-id="${escapeHtml(race.id)}">
          <div class="rgr-card-head">
            <div class="rgr-badges">
              ${race.isMajor ? '<span class="rgr-tag major">MAJOR</span>' : ''}
              ${race.isCustom ? '<span class="rgr-tag custom">MY</span>' : '<span class="rgr-tag" style="background:var(--rg-green-soft);color:var(--rg-green);">공식확인</span>'}
              <span class="rgr-tag ${statusCls}">${escapeHtml(race.status)}</span>
              <span class="rgr-tag region">${escapeHtml(race.region)}</span>
            </div>
            <span class="rgr-dday-pill ${isPast ? 'past' : ''}">${escapeHtml(formatDDayLabel(diff))}</span>
          </div>

          <h4 class="rgr-card-name">${escapeHtml(race.name)}</h4>
          <div class="rgr-card-sub">
            <span>${escapeHtml(formatDatePretty(race.date))}</span>
            <span>· ${escapeHtml(race.venue || race.region)}</span>
          </div>

          ${regBadge ? `
            <div class="rgr-reg-row">
              <span class="rgr-reg-badge ${regBadge.cls}">${escapeHtml(regBadge.text.replace(/^[^\s가-힣A-Za-z0-9]+\s*/, ''))}</span>
            </div>
          ` : (race.regPeriod ? `
            <div class="rgr-reg-row">
              <span class="rgr-reg-badge reg-upcoming">접수: ${escapeHtml(race.regPeriod)}</span>
            </div>
          ` : '')}

          <div class="rgr-dist-row">
            ${race.distances.map(function (d) {
              const cls = d === '10K' ? 'tenk' : (d === '하프' ? 'half' : (d === '풀' ? 'full' : ''));
              return `<span class="rgr-dist-pill ${cls}">${escapeHtml(d)}</span>`;
            }).join('')}
          </div>

          <div class="rgr-card-foot">
            ${isPast ? `
              <button type="button" class="rgr-goal-btn ${isCompletedRace(race) ? 'is-active' : ''}" data-action="toggle-completed-race" data-id="${escapeHtml(race.id)}">
                ${isCompletedRace(race) ? '참가 기록 수정' : '참가 기록 등록'}
              </button>
            ` : `
              <button type="button" class="rgr-goal-btn ${isGoal ? 'is-active' : ''}" data-action="set-goal" data-id="${escapeHtml(race.id)}">
                ${isGoal ? '현재 목표 · 수정' : '목표로 설정'}
              </button>
              <button type="button" class="rgr-alert-btn ${isAlertOn ? 'is-on' : ''}" data-action="toggle-alert" data-id="${escapeHtml(race.id)}" aria-pressed="${isAlertOn ? 'true' : 'false'}">
                ${isAlertOn ? '알림 ON' : '접수 알림'}
              </button>
            `}
            ${link ? `<a class="rgr-link-btn" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">공식 ↗</a>` : ''}
            ${race.isCustom ? `<button type="button" class="rgr-del-btn" data-action="delete-custom" data-id="${escapeHtml(race.id)}" title="삭제" aria-label="삭제">삭제</button>` : ''}
          </div>
        </article>
      `;
    }).join('');
  }

  function updateSyncStatusDom() {
    const syncBtn = document.getElementById('rgr-sync-btn');
    if (!syncBtn) return;
    syncBtn.disabled = ui.syncing;
    syncBtn.classList.toggle('is-spin', ui.syncing);
    syncBtn.innerHTML = ui.syncing
      ? '<span class="rgr-spin-ico">🔄</span> 동기화 중...'
      : '<span class="rgr-spin-ico">🔄</span> 대회 일정 최신화';
  }

  function renderListOnly() {
    const listWrap = document.getElementById('rgr-list-wrap');
    const countEl = document.getElementById('rgr-result-count');
    if (!listWrap) return;

    const filtered = getFilteredRaces();
    if (countEl) {
      countEl.innerHTML = `총 <strong>${filtered.length}</strong>개 대회 <span style="font-weight:600;opacity:0.75;">(전체 ${getAllRaces().length}개)</span>`;
    }
    listWrap.innerHTML = renderRaceCardsHtml(filtered);
    bindListEvents(listWrap);
  }

  function bindListEvents(listWrap) {
    listWrap.querySelectorAll('[data-action="set-goal"]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const id = btn.getAttribute('data-id');
        const race = getAllRaces().find(function (r) { return r.id === id; });
        if (race) openGoalModal(race);
      });
    });

    listWrap.querySelectorAll('[data-action="toggle-completed-race"]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const id = btn.getAttribute('data-id');
        const race = getAllRaces().find(function (r) { return r.id === id; });
        if (race) toggleCompletedRace(race);
      });
    });

    listWrap.querySelectorAll('[data-action="toggle-alert"]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const id = btn.getAttribute('data-id');
        const race = getAllRaces().find(function (r) { return r.id === id; });
        if (race) toggleRaceAlert(race);
      });
    });

    listWrap.querySelectorAll('[data-action="delete-custom"]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const id = btn.getAttribute('data-id');
        store.customRaces = store.customRaces.filter(function (r) { return r.id !== id; });
        saveLocalMeta();
        render();
        notify('🗑️ 직접 추가한 챌린지를 삭제했습니다.');
      });
    });

    const resetBtn = document.getElementById('rgr-reset-filter-btn');
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        ui.month = 0;
        ui.region = '전체';
        ui.distance = '전체';
        ui.query = '';
        ui.onlyMajor = false;
        ui.onlyOpen = false;
        ui.onlyRegSoon = false;
        ui.onlySaved = false;
        render();
      });
    }

    const emptyAddBtn = document.getElementById('rgr-empty-add-btn');
    if (emptyAddBtn) {
      emptyAddBtn.addEventListener('click', openCustomRaceModal);
    }
  }

  function renderCompletedRacesSection() {
    const completed = getCompletedRaces().slice().sort(function (a, b) {
      return String(b.date || '').localeCompare(String(a.date || ''));
    });

    const itemsHtml = completed.length
      ? completed.map(function (r) {
          const wk = findWorkoutForRaceDate(r.date);
          const paceStr = r.pace || formatRacePaceFromFinish(r.finishTime, r.distanceKm || DISTANCE_KM[r.distance] || 10);
          const wkDist = wk ? Number(wk.distanceKm || wk.distance || 0).toFixed(2) : '';
          const wkDur = wk && window.RG && window.RG.fmt ? window.RG.fmt.duration(Number(wk.durationSec || wk.duration || 0)) : '';
          const wkPace = wk ? (wk.avgPace || (window.RG && window.RG.fmt ? window.RG.fmt.pace(wk.avgPaceSec) : '')) : '';
          return `
            <article class="rgr-card rgr-comp-card">
              <div class="rgr-card-head">
                <div class="rgr-badges">
                  <span class="rgr-tag" style="background:var(--rg-primary-container);color:var(--rg-on-primary-container);">${escapeHtml(r.distance || '대회')}</span>
                  <span class="rgr-tag region">완주 기록</span>
                </div>
                <span class="rgr-dday-pill past">${escapeHtml(formatDatePretty(r.date))}</span>
              </div>
              <h4 class="rgr-card-name">${escapeHtml(r.name)}</h4>
              ${r.venue ? `<div class="rgr-card-sub"><span>${escapeHtml(r.venue)}</span></div>` : ''}
              <div class="rgr-comp-metrics">
                <div>
                  <span class="rgr-comp-lbl">공식 완주 기록</span>
                  <strong class="rgr-comp-val st-num">${escapeHtml(r.finishTime || (wkDur || '기록 미입력'))}</strong>
                </div>
                <div>
                  <span class="rgr-comp-lbl">평균 페이스</span>
                  <strong class="rgr-comp-val st-num">${escapeHtml(paceStr || (wkPace ? wkPace + '/km' : '-'))}</strong>
                </div>
                <div>
                  <span class="rgr-comp-lbl">연동 거리</span>
                  <strong class="rgr-comp-val st-num">${wkDist ? (wkDist + ' km') : ((r.distanceKm || '-') + ' km')}</strong>
                </div>
              </div>
              ${wk ? `
                <div class="rgr-comp-wk-link">
                  <span>워치 기록 연동됨 · ${wkDist}km · ${wkDur}${wk.avgHr ? ' · ' + Math.round(wk.avgHr) + 'bpm' : ''}</span>
                  <button type="button" class="st-wk-btn" data-comp-open-coach="${escapeHtml(wk.id)}">AI 분석</button>
                </div>
              ` : ''}
              ${r.memo ? `<p class="rgr-comp-memo">${escapeHtml(r.memo)}</p>` : ''}
              <div class="st-wk-actions" style="margin-top:10px;">
                <button type="button" class="st-wk-btn" data-comp-edit="${escapeHtml(r.id)}">기록 수정</button>
                <button type="button" class="st-wk-btn is-danger" data-comp-del="${escapeHtml(r.id)}">삭제</button>
              </div>
            </article>
          `;
        }).join('')
      : `
        <div class="rgr-empty" style="padding:36px 20px;">
          <div class="rgr-empty-title">아직 등록된 참가 대회가 없어요</div>
          <div class="rgr-empty-sub">나갔던 마라톤 대회와 완주 기록을 등록하면 워치 기록과 함께 모아볼 수 있어요.</div>
          <button type="button" class="rg-btn rg-btn-primary rg-btn-sm" id="rgr-add-comp-empty">참가 대회 기록 추가</button>
        </div>
      `;

    return `
      <section class="rgr-sync-bar">
        <div class="rgr-sync-row">
          <div class="rgr-sync-info">
            <span class="rgr-sync-title">내가 참가한 대회 · ${completed.length}건</span>
            <span class="rgr-sync-time">대회 날짜의 워치 러닝 기록이 자동으로 함께 표시됩니다</span>
          </div>
          <button type="button" class="rgr-pill-btn solid" id="rgr-add-comp-btn">+ 기록 추가</button>
        </div>
      </section>
      <div class="rgr-list" id="rgr-comp-list-wrap">
        ${itemsHtml}
      </div>
    `;
  }

  function render() {
    const slot = document.getElementById(SLOT_ID);
    if (!slot) return;

    injectStyles();
    const counts = getMonthCounts();
    const filtered = getFilteredRaces();
    const totalCount = getAllRaces().length;
    const compCount = getCompletedRaces().length;

    slot.innerHTML = `
      <div class="rgr-wrap">
        ${renderHeroHtml()}

        <!-- 다가오는 대회 / 참가한 대회 전환 탭 -->
        <section class="rgr-mode-band">
          <div class="rgr-mode-seg" role="tablist" aria-label="대회 보기 전환">
            <button type="button" class="rgr-mode-btn ${ui.viewMode === 'upcoming' ? 'is-active' : ''}" data-race-mode="upcoming" role="tab">
              전체 대회 (${totalCount})
            </button>
            <button type="button" class="rgr-mode-btn ${ui.viewMode === 'completed' ? 'is-active' : ''}" data-race-mode="completed" role="tab">
              참가한 대회 (${compCount})
            </button>
          </div>
        </section>

        ${ui.viewMode === 'completed' ? renderCompletedRacesSection() : `
        <!-- 실시간 공식 확정 대회 동기화 바 -->
        <section class="rgr-sync-bar">
          <div class="rgr-sync-row">
            <div class="rgr-sync-info">
              <span class="rgr-sync-title">공식 공지 확인 대회 · ${totalCount}개</span>
              <span class="rgr-sync-time">매일 오전 8시 자동 업데이트 · 확인: ${escapeHtml(formatSyncTime(store.feedUpdatedAt || store.lastSyncedAt))}</span>
            </div>
            <div class="rgr-sync-actions">
              <button type="button" class="rgr-pill-btn orange ${ui.syncing ? 'is-spin' : ''}" id="rgr-sync-btn" ${ui.syncing ? 'disabled' : ''}>
                ${ui.syncing ? '확인 중...' : '최신 확인'}
              </button>
              <button type="button" class="rgr-pill-btn solid" id="rgr-add-custom-btn">+ 직접 추가</button>
            </div>
          </div>
          ${ui.showFeedSettings ? `
            <div class="rgr-feed-box">
              <input type="text" id="rgr-feed-url-input" class="rgr-feed-input" value="${escapeHtml(store.feedUrl)}" placeholder="${LIVE_FEED_URL}" />
              <button type="button" class="rgr-pill-btn solid" id="rgr-feed-apply-btn">적용·갱신</button>
              <button type="button" class="rgr-pill-btn" id="rgr-feed-reset-btn">기본</button>
            </div>
          ` : ''}
        </section>

        <!-- 1월~12월 가로 스크롤 월별 칩 -->
        <nav class="rgr-month-strip" aria-label="월별 마라톤 필터">
          <button type="button" class="rgr-month-chip ${ui.month === 0 ? 'is-active' : ''}" data-month="0">
            전체 <span class="cnt">${counts[0]}</span>
          </button>
          ${Array.from({ length: 12 }, function (_, idx) {
            const m = idx + 1;
            return `
              <button type="button" class="rgr-month-chip ${ui.month === m ? 'is-active' : ''}" data-month="${m}">
                ${m}월 <span class="cnt">${counts[m]}</span>
              </button>
            `;
          }).join('')}
        </nav>

        <!-- 검색창 + 지역/종목 필터 -->
        <section class="rgr-filter-card">
          <div class="rgr-search-wrap">
            <input type="search" id="rgr-search-input" class="rgr-search-input" style="padding-left:14px;" value="${escapeHtml(ui.query)}" placeholder="대회명·지역·장소 검색 (예: 서울, 대구, 벚꽃)" autocomplete="off" />
            ${ui.query ? '<button type="button" class="rgr-search-clear" id="rgr-search-clear" aria-label="검색어 지우기">✕</button>' : ''}
          </div>

          <div class="rgr-chip-row" aria-label="지역 필터">
            ${REGIONS.map(function (reg) {
              return `<button type="button" class="rgr-mini-chip ${ui.region === reg ? 'is-active' : ''}" data-region="${reg}">${reg}</button>`;
            }).join('')}
          </div>

          <div class="rgr-chip-row" aria-label="종목 및 상태 필터">
            ${DISTANCES.map(function (dist) {
              return `<button type="button" class="rgr-mini-chip orange ${ui.distance === dist ? 'is-active' : ''}" data-distance="${dist}">${dist === '전체' ? '전종목' : dist}</button>`;
            }).join('')}
            <button type="button" class="rgr-mini-chip orange ${ui.onlyRegSoon ? 'is-active' : ''}" id="rgr-toggle-regsoon">접수 임박</button>
            <button type="button" class="rgr-mini-chip orange ${ui.onlySaved ? 'is-active' : ''}" id="rgr-toggle-saved">알림 찜${getSavedRaces().length ? ` (${getSavedRaces().length})` : ''}</button>
            <button type="button" class="rgr-mini-chip orange ${ui.onlyMajor ? 'is-active' : ''}" id="rgr-toggle-major">메이저만</button>
            <button type="button" class="rgr-mini-chip orange ${ui.onlyOpen ? 'is-active' : ''}" id="rgr-toggle-open">접수중만</button>
          </div>
        </section>

        <!-- 결과 개수 & 정렬 -->
        <div class="rgr-result-bar" style="padding:0 20px;">
          <span id="rgr-result-count">총 <strong>${filtered.length}</strong>개 대회</span>
          <button type="button" class="rgr-sort-toggle" id="rgr-sort-btn">
            ${ui.sortBy === 'dday' ? '다가오는 D-Day 순' : '1~12월 월별 순'}
          </button>
        </div>

        <!-- 대회 카드 리스트 -->
        <div class="rgr-list" id="rgr-list-wrap">
          ${renderRaceCardsHtml(filtered)}
        </div>
        `}
      </div>
    `;

    bindEvents(slot);
  }

  function bindEvents(slot) {
    // 0) 전체 대회 / 참가한 대회 보기 전환 & 참가 기록 관리
    slot.querySelectorAll('[data-race-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        ui.viewMode = btn.getAttribute('data-race-mode') || 'upcoming';
        render();
      });
    });

    const addCompBtn = document.getElementById('rgr-add-comp-btn') || document.getElementById('rgr-add-comp-empty');
    if (addCompBtn) {
      addCompBtn.addEventListener('click', function () { openCompletedRaceModal({}); });
    }
    const addCompEmpty = document.getElementById('rgr-add-comp-empty');
    if (addCompEmpty && addCompEmpty !== addCompBtn) {
      addCompEmpty.addEventListener('click', function () { openCompletedRaceModal({}); });
    }

    slot.querySelectorAll('[data-comp-edit]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const id = btn.getAttribute('data-comp-edit');
        const found = getCompletedRaces().find(function (x) { return x && x.id === id; });
        if (found) openCompletedRaceModal(found);
      });
    });

    slot.querySelectorAll('[data-comp-del]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        deleteCompletedRace(btn.getAttribute('data-comp-del'));
      });
    });

    slot.querySelectorAll('[data-comp-open-coach]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (window.RG && typeof window.RG.navigate === 'function') {
          window.RG.navigate('coach');
        }
      });
    });

    // 1) 히어로 카드 버튼
    const editGoalBtn = document.getElementById('rgr-edit-goal-btn');
    if (editGoalBtn) {
      editGoalBtn.addEventListener('click', function () {
        const goal = getPrimaryGoal();
        if (!goal) return;
        const matched = getAllRaces().find(function (r) {
          return r.id === goal.id || (r.name === goal.name && r.date === goal.date);
        });
        openGoalModal(matched || {
          id: goal.id || 'current-goal',
          name: goal.name,
          date: goal.date,
          region: goal.region || '수도권',
          venue: goal.venue || '',
          distances: VALID_DISTANCES,
          status: '접수중',
          url: goal.url || '',
          isMajor: goal.isMajor
        });
      });
    }

    const goPlanBtn = document.getElementById('rgr-go-plan-btn');
    if (goPlanBtn) {
      goPlanBtn.addEventListener('click', function () {
        if (window.RG && typeof window.RG.navigate === 'function') {
          window.RG.navigate('plan', 'weekly');
        }
      });
    }

    // 2) 동기화 / 피드 설정 / 커스텀 추가
    const syncBtn = document.getElementById('rgr-sync-btn');
    if (syncBtn) {
      syncBtn.addEventListener('click', function () {
        syncRaces(store.feedUrl, false);
      });
    }

    const feedToggleBtn = document.getElementById('rgr-feed-toggle-btn');
    if (feedToggleBtn) {
      feedToggleBtn.addEventListener('click', function () {
        ui.showFeedSettings = !ui.showFeedSettings;
        render();
      });
    }

    const feedApplyBtn = document.getElementById('rgr-feed-apply-btn');
    if (feedApplyBtn) {
      feedApplyBtn.addEventListener('click', function () {
        const inp = document.getElementById('rgr-feed-url-input');
        const nextUrl = inp ? inp.value.trim() : DEFAULT_FEED_URL;
        store.feedUrl = nextUrl || DEFAULT_FEED_URL;
        saveLocalMeta();
        syncRaces(store.feedUrl, false);
      });
    }

    const feedResetBtn = document.getElementById('rgr-feed-reset-btn');
    if (feedResetBtn) {
      feedResetBtn.addEventListener('click', function () {
        store.feedUrl = LIVE_FEED_URL;
        saveLocalMeta();
        syncRaces(LIVE_FEED_URL, false);
      });
    }

    const addCustomBtn = document.getElementById('rgr-add-custom-btn');
    if (addCustomBtn) {
      addCustomBtn.addEventListener('click', openCustomRaceModal);
    }

    // 3) 월별 칩
    slot.querySelectorAll('[data-month]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        ui.month = parseInt(btn.getAttribute('data-month'), 10) || 0;
        render();
      });
    });

    // 4) 지역 / 종목 / 토글 필터
    slot.querySelectorAll('[data-region]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        ui.region = btn.getAttribute('data-region');
        render();
      });
    });

    slot.querySelectorAll('[data-distance]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        ui.distance = btn.getAttribute('data-distance');
        render();
      });
    });

    const majorToggle = document.getElementById('rgr-toggle-major');
    if (majorToggle) {
      majorToggle.addEventListener('click', function () {
        ui.onlyMajor = !ui.onlyMajor;
        render();
      });
    }

    const openToggle = document.getElementById('rgr-toggle-open');
    if (openToggle) {
      openToggle.addEventListener('click', function () {
        ui.onlyOpen = !ui.onlyOpen;
        render();
      });
    }

    const regSoonToggle = document.getElementById('rgr-toggle-regsoon');
    if (regSoonToggle) {
      regSoonToggle.addEventListener('click', function () {
        ui.onlyRegSoon = !ui.onlyRegSoon;
        render();
      });
    }

    const savedToggle = document.getElementById('rgr-toggle-saved');
    if (savedToggle) {
      savedToggle.addEventListener('click', function () {
        ui.onlySaved = !ui.onlySaved;
        render();
      });
    }

    const sortBtn = document.getElementById('rgr-sort-btn');
    if (sortBtn) {
      sortBtn.addEventListener('click', function () {
        ui.sortBy = ui.sortBy === 'dday' ? 'month' : 'dday';
        render();
      });
    }

    // 5) 실시간 검색 (포커스 유지를 위해 리스트만 부분 갱신)
    const searchInput = document.getElementById('rgr-search-input');
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        ui.query = searchInput.value;
        renderListOnly();
      });
    }

    const searchClear = document.getElementById('rgr-search-clear');
    if (searchClear) {
      searchClear.addEventListener('click', function () {
        ui.query = '';
        render();
        const inp = document.getElementById('rgr-search-input');
        if (inp) inp.focus();
      });
    }

    // 6) 리스트 카드 이벤트
    const listWrap = document.getElementById('rgr-list-wrap');
    if (listWrap) {
      bindListEvents(listWrap);
    }
  }

  /* ==========================================================================
     10. 초기화 & 모듈 등록 (window.RG.registerModule)
     ========================================================================== */
  function init() {
    if (ui.initialized) return;
    ui.initialized = true;

    injectStyles();
    loadLocalMeta();
    window.RG_RACES = getAllRaces();

    // 외부 모듈/유틸에서 대회 DB에 접근할 수 있도록 헬퍼 노출
    if (window.RG) {
      window.RG.races = {
        getAll: getAllRaces,
        getById: function (id) {
          return getAllRaces().find(function (r) { return r.id === id; }) || null;
        },
        sync: syncRaces,
        toggleAlert: toggleRaceAlert,
        applyPrimaryGoal: applyPrimaryGoal,
        openGoalModal: openGoalModal,
        openCustomRaceModal: openCustomRaceModal
      };
    }

    // 다른 모듈에서 목표나 상태가 바뀌면 자동 재렌더링
    window.addEventListener('rg:goal-changed', function () {
      render();
    });
    window.addEventListener('rg:state-changed', function () {
      render();
    });
    window.addEventListener('rg:tab-changed', function (e) {
      const detail = (e && e.detail) || {};
      if (detail.tab === 'plan') {
        render();
        const lastMs = store.lastSyncedAt ? Date.parse(store.lastSyncedAt) : 0;
        if (!ui.syncing && (store.feedRaces.length === 0 || !lastMs || Date.now() - lastMs > 3600000)) {
          syncRaces(store.feedUrl, true);
        }
      }
    });

    // 초기 진입 시 백그라운드로 로컬 최신 JSON 피드 조용히 동기화
    if (typeof fetch === 'function') {
      syncRaces(store.feedUrl, true);
    }
  }

  const moduleApi = {
    init: init,
    render: render
  };

  function register() {
    if (window.RG && typeof window.RG.registerModule === 'function') {
      window.RG.registerModule(MODULE_NAME, moduleApi);
      return true;
    }
    return false;
  }

  if (!register()) {
    document.addEventListener('DOMContentLoaded', function () {
      if (!register()) {
        init();
        render();
      }
    });
  }
})();
