/**
 * KKULRUN (꿀런) — SNS 공유 스튜디오 & 위성 코스 릴스 모듈 (sns-studio.js)
 * Mounts to: #slot-sns-main
 * Modes:
 *  1) 기록 카드 (4종 템플릿, 1080x1350 고화질 PNG 저장 / Web Share / 꿀런 찰칵 캐릭터)
 *  2) 위성 코스 릴스 (Esri 위성 타일 + 폴백 지형 + 1km 페이스 막대 + GPS 네온 경로 + 상승고도/페이스/심박 그래프 + MP4/WebM 동영상 녹화)
 */
(function () {
  'use strict';

  const MODULE_NAME = 'sns-studio';
  const SLOT_ID = 'slot-sns-main';
  const STYLE_ID = 'rg-sns-studio-style';

  const CARD_W = 1080;
  const CARD_H = 1350;
  const CARD_STORY_H = 1920;
  const REEL_W = 720;
  const REEL_H = 1280;

  const COMMENT_PRESETS = [
    '오늘도 꿀런 완료! 찰칵',
    '가볍게 즐런! 기분 최고',
    '목표 대회 D-Day 향해 질주',
    '심박 안정 · 페이스 딱 좋았다'
  ];

  const FEED_TAGS = ['#꿀런', '#오운완', '#즐런', '#10K', '#야간런'];

  // Internal UI & animation state
  const ui = {
    subMode: 'card', // 'card' | 'reel' | 'receipt'
    selectedWorkoutIdx: 0,
    // Receipt studio options
    receiptPaper: 'white', // 'white' | 'cream' | 'dark'
    receiptFood: 'gukbap', // 'gukbap' | 'chicken' | 'coffee'
    // Card studio options
    cardAspect: 'story', // 'story' (9:16, 1080x1920) | 'feed' (4:5, 1080x1350)
    template: 'mascot', // 'mascot' | 'photo' | 'poster' | 'minimal'
    comment: '오늘도 꿀런 완료! 찰칵',
    photoDataUrl: null,
    photoImg: null,
    photoScrim: 'normal', // 'light' | 'normal' | 'dark'
    toggles: {
      hr: true,
      cadence: true,
      shoe: true,
      ai: true,
      mascot: true
    },
    cardMascot: {
      scale: 1.0,
      dx: 0,
      dy: 0,
      editMode: false,
      dragging: false,
      rect: null
    },
    mascotAnim: 'siuuu', // 'siuuu' | 'slide' | 'bounce' | 'none'
    cardAnimRafId: null,
    cardAnimStartTs: 0,
    cardAnimLastDrawTs: 0,
    cardAnimTimeSec: 0,
    cardIsRecording: false,
    cardRecordElapsed: 0,
    cardNativeSessionId: '',
    cardHasNativeVideo: false,
    cardLastRecordedBlob: null,
    cardLastRecordedFilename: '',
    recordingTarget: 'reel', // 'reel' | 'card' | 'wrapped'
    // Wrapped (연간/월간 결산 릴스) options
    wrapped: {
      theme: 'popin', // 'popin' (2번 팝인 결산) | 'drone' (1번 하늘 드론쇼)
      period: 'year', // 'year' | 'month'
      year: new Date().getFullYear(),
      skyHorizonPct: 56, // 드론쇼 하늘 경계선 %
      droneMood: 'twilight', // 'twilight' (노을 드론쇼) | 'night' (야경 네온) | 'original' (원본 하늘)
      autoSkyMask: true, // 하늘 영역 자동 분리 (사람·나무·땅은 색 유지 + 드론쇼 전경 가림)
      waterReflection: true, // 바다·호수 수면에 하늘·드론쇼 일렁임 반사
      showDroneCaption: false, // 하단 결산 자막 표시 (ON 시 피날레에서만 등장)
      droneIntroText: '', // 0~2초 밝은 오프닝 하늘 문구 (선택 입력)
      bgType: 'preset', // 'preset' | 'image' | 'video'
      bgImg: null,
      bgVideo: null,
      bgVideoUrl: null,
      loadingYear: false,
      progress: 0.58,
      isPlaying: false,
      isRecording: false,
      recordElapsed: 0,
      rafId: null,
      lastFrameTs: 0,
      nativeSessionId: '',
      hasNativeVideo: false,
      lastRecordedBlob: null,
      lastRecordedFilename: ''
    },
    // Reel studio options
    mapMode: 'roadmap', // 'roadmap' | 'satellite' | 'dark'
    cameraMode: 'follow', // 'follow' (드론 추적) | 'fly3d' (3D 비행) | 'full' (전체)
    reelTheme: 'pace', // 'pace' (삼성헬스/영상 스타일 페이스 컬러) | 'energy' (꿀런 오렌지)
    instaSafeArea: true, // 인스타 스토리/릴스 상·하단 가림 방지 안전 여백
    speed: 1, // 0.75 | 1 | 1.5 | 2
    progress: 0.72, // 0..1 preview position
    showStatsEditor: false,
    showElevationGraph: true,
    showReelMascot: true,
    reelMascot: {
      scale: 1.0,
      dx: 0,
      dy: 0,
      editMode: false,
      dragging: false,
      rect: null
    },
    reelAnimTimeSec: 1.55,
    isPlaying: false,
    isRecording: false,
    recordElapsed: 0,
    lastRecordedBlob: null,
    lastRecordedFilename: '',
    hasNativeReelVideo: false,
    nativeReelSessionId: '',
    rafId: null,
    lastFrameTs: 0,
    finaleHoldMs: 0,
    recorder: null,
    recordedChunks: [],
    tileStatus: 'idle', // 'idle' | 'loading' | 'ready' | 'fallback'
    // Custom reel GPS override (GPX import or Geolocation)
    customTrack: null, // { track, label, source: 'gpx'|'geo', distanceKm }
    geoLoading: false,
    // Feed UI
    feedTag: '#완충러닝',
    feedDraft: '',
    openCommentPostIds: new Set(),
    // Caches
    mascotCache: new Map(),
    atlasCache: new Map(),
    tileCache: new Map(),
    fallbackMapCache: new Map(),
    initialized: false,
    eventsBound: false
  };

  // ---------------------------------------------------------------------------
  // Utility helpers
  // ---------------------------------------------------------------------------
  function getRG() {
    return window.RG || null;
  }

  function toast(msg) {
    const RG = getRG();
    if (RG && typeof RG.toast === 'function') {
      RG.toast(msg);
      return;
    }
    let el = document.getElementById('rg-sns-fallback-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'rg-sns-fallback-toast';
      el.style.cssText =
        'position:fixed;bottom:84px;left:50%;transform:translateX(-50%);background:#111827;color:#fff;padding:10px 18px;border-radius:999px;font-size:13px;font-weight:600;z-index:99999;box-shadow:0 8px 24px rgba(0,0,0,.35);transition:opacity .2s;';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.style.opacity = '1';
    clearTimeout(el._t);
    el._t = setTimeout(() => {
      el.style.opacity = '0';
    }, 2400);
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - clamp(t, 0, 1), 3);
  }

  function easeOutBack(t) {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    const x = clamp(t, 0, 1);
    return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
  }

  function parsePaceToSec(val) {
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      return val > 30 ? val : val * 60;
    }
    if (typeof val === 'string') {
      const m = val.match(/(\d+)\s*[':분]\s*(\d{1,2})/);
      if (m) return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
      const num = parseFloat(val);
      if (Number.isFinite(num) && num > 0) return num > 30 ? num : num * 60;
    }
    return 332; // default 5'32"
  }

  function parseDurationToSec(val, distanceKm, avgPaceSec) {
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      return val;
    }
    if (typeof val === 'string') {
      const parts = val.trim().split(':').map((n) => parseInt(n, 10));
      if (parts.every((n) => Number.isFinite(n))) {
        if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
        if (parts.length === 2) return parts[0] * 60 + parts[1];
      }
    }
    return Math.round((distanceKm || 7) * (avgPaceSec || 332));
  }

  function formatDuration(sec) {
    const s = Math.max(0, Math.round(sec || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return h > 0 ? `${h}:${pad(m)}:${pad(r)}` : `${pad(m)}:${pad(r)}`;
  }

  function formatPace(sec) {
    const s = Math.max(120, Math.min(900, Math.round(sec || 330)));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}'${String(r).padStart(2, '0')}"`;
  }

  function formatDateDot(dateInput) {
    const d = parseDateSafe(dateInput);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
  }

  function formatDateKoreanLong(dateInput, timeStr) {
    const d = parseDateSafe(dateInput);
    const days = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];
    let timeText = timeStr;
    if (!timeText) {
      const h = d.getHours();
      const m = String(d.getMinutes()).padStart(2, '0');
      const ampm = h < 12 ? '오전' : '오후';
      const h12 = h % 12 === 0 ? 12 : h % 12;
      timeText = `${ampm} ${h12}:${m}`;
    }
    return `${d.getMonth() + 1}월 ${d.getDate()}일 ${days[d.getDay()]} ${timeText}`;
  }

  function parseDateSafe(val) {
    if (val instanceof Date && !Number.isNaN(val.getTime())) return val;
    if (typeof val === 'string' && val.trim()) {
      const s = val.trim();
      // ISO 날짜시간 문자열(예: 2026-12-06T07:45:00.000Z)의 '.000Z'를 망가뜨리지 않도록 바로 파싱!
      if (s.includes('T')) {
        const isoDate = new Date(s);
        if (!Number.isNaN(isoDate.getTime())) return isoDate;
      }
      // YYYY-MM-DD 또는 YYYY.MM.DD -> 로컬 날짜로 안전 파싱
      const m = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
      if (m) {
        return new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10), 9, 0, 0);
      }
      const parsed = new Date(s);
      if (!Number.isNaN(parsed.getTime())) return parsed;
    }
    return new Date();
  }

  function computeDDay(dateStr) {
    if (!dateStr) return 'D-30';
    const target = parseDateSafe(dateStr);
    const now = new Date();
    const t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const t1 = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();
    const diff = Math.round((t1 - t0) / 86400000);
    if (diff === 0) return 'D-DAY';
    return diff > 0 ? `D-${diff}` : `D+${Math.abs(diff)}`;
  }

  function haversineKm(lat1, lng1, lat2, lng2) {
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLng = ((lng2 - lng1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLng / 2) *
        Math.sin(dLng / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  // ---------------------------------------------------------------------------
  // Data normalization (works cleanly with core.js & standalone fallback)
  // ---------------------------------------------------------------------------
  function synthesizeTrack(distanceKm, seedIdx) {
    // Realistic Sincheon / Daegu Buk-gu riverside scenic loop
    const baseLat = seedIdx % 2 === 0 ? 35.8915 : 37.5262; // Daegu Sincheon or Seoul Han River
    const baseLng = seedIdx % 2 === 0 ? 128.6042 : 127.0324;
    const pts = [];
    const totalPts = Math.max(48, Math.min(140, Math.round((distanceKm || 7) * 14)));
    // Approximate radius scaling so route looks realistic on satellite tiles
    const span = clamp((distanceKm || 7) * 0.0022, 0.008, 0.032);
    for (let i = 0; i <= totalPts; i++) {
      const t = i / totalPts;
      // River-side out-and-back / organic loop curve
      const angle = t * Math.PI * 1.88 - 0.4;
      const wobble = Math.sin(t * Math.PI * 5) * span * 0.14;
      const lat = baseLat + Math.sin(angle) * span * 0.72 + wobble * 0.4;
      const lng = baseLng + Math.cos(angle) * span * 1.05 + Math.cos(t * Math.PI * 3) * span * 0.12;
      const ele = 42 + Math.sin(t * Math.PI * 2.5) * 6 + Math.cos(t * 9) * 1.5;
      pts.push({ lat, lng, ele, t: Math.round(t * 1000) });
    }
    return pts;
  }

  function synthesizeSplits(distanceKm, avgPaceSec, avgHr) {
    const count = Math.max(1, Math.ceil(distanceKm || 5));
    const splits = [];
    for (let i = 0; i < count; i++) {
      const progress = count > 1 ? i / (count - 1) : 0.5;
      // Realistic slight negative split with natural variation
      const wave = Math.sin(i * 1.7 + 0.5) * 7;
      const trend = (0.5 - progress) * 14;
      const paceSec = Math.round(clamp(avgPaceSec + trend + wave, avgPaceSec - 28, avgPaceSec + 28));
      const hr = Math.round(clamp((avgHr || 146) - 10 + progress * 22 + Math.sin(i * 2.1) * 3, 115, 192));
      splits.push({ km: i + 1, paceSec, hr });
    }
    return splits;
  }

  function computeAiScore(w, splits) {
    let score = 88;
    const hr = w.avgHr || 145;
    const cad = w.cadence || 174;
    if (hr >= 128 && hr <= 158) score += 5;
    else if (hr > 175) score -= 4;
    if (cad >= 170 && cad <= 186) score += 4;
    else if (cad < 162) score -= 3;
    if (splits && splits.length >= 3) {
      const half = Math.floor(splits.length / 2);
      const firstAvg = splits.slice(0, half).reduce((a, b) => a + b.paceSec, 0) / half;
      const secondAvg = splits.slice(half).reduce((a, b) => a + b.paceSec, 0) / (splits.length - half);
      if (secondAvg <= firstAvg + 4) score += 3;
    }
    return clamp(Math.round(score), 72, 100);
  }

  function resolveShoeName(raw) {
    const RG = getRG();
    const shoes = RG?.state?.shoes || [];
    if (raw.shoeId && Array.isArray(shoes)) {
      const found = shoes.find((s) => s.id === raw.shoeId);
      if (found) return found.model || found.name || `${found.brand || ''} ${found.model || ''}`.trim();
    }
    if (raw.shoeName) return raw.shoeName;
    if (raw.shoe && typeof raw.shoe === 'string') return raw.shoe;
    if (raw.shoe && typeof raw.shoe === 'object') return raw.shoe.model || raw.shoe.name || '';
    const def = Array.isArray(shoes) ? shoes.find((s) => s.isDefault) || shoes[0] : null;
    return def ? (def.model || def.name || '') : '미지정';
  }

  function isValidCoord(lat, lng) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
    // Reject [0, 0] null-island dummy coordinates
    if (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001) return false;
    return true;
  }

  function normalizeTrackWithMeta(rawTrack) {
    if (Array.isArray(rawTrack) && rawTrack.length >= 2) {
      const mapped = rawTrack
        .map((p, idx) => {
          if (!p) return null;
          if (Array.isArray(p) && p.length >= 2) {
            const lat = Number(p[0]);
            const lng = Number(p[1]);
            if (!isValidCoord(lat, lng)) return null;
            return { lat, lng, ele: Number(p[2] || 0), t: idx, hr: 0, paceSec: 0 };
          }
          if (typeof p === 'object') {
            const lat = Number(p.lat ?? p.latitude);
            const lng = Number(p.lng ?? p.lon ?? p.longitude);
            if (!isValidCoord(lat, lng)) return null;
            return {
              lat,
              lng,
              ele: Number(p.ele ?? p.elevation ?? 0),
              t: Number(p.t ?? idx),
              hr: Number(p.hr ?? p.heartRate ?? 0) || 0,
              paceSec: Number(p.paceSec ?? 0) || 0
            };
          }
          return null;
        })
        .filter(Boolean);
      if (mapped.length >= 2) {
        return { track: mapped, isReal: true };
      }
    }
    return { track: [], isReal: false };
  }

  function synthesizeTrackAround(centerLat, centerLng, distanceKm) {
    const pts = [];
    const totalPts = Math.max(48, Math.min(140, Math.round((distanceKm || 7) * 14)));
    const span = clamp((distanceKm || 7) * 0.0018, 0.006, 0.028);
    for (let i = 0; i <= totalPts; i++) {
      const t = i / totalPts;
      const angle = t * Math.PI * 1.92 - 0.35;
      const wobble = Math.sin(t * Math.PI * 4) * span * 0.14;
      const lat = centerLat + Math.sin(angle) * span * 0.72 + wobble * 0.4;
      const lng = centerLng + Math.cos(angle) * span * 0.95 + Math.cos(t * Math.PI * 3) * span * 0.1;
      pts.push({ lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)), ele: 35, t: Math.round(t * 1000) });
    }
    return pts;
  }

  function parseGpxToTrack(xmlText) {
    try {
      const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
      const trkpts = Array.from(doc.querySelectorAll('trkpt, rtept'));
      const pts = [];
      let totalKm = 0;
      trkpts.forEach((el, idx) => {
        const lat = parseFloat(el.getAttribute('lat'));
        const lng = parseFloat(el.getAttribute('lon'));
        if (!isValidCoord(lat, lng)) return;
        const eleEl = el.querySelector('ele');
        const ele = eleEl ? parseFloat(eleEl.textContent) || 30 : 30;
        if (pts.length > 0) {
          const prev = pts[pts.length - 1];
          totalKm += haversineKm(prev.lat, prev.lng, lat, lng);
        }
        pts.push({ lat, lng, ele, t: idx });
      });
      if (pts.length < 2) return null;
      const nameEl = doc.querySelector('trk > name, metadata > name');
      const name = nameEl && nameEl.textContent ? nameEl.textContent.trim() : 'GPX 실측 코스';
      return {
        track: pts,
        distanceKm: totalKm > 0.05 ? Number(totalKm.toFixed(2)) : null,
        label: name
      };
    } catch (e) {
      return null;
    }
  }

  function normalizeSplits(rawSplits, distanceKm, avgPaceSec, avgHr) {
    if (Array.isArray(rawSplits) && rawSplits.length >= 1) {
      const mapped = rawSplits
        .map((sp, idx) => {
          const paceSec = parsePaceToSec(sp.paceSec ?? sp.pace ?? sp.timeSec ?? sp.seconds ?? avgPaceSec);
          const distKm = sp.distKm != null && Number(sp.distKm) > 0 ? Number(sp.distKm) : 1;
          const hr = Number(sp.hr ?? sp.avgHr ?? sp.heartRate ?? 0) || Math.round((avgHr || 146) - 6 + idx * 2.2);
          const eleDiff = Number(sp.eleDiff ?? 0) || 0;
          return { km: Number(sp.km ?? idx + 1), distKm, paceSec, hr, eleDiff };
        })
        .filter((s) => Number.isFinite(s.paceSec));
      if (mapped.length >= 1) return mapped;
    }
    return synthesizeSplits(distanceKm, avgPaceSec, avgHr);
  }

  function parseDateWithTime(dateVal, startTimeStr) {
    const base = parseDateSafe(dateVal);
    if (typeof startTimeStr === 'string') {
      const m = startTimeStr.trim().match(/^(\d{1,2}):(\d{2})/);
      if (m) {
        base.setHours(parseInt(m[1], 10), parseInt(m[2], 10), 0, 0);
      }
    }
    return base;
  }

  function formatTimeKorean(dateObj) {
    const h = dateObj.getHours();
    const m = String(dateObj.getMinutes()).padStart(2, '0');
    const ampm = h < 12 ? '오전' : '오후';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${ampm} ${h12}:${m}`;
  }

  function getWorkouts() {
    const RG = getRG();
    const rawList = RG?.state?.workouts;
    if (!Array.isArray(rawList) || rawList.length === 0) {
      return [];
    }
    return rawList.map((w, idx) => {
      const distance = Number(w.distance ?? w.distanceKm ?? w.km ?? 0) || 0;
      const avgPaceSec = w.avgPaceSec
        ? Number(w.avgPaceSec)
        : w.avgPace || w.pace
        ? parsePaceToSec(w.avgPace || w.pace)
        : w.durationSec || w.duration
        ? Math.round(parseDurationToSec(w.durationSec ?? w.duration, distance || 1, 330) / Math.max(0.1, distance || 1))
        : 330;
      const durationSec = parseDurationToSec(w.durationSec ?? w.duration ?? w.movingTime, distance || 1, avgPaceSec);
      const avgHr = Number(w.avgHr ?? w.avgHeartRate ?? w.heartRate ?? w.hr ?? 0) || 0;
      const cadence = Number(w.cadence ?? w.avgCadence ?? w.spm ?? 0) || 0;
      const elevationGain = Number(w.elevationGain ?? w.elevation ?? w.elevGain ?? w.ascent ?? 0);
      const calories = Number(w.calories ?? w.kcal ?? Math.round(distance * 65)) || Math.round(distance * 65);
      const splits = normalizeSplits(w.splits, distance || 1, avgPaceSec, avgHr);
      const rawGps = w.gpsTrack || w.route || w.routePoints || w.gps || w.track || w.coords;
      const trackMeta = normalizeTrackWithMeta(rawGps);
      const gpsTrack = trackMeta.track;
      const gpsSource = trackMeta.isReal ? 'real' : 'none';
      const aiScore = Number(w.aiScore ?? w.score ?? 0) || computeAiScore({ avgHr: avgHr || 150, cadence: cadence || 174 }, splits);

      const dateObj = parseDateWithTime(w.date, w.startTime || w.time);
      const hour = dateObj.getHours();
      const timeOfDay =
        w.timeOfDay || (hour < 11 ? '오전 러닝' : hour < 17 ? '오후 러닝' : '야간 러닝');

      return {
        id: w.id || `w-${idx}`,
        source: w.source || '',
        hcSessionId: w.hcSessionId || null,
        routeNeedsConsent: Boolean(w.routeNeedsConsent),
        title: w.title || w.name || `${distance.toFixed(2)}km 러닝`,
        customLabel: w.customLabel || '',
        date: dateObj.toISOString(),
        rawDate: w.date || '',
        timeLabel: w.timeLabel || formatTimeKorean(dateObj),
        timeOfDay,
        distance,
        durationSec,
        avgPaceSec,
        avgHr,
        cadence,
        elevationGain: Number.isFinite(elevationGain) ? Math.round(elevationGain) : 0,
        calories,
        location: w.location || w.place || w.city || (trackMeta.isReal ? 'GPS 야외 코스' : (w.sourceName || '러닝 기록')),
        weather: w.weather || '',
        shoeName: resolveShoeName(w),
        aiScore,
        splits,
        gpsTrack,
        gpsSource
      };
    });
  }

  function getSelectedWorkout() {
    const list = getWorkouts();
    if (!list.length) return null;
    if (ui.selectedWorkoutIdx >= list.length) ui.selectedWorkoutIdx = 0;
    const base = list[ui.selectedWorkoutIdx] || list[0];
    if (ui.subMode === 'reel' && ui.customTrack && Array.isArray(ui.customTrack.track) && ui.customTrack.track.length >= 2) {
      return Object.assign({}, base, {
        gpsTrack: ui.customTrack.track,
        gpsSource: ui.customTrack.source,
        location: ui.customTrack.label || base.location,
        distance: ui.customTrack.distanceKm || base.distance
      });
    }
    return base;
  }

  function getPrimaryGoal() {
    const RG = getRG();
    const g = RG?.state?.primaryGoal || RG?.state?.goals?.[0];
    if (g && (g.name || g.title)) {
      const name = g.name || g.title;
      const dist = g.distance || g.dist || '';
      const date = g.date || '';
      return {
        name,
        dist,
        date,
        dDay: date ? computeDDay(date) : ''
      };
    }
    return {
      name: 'KKULRUN',
      dist: '',
      date: '',
      dDay: ''
    };
  }

  function getProfileNickname() {
    const RG = getRG();
    const p = RG?.state?.profile;
    return (p && (p.nickname || p.name)) || '꿀런 러너';
  }

  function getMascotPath(key) {
    const RG = getRG();
    if (RG && typeof RG.mascot === 'function') return RG.mascot(key);
    if (window.RG_MASCOTS && window.RG_MASCOTS[key]) return window.RG_MASCOTS[key];
    return `assets/mascots/${key}.png`;
  }

  const CELEBRATION_ATLAS_SPEC = {
    siuuu: { src: 'assets/mascots/anim_siuuu.png', cols: 10, rows: 6, frames: 60, startFrame: 6, playDur: 3.6, holdDur: 1.3 },
    slide: { src: 'assets/mascots/anim_slide.png', cols: 10, rows: 6, frames: 60, startFrame: 7, playDur: 3.55, holdDur: 1.35 },
    bounce: { src: 'assets/mascots/anim_snap.png', cols: 10, rows: 6, frames: 60, startFrame: 6, playDur: 3.6, holdDur: 1.3 }
  };

  function loadCelebrationAtlas(animKey, onLoaded) {
    const spec = CELEBRATION_ATLAS_SPEC[animKey];
    if (!spec) return null;
    const cached = ui.atlasCache.get(animKey);
    if (cached) {
      if (cached.ready) return cached;
      if (!cached.failed && onLoaded) cached.callbacks.push(onLoaded);
      return null;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const entry = { img, spec, ready: false, failed: false, callbacks: onLoaded ? [onLoaded] : [] };
    ui.atlasCache.set(animKey, entry);
    img.onload = () => {
      entry.ready = true;
      const cbs = entry.callbacks.splice(0);
      cbs.forEach((cb) => {
        try { cb(entry); } catch (e) {}
      });
    };
    img.onerror = () => {
      entry.failed = true;
      entry.callbacks.length = 0;
    };
    img.src = spec.src;
    return null;
  }

  function ensureCelebrationAtlasLoaded(animKey) {
    return new Promise((resolve) => {
      const spec = CELEBRATION_ATLAS_SPEC[animKey];
      if (!spec) { resolve(null); return; }
      const existing = loadCelebrationAtlas(animKey, (entry) => resolve(entry));
      if (existing && existing.ready) {
        resolve(existing);
        return;
      }
      // 4초 타임아웃 폴백
      setTimeout(() => resolve(ui.atlasCache.get(animKey) || null), 4000);
    });
  }

  function loadMascotImage(key, onLoaded) {
    const src = getMascotPath(key);
    const cached = ui.mascotCache.get(src);
    if (cached) {
      if (cached.ready) return cached.img;
      if (!cached.failed && onLoaded) cached.callbacks.push(onLoaded);
      return null;
    }
    const img = new Image();
    const entry = { img, ready: false, failed: false, callbacks: onLoaded ? [onLoaded] : [] };
    ui.mascotCache.set(src, entry);
    img.onload = () => {
      entry.ready = true;
      const cbs = entry.callbacks.splice(0);
      cbs.forEach((cb) => {
        try {
          cb(img);
        } catch (e) {}
      });
    };
    img.onerror = () => {
      entry.failed = true;
      entry.callbacks.length = 0;
    };
    img.src = src;
    return null;
  }

  // ---------------------------------------------------------------------------
  // Default Crew Feed (privacy-safe: never includes weight/height/age!)
  // ---------------------------------------------------------------------------
  function ensureFeedData() {
    const RG = getRG();
    if (!RG || !RG.state) return [];
    if (!Array.isArray(RG.state.feed)) {
      RG.state.feed = [];
    }
    const palette = ['#FC4C02', '#F59E0B', '#0EA5E9', '#10B981', '#8B5CF6'];
    RG.state.feed = RG.state.feed.map((p, idx) => {
      const paceSec = p.avgPaceSec || (p.avgPace ? parsePaceToSec(p.avgPace) : p.pace ? parsePaceToSec(p.pace) : 330);
      const dist = Number(p.distance ?? p.distanceKm ?? 5.0) || 5.0;
      const durSec = p.durationSec || Math.round(dist * paceSec);
      return {
        id: p.id || `feed-${idx}`,
        author: p.author || p.user || p.nickname || '러너',
        avatarColor: p.avatarColor || palette[idx % palette.length],
        timeAgo: p.timeAgo || p.time || (p.date ? formatDateDot(p.date) : '방금 전'),
        location: p.location || '대한민국',
        distance: dist,
        pace: p.pace || formatPace(paceSec),
        duration: p.duration || formatDuration(durSec),
        shoe: p.shoe || p.shoeName || '미지정',
        aiScore: Number(p.aiScore ?? p.score ?? 92) || 92,
        tag: p.tag || (p.badge ? `#${String(p.badge).replace(/^#/, '')}` : '#오운완'),
        comment: p.comment || p.text || p.caption || '오늘도 완충 러닝 완료!',
        cheers: Number(p.cheers ?? p.likes ?? 0) || 0,
        energies: Number(p.energies ?? p.bolts ?? 0) || 0,
        likedFire: Boolean(p.likedFire ?? p.cheered),
        likedBolt: Boolean(p.likedBolt ?? p.bolted),
        routeSeed: p.routeSeed ?? idx + 1,
        gpsTrack: Array.isArray(p.gpsTrack) ? p.gpsTrack : null,
        comments: Array.isArray(p.comments)
          ? p.comments.map((c) => ({
              author: c.author || '러너',
              text: c.text || '',
              time: c.time || ''
            }))
          : []
      };
    });
    return RG.state.feed;
  }

  // ---------------------------------------------------------------------------
  // Canvas Drawing Primitives
  // ---------------------------------------------------------------------------
  function roundRectPath(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function drawLightningIcon(ctx, x, y, size) {
    // KKULRUN clean orange accent camera-dot badge (no lightning/battery icon)
    ctx.save();
    const g = ctx.createLinearGradient(x, y, x + size, y + size);
    g.addColorStop(0, '#FF8A3D');
    g.addColorStop(1, '#FC4C02');
    roundRectPath(ctx, x, y, size, size, size * 0.3);
    ctx.fillStyle = g;
    ctx.fill();

    // Cute minimalist KKULRUN pig-snout / twin-dot emblem
    const cx = x + size * 0.5;
    const cy = y + size * 0.52;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.beginPath();
    ctx.ellipse(cx, cy, size * 0.30, size * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#FC4C02';
    ctx.beginPath();
    ctx.ellipse(cx - size * 0.10, cy, size * 0.055, size * 0.085, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + size * 0.10, cy, size * 0.055, size * 0.085, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawFallbackMascotVector(ctx, cx, cy, h) {
    ctx.save();
    // Soft KKULRUN orange circular mascot emblem fallback (no battery icon)
    const r = h * 0.36;
    const aura = ctx.createRadialGradient(cx, cy, r * 0.15, cx, cy, r * 1.45);
    aura.addColorStop(0, 'rgba(252,76,2,0.42)');
    aura.addColorStop(1, 'rgba(252,76,2,0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.45, 0, Math.PI * 2);
    ctx.fill();

    const bodyGrad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    bodyGrad.addColorStop(0, '#FF9A52');
    bodyGrad.addColorStop(1, '#FC4C02');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Cute snout & camera-snap accent
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.ellipse(cx, cy + r * 0.06, r * 0.46, r * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FC4C02';
    ctx.beginPath();
    ctx.ellipse(cx - r * 0.16, cy + r * 0.06, r * 0.09, r * 0.14, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + r * 0.16, cy + r * 0.06, r * 0.09, r * 0.14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRouteVector(ctx, track, box, strokeColor, glowColor, lineWidth) {
    if (!track || track.length < 2) return;
    let minLat = Infinity,
      maxLat = -Infinity,
      minLng = Infinity,
      maxLng = -Infinity;
    for (const p of track) {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lng < minLng) minLng = p.lng;
      if (p.lng > maxLng) maxLng = p.lng;
    }
    const latSpan = Math.max(0.0005, maxLat - minLat);
    const lngSpan = Math.max(0.0005, maxLng - minLng);
    const cosLat = Math.cos(((minLat + maxLat) / 2) * (Math.PI / 180));
    const adjLngSpan = lngSpan * cosLat;

    const scale = Math.min(box.w / adjLngSpan, box.h / latSpan);
    const drawW = adjLngSpan * scale;
    const drawH = latSpan * scale;
    const offX = box.x + (box.w - drawW) / 2;
    const offY = box.y + (box.h - drawH) / 2;

    const pts = track.map((p) => ({
      x: offX + (p.lng - minLng) * cosLat * scale,
      y: offY + (maxLat - p.lat) * scale
    }));

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (glowColor) {
      ctx.beginPath();
      pts.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
      ctx.strokeStyle = glowColor;
      ctx.lineWidth = lineWidth * 2.4;
      ctx.stroke();
    }

    ctx.beginPath();
    pts.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = lineWidth;
    ctx.stroke();

    // Start & end dots
    const first = pts[0];
    const last = pts[pts.length - 1];
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(first.x, first.y, lineWidth * 0.9, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = strokeColor;
    ctx.beginPath();
    ctx.arc(last.x, last.y, lineWidth * 1.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // MODE 1: CARD STUDIO CANVAS RENDERER (9:16 Story 1080x1920 / 4:5 Feed 1080x1350)
  // ---------------------------------------------------------------------------
  function getCardDims() {
    if (ui.cardAspect === 'feed') {
      return {
        w: CARD_W,
        h: CARD_H,
        isStory: false,
        ratioClass: 'card-ratio',
        encW: 768,
        encH: 960,
        label: '4:5'
      };
    }
    return {
      w: CARD_W,
      h: CARD_STORY_H,
      isStory: true,
      ratioClass: 'reel-ratio',
      encW: 720,
      encH: 1280,
      label: '9:16'
    };
  }

  function buildCardMetrics(workout) {
    const items = [
      { label: '운동 시간', value: formatDuration(workout.durationSec), unit: '' },
      { label: '평균 페이스', value: formatPace(workout.avgPaceSec), unit: '/km' }
    ];
    if (ui.toggles.hr) {
      items.push({ label: '평균 심박수', value: workout.avgHr ? String(workout.avgHr) : '-', unit: workout.avgHr ? 'bpm' : '' });
    }
    if (ui.toggles.cadence) {
      items.push({ label: '케이던스', value: workout.cadence ? String(workout.cadence) : '-', unit: workout.cadence ? 'spm' : '' });
    }
    items.push({ label: '누적 상승고도', value: `+${workout.elevationGain}`, unit: 'm' });
    if (ui.toggles.shoe) {
      items.push({ label: '착용 러닝화', value: workout.shoeName, unit: '', isText: true });
    }
    return items;
  }

  function drawFourPointStar(ctx, x, y, r, color, alpha) {
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4;
      const rad = i % 2 === 0 ? r : r * 0.28;
      const px = x + Math.cos(ang) * rad;
      const py = y + Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawCelebrationBadge(ctx, text, cx, y, scale, alpha, accentColor) {
    if (alpha <= 0.02 || scale <= 0.05) return;
    ctx.save();
    ctx.translate(cx, y);
    ctx.scale(scale, scale);
    ctx.globalAlpha = clamp(alpha, 0, 1);
    const fontSize = Math.max(18, Math.round(scale >= 1 ? 30 : 30));
    ctx.font = `900 ${fontSize}px "Montserrat", "Pretendard", sans-serif`;
    const tw = ctx.measureText(text).width;
    const bw = tw + 34;
    const bh = 46;
    roundRectPath(ctx, -bw / 2, -bh / 2, bw, bh, 23);
    ctx.fillStyle = accentColor || '#FC4C02';
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 14;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, 1);
    ctx.restore();
  }

  function drawAnimatedMascotSticker(ctx, opts) {
    const anim = opts.anim || 'none';
    const tSec = Number.isFinite(opts.timeSec) ? opts.timeSec : 0;
    const onLoad = opts.onImageLoad || null;
    const baseH = opts.baseH || 300;
    const scale = clamp(Number(opts.scale) || 1, 0.45, 1.75);
    const drawH = baseH * scale;
    const drawW = drawH;
    const boundsW = opts.boundsW || CARD_W;
    const boundsH = opts.boundsH || CARD_H;
    const cx = clamp(opts.cx, drawW * 0.25, boundsW - drawW * 0.25);
    const cy = clamp(opts.cy, drawH * 0.25, boundsH - drawH * 0.25);
    const freezeForDrag = Boolean(opts.freezeForDrag);

    // 1) 진짜 3D 세레머니 영상(60프레임 투명 아틀라스) 우선 재생!
    if (anim !== 'none' && CELEBRATION_ATLAS_SPEC[anim]) {
      const atlasEntry = loadCelebrationAtlas(anim, onLoad);
      if (atlasEntry && atlasEntry.ready && atlasEntry.img && atlasEntry.img.naturalWidth > 0) {
        const sp = atlasEntry.spec;
        const startF = sp.startFrame || 0;
        const activeCount = Math.max(1, sp.frames - startF);
        const cycle = sp.playDur + sp.holdDur; // 초반 정지 컷 제거 후 약 3.6초 자연 질주+세레머니 + 1.3초 피니시 유지
        const localT = ((tSec % cycle) + cycle) % cycle;
        let frameIdx = sp.frames - 1;
        if (!freezeForDrag) {
          frameIdx = localT < sp.playDur
            ? Math.min(sp.frames - 1, startF + Math.floor((localT / sp.playDur) * activeCount))
            : sp.frames - 1;
        }
        const cellW = atlasEntry.img.naturalWidth / sp.cols;
        const cellH = atlasEntry.img.naturalHeight / sp.rows;
        const col = frameIdx % sp.cols;
        const row = Math.floor(frameIdx / sp.cols);

        // 16:9 중앙 크롭 비율 보정 + 멀리서 이미 달리는 상태로 자연스럽게 등장·루프 페이드!
        const isWideSiuuu = anim === 'siuuu';
        const baseScaleMul = isWideSiuuu ? 1.38 : 1.16;
        const startDepth = isWideSiuuu ? 0.68 : 0.40;
        let depthScale = 1.0;
        let depthOffsetY = 0;
        let depthAlpha = 1.0;
        if (!freezeForDrag) {
          const approachDur = 1.95;
          if (localT < approachDur) {
            const u = clamp(localT / approachDur, 0, 1);
            const persp = Math.pow(u, 1.3);
            depthScale = startDepth + (1.0 - startDepth) * persp;
            depthOffsetY = -drawH * (isWideSiuuu ? 0.12 : 0.20) * (1 - persp);
          }
          // 시작 시 부드럽게 페이드인(0.32초), 루프 끝날 때 부드럽게 페이드아웃(0.28초)
          if (localT < 0.32) {
            depthAlpha = easeOutCubic(localT / 0.32);
          } else if (localT > cycle - 0.28) {
            depthAlpha = clamp((cycle - localT) / 0.28, 0, 1);
          }
        }

        const renderH = drawH * baseScaleMul * depthScale;
        const renderW = drawW * baseScaleMul * depthScale;
        const rx = cx - renderW / 2;
        const ry = cy + depthOffsetY - renderH / 2;

        ctx.save();
        if (depthAlpha < 0.99) {
          ctx.globalAlpha = depthAlpha;
        }
        if (opts.shadowColor && opts.shadowBlur > 0) {
          ctx.shadowColor = opts.shadowColor;
          ctx.shadowBlur = opts.shadowBlur * depthScale;
        }
        ctx.drawImage(
          atlasEntry.img,
          col * cellW,
          row * cellH,
          cellW,
          cellH,
          rx,
          ry,
          renderW,
          renderH
        );
        ctx.restore();

        return { x: cx - drawW / 2, y: cy - drawH / 2, w: drawW, h: drawH };
      }
    }

    // 2) 정지 모드('none') 또는 3D 아틀라스 로딩 중(첫 0.1초) 깔끔한 정지 스티커 폴백
    const fallbackKey = anim === 'siuuu' ? 'siuuu' : anim === 'slide' ? 'slide' : 'sns';
    const activeImg = loadMascotImage(fallbackKey, onLoad) || loadMascotImage('sns', onLoad);
    const x = cx - drawW / 2;
    const y = cy - drawH / 2;

    if (opts.withFloorShadow) {
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.34)';
      ctx.beginPath();
      ctx.ellipse(cx, y + drawH - 4, drawW * 0.27, Math.max(7, drawH * 0.032), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    if (activeImg) {
      ctx.save();
      if (opts.shadowColor && opts.shadowBlur > 0) {
        ctx.shadowColor = opts.shadowColor;
        ctx.shadowBlur = opts.shadowBlur;
      }
      ctx.drawImage(activeImg, x, y, drawW, drawH);
      ctx.restore();
    } else {
      drawFallbackMascotVector(ctx, cx, cy, drawH * 0.78);
    }

    return { x, y, w: drawW, h: drawH };
  }

  function drawCardMascotSticker(ctx, mascotImg, defaultCx, defaultCy, baseH, shadowColor, shadowBlur, withFloorShadow) {
    const dims = getCardDims();
    const tf = ui.cardMascot || { scale: 1, dx: 0, dy: 0, editMode: false, dragging: false };
    const rect = drawAnimatedMascotSticker(ctx, {
      cx: defaultCx + (Number(tf.dx) || 0),
      cy: defaultCy + (Number(tf.dy) || 0),
      baseH,
      scale: Number(tf.scale) || 1,
      anim: ui.mascotAnim || 'none',
      timeSec: ui.cardAnimTimeSec,
      shadowColor,
      shadowBlur,
      withFloorShadow,
      boundsW: dims.w,
      boundsH: dims.h,
      freezeForDrag: Boolean(tf.dragging),
      onImageLoad: () => {
        if (ui.subMode === 'card' && !ui.cardIsRecording) renderCardCanvas();
      }
    });

    if (ui.cardMascot) {
      ui.cardMascot.rect = rect;
    }

    // 편집 모드(버튼 눌렀을 때만)일 때 점선 프레임 표시 (저장/녹화 시 숨김)
    if (tf.editMode && !ui.cardIsRecording) {
      ctx.save();
      ctx.strokeStyle = tf.dragging ? '#FFD166' : 'rgba(252, 76, 2, 0.92)';
      ctx.lineWidth = tf.dragging ? 5 : 4;
      ctx.setLineDash([14, 10]);
      roundRectPath(ctx, rect.x - 10, rect.y - 10, rect.w + 20, rect.h + 20, 26);
      ctx.stroke();
      ctx.setLineDash([]);
      // 4 corners handle dots
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = '#FC4C02';
      ctx.lineWidth = 3;
      const corners = [
        [rect.x - 10, rect.y - 10],
        [rect.x + rect.w + 10, rect.y - 10],
        [rect.x - 10, rect.y + rect.h + 10],
        [rect.x + rect.w + 10, rect.y + rect.h + 10]
      ];
      corners.forEach(([hx, hy]) => {
        ctx.beginPath();
        ctx.arc(hx, hy, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });
      ctx.restore();
    }
  }

  function renderCardCanvas(customTimeSec) {
    const canvas = document.getElementById('rg-sns-card-canvas');
    if (!canvas) return;
    if (Number.isFinite(customTimeSec)) {
      ui.cardAnimTimeSec = customTimeSec;
    }
    const dims = getCardDims();
    if (canvas.width !== dims.w || canvas.height !== dims.h) {
      canvas.width = dims.w;
      canvas.height = dims.h;
    }
    const ctx = canvas.getContext('2d');
    const workout = getSelectedWorkout();
    if (!workout) return;
    const goal = getPrimaryGoal();
    const mascotImg = ui.toggles.mascot ? loadMascotImage('sns', () => renderCardCanvas()) : null;

    ctx.clearRect(0, 0, dims.w, dims.h);

    if (ui.template === 'mascot') {
      drawTemplateMascot(ctx, workout, goal, mascotImg);
    } else if (ui.template === 'photo') {
      drawTemplatePhoto(ctx, workout, goal, mascotImg);
    } else if (ui.template === 'poster') {
      drawTemplatePoster(ctx, workout, goal, mascotImg);
    } else {
      drawTemplateMinimal(ctx, workout, goal, mascotImg);
    }
  }

  function stopCardAnimation() {
    if (ui.cardAnimRafId) {
      cancelAnimationFrame(ui.cardAnimRafId);
      ui.cardAnimRafId = null;
    }
  }

  function startCardAnimation() {
    stopCardAnimation();
    const RG = getRG();
    const isOnSns = !RG || !RG.state || RG.state.activeTab === 'sns';
    if (!isOnSns || ui.subMode !== 'card' || !ui.toggles.mascot || ui.mascotAnim === 'none' || ui.cardIsRecording) {
      return;
    }
    const canvas = document.getElementById('rg-sns-card-canvas');
    if (!canvas) return;

    ui.cardAnimStartTs = performance.now() - (ui.cardAnimTimeSec || 0) * 1000;
    ui.cardAnimLastDrawTs = 0;

    const tick = (now) => {
      const RGNow = getRG();
      const stillOnSns = !RGNow || !RGNow.state || RGNow.state.activeTab === 'sns';
      if (!stillOnSns || ui.subMode !== 'card' || !ui.toggles.mascot || ui.mascotAnim === 'none' || ui.cardIsRecording) {
        ui.cardAnimRafId = null;
        return;
      }
      if (!document.hidden && now - ui.cardAnimLastDrawTs >= 32) {
        ui.cardAnimLastDrawTs = now;
        ui.cardAnimTimeSec = (now - ui.cardAnimStartTs) / 1000;
        renderCardCanvas();
      }
      ui.cardAnimRafId = requestAnimationFrame(tick);
    };
    ui.cardAnimRafId = requestAnimationFrame(tick);
  }

  // Template 1: 마스코트 찰칵 (Reference image faithful design, 9:16 Story & 4:5 Feed)
  function drawTemplateMascot(ctx, w, goal, mascotImg) {
    const { w: W, h: H, isStory } = getCardDims();
    // Deep navy gradient base
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#070B16');
    bg.addColorStop(0.55, '#0C1324');
    bg.addColorStop(1, '#13111C');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Ambient Strava orange glows (right side behind mascot & lower right)
    const g1Y = isStory ? 620 : 420;
    const g1 = ctx.createRadialGradient(840, g1Y, 40, 840, g1Y, isStory ? 540 : 460);
    g1.addColorStop(0, 'rgba(252, 92, 16, 0.34)');
    g1.addColorStop(0.55, 'rgba(252, 76, 2, 0.12)');
    g1.addColorStop(1, 'rgba(252, 76, 2, 0)');
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, W, H);

    const g2Y = isStory ? 1620 : 1180;
    const g2 = ctx.createRadialGradient(920, g2Y, 30, 920, g2Y, isStory ? 560 : 460);
    g2.addColorStop(0, 'rgba(252, 108, 28, 0.26)');
    g2.addColorStop(1, 'rgba(252, 76, 2, 0)');
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, W, H);

    // Top Header: Logo + Date pill (인스타 스토리 상단 UI 안전 여백 확보)
    const headerY = isStory ? 200 : 54;
    drawLightningIcon(ctx, 64, headerY, 58);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 34px "Montserrat", "Pretendard", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText('KKULRUN', 138, headerY + 30);

    // Right date pill
    const datePillText = `${formatDateDot(w.date)}  ·  ${w.timeOfDay}`;
    ctx.font = '600 26px "Pretendard", sans-serif';
    const pillW = Math.max(320, ctx.measureText(datePillText).width + 64);
    const pillX = W - 64 - pillW;
    roundRectPath(ctx, pillX, headerY, pillW, 58, 29);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#E2E8F0';
    ctx.textAlign = 'center';
    ctx.fillText(datePillText, pillX + pillW / 2, headerY + 30);

    // TARGET RACE D-Day Banner
    const bannerX = 64;
    const bannerY = isStory ? 304 : 148;
    const bannerW = W - 128;
    const bannerH = isStory ? 126 : 120;
    const bannerGrad = ctx.createLinearGradient(bannerX, bannerY, bannerX + bannerW, bannerY);
    bannerGrad.addColorStop(0, 'rgba(30, 26, 36, 0.85)');
    bannerGrad.addColorStop(0.55, 'rgba(72, 42, 24, 0.82)');
    bannerGrad.addColorStop(1, 'rgba(128, 66, 22, 0.88)');
    roundRectPath(ctx, bannerX, bannerY, bannerW, bannerH, 24);
    ctx.fillStyle = bannerGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(252, 126, 46, 0.62)';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#FDBA74';
    ctx.font = '700 22px "Montserrat", "Pretendard", sans-serif';
    ctx.fillText('TARGET RACE', bannerX + 34, bannerY + 40);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 38px "Pretendard", sans-serif';
    const raceTitle = goal.name.length > 18 ? goal.name.slice(0, 18) + '…' : goal.name;
    ctx.fillText(raceTitle, bannerX + 34, bannerY + (isStory ? 88 : 84));

    ctx.textAlign = 'right';
    ctx.fillStyle = '#FF7A1A';
    ctx.font = '900 62px "Montserrat", "Pretendard", sans-serif';
    ctx.fillText(goal.dDay, bannerX + bannerW - 36, bannerY + (isStory ? 68 : 66));

    // Hero Distance + Mascot section
    const heroLabelY = isStory ? 560 : 386;
    const heroDistY = isStory ? 726 : 540;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#FB923C';
    ctx.font = '700 28px "Montserrat", "Pretendard", sans-serif';
    ctx.fillText("TODAY'S RUN", 72, heroLabelY);

    const distStr = w.distance.toFixed(2);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = isStory ? '900 164px "Montserrat", "Pretendard", sans-serif' : '900 156px "Montserrat", "Pretendard", sans-serif';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(distStr, 66, heroDistY);
    const distWidth = ctx.measureText(distStr).width;

    ctx.fillStyle = '#FF7A1A';
    ctx.font = '800 54px "Montserrat", "Pretendard", sans-serif';
    ctx.fillText('km', 66 + distWidth + 18, heroDistY - 4);

    // Mascot on right (free drag & resize!)
    if (ui.toggles.mascot) {
      drawCardMascotSticker(
        ctx,
        mascotImg,
        845,
        isStory ? 626 : 442,
        isStory ? 440 : 420,
        'rgba(252, 76, 2, 0.28)',
        28,
        true
      );
    } else {
      if (ui.cardMascot) ui.cardMascot.rect = null;
      // If mascot hidden, render a crisp subtle glowing GPS route on the right!
      drawRouteVector(
        ctx,
        w.gpsTrack,
        { x: 670, y: isStory ? 490 : 325, w: 325, h: isStory ? 290 : 270 },
        '#FC4C02',
        'rgba(252,76,2,0.28)',
        7
      );
    }

    // Bottom 6-Metric Glass Box (스토리 모드: 하단 240px 안전 여백 확보)
    const boxX = 64;
    const boxY = isStory ? 844 : 636;
    const boxW = W - 128;
    const boxH = isStory ? 832 : 648;
    const boxGrad = ctx.createLinearGradient(boxX, boxY, boxX, boxY + boxH);
    boxGrad.addColorStop(0, 'rgba(15, 22, 42, 0.88)');
    boxGrad.addColorStop(1, 'rgba(18, 21, 36, 0.94)');
    roundRectPath(ctx, boxX, boxY, boxW, boxH, 38);
    ctx.fillStyle = boxGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(252, 126, 46, 0.56)';
    ctx.lineWidth = 3;
    ctx.stroke();

    const metrics = buildCardMetrics(w);
    const cols = 2;
    const rows = Math.ceil(metrics.length / cols);
    const pad = 34;
    const gap = isStory ? 26 : 24;
    const footerAreaH = isStory ? 124 : 112;
    const gridW = boxW - pad * 2;
    const gridH = boxH - pad * 2 - footerAreaH;
    const cellW = (gridW - gap) / cols;
    const cellH = Math.min(isStory ? 196 : 148, (gridH - gap * (rows - 1)) / Math.max(1, rows));
    const totalGridH = rows * cellH + (rows - 1) * gap;
    const startY = boxY + pad + (gridH - totalGridH) / 2;

    ctx.textBaseline = 'middle';
    metrics.forEach((m, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const isLastOdd = idx === metrics.length - 1 && metrics.length % 2 === 1;
      const cw = isLastOdd ? gridW : cellW;
      const cx = boxX + pad + (isLastOdd ? 0 : col * (cellW + gap));
      const cy = startY + row * (cellH + gap);

      roundRectPath(ctx, cx, cy, cw, cellH, 24);
      ctx.fillStyle = 'rgba(7, 11, 22, 0.72)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = '#94A3B8';
      ctx.font = isStory ? '600 25px "Pretendard", sans-serif' : '600 24px "Pretendard", sans-serif';
      ctx.fillText(m.label, cx + cw / 2, cy + cellH * 0.31);

      // Value + unit centered
      const valFont = m.isText
        ? (isStory ? '800 36px "Pretendard", sans-serif' : '800 34px "Pretendard", sans-serif')
        : (isStory ? '800 50px "Montserrat", "Pretendard", sans-serif' : '800 46px "Montserrat", "Pretendard", sans-serif');
      const unitFont = '600 24px "Pretendard", sans-serif';
      ctx.font = valFont;
      const valDisplay = m.isText && m.value.length > 12 ? m.value.slice(0, 12) + '…' : m.value;
      const vw = ctx.measureText(valDisplay).width;
      ctx.font = unitFont;
      const uw = m.unit ? ctx.measureText(' ' + m.unit).width : 0;
      const startTextX = cx + (cw - (vw + uw)) / 2;

      ctx.textAlign = 'left';
      ctx.fillStyle = '#FFFFFF';
      ctx.font = valFont;
      ctx.fillText(valDisplay, startTextX, cy + cellH * 0.68);
      if (m.unit) {
        ctx.fillStyle = '#CBD5E1';
        ctx.font = unitFont;
        ctx.fillText(' ' + m.unit, startTextX + vw, cy + cellH * 0.71);
      }
    });

    // Footer inside box: AI Score badge + One-line Comment
    const footY = boxY + boxH - (isStory ? 74 : 68);
    if (ui.toggles.ai) {
      const badgeW = 266;
      const badgeH = 72;
      const badgeX = boxX + pad;
      const badgeY = footY - badgeH / 2;
      const badgeGrad = ctx.createLinearGradient(badgeX, badgeY, badgeX + badgeW, badgeY);
      badgeGrad.addColorStop(0, '#FC4C02');
      badgeGrad.addColorStop(1, '#F59E0B');
      roundRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 36);
      ctx.fillStyle = badgeGrad;
      ctx.fill();

      ctx.textAlign = 'center';
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 31px "Pretendard", "Montserrat", sans-serif';
      ctx.fillText(` AI  ${w.aiScore}점`, badgeX + badgeW / 2, footY + 2);
    }

    ctx.textAlign = ui.toggles.ai ? 'right' : 'center';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 30px "Pretendard", sans-serif';
    const cmt = (ui.comment || '').trim() || '오늘도 꿀런 완료! 찰칵';
    const maxCmtW = ui.toggles.ai ? boxW - pad * 2 - 290 : boxW - pad * 2;
    const trimmedCmt = fitTextToWidth(ctx, cmt, maxCmtW);
    ctx.fillText(trimmedCmt, ui.toggles.ai ? boxX + boxW - pad : boxX + boxW / 2, footY + 2);
  }

  // Template 2: 내 사진 오버레이 (Strava transparent overlay on user photo)
  function drawTemplatePhoto(ctx, w, goal, mascotImg) {
    const { w: W, h: H, isStory } = getCardDims();
    // Background: user uploaded photo (cover fit) or atmospheric athletic backdrop
    if (ui.photoImg) {
      const img = ui.photoImg;
      const imgRatio = img.width / Math.max(1, img.height);
      const canvasRatio = W / H;
      let sx = 0,
        sy = 0,
        sw = img.width,
        sh = img.height;
      if (imgRatio > canvasRatio) {
        sw = img.height * canvasRatio;
        sx = (img.width - sw) / 2;
      } else {
        sh = img.width / canvasRatio;
        sy = (img.height - sh) / 2;
      }
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, W, H);
    } else {
      // Stylish dusk track photo fallback before upload
      const bg = ctx.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, '#18181B');
      bg.addColorStop(0.45, '#271712');
      bg.addColorStop(1, '#090D16');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      // Subtle track lanes perspective lines
      ctx.save();
      ctx.strokeStyle = 'rgba(252, 76, 2, 0.22)';
      ctx.lineWidth = 4;
      for (let i = 0; i < 7; i++) {
        ctx.beginPath();
        ctx.moveTo(-120 + i * 210, H);
        ctx.lineTo(W * 0.42 + i * 48, isStory ? 340 : 220);
        ctx.stroke();
      }
      ctx.restore();

      // Hint pill in center
      const hintY = isStory ? 740 : 470;
      roundRectPath(ctx, W / 2 - 220, hintY, 440, 64, 32);
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.72)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '600 26px "Pretendard", sans-serif';
      ctx.fillText('📷 아래에서 내 러닝 사진을 올려보세요', W / 2, hintY + 32);
    }

    // Scrim overlay for legibility
    const scrimAlpha = ui.photoScrim === 'light' ? 0.42 : ui.photoScrim === 'dark' ? 0.84 : 0.65;
    const topScrimH = isStory ? 440 : 320;
    const topScrim = ctx.createLinearGradient(0, 0, 0, topScrimH);
    topScrim.addColorStop(0, `rgba(6, 10, 20, ${scrimAlpha * 0.85})`);
    topScrim.addColorStop(1, 'rgba(6, 10, 20, 0)');
    ctx.fillStyle = topScrim;
    ctx.fillRect(0, 0, W, topScrimH);

    const botScrimStart = isStory ? 960 : 560;
    const botScrim = ctx.createLinearGradient(0, botScrimStart, 0, H);
    botScrim.addColorStop(0, 'rgba(6, 10, 20, 0)');
    botScrim.addColorStop(0.45, `rgba(6, 10, 20, ${scrimAlpha * 0.72})`);
    botScrim.addColorStop(1, `rgba(6, 10, 20, ${Math.min(0.95, scrimAlpha + 0.22)})`);
    ctx.fillStyle = botScrim;
    ctx.fillRect(0, botScrimStart, W, H - botScrimStart);

    // Top transparent bar
    const topY = isStory ? 200 : 60;
    drawLightningIcon(ctx, 64, topY, 54);
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = '800 32px "Montserrat", "Pretendard", sans-serif';
    ctx.fillText('KKULRUN', 132, topY + 27);

    // Target Race D-Day translucent orange pill top right
    const tagTxt = `${goal.name.slice(0, 12)} · ${goal.dDay}`;
    ctx.font = '700 24px "Pretendard", sans-serif';
    const tw = ctx.measureText(tagTxt).width + 48;
    roundRectPath(ctx, W - 64 - tw, topY, tw, 54, 27);
    ctx.fillStyle = 'rgba(252, 76, 2, 0.88)';
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.fillText(tagTxt, W - 64 - tw / 2, topY + 27);

    // Strava-style glowing transparent GPS route overlay
    drawRouteVector(
      ctx,
      w.gpsTrack,
      { x: 64, y: isStory ? 990 : 580, w: 340, h: isStory ? 260 : 250 },
      '#FF6B2B',
      'rgba(252, 76, 2, 0.35)',
      9
    );

    // Mascot sticker on right (free drag & resize!)
    if (ui.toggles.mascot) {
      drawCardMascotSticker(
        ctx,
        mascotImg,
        W - 229,
        isStory ? 1130 : 720,
        isStory ? 330 : 310,
        'rgba(0,0,0,0.5)',
        22,
        false
      );
    } else if (ui.cardMascot) {
      ui.cardMascot.rect = null;
    }

    // Hero Transparent Sticker Metrics (Strava clean editorial vibe)
    const metaY = isStory ? 1320 : 910;
    const distY = isStory ? 1474 : 1058;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#FF7A26';
    ctx.font = '700 26px "Pretendard", sans-serif';
    ctx.fillText(`${formatDateDot(w.date)}  ·  ${w.location}`, 72, metaY);

    const distText = w.distance.toFixed(2);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 22;
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '900 162px "Montserrat", "Pretendard", sans-serif';
    ctx.fillText(distText, 66, distY);
    const dw = ctx.measureText(distText).width;
    ctx.fillStyle = '#FC4C02';
    ctx.font = '800 54px "Montserrat", "Pretendard", sans-serif';
    ctx.fillText('km', 66 + dw + 14, distY - 4);
    ctx.restore();

    // Horizontal translucent orange-accent stat strip
    const stripY = isStory ? 1512 : 1094;
    const stripH = isStory ? 140 : 134;
    roundRectPath(ctx, 64, stripY, W - 128, stripH, 28);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.62)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(252, 76, 2, 0.55)';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    const cols = [
      { k: 'TIME', v: formatDuration(w.durationSec) },
      { k: 'PACE', v: `${formatPace(w.avgPaceSec)}` }
    ];
    if (ui.toggles.hr) cols.push({ k: 'HEART RATE', v: `${w.avgHr} bpm` });
    if (ui.toggles.cadence) cols.push({ k: 'CADENCE', v: `${w.cadence} spm` });
    if (cols.length < 4 && ui.toggles.shoe) cols.push({ k: 'SHOE', v: w.shoeName.slice(0, 8) });

    const colW = (W - 128) / cols.length;
    ctx.textBaseline = 'middle';
    cols.forEach((c, i) => {
      const cx = 64 + colW * i + colW / 2;
      if (i > 0) {
        ctx.strokeStyle = 'rgba(255,255,255,0.14)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(64 + colW * i, stripY + 28);
        ctx.lineTo(64 + colW * i, stripY + stripH - 28);
        ctx.stroke();
      }
      ctx.textAlign = 'center';
      ctx.fillStyle = '#FDBA74';
      ctx.font = '700 20px "Montserrat", sans-serif';
      ctx.fillText(c.k, cx, stripY + stripH * 0.33);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 36px "Montserrat", "Pretendard", sans-serif';
      ctx.fillText(c.v, cx, stripY + stripH * 0.68);
    });

    // Bottom comment & AI score
    const footY = isStory ? 1712 : 1282;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 30px "Pretendard", sans-serif';
    const cmt = fitTextToWidth(ctx, ui.comment || '오늘도 꿀런 완료! 찰칵', ui.toggles.ai ? 680 : 940);
    ctx.fillText(cmt, 72, footY);

    if (ui.toggles.ai) {
      ctx.textAlign = 'right';
      ctx.fillStyle = '#FF8A3D';
      ctx.font = '800 30px "Montserrat", "Pretendard", sans-serif';
      ctx.fillText(`AI SCORE ${w.aiScore}`, W - 72, footY);
    }
  }

  // Template 3: 스트라바 오렌지 포스터 (#FC4C02 full-bleed bold editorial poster)
  function drawTemplatePoster(ctx, w, goal, mascotImg) {
    const { w: W, h: H, isStory } = getCardDims();
    // Full-bleed Strava orange gradient
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#FF5C16');
    bg.addColorStop(0.55, '#FC4C02');
    bg.addColorStop(1, '#D93B00');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Bold subtle kinetic diagonal stripes
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
    for (let i = -2; i < 7; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 260, 0);
      ctx.lineTo(i * 260 + 110, 0);
      ctx.lineTo(i * 260 - 320, H);
      ctx.lineTo(i * 260 - 430, H);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Giant faint background watermark typography
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.08)';
    ctx.font = '900 220px "Montserrat", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const wmY = isStory ? 260 : 120;
    ctx.fillText('RUN', 38, wmY);
    ctx.fillText('HAPPY', 38, wmY + 190);
    ctx.fillText('KKUL', 38, wmY + 380);
    ctx.restore();

    // Top bar
    const topY = isStory ? 200 : 58;
    ctx.fillStyle = '#111827';
    roundRectPath(ctx, 64, topY, 280, 58, 29);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 26px "Montserrat", "Pretendard", sans-serif';
    ctx.fillText('KKULRUN', 204, topY + 30);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 28px "Montserrat", "Pretendard", sans-serif';
    ctx.fillText(`${formatDateDot(w.date)} · ${goal.dDay}`, W - 64, topY + 30);

    // Crisp White GPS Route Hero Centerpiece
    drawRouteVector(
      ctx,
      w.gpsTrack,
      { x: 110, y: isStory ? 330 : 170, w: ui.toggles.mascot ? 560 : 860, h: isStory ? 490 : 430 },
      '#FFFFFF',
      'rgba(0,0,0,0.18)',
      12
    );

    // Mascot optional on right (free drag & resize!)
    if (ui.toggles.mascot) {
      drawCardMascotSticker(
        ctx,
        mascotImg,
        W - 254,
        isStory ? 590 : 400,
        isStory ? 410 : 380,
        'rgba(0,0,0,0.28)',
        22,
        false
      );
    } else if (ui.cardMascot) {
      ui.cardMascot.rect = null;
    }

    // Giant kinetic distance number
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#111827';
    ctx.font = '900 28px "Montserrat", "Pretendard", sans-serif';
    ctx.fillText(`${goal.name.toUpperCase()}  /  ${w.location.toUpperCase()}`, 68, isStory ? 928 : 678);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '900 208px "Montserrat", sans-serif';
    const distStr = w.distance.toFixed(2);
    const distY = isStory ? 1126 : 868;
    ctx.fillText(distStr, 56, distY);
    const dw = ctx.measureText(distStr).width;
    ctx.fillStyle = '#111827';
    ctx.font = '900 66px "Montserrat", sans-serif';
    ctx.fillText('KM', 56 + dw + 14, distY - 6);

    // High-contrast dark poster metric block
    const blockY = isStory ? 1184 : 918;
    const blockH = isStory ? 360 : 290;
    roundRectPath(ctx, 64, blockY, W - 128, blockH, 32);
    ctx.fillStyle = '#0F1117';
    ctx.fill();

    const stats = [
      { label: 'TIME', val: formatDuration(w.durationSec) },
      { label: 'AVG PACE', val: `${formatPace(w.avgPaceSec)}/km` },
      ui.toggles.hr
        ? { label: 'HEART RATE', val: `${w.avgHr} bpm` }
        : { label: 'CALORIES', val: `${w.calories} kcal` },
      ui.toggles.cadence
        ? { label: 'CADENCE', val: `${w.cadence} spm` }
        : { label: 'ELEVATION', val: `+${w.elevationGain} m` }
    ];

    const colW = (W - 128) / 2;
    const rowH = blockH / 2;
    ctx.textBaseline = 'middle';
    stats.forEach((st, idx) => {
      const c = idx % 2;
      const r = Math.floor(idx / 2);
      const sx = 64 + c * colW + 44;
      const sy = blockY + r * rowH;

      ctx.textAlign = 'left';
      ctx.fillStyle = '#FF7A26';
      ctx.font = '700 22px "Montserrat", sans-serif';
      ctx.fillText(st.label, sx, sy + rowH * 0.34);

      ctx.fillStyle = '#FFFFFF';
      ctx.font = isStory ? '800 50px "Montserrat", "Pretendard", sans-serif' : '800 46px "Montserrat", "Pretendard", sans-serif';
      ctx.fillText(st.val, sx, sy + rowH * 0.69);
    });

    // Divider lines inside dark block
    ctx.strokeStyle = 'rgba(255,255,255,0.1)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(64 + colW, blockY + 28);
    ctx.lineTo(64 + colW, blockY + blockH - 28);
    ctx.moveTo(96, blockY + rowH);
    ctx.lineTo(W - 96, blockY + rowH);
    ctx.stroke();

    // Footer bar: shoe + AI + comment
    const footY = isStory ? 1624 : 1274;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#111827';
    ctx.font = '800 32px "Pretendard", sans-serif';
    const cmt = fitTextToWidth(ctx, ui.comment || '오늘도 즐겁게 꿀런', 650);
    ctx.fillText(cmt, 68, footY);

    if (ui.toggles.ai) {
      roundRectPath(ctx, W - 286, footY - 34, 222, 66, 33);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#FC4C02';
      ctx.font = '900 30px "Montserrat", "Pretendard", sans-serif';
      ctx.fillText(`AI ${w.aiScore}점`, W - 175, footY);
    }
  }

  // Template 4: 미니멀 클린 카드 (Swiss white + Strava orange magazine aesthetic)
  function drawTemplateMinimal(ctx, w, goal, mascotImg) {
    const { w: W, h: H, isStory } = getCardDims();
    // Crisp warm-white editorial paper
    ctx.fillStyle = '#F8F9FB';
    ctx.fillRect(0, 0, W, H);

    // Top orange signature accent stripe
    ctx.fillStyle = '#FC4C02';
    ctx.fillRect(0, 0, W, 14);

    // Header row
    const topY = isStory ? 200 : 68;
    drawLightningIcon(ctx, 72, topY, 50);
    ctx.fillStyle = '#0F172A';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = '900 30px "Montserrat", sans-serif';
    ctx.fillText('KKULRUN · 꿀런', 136, topY + 26);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#64748B';
    ctx.font = '600 25px "Pretendard", sans-serif';
    ctx.fillText(`${formatDateDot(w.date)} · ${w.timeOfDay}`, W - 72, topY + 26);

    // Hairline divider
    const divY = isStory ? 282 : 150;
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(72, divY);
    ctx.lineTo(W - 72, divY);
    ctx.stroke();

    // Editorial Race Tag
    ctx.textAlign = 'left';
    ctx.fillStyle = '#FC4C02';
    ctx.font = '800 24px "Montserrat", "Pretendard", sans-serif';
    ctx.fillText(`${goal.dDay}  ·  ${goal.name}`, 72, isStory ? 344 : 206);

    // Hero distance
    const distY = isStory ? 544 : 396;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#0F172A';
    ctx.font = '900 184px "Montserrat", sans-serif';
    const distStr = w.distance.toFixed(2);
    ctx.fillText(distStr, 66, distY);
    const dw = ctx.measureText(distStr).width;
    ctx.fillStyle = '#FC4C02';
    ctx.font = '800 58px "Montserrat", sans-serif';
    ctx.fillText('km', 66 + dw + 14, distY - 6);

    // Route visualization card (clean white surface with crisp orange GPS line)
    const mapY = isStory ? 604 : 446;
    const mapH = isStory ? 420 : 330;
    roundRectPath(ctx, 72, mapY, W - 144, mapH, 28);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Subtle editorial grid inside route box
    ctx.save();
    roundRectPath(ctx, 72, mapY, W - 144, mapH, 28);
    ctx.clip();
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.04)';
    ctx.lineWidth = 1.5;
    for (let gx = 120; gx < W - 72; gx += 64) {
      ctx.beginPath();
      ctx.moveTo(gx, mapY);
      ctx.lineTo(gx, mapY + mapH);
      ctx.stroke();
    }
    for (let gy = mapY + 55; gy < mapY + mapH; gy += 55) {
      ctx.beginPath();
      ctx.moveTo(72, gy);
      ctx.lineTo(W - 72, gy);
      ctx.stroke();
    }
    ctx.restore();

    drawRouteVector(
      ctx,
      w.gpsTrack,
      { x: 112, y: mapY + 34, w: ui.toggles.mascot ? 560 : 856, h: mapH - 68 },
      '#FC4C02',
      'rgba(252, 76, 2, 0.14)',
      10
    );

    if (ui.toggles.mascot) {
      drawCardMascotSticker(
        ctx,
        mascotImg,
        W - 232,
        mapY + mapH - (isStory ? 175 : 142),
        isStory ? 290 : 260,
        'rgba(15,23,42,0.16)',
        16,
        false
      );
    } else if (ui.cardMascot) {
      ui.cardMascot.rect = null;
    }

    // Location badge inside route card top-left
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#64748B';
    ctx.font = '600 22px "Pretendard", sans-serif';
    ctx.fillText(`${w.location}`, 104, mapY + 36);

    // Clean Swiss Metric Grid
    const metrics = buildCardMetrics(w);
    const gridY = isStory ? 1072 : 816;
    const cols = 3;
    const rows = Math.ceil(metrics.length / cols);
    const gap = isStory ? 24 : 20;
    const cellW = (W - 144 - gap * (cols - 1)) / cols;
    const cellH = isStory ? (rows === 1 ? 220 : 194) : (rows === 1 ? 190 : 156);

    metrics.forEach((m, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const cx = 72 + col * (cellW + gap);
      const cy = gridY + row * (cellH + gap);

      roundRectPath(ctx, cx, cy, cellW, cellH, 22);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#64748B';
      ctx.font = '600 22px "Pretendard", sans-serif';
      ctx.fillText(m.label, cx + 28, cy + cellH * 0.31);

      ctx.fillStyle = '#0F172A';
      ctx.font = m.isText
        ? '800 28px "Pretendard", sans-serif'
        : (isStory ? '800 42px "Montserrat", "Pretendard", sans-serif' : '800 40px "Montserrat", "Pretendard", sans-serif');
      const valStr = m.isText && m.value.length > 9 ? m.value.slice(0, 9) + '…' : m.value;
      ctx.fillText(valStr, cx + 28, cy + cellH * 0.67);

      if (m.unit) {
        const vw = ctx.measureText(valStr).width;
        ctx.fillStyle = '#FC4C02';
        ctx.font = '700 22px "Montserrat", "Pretendard", sans-serif';
        ctx.fillText(' ' + m.unit, cx + 28 + vw, cy + cellH * 0.69);
      }
    });

    // Footer separator + comment + AI stamp
    const footLineY = isStory ? 1546 : 1206;
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(72, footLineY);
    ctx.lineTo(W - 72, footLineY);
    ctx.stroke();

    const footY = isStory ? 1620 : 1272;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#0F172A';
    ctx.font = '800 30px "Pretendard", sans-serif';
    ctx.fillText(fitTextToWidth(ctx, ui.comment || '오늘도 꿀런 완료! 찰칵', 640), 72, footY);

    if (ui.toggles.ai) {
      roundRectPath(ctx, W - 292, footY - 34, 220, 64, 32);
      ctx.fillStyle = '#FC4C02';
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 28px "Montserrat", "Pretendard", sans-serif';
      ctx.fillText(`AI ${w.aiScore}점`, W - 182, footY - 1);
    }
  }

  function fitTextToWidth(ctx, text, maxW) {
    if (ctx.measureText(text).width <= maxW) return text;
    let out = text;
    while (out.length > 1 && ctx.measureText(out + '…').width > maxW) {
      out = out.slice(0, -1);
    }
    return out + '…';
  }

  // ---------------------------------------------------------------------------
  // MODE 2: SATELLITE COURSE REEL ENGINE (720 x 1280)
  // ---------------------------------------------------------------------------
  function getReelLayout() {
    if (ui.instaSafeArea) {
      // 인스타 스토리/릴스 상단(프로필·음악바 ~150px) & 하단(댓글안내·버튼 ~175px) 안전 여백 확보
      return {
        safe: true,
        topVigH: 430,
        botVigStart: 676,
        dateY: 168,
        splitLabelY: 206,
        splitBaseY: 326,
        splitMaxBarH: 86,
        splitTickOffset: 16,
        routeTargetH: 336,
        routeCenterY: 534,
        paceLegendY: 704,
        distBaselineY: 816,
        distFontSize: 116,
        distUnitFontSize: 36,
        eventY: 854,
        metricsValY: 910,
        metricsLblY: 938,
        metricsValFontSize: 30,
        graphLegY: 978,
        graphY: 1002,
        graphH: 74,
        watermarkY: 1098,
        mascotCx: REEL_W - 112,
        mascotCy: 758,
        mascotH: 148
      };
    }
    return {
      safe: false,
      topVigH: 390,
      botVigStart: 770,
      dateY: 54,
      splitLabelY: 106,
      splitBaseY: 278,
      splitMaxBarH: 114,
      splitTickOffset: 18,
      routeTargetH: 440,
      routeCenterY: 588,
      paceLegendY: 796,
      distBaselineY: 926,
      distFontSize: 132,
      distUnitFontSize: 40,
      eventY: 968,
      metricsValY: 1036,
      metricsLblY: 1068,
      metricsValFontSize: 32,
      graphLegY: 1118,
      graphY: 1146,
      graphH: 86,
      watermarkY: 1252,
      mascotCx: REEL_W - 108,
      mascotCy: 846,
      mascotH: 148
    };
  }

  function latLngToWorldPx(lat, lng, zoom) {
    const scale = 256 * Math.pow(2, zoom);
    const x = ((lng + 180) / 360) * scale;
    const clampedLat = clamp(lat, -85.0511, 85.0511);
    const sinLat = Math.sin((clampedLat * Math.PI) / 180);
    const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
    return { x, y };
  }

  function easeInOutCubic(t) {
    const x = clamp(t, 0, 1);
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  }

  function lerpAngleRad(a, b, t) {
    let diff = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    return a + diff * t;
  }

  // 트랙 전처리 캐시 (누적 거리 + 전체 경계 + 연속 소수점 줌)
  const preparedTrackCache = new WeakMap();

  function getPreparedTrack(track) {
    if (!Array.isArray(track) || track.length < 2) return null;
    const cached = preparedTrackCache.get(track);
    if (cached) return cached;

    let minLat = Infinity,
      maxLat = -Infinity,
      minLng = Infinity,
      maxLng = -Infinity;
    const pts = [];
    let cumKm = 0;
    for (let i = 0; i < track.length; i++) {
      const p = track[i];
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lng < minLng) minLng = p.lng;
      if (p.lng > maxLng) maxLng = p.lng;
      if (i > 0) {
        cumKm += haversineKm(track[i - 1].lat, track[i - 1].lng, p.lat, p.lng);
      }
      pts.push({
        lat: p.lat,
        lng: p.lng,
        ele: p.ele || 30,
        cumKm
      });
    }
    const totalTrackKm = Math.max(0.01, cumKm);
    const centerLat = (minLat + maxLat) / 2;
    const centerLng = (minLng + maxLng) / 2;

    const prepared = {
      pts,
      minLat,
      maxLat,
      minLng,
      maxLng,
      centerLat,
      centerLng,
      totalTrackKm
    };
    preparedTrackCache.set(track, prepared);
    return prepared;
  }

  function computeFullContinuousZoom(prep, targetW, targetH) {
    const p1 = latLngToWorldPx(prep.maxLat, prep.minLng, 15);
    const p2 = latLngToWorldPx(prep.minLat, prep.maxLng, 15);
    const spanX = Math.max(12, Math.abs(p2.x - p1.x));
    const spanY = Math.max(12, Math.abs(p2.y - p1.y));
    const ratio = Math.min(targetW / spanX, targetH / spanY);
    return clamp(15 + Math.log2(ratio), 10.5, 17.0);
  }

  function sampleTrackLatLngAtKm(pts, kmVal) {
    if (!pts.length) return { lat: 37.5665, lng: 126.978, idx: 0 };
    if (kmVal <= 0) return { lat: pts[0].lat, lng: pts[0].lng, idx: 0 };
    const last = pts[pts.length - 1];
    if (kmVal >= last.cumKm) return { lat: last.lat, lng: last.lng, idx: pts.length - 1 };

    let lo = 0;
    let hi = pts.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (pts[mid].cumKm <= kmVal) lo = mid;
      else hi = mid;
    }
    const prev = pts[lo];
    const curr = pts[hi];
    const seg = Math.max(0.00001, curr.cumKm - prev.cumKm);
    const f = clamp((kmVal - prev.cumKm) / seg, 0, 1);
    return {
      lat: prev.lat + (curr.lat - prev.lat) * f,
      lng: prev.lng + (curr.lng - prev.lng) * f,
      idx: lo
    };
  }

  function computeSmoothHeadingRad(prep, targetKm) {
    const total = prep.totalTrackKm;
    const win = clamp(total * 0.015, 0.06, 0.18);
    let sumSin = 0;
    let sumCos = 0;
    const offsets = [-win * 0.9, -win * 0.45, 0, win * 0.45, win * 0.9];
    const weights = [0.6, 0.9, 1.2, 0.9, 0.6];
    for (let i = 0; i < offsets.length; i++) {
      const cKm = clamp(targetKm + offsets[i], 0, total);
      const k0 = clamp(cKm - win * 0.6, 0, total);
      const k1 = clamp(cKm + win * 0.6, 0, total);
      if (k1 - k0 < 0.004) continue;
      const a = sampleTrackLatLngAtKm(prep.pts, k0);
      const b = sampleTrackLatLngAtKm(prep.pts, k1);
      const wa = latLngToWorldPx(a.lat, a.lng, 16);
      const wb = latLngToWorldPx(b.lat, b.lng, 16);
      const dx = wb.x - wa.x;
      const dy = -(wb.y - wa.y);
      const len = Math.hypot(dx, dy);
      if (len > 0.5) {
        const ang = Math.atan2(dx, dy);
        sumSin += Math.sin(ang) * weights[i];
        sumCos += Math.cos(ang) * weights[i];
      }
    }
    if (Math.hypot(sumSin, sumCos) < 0.001) return 0;
    return Math.atan2(sumSin, sumCos);
  }

  function computeCameraState(track, progressRaw, cameraMode) {
    const prep = getPreparedTrack(track);
    if (!prep) return null;
    const lay = getReelLayout();
    const targetW = REEL_W * 0.78;
    const targetH = lay.routeTargetH + 24;
    const fullZoom = computeFullContinuousZoom(prep, targetW, targetH);
    const p = clamp(progressRaw, 0, 1);

    if (cameraMode === 'full' || prep.totalTrackKm < 0.15) {
      return {
        prep,
        centerLat: prep.centerLat,
        centerLng: prep.centerLng,
        zoom: fullZoom,
        headingRad: 0,
        tilt: 0,
        fullZoom
      };
    }

    const targetKm = prep.totalTrackKm * p;
    const head = sampleTrackLatLngAtKm(prep.pts, targetKm);

    if (cameraMode === 'follow') {
      const lookSpan = clamp(prep.totalTrackKm * 0.045, 0.25, 0.7);
      let sLat = 0,
        sLng = 0,
        cnt = 0;
      for (let step = -3; step <= 2; step++) {
        const sp = sampleTrackLatLngAtKm(prep.pts, clamp(targetKm + step * (lookSpan / 5), 0, prep.totalTrackKm));
        sLat += sp.lat;
        sLng += sp.lng;
        cnt++;
      }
      const winLat = sLat / Math.max(1, cnt);
      const winLng = sLng / Math.max(1, cnt);
      let cLat = head.lat * 0.65 + winLat * 0.35;
      let cLng = head.lng * 0.65 + winLng * 0.35;
      let zoom = clamp(Math.max(fullZoom + 1.35, 15.65), 15.2, 16.65);

      if (p > 0.84) {
        const t = easeInOutCubic((p - 0.84) / 0.16);
        cLat = cLat + (prep.centerLat - cLat) * t;
        cLng = cLng + (prep.centerLng - cLng) * t;
        zoom = zoom + (fullZoom - zoom) * t;
      }

      return {
        prep,
        centerLat: cLat,
        centerLng: cLng,
        zoom,
        headingRad: 0,
        tilt: 0,
        fullZoom
      };
    }

    // 'fly3d': 안정적인 북쪽 고정 3D 입체 비행 (지도가 빙빙 돌거나 늘어지지 않고 부드럽게 활공 + 완주 시 전체 조망!)
    const lookSpan3d = clamp(prep.totalTrackKm * 0.055, 0.3, 0.8);
    let sLat3 = 0,
      sLng3 = 0,
      cnt3 = 0;
    for (let step = -3; step <= 3; step++) {
      const sp = sampleTrackLatLngAtKm(prep.pts, clamp(targetKm + step * (lookSpan3d / 6), 0, prep.totalTrackKm));
      sLat3 += sp.lat;
      sLng3 += sp.lng;
      cnt3++;
    }
    let cLat = head.lat * 0.55 + (sLat3 / Math.max(1, cnt3)) * 0.45;
    let cLng = head.lng * 0.55 + (sLng3 / Math.max(1, cnt3)) * 0.45;
    let zoom = clamp(Math.max(fullZoom + 1.35, 15.65), 15.2, 16.55);
    let tilt = 1.0;

    if (p > 0.85) {
      const t = easeInOutCubic((p - 0.85) / 0.15);
      cLat = cLat + (prep.centerLat - cLat) * t;
      cLng = cLng + (prep.centerLng - cLng) * t;
      zoom = zoom + (fullZoom - zoom) * t;
      tilt = 1.0 - t;
    }

    return {
      prep,
      centerLat: cLat,
      centerLng: cLng,
      zoom,
      headingRad: 0,
      tilt,
      fullZoom
    };
  }

  function computeMapProjection(track, cameraOverride) {
    const cam = cameraOverride || computeCameraState(track, 1, 'full');
    const prep = cam.prep;
    const lay = getReelLayout();
    const zoom = cam.zoom;
    const centerWorld = latLngToWorldPx(cam.centerLat, cam.centerLng, zoom);
    const screenCenterX = REEL_W / 2;
    const screenCenterY = lay.routeCenterY;

    const screenPts = prep.pts.map((pt) => {
      const wp = latLngToWorldPx(pt.lat, pt.lng, zoom);
      return {
        x: screenCenterX + (wp.x - centerWorld.x),
        y: screenCenterY + (wp.y - centerWorld.y),
        cumKm: pt.cumKm,
        ele: pt.ele
      };
    });

    return {
      zoom,
      centerWorld,
      screenCenterX,
      screenCenterY,
      screenPts,
      totalTrackKm: prep.totalTrackKm,
      cam
    };
  }

  function getProceduralFallbackMap(mode) {
    if (ui.fallbackMapCache.has(mode)) return ui.fallbackMapCache.get(mode);
    const off = document.createElement('canvas');
    off.width = REEL_W;
    off.height = REEL_H;
    const c = off.getContext('2d');

    if (mode === 'roadmap') {
      // Bright Naver-like Korean Roadmap procedural fallback (offline-proof!)
      c.fillStyle = '#F2EFE9';
      c.fillRect(0, 0, REEL_W, REEL_H);

      c.fillStyle = '#D9ECCB';
      c.beginPath();
      c.ellipse(150, 460, 140, 110, -0.3, 0, Math.PI * 2);
      c.ellipse(580, 620, 160, 120, 0.25, 0, Math.PI * 2);
      c.fill();

      c.save();
      c.strokeStyle = '#AAD3DF';
      c.lineWidth = 54;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(220, 0);
      c.bezierCurveTo(250, 420, 290, 760, 320, REEL_H);
      c.stroke();

      c.strokeStyle = '#FFFFFF';
      c.lineWidth = 8;
      for (let i = -2; i < 14; i++) {
        c.beginPath();
        c.moveTo(i * 76, 0);
        c.lineTo(i * 76 + 140, REEL_H);
        c.stroke();
      }
      for (let j = -1; j < 18; j++) {
        c.beginPath();
        c.moveTo(0, j * 82);
        c.lineTo(REEL_W, j * 82 - 90);
        c.stroke();
      }

      c.strokeStyle = '#FCD6A4';
      c.lineWidth = 14;
      c.beginPath();
      c.moveTo(0, 460);
      c.quadraticCurveTo(360, 520, REEL_W, 430);
      c.moveTo(310, 0);
      c.quadraticCurveTo(350, 640, 290, REEL_H);
      c.stroke();
      c.restore();
    } else if (mode === 'satellite') {
      // Rich dark-toned satellite imagery procedural terrain (earth/forest/river/urban blocks)
      const bg = c.createLinearGradient(0, 0, REEL_W, REEL_H);
      bg.addColorStop(0, '#0D171E');
      bg.addColorStop(0.5, '#132220');
      bg.addColorStop(1, '#0C141D');
      c.fillStyle = bg;
      c.fillRect(0, 0, REEL_W, REEL_H);

      // Subtle satellite land patches (parks/hills)
      const patches = [
        { x: 140, y: 420, r: 220, col: 'rgba(34, 72, 54, 0.34)' },
        { x: 580, y: 540, r: 240, col: 'rgba(26, 62, 48, 0.32)' },
        { x: 260, y: 780, r: 200, col: 'rgba(42, 58, 68, 0.28)' },
        { x: 520, y: 310, r: 190, col: 'rgba(54, 62, 46, 0.25)' }
      ];
      patches.forEach((p) => {
        const g = c.createRadialGradient(p.x, p.y, 10, p.x, p.y, p.r);
        g.addColorStop(0, p.col);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = g;
        c.fillRect(0, 0, REEL_W, REEL_H);
      });

      // Winding satellite river
      c.save();
      c.strokeStyle = 'rgba(14, 46, 74, 0.72)';
      c.lineWidth = 46;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(-40, 880);
      c.bezierCurveTo(180, 740, 320, 620, 470, 520);
      c.bezierCurveTo(580, 440, 650, 340, 770, 260);
      c.stroke();

      c.strokeStyle = 'rgba(32, 92, 134, 0.28)';
      c.lineWidth = 22;
      c.stroke();
      c.restore();

      // Fine urban arterial road grid
      c.save();
      c.strokeStyle = 'rgba(203, 213, 225, 0.08)';
      c.lineWidth = 1.5;
      for (let i = -3; i < 16; i++) {
        c.beginPath();
        c.moveTo(i * 68, 0);
        c.lineTo(i * 68 + 210, REEL_H);
        c.stroke();
      }
      for (let j = -2; j < 20; j++) {
        c.beginPath();
        c.moveTo(0, j * 74);
        c.lineTo(REEL_W, j * 74 - 140);
        c.stroke();
      }
      // Brighter highway veins
      c.strokeStyle = 'rgba(255, 224, 178, 0.13)';
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(0, 410);
      c.quadraticCurveTo(360, 490, REEL_W, 380);
      c.moveTo(210, 0);
      c.quadraticCurveTo(280, 620, 170, REEL_H);
      c.stroke();
      c.restore();
    } else {
      // Sleek Dark Vector Map (matching reference video dark cartography aesthetic)
      const bg = c.createLinearGradient(0, 0, 0, REEL_H);
      bg.addColorStop(0, '#070B14');
      bg.addColorStop(0.5, '#0B1222');
      bg.addColorStop(1, '#060911');
      c.fillStyle = bg;
      c.fillRect(0, 0, REEL_W, REEL_H);

      // Subtle topographic contour loops
      c.strokeStyle = 'rgba(148, 163, 184, 0.07)';
      c.lineWidth = 1.5;
      for (let r = 80; r <= 520; r += 55) {
        c.beginPath();
        c.ellipse(380, 560, r * 1.15, r * 0.78, -0.35, 0, Math.PI * 2);
        c.stroke();
      }

      // Crisp dark road network
      c.strokeStyle = 'rgba(148, 163, 184, 0.09)';
      c.lineWidth = 1.4;
      for (let x = -100; x < REEL_W + 200; x += 64) {
        c.beginPath();
        c.moveTo(x, 0);
        c.lineTo(x + 180, REEL_H);
        c.stroke();
      }
      for (let y = 0; y < REEL_H + 140; y += 64) {
        c.beginPath();
        c.moveTo(0, y);
        c.lineTo(REEL_W, y - 130);
        c.stroke();
      }
    }

    ui.fallbackMapCache.set(mode, off);
    return off;
  }

  function getTileUrl(mode, z, tx, ty, tier) {
    if (mode === 'roadmap') {
      if (tier === 2) {
        return `https://a.tile.openstreetmap.fr/hot/${z}/${tx}/${ty}.png`;
      }
      return `https://tile.openstreetmap.org/${z}/${tx}/${ty}.png`;
    }
    if (mode === 'satellite') {
      if (tier === 2) {
        return `https://a.basemaps.cartocdn.com/dark_all/${z}/${tx}/${ty}.png`;
      }
      return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${ty}/${tx}`;
    }
    const sub = tier === 2 ? 'b' : 'a';
    return `https://${sub}.basemaps.cartocdn.com/dark_all/${z}/${tx}/${ty}.png`;
  }

  function requestTileEntry(key, mode, z, wrappedTx, ty, tier) {
    const img = new Image();
    // MUST set crossOrigin BEFORE src so canvas.toDataURL() / captureStream() never throw SecurityError
    img.crossOrigin = 'anonymous';
    const entry = { img, status: 'loading', tier: tier || 1, timer: null };
    ui.tileCache.set(key, entry);

    const handleFail = () => {
      if (entry.timer) {
        clearTimeout(entry.timer);
        entry.timer = null;
      }
      if (entry.status === 'ready') return;
      if (entry.tier === 1) {
        // Automatic 2nd-tier CORS-safe fallback tile
        requestTileEntry(key, mode, z, wrappedTx, ty, 2);
      } else {
        entry.status = 'error';
        updateTileStatusBadge();
      }
    };

    entry.timer = setTimeout(() => {
      if (entry.status === 'loading') handleFail();
    }, 5500);

    img.onload = () => {
      if (entry.timer) {
        clearTimeout(entry.timer);
        entry.timer = null;
      }
      entry.status = 'ready';
      if (ui.subMode === 'reel' && !ui.isPlaying) {
        renderReelFrame(ui.progress);
      }
      updateTileStatusBadge();
    };
    img.onerror = handleFail;
    img.src = getTileUrl(mode, z, wrappedTx, ty, entry.tier);
    return entry;
  }

  function drawTilesToViewport(ctx, viewW, viewH, centerWorld, screenCenterX, screenCenterY, zoomFloat, mode, skipFallbackBg) {
    if (!skipFallbackBg) {
      ctx.drawImage(getProceduralFallbackMap(mode), 0, 0, viewW, viewH);
    } else {
      ctx.fillStyle = mode === 'roadmap' ? '#F2EFE9' : '#0B1222';
      ctx.fillRect(0, 0, viewW, viewH);
    }

    const tileZ = clamp(Math.ceil(zoomFloat), 10, 17);
    const scaleFactor = Math.pow(2, zoomFloat - tileZ);
    const maxTile = Math.pow(2, tileZ);

    const leftWorld = centerWorld.x - screenCenterX;
    const topWorld = centerWorld.y - screenCenterY;
    const leftTz = leftWorld / scaleFactor;
    const topTz = topWorld / scaleFactor;
    const rightTz = (leftWorld + viewW) / scaleFactor;
    const bottomTz = (topWorld + viewH) / scaleFactor;

    const txMin = Math.floor(leftTz / 256);
    const txMax = Math.floor(rightTz / 256);
    const tyMin = Math.floor(topTz / 256);
    const tyMax = Math.floor(bottomTz / 256);
    const tileDrawPx = Math.ceil(256 * scaleFactor) + 1;

    let loadedCount = 0;
    let totalCount = 0;
    let failedCount = 0;
    let usedFallbackTier = false;

    for (let ty = tyMin; ty <= tyMax; ty++) {
      if (ty < 0 || ty >= maxTile) continue;
      for (let tx = txMin; tx <= txMax; tx++) {
        const wrappedTx = ((tx % maxTile) + maxTile) % maxTile;
        const key = `${mode}/${tileZ}/${wrappedTx}/${ty}`;
        totalCount++;

        let entry = ui.tileCache.get(key);
        if (!entry) {
          entry = requestTileEntry(key, mode, tileZ, wrappedTx, ty, 1);
        }

        const drawX = Math.floor(tx * 256 * scaleFactor - leftWorld);
        const drawY = Math.floor(ty * 256 * scaleFactor - topWorld);

        if (entry.status === 'ready') {
          loadedCount++;
          if (entry.tier === 2) usedFallbackTier = true;
          ctx.drawImage(entry.img, drawX, drawY, tileDrawPx, tileDrawPx);
        } else {
          if (tileZ > 10) {
            const pZ = tileZ - 1;
            const pMax = Math.pow(2, pZ);
            const pTx = ((Math.floor(wrappedTx / 2) % pMax) + pMax) % pMax;
            const pTy = Math.floor(ty / 2);
            const pEntry = ui.tileCache.get(`${mode}/${pZ}/${pTx}/${pTy}`);
            if (pEntry && pEntry.status === 'ready') {
              const sx = (wrappedTx % 2) * 128;
              const sy = (ty % 2) * 128;
              ctx.drawImage(pEntry.img, sx, sy, 128, 128, drawX, drawY, tileDrawPx, tileDrawPx);
            }
          }
          if (entry.status === 'error') failedCount++;
        }
      }
    }

    if (loadedCount > 0) {
      ui.tileStatus = usedFallbackTier ? 'tier2' : 'ready';
    } else if (failedCount >= totalCount && totalCount > 0) {
      ui.tileStatus = 'fallback';
    } else {
      ui.tileStatus = 'loading';
    }

    if (mode === 'satellite') {
      ctx.fillStyle = 'rgba(6, 12, 22, 0.30)';
      ctx.fillRect(0, 0, viewW, viewH);
    } else if (mode === 'dark') {
      ctx.fillStyle = 'rgba(6, 10, 20, 0.16)';
      ctx.fillRect(0, 0, viewW, viewH);
    }
  }

  function drawMapTiles(ctx, proj, mode) {
    drawTilesToViewport(ctx, REEL_W, REEL_H, proj.centerWorld, proj.screenCenterX, proj.screenCenterY, proj.zoom, mode, false);
  }

  function updateTileStatusBadge() {
    const badge = document.getElementById('rg-sns-tile-badge');
    if (!badge) return;
    const camTag = ui.cameraMode === 'fly3d' ? ' · 3D 비행' : ui.cameraMode === 'follow' ? ' · 드론 추적' : '';
    if (ui.mapMode === 'roadmap') {
      badge.textContent =
        ui.tileStatus === 'ready' || ui.tileStatus === 'tier2'
          ? `🗺️ 한글 로드맵 LIVE${camTag}`
          : ui.tileStatus === 'loading'
          ? `🗺️ 로드맵 불러오는 중…`
          : `🗺️ 오프라인 로드맵${camTag}`;
    } else if (ui.mapMode === 'dark') {
      badge.textContent =
        ui.tileStatus === 'ready' || ui.tileStatus === 'tier2' ? `🗺️ 다크맵 LIVE${camTag}` : `🗺️ 다크 지형맵${camTag}`;
    } else {
      badge.textContent =
        ui.tileStatus === 'ready'
          ? `🛰️ 위성사진 LIVE${camTag}`
          : ui.tileStatus === 'tier2'
          ? `🗺️ 대체 지도 LIVE${camTag}`
          : ui.tileStatus === 'loading'
          ? '🛰️ 위성 타일 불러오는 중…'
          : `🛰️ 오프라인 위성 지형${camTag}`;
    }
  }

  // 페이스 속도 정규화(0=느림, 1=빠름) -> 삼성헬스·동영상 스타일 컬러 스펙트럼 (파랑 -> 청록 -> 연두 -> 노랑 -> 주황)
  function paceNormToColor(norm) {
    const t = clamp(norm, 0, 1);
    if (ui.reelTheme === 'energy') {
      const hue = 16 + t * 30;
      return `hsl(${hue.toFixed(0)}, 96%, ${(50 + t * 14).toFixed(0)}%)`;
    }
    // Pace Spectrum: 222deg(Deep Blue) -> 185deg(Cyan) -> 130deg(Green) -> 76deg(Lime-Yellow) -> 24deg(Warm Orange)
    const hue = 224 - t * 144;
    const sat = 88;
    const light = 52 + t * 14;
    return `hsl(${hue.toFixed(0)}, ${sat}%, ${light.toFixed(0)}%)`;
  }

  // 오프스크린 지도 배경 캐시 & 3D 비행용 버퍼
  let reelBgCacheKey = '';
  let reelBgCacheCanvas = null;
  let fly3dFlatCanvas = null;
  let fly3dRotCanvas = null;

  function drawReelVignettes(ctx, lay, mode) {
    const isLight = mode === 'roadmap';
    const topVig = ctx.createLinearGradient(0, 0, 0, lay.topVigH);
    topVig.addColorStop(0, isLight ? 'rgba(10, 16, 26, 0.92)' : 'rgba(6, 10, 18, 0.94)');
    topVig.addColorStop(0.66, isLight ? 'rgba(10, 16, 26, 0.72)' : 'rgba(6, 10, 18, 0.72)');
    topVig.addColorStop(1, 'rgba(6, 10, 18, 0)');
    ctx.fillStyle = topVig;
    ctx.fillRect(0, 0, REEL_W, lay.topVigH);

    const botVig = ctx.createLinearGradient(0, lay.botVigStart, 0, REEL_H);
    botVig.addColorStop(0, 'rgba(6, 10, 18, 0)');
    botVig.addColorStop(0.22, isLight ? 'rgba(10, 16, 26, 0.78)' : 'rgba(6, 10, 18, 0.76)');
    botVig.addColorStop(0.46, isLight ? 'rgba(10, 16, 26, 0.94)' : 'rgba(6, 10, 18, 0.94)');
    botVig.addColorStop(1, 'rgba(5, 8, 16, 0.98)');
    ctx.fillStyle = botVig;
    ctx.fillRect(0, lay.botVigStart, REEL_W, REEL_H - lay.botVigStart);
  }

  function drawCachedMapBackground(ctx, proj, mode, workoutId) {
    const lay = getReelLayout();
    const isStaticCam = ui.cameraMode === 'full';
    const key = `${workoutId}|${mode}|${ui.cameraMode}|${proj.zoom.toFixed(2)}|${Math.round(proj.centerWorld.x)}|${Math.round(proj.centerWorld.y)}|${ui.tileStatus}|${lay.safe ? 'safe' : 'full'}`;
    if (!reelBgCacheCanvas) {
      reelBgCacheCanvas = document.createElement('canvas');
      reelBgCacheCanvas.width = REEL_W;
      reelBgCacheCanvas.height = REEL_H;
    }
    if (isStaticCam && ui.isRecording && reelBgCacheKey === key) {
      ctx.drawImage(reelBgCacheCanvas, 0, 0);
      return;
    }
    const bgCtx = reelBgCacheCanvas.getContext('2d');
    drawMapTiles(bgCtx, proj, mode);
    reelBgCacheKey = key;
    ctx.drawImage(reelBgCacheCanvas, 0, 0);
  }

  // 3D 시네마틱 입체 비행 렌더러 (자연스러운 32도 경사 + 1:1 종횡비 보정 -> 늘어짐/어지러움 제로!)
  function render3DFlyoverFrame(ctx, cam, p, workout) {
    const lay = getReelLayout();
    const SQ = 960;
    const HALF = SQ / 2;

    if (!fly3dFlatCanvas || fly3dFlatCanvas.width !== SQ) {
      fly3dFlatCanvas = document.createElement('canvas');
      fly3dFlatCanvas.width = SQ;
      fly3dFlatCanvas.height = SQ;
    }

    const flatCtx = fly3dFlatCanvas.getContext('2d');
    const centerWorld = latLngToWorldPx(cam.centerLat, cam.centerLng, cam.zoom);

    drawTilesToViewport(flatCtx, SQ, SQ, centerWorld, HALF, HALF, cam.zoom, ui.mapMode, true);

    const flatPts = cam.prep.pts.map((pt) => {
      const wp = latLngToWorldPx(pt.lat, pt.lng, cam.zoom);
      return {
        x: HALF + (wp.x - centerWorld.x),
        y: HALF + (wp.y - centerWorld.y),
        cumKm: pt.cumKm,
        ele: pt.ele
      };
    });

    drawReelAnimatedRoute(flatCtx, flatPts, cam.prep.totalTrackKm, p, workout, {
      onFlat3D: true,
      skipLegend: true,
      skipMarkers: false
    });

    const skyGrad = ctx.createLinearGradient(0, 0, 0, 420);
    if (ui.mapMode === 'roadmap') {
      skyGrad.addColorStop(0, '#0B1324');
      skyGrad.addColorStop(0.62, '#1A2D4A');
      skyGrad.addColorStop(1, '#6C94BC');
    } else {
      skyGrad.addColorStop(0, '#050912');
      skyGrad.addColorStop(0.68, '#0E192C');
      skyGrad.addColorStop(1, '#1B2E48');
    }
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, REEL_W, REEL_H);

    // 자연스러운 3D 원근(늘어짐 방지: 가로 축소율 ~1.35x, 세로 소스/타겟 1:1 매칭!)
    const tilt = clamp(cam.tilt, 0, 1);
    const horizonY = Math.round(lay.safe ? 276 : 236);
    const bottomY = Math.round(lay.botVigStart + 220);
    const totalH = bottomY - horizonY;
    const stripH = 2;

    const farSpanW = 560 + 130 * tilt;   // 690 at tilt=1 (멀리 완만하게 수렴)
    const nearSpanW = 560 - 60 * tilt;   // 500 at tilt=1 (가로 늘어짐 방지!)
    const farY = HALF - (255 + 35 * tilt);
    const nearY = HALF + (265 + 25 * tilt);

    for (let y = horizonY; y < bottomY; y += stripH) {
      const v = (y - horizonY) / totalH;
      const persp = tilt > 0.01 ? Math.pow(v, 1 + 0.28 * tilt) : v;
      const srcW = farSpanW + (nearSpanW - farSpanW) * persp;
      const srcY = farY + (nearY - farY) * persp;
      const srcX = HALF - srcW * 0.5;
      if (srcY < 0 || srcY >= SQ - 3) continue;
      ctx.drawImage(
        fly3dFlatCanvas,
        clamp(srcX, 0, SQ - 4),
        srcY,
        clamp(srcW, 4, SQ),
        2.2,
        0,
        y,
        REEL_W,
        stripH + 0.6
      );
    }

    if (tilt > 0.05) {
      const haze = ctx.createLinearGradient(0, horizonY - 10, 0, horizonY + 110);
      if (ui.mapMode === 'roadmap') {
        haze.addColorStop(0, `rgba(108, 148, 188, ${(0.88 * tilt).toFixed(2)})`);
        haze.addColorStop(0.4, `rgba(186, 214, 240, ${(0.42 * tilt).toFixed(2)})`);
        haze.addColorStop(1, 'rgba(186, 214, 240, 0)');
      } else {
        haze.addColorStop(0, `rgba(16, 28, 46, ${(0.90 * tilt).toFixed(2)})`);
        haze.addColorStop(0.4, `rgba(22, 38, 62, ${(0.45 * tilt).toFixed(2)})`);
        haze.addColorStop(1, 'rgba(22, 38, 62, 0)');
      }
      ctx.fillStyle = haze;
      ctx.fillRect(0, horizonY - 10, REEL_W, 125);
    }

    drawReelVignettes(ctx, lay, ui.mapMode);
    drawReelPaceLegend(ctx);
  }

  function renderReelFrame(progressRaw) {
    const canvas = document.getElementById('rg-sns-reel-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = getSelectedWorkout();
    if (!w) return;
    const goal = getPrimaryGoal();
    const p = clamp(progressRaw, 0, 1);
    const hasTrack = Array.isArray(w.gpsTrack) && w.gpsTrack.length >= 2;
    const lay = getReelLayout();

    if (hasTrack) {
      const cam = computeCameraState(w.gpsTrack, p, ui.cameraMode);
      if (ui.cameraMode === 'fly3d' && cam && cam.tilt > 0.06) {
        render3DFlyoverFrame(ctx, cam, p, w);
      } else {
        const proj = computeMapProjection(w.gpsTrack, cam);
        drawCachedMapBackground(ctx, proj, ui.mapMode, w.id);
        drawReelAnimatedRoute(ctx, proj.screenPts, proj.totalTrackKm, p, w, { skipLegend: true });
        drawReelVignettes(ctx, lay, ui.mapMode);
        drawReelPaceLegend(ctx);
      }
    } else {
      ctx.drawImage(getProceduralFallbackMap(ui.mapMode === 'roadmap' ? 'roadmap' : 'dark'), 0, 0);
      ctx.fillStyle = 'rgba(6, 10, 18, 0.78)';
      ctx.fillRect(0, 0, REEL_W, REEL_H);

      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(226, 232, 240, 0.94)';
      ctx.font = '800 25px "Pretendard", sans-serif';
      if (w.routeNeedsConsent && w.hcSessionId) {
        ctx.fillText('헬스 커넥트 GPS 경로 동의 필요', REEL_W / 2, 540);
        ctx.fillStyle = 'rgba(148, 163, 184, 0.92)';
        ctx.font = '600 18px "Pretendard", sans-serif';
        ctx.fillText('아래 [GPS 경로 1탭 불러오기]를 누르면', REEL_W / 2, 586);
        ctx.fillText('GPX 다운로드 없이 바로 지도가 표시돼요!', REEL_W / 2, 618);
      } else {
        ctx.fillText('삼성헬스 GPS 경로가 아직 없어요', REEL_W / 2, 540);
        ctx.fillStyle = 'rgba(148, 163, 184, 0.92)';
        ctx.font = '600 18px "Pretendard", sans-serif';
        ctx.fillText('① 헬스 커넥트 → 꿀런 → 운동 경로 [항상 허용] 켜기', REEL_W / 2, 586);
        ctx.fillText('② 또는 삼성헬스 ⋮ → GPX 경로 공유 → [꿀런] 선택', REEL_W / 2, 618);
      }
      ctx.restore();
    }

    // 4. Top Header: Date & Weather
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(226, 232, 240, 0.92)';
    ctx.font = '600 22px "Pretendard", sans-serif';
    ctx.fillText(formatDateKoreanLong(w.date, w.timeLabel), 42, lay.dateY);

    if (w.weather) {
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(226, 232, 240, 0.88)';
      ctx.fillText(w.weather, REEL_W - 42, lay.dateY);
    }

    // 5. Top 1km Split Pace Bar Chart
    const currentDist = w.distance * p;
    drawReelSplitBars(ctx, w.splits, currentDist, w.distance);

    // 6. Bottom Giant Count-Up Distance + Race D-Day + 4 Metrics + Dual Line Chart
    drawReelBottomOverlay(ctx, w, goal, p, currentDist);
  }

  function drawReelSplitBars(ctx, splits, currentDist, totalDist) {
    const lay = getReelLayout();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(148, 163, 184, 0.92)';
    ctx.font = '600 20px "Pretendard", sans-serif';
    ctx.fillText('구간 페이스/km', 42, lay.splitLabelY);

    if (!splits || splits.length === 0) return;
    // 풀마라톤(42km+)까지 전 구간 표시 (15km 제한 해제!)
    const displaySplits = splits;
    const count = displaySplits.length;

    let fastestIdx = 0;
    let minPace = Infinity;
    let maxPace = -Infinity;
    const hasSignificant = displaySplits.some((s) => (s.distKm || 1) >= 0.25);
    displaySplits.forEach((s, i) => {
      const eligible = !hasSignificant || (s.distKm || 1) >= 0.25;
      if (eligible && s.paceSec < minPace) {
        minPace = s.paceSec;
        fastestIdx = i;
      }
      if (s.paceSec > maxPace) maxPace = s.paceSec;
    });
    if (!Number.isFinite(minPace)) minPace = displaySplits[0].paceSec;
    const paceSpread = Math.max(15, maxPace - minPace);

    const chartX = 42;
    const chartW = REEL_W - 84;
    const baseY = lay.splitBaseY;
    const maxBarH = lay.splitMaxBarH;
    const gap = count > 30 ? 3 : count > 18 ? 5 : count > 10 ? 8 : 12;
    const barW = Math.max(6, Math.min(44, (chartW - gap * (count - 1)) / count));
    const tickStep = count > 24 ? 10 : 5;

    let cumKmCursor = 0;
    displaySplits.forEach((sp, i) => {
      const segDist = Number(sp.distKm) > 0 ? Number(sp.distKm) : 1;
      const segStartKm = cumKmCursor;
      cumKmCursor += segDist;
      const kmThreshold = i + 1;
      const appearWindow = Math.max(0.15, segDist * 0.55);
      const appearT = clamp((currentDist - (segStartKm + segDist * 0.35)) / appearWindow, 0, 1);
      if (appearT <= 0.01) return;

      const spring = easeOutCubic(appearT);
      const speedNorm = 1 - (sp.paceSec - minPace) / paceSpread;
      const targetH = (26 + speedNorm * (maxBarH - 26)) * spring;
      const bx = chartX + i * (barW + gap);
      const by = baseY - targetH;

      const barGrad = ctx.createLinearGradient(bx, by, bx, baseY);
      if (ui.reelTheme === 'energy') {
        if (i === fastestIdx) {
          barGrad.addColorStop(0, '#FFD166');
          barGrad.addColorStop(1, '#FC4C02');
        } else {
          const hue = 16 + speedNorm * 28;
          barGrad.addColorStop(0, `hsl(${hue}, 96%, ${52 + speedNorm * 14}%)`);
          barGrad.addColorStop(1, `hsl(${hue - 8}, 90%, 38%)`);
        }
      } else {
        const topCol = paceNormToColor(speedNorm);
        const botCol = paceNormToColor(Math.max(0, speedNorm - 0.25));
        barGrad.addColorStop(0, topCol);
        barGrad.addColorStop(1, botCol);
      }

      roundRectPath(ctx, bx, by, barW, targetH, Math.min(7, barW / 2.2));
      ctx.fillStyle = barGrad;
      ctx.fill();

      // Fastest split callout above bar
      if (i === fastestIdx && appearT > 0.75) {
        ctx.save();
        ctx.globalAlpha = clamp((appearT - 0.75) / 0.25, 0, 1);
        ctx.fillStyle = ui.reelTheme === 'energy' ? '#FFD166' : '#BEF264';
        ctx.textAlign = 'center';
        ctx.font = '800 22px "Montserrat", "Pretendard", sans-serif';
        const labelX = clamp(bx + barW / 2, 74, REEL_W - 74);
        ctx.fillText(formatPace(sp.paceSec), labelX, by - 16);
        ctx.restore();
      }

      // Tick markers (5/10/15 or 10/20/30/40 — 40 바로 옆 41 겹침 방지)
      if (kmThreshold % tickStep === 0 || (count > 15 && kmThreshold === count && count % tickStep >= 3)) {
        ctx.fillStyle = 'rgba(148, 163, 184, 0.78)';
        ctx.textAlign = 'center';
        ctx.font = '600 17px "Montserrat", sans-serif';
        ctx.fillText(String(kmThreshold), bx + barW / 2, baseY + 18);
      }
    });
  }

  function drawReelPaceLegend(ctx) {
    if (ui.reelTheme !== 'pace') return;
    ctx.save();
    const lay = getReelLayout();
    // 우측 캐릭터와 겹치지 않도록 좌측(거리 숫자 위 빈 공간)에 깔끔하게 배치!
    const lx = 40;
    const ly = lay.paceLegendY - 12;
    roundRectPath(ctx, lx, ly, 174, 30, 15);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.fill();
    ctx.textBaseline = 'middle';
    ctx.font = '700 13px "Pretendard", sans-serif';
    ctx.fillStyle = '#E2E8F0';
    ctx.textAlign = 'left';
    ctx.fillText('느림', lx + 12, ly + 15);
    for (let d = 0; d < 6; d++) {
      ctx.beginPath();
      ctx.arc(lx + 54 + d * 13, ly + 15, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = paceNormToColor(d / 5);
      ctx.fill();
    }
    ctx.fillStyle = '#E2E8F0';
    ctx.textAlign = 'right';
    ctx.fillText('빠름', lx + 162, ly + 15);
    ctx.restore();
  }

  function drawReelAnimatedRoute(ctx, pts, totalTrackKm, p, workout, opts) {
    if (!pts || pts.length < 2) return;
    const options = opts || {};
    const isRoadmap = ui.mapMode === 'roadmap';
    const isDynamicCam = ui.cameraMode !== 'full';
    const scaleW = options.onFlat3D ? 1.25 : 1;
    const workoutDist = workout.distance || totalTrackKm || 1;
    const splits = Array.isArray(workout.splits) ? workout.splits : [];
    const track = Array.isArray(workout.gpsTrack) ? workout.gpsTrack : [];

    let minPace = Infinity;
    let maxPace = -Infinity;
    splits.forEach((s) => {
      if (s && s.paceSec > 0) {
        if (s.paceSec < minPace) minPace = s.paceSec;
        if (s.paceSec > maxPace) maxPace = s.paceSec;
      }
    });
    if (!Number.isFinite(minPace)) {
      minPace = (workout.avgPaceSec || 320) - 20;
      maxPace = (workout.avgPaceSec || 320) + 20;
    }
    const spread = Math.max(15, maxPace - minPace);

    function speedNormAtIndex(ptIdx, cumKmVal) {
      const tp = track[ptIdx];
      let paceSec = tp && tp.paceSec > 100 ? tp.paceSec : 0;
      if (!paceSec && splits.length > 0) {
        const kmIdx = clamp(Math.floor((cumKmVal / Math.max(0.01, totalTrackKm)) * splits.length), 0, splits.length - 1);
        paceSec = splits[kmIdx] ? splits[kmIdx].paceSec : workout.avgPaceSec;
      }
      if (!paceSec) paceSec = workout.avgPaceSec || 320;
      return clamp(1 - (paceSec - minPace) / spread, 0, 1);
    }

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.beginPath();
    pts.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
    ctx.strokeStyle = isRoadmap ? 'rgba(15, 23, 42, 0.18)' : 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 6 * scaleW;
    ctx.stroke();

    const targetKm = totalTrackKm * p;
    const activePts = [{ x: pts[0].x, y: pts[0].y, cumKm: pts[0].cumKm, norm: speedNormAtIndex(0, 0) }];
    let headPt = activePts[0];

    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const curr = pts[i];
      if (curr.cumKm <= targetKm) {
        headPt = { x: curr.x, y: curr.y, cumKm: curr.cumKm, norm: speedNormAtIndex(i, curr.cumKm) };
        activePts.push(headPt);
      } else {
        const segLen = Math.max(0.00001, curr.cumKm - prev.cumKm);
        const frac = clamp((targetKm - prev.cumKm) / segLen, 0, 1);
        headPt = {
          x: prev.x + (curr.x - prev.x) * frac,
          y: prev.y + (curr.y - prev.y) * frac,
          cumKm: targetKm,
          norm: speedNormAtIndex(i, targetKm)
        };
        activePts.push(headPt);
        break;
      }
    }

    if (activePts.length >= 2) {
      if (isRoadmap) {
        ctx.beginPath();
        activePts.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x + 2, pt.y + 3) : ctx.lineTo(pt.x + 2, pt.y + 3)));
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.34)';
        ctx.lineWidth = 15 * scaleW;
        ctx.stroke();

        ctx.beginPath();
        activePts.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
        ctx.lineWidth = 11.5 * scaleW;
        ctx.stroke();
      } else {
        ctx.beginPath();
        activePts.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
        ctx.strokeStyle = ui.reelTheme === 'energy' ? 'rgba(252, 76, 2, 0.32)' : 'rgba(56, 189, 248, 0.28)';
        ctx.lineWidth = 18 * scaleW;
        ctx.stroke();
      }

      for (let i = 1; i < activePts.length; i++) {
        const a = activePts[i - 1];
        const b = activePts[i];
        const segCol = paceNormToColor((a.norm + b.norm) * 0.5);
        const isRecent = !isDynamicCam || p > 0.88 || targetKm - b.cumKm <= 0.75;
        ctx.save();
        ctx.globalAlpha = isRecent ? 1 : 0.68;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = segCol;
        ctx.lineWidth = (isRecent ? 7.6 : 6.4) * scaleW;
        ctx.stroke();
        ctx.restore();
      }
    }

    if (!options.skipMarkers) {
      const totalWholeKm = Math.floor(workoutDist);
      const currentWorkoutKm = workoutDist * p;
      const markerStep = !isDynamicCam && totalWholeKm >= 25 ? 5 : !isDynamicCam && totalWholeKm >= 16 ? 2 : 1;
      const lay = getReelLayout();
      const candidates = [];
      for (let km = markerStep; km <= totalWholeKm; km += markerStep) {
        if (currentWorkoutKm < km) break;
        const fracOfRoute = km / Math.max(0.01, workoutDist);
        const kmTrackPos = totalTrackKm * fracOfRoute;
        const pt = samplePointAtKm(pts, kmTrackPos);
        if (!pt) continue;
        candidates.push({ km, x: pt.x, y: pt.y });
      }

      const placed = [];
      const minGapPx = 34;
      const safeLeft = options.onFlat3D ? 180 : 32;
      const safeRight = options.onFlat3D ? 780 : REEL_W - 32;
      const safeTop = options.onFlat3D ? 210 : lay.splitBaseY + 28;
      const safeBot = options.onFlat3D ? 750 : lay.botVigStart + 16;

      for (let i = candidates.length - 1; i >= 0; i--) {
        const m = candidates[i];
        if (m.x < safeLeft || m.x > safeRight || m.y < safeTop || m.y > safeBot) continue;
        if (placed.some((q) => Math.hypot(m.x - q.x, m.y - q.y) < minGapPx)) continue;
        placed.push(m);
      }

      placed.reverse().forEach((m) => {
        const popT = clamp((currentWorkoutKm - m.km) / 0.25, 0, 1);
        const scale = easeOutBack(popT);
        const r = 13 * scale;

        ctx.save();
        ctx.beginPath();
        ctx.arc(m.x, m.y, r, 0, Math.PI * 2);
        ctx.fillStyle = '#0F172A';
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2.5;
        ctx.stroke();

        if (scale > 0.6) {
          ctx.fillStyle = '#FFFFFF';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.font = '800 13px "Montserrat", sans-serif';
          ctx.fillText(String(m.km), m.x, m.y + 0.5);
        }
        ctx.restore();
      });
    }

    const headCol = isRoadmap || ui.reelTheme === 'energy' ? '#FC4C02' : '#3B82F6';
    const pulse = 1 + Math.sin(Date.now() * 0.01) * 0.16;
    const halo = ctx.createRadialGradient(headPt.x, headPt.y, 4 * scaleW, headPt.x, headPt.y, 30 * scaleW * pulse);
    halo.addColorStop(0, isRoadmap || ui.reelTheme === 'energy' ? 'rgba(255, 160, 82, 0.9)' : 'rgba(125, 211, 252, 0.9)');
    halo.addColorStop(0.5, isRoadmap || ui.reelTheme === 'energy' ? 'rgba(252, 76, 2, 0.45)' : 'rgba(59, 130, 246, 0.45)');
    halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(headPt.x, headPt.y, 30 * scaleW * pulse, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(headPt.x, headPt.y, 11 * scaleW, 0, Math.PI * 2);
    ctx.fillStyle = headCol;
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 4 * scaleW;
    ctx.stroke();

    if (!options.skipLegend) {
      drawReelPaceLegend(ctx);
    }

    ctx.restore();
  }

  function samplePointAtKm(pts, kmVal) {
    for (let i = 1; i < pts.length; i++) {
      if (pts[i].cumKm >= kmVal) {
        const prev = pts[i - 1];
        const curr = pts[i];
        const seg = Math.max(0.00001, curr.cumKm - prev.cumKm);
        const f = clamp((kmVal - prev.cumKm) / seg, 0, 1);
        return {
          x: prev.x + (curr.x - prev.x) * f,
          y: prev.y + (curr.y - prev.y) * f
        };
      }
    }
    return pts[pts.length - 1];
  }

  function resolveWorkoutEventLabel(w) {
    const RG = getRG();
    const dObj = parseDateSafe(w && w.date);
    const ymd = `${dObj.getFullYear()}-${String(dObj.getMonth() + 1).padStart(2, '0')}-${String(dObj.getDate()).padStart(2, '0')}`;
    const yearStr = String(dObj.getFullYear());
    const dist = Number((w && w.distance) || 0);
    const distTag = dist >= 40 ? '풀' : dist >= 20 ? '하프' : dist >= 9 ? '10K' : '5K';

    // 1순위: 사용자가 직접 입력한 릴스 제목
    const custom = String((w && w.customLabel) || '').trim();
    if (custom) {
      return { isRace: true, isCustom: true, label: custom, rawRaceName: custom };
    }

    let matchedName = '';
    const completedRaces = (RG && RG.state && Array.isArray(RG.state.completedRaces)) ? RG.state.completedRaces : [];
    const compHit = completedRaces.find((r) => r && r.date === ymd && r.name);
    if (compHit) {
      matchedName = String(compHit.name).trim();
    } else if (dist >= 4.5 && RG && RG.races && typeof RG.races.getAll === 'function') {
      const sameDayRaces = RG.races.getAll().filter((r) => r && r.date === ymd);
      if (sameDayRaces.length) {
        sameDayRaces.sort((a, b) => {
          const aMatch = Array.isArray(a.distances) && a.distances.includes(distTag) ? 1 : 0;
          const bMatch = Array.isArray(b.distances) && b.distances.includes(distTag) ? 1 : 0;
          if (aMatch !== bMatch) return bMatch - aMatch;
          return Number(Boolean(b.isMajor)) - Number(Boolean(a.isMajor));
        });
        matchedName = String(sameDayRaces[0].name || '').trim();
      }
    }

    if (matchedName) {
      const fullRace = /^20\d{2}/.test(matchedName) ? matchedName : `${yearStr} ${matchedName}`;
      return { isRace: true, isCustom: false, label: fullRace, rawRaceName: matchedName };
    }

    const rawTitle = String((w && w.title) || '')
      .replace(/\.(gpx|tcx|csv)$/i, '')
      .trim();
    const isRawTimestamp = /^\d{8}[_-]?\d{4,6}$/.test(rawTitle);
    const rawLoc = String((w && w.location) || '').trim();
    const genericLocs = ['GPS 야외 코스', 'GPS 기록', '실내/위치 정보 없음', '삼성헬스', '애플건강', 'GPX 파일', ''];
    const cleanLoc = genericLocs.includes(rawLoc) ? '' : rawLoc;
    const distLabel = dist >= 40 ? '풀코스 러닝' : dist >= 20 ? '하프 러닝' : `${(w && w.timeOfDay) || '야외 러닝'}`;
    const label = rawTitle && rawTitle !== '러닝 기록' && !isRawTimestamp
      ? rawTitle
      : (cleanLoc || `${dObj.getMonth() + 1}월 ${dObj.getDate()}일 ${distLabel}`);
    return { isRace: false, isCustom: false, label, rawRaceName: '' };
  }

  function drawReelBottomOverlay(ctx, w, goal, p, currentDist) {
    const lay = getReelLayout();
    // 1. Huge italic count-up distance (reference video centerpiece)
    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `italic 900 ${lay.distFontSize}px "Montserrat", "Pretendard", sans-serif`;
    const distStr = currentDist.toFixed(2);
    ctx.fillText(distStr, 40, lay.distBaselineY);
    const dw = ctx.measureText(distStr).width;

    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.font = `italic 700 ${lay.distUnitFontSize}px "Montserrat", sans-serif`;
    ctx.fillText('km', 40 + dw + 14, lay.distBaselineY - 4);
    ctx.restore();

    // 2. Event/Run Name + NEXT Goal D-Day line (사용자 직접 입력 우선, .gpx 파일명 제거!)
    const ev = resolveWorkoutEventLabel(w);
    const hasGoalDday = Boolean(goal && goal.dDay && goal.name && goal.name !== ev.rawRaceName);
    const startsWithEmoji = /^[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u.test(ev.label);
    const leftText = startsWithEmoji ? ev.label : `${ev.isRace ? '' : ''} ${ev.label}`;
    const midText = hasGoalDday ? '  ·  NEXT ' : '';
    const rightText = hasGoalDday ? `${goal.name} ${goal.dDay}` : '';

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const maxLineW = REEL_W - 88;
    let fontSize = 22;
    while (fontSize >= 17) {
      ctx.font = `700 ${fontSize}px "Pretendard", "Montserrat", sans-serif`;
      const totalW = ctx.measureText(leftText + midText + rightText).width;
      if (totalW <= maxLineW) break;
      fontSize -= 1;
    }

    ctx.font = `800 ${fontSize}px "Pretendard", "Montserrat", sans-serif`;
    const leftFitted = hasGoalDday ? fitTextToWidth(ctx, leftText, maxLineW * 0.56) : fitTextToWidth(ctx, leftText, maxLineW);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(leftFitted, 44, lay.eventY);
    let curX = 44 + ctx.measureText(leftFitted).width;

    if (hasGoalDday) {
      ctx.font = `700 ${Math.max(15, fontSize - 2)}px "Montserrat", "Pretendard", sans-serif`;
      ctx.fillStyle = 'rgba(148, 163, 184, 0.92)';
      ctx.fillText(midText, curX, lay.eventY);
      curX += ctx.measureText(midText).width;

      ctx.font = `800 ${fontSize}px "Pretendard", "Montserrat", sans-serif`;
      ctx.fillStyle = '#FF7A26';
      const rightFitted = fitTextToWidth(ctx, rightText, Math.max(80, 44 + maxLineW - curX));
      ctx.fillText(rightFitted, curX, lay.eventY);
    }

    // 3. 4 Key Metrics Row (Pace / Time / HR / Calories)
    const rowY = lay.metricsValY;
    const stats = [
      { v: formatPace(w.avgPaceSec), u: '', l: '페이스 /km' },
      { v: formatDuration(w.durationSec), u: '', l: '시간' },
      { v: w.avgHr ? String(w.avgHr) : '-', u: w.avgHr ? ' bpm' : '', l: '심박' },
      { v: String(w.calories), u: ' kcal', l: '칼로리' }
    ];
    const colW = (REEL_W - 84) / 4;
    stats.forEach((st, i) => {
      const sx = 44 + i * colW;
      ctx.textAlign = 'left';
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `800 ${lay.metricsValFontSize}px "Montserrat", "Pretendard", sans-serif`;
      ctx.fillText(st.v, sx, rowY);
      if (st.u) {
        const vw = ctx.measureText(st.v).width;
        ctx.fillStyle = 'rgba(226, 232, 240, 0.75)';
        ctx.font = '600 18px "Pretendard", sans-serif';
        ctx.fillText(st.u, sx + vw, rowY + 4);
      }
      ctx.fillStyle = 'rgba(148, 163, 184, 0.88)';
      ctx.font = '600 17px "Pretendard", sans-serif';
      ctx.fillText(st.l, sx, lay.metricsLblY);
    });

    // 4. Synced Triple Telemetry Graph (Elevation + Pace + Heart Rate)
    drawReelDualGraph(ctx, w, p);

    // 5. Optional Animated Celebration Mascot Sticker on Reel (자유 드래그·크기 조절 지원!)
    if (ui.showReelMascot) {
      const tf = ui.reelMascot || { scale: 1, dx: 0, dy: 0, editMode: false, dragging: false };
      const animT = (ui.isPlaying || ui.isRecording)
        ? ui.reelAnimTimeSec
        : (ui.progress >= 0.70 ? 4.2 : ui.progress * 5.2);
      const rect = drawAnimatedMascotSticker(ctx, {
        cx: lay.mascotCx + (Number(tf.dx) || 0),
        cy: lay.mascotCy + (Number(tf.dy) || 0),
        baseH: lay.mascotH,
        scale: Number(tf.scale) || 1,
        anim: ui.mascotAnim,
        timeSec: animT,
        shadowColor: 'rgba(0,0,0,0.55)',
        shadowBlur: 18,
        withFloorShadow: true,
        boundsW: REEL_W,
        boundsH: REEL_H,
        freezeForDrag: Boolean(tf.dragging),
        onImageLoad: () => {
          if (ui.subMode === 'reel' && !ui.isPlaying) renderReelFrame(ui.progress);
        }
      });
      if (ui.reelMascot) ui.reelMascot.rect = rect;

      if (tf.editMode && !ui.isRecording && rect) {
        ctx.save();
        ctx.strokeStyle = tf.dragging ? '#FFD166' : 'rgba(252, 76, 2, 0.92)';
        ctx.lineWidth = tf.dragging ? 4 : 3;
        ctx.setLineDash([12, 8]);
        roundRectPath(ctx, rect.x - 8, rect.y - 8, rect.w + 16, rect.h + 16, 20);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#FC4C02';
        ctx.lineWidth = 2.5;
        [
          [rect.x - 8, rect.y - 8],
          [rect.x + rect.w + 8, rect.y - 8],
          [rect.x - 8, rect.y + rect.h + 8],
          [rect.x + rect.w + 8, rect.y + rect.h + 8]
        ].forEach(([hx, hy]) => {
          ctx.beginPath();
          ctx.arc(hx, hy, 7, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        });
        ctx.restore();
      }
    } else if (ui.reelMascot) {
      ui.reelMascot.rect = null;
    }

    // 6. Subtle KKULRUN Watermark
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(255, 138, 61, 0.92)';
    ctx.font = '800 18px "Montserrat", "Pretendard", sans-serif';
    ctx.fillText('KKULRUN · 꿀런', REEL_W - 42, lay.watermarkY);
  }

  function buildElevationSeries(w, N) {
    const track = Array.isArray(w && w.gpsTrack) ? w.gpsTrack : [];
    const splits = Array.isArray(w && w.splits) ? w.splits : [];
    const totalGainTarget = Math.max(0, Number((w && w.elevationGain) || 0));

    let rawEle = [];
    if (track.length >= 4) {
      const trackEles = track.map((pt) => Number(pt && pt.ele));
      const validEles = trackEles.filter((v) => Number.isFinite(v));
      const spread = validEles.length ? Math.max(...validEles) - Math.min(...validEles) : 0;
      if (spread >= 1.0) {
        for (let i = 0; i <= N; i++) {
          const idxF = (i / N) * (track.length - 1);
          const lo = Math.floor(idxF);
          const hi = Math.min(track.length - 1, lo + 1);
          const f = idxF - lo;
          const eLo = Number(track[lo].ele) || 0;
          const eHi = Number(track[hi].ele) || eLo;
          rawEle.push(eLo + (eHi - eLo) * f);
        }
      }
    }

    if (!rawEle.length && splits.length >= 2) {
      const hasSplitEle = splits.some((s) => Number(s && s.eleDiff) !== 0);
      if (hasSplitEle) {
        const cum = [0];
        splits.forEach((s) => cum.push(cum[cum.length - 1] + (Number(s && s.eleDiff) || 0)));
        for (let i = 0; i <= N; i++) {
          const idxF = (i / N) * (cum.length - 1);
          const lo = Math.floor(idxF);
          const hi = Math.min(cum.length - 1, lo + 1);
          const f = idxF - lo;
          rawEle.push(cum[lo] + (cum[hi] - cum[lo]) * f);
        }
      }
    }

    if (!rawEle.length) {
      return { hasEle: totalGainTarget > 0, eleArr: new Array(N + 1).fill(0), gainArr: Array.from({ length: N + 1 }, (_, i) => Math.round((i / N) * totalGainTarget)) };
    }

    // 부드러운 3포인트 스무딩으로 산악 능선 실루엣 정리
    const smoothEle = rawEle.map((v, i) => {
      if (i === 0 || i === rawEle.length - 1) return v;
      return (rawEle[i - 1] + v * 2 + rawEle[i + 1]) / 4;
    });

    // 진행도별 누적 상승고도 계산 후 공식 elevationGain에 비율 정렬
    const rawGain = [0];
    for (let i = 1; i < smoothEle.length; i++) {
      const diff = smoothEle[i] - smoothEle[i - 1];
      rawGain.push(rawGain[i - 1] + (diff > 0 ? diff : 0));
    }
    const maxRawGain = rawGain[rawGain.length - 1];
    const gainArr = rawGain.map((g, i) => {
      if (totalGainTarget > 0) {
        return maxRawGain > 0.5 ? Math.round((g / maxRawGain) * totalGainTarget) : Math.round((i / N) * totalGainTarget);
      }
      return Math.round(g);
    });

    return { hasEle: true, eleArr: smoothEle, gainArr };
  }

  function drawReelDualGraph(ctx, w, p) {
    const lay = getReelLayout();
    const splits = Array.isArray(w && w.splits) ? w.splits : [];
    const gx = 44;
    const gy = lay.graphY;
    const gw = REEL_W - 88;
    const gh = lay.graphH;
    const legY = lay.graphLegY;

    // Build series directly from real splits & GPS elevation (no fake sine noise)
    const N = 36;
    const paceArr = [];
    const hrArr = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const idxF = t * Math.max(0, splits.length - 1);
      const lo = Math.floor(idxF);
      const hi = Math.min(splits.length - 1, lo + 1);
      const f = idxF - lo;
      const spLo = splits[lo] || { paceSec: 330, hr: 0 };
      const spHi = splits[hi] || spLo;
      paceArr.push(spLo.paceSec + (spHi.paceSec - spLo.paceSec) * f);
      hrArr.push((spLo.hr || 0) + ((spHi.hr || 0) - (spLo.hr || 0)) * f);
    }

    const eleSeries = ui.showElevationGraph ? buildElevationSeries(w, N) : { hasEle: false, eleArr: [], gainArr: [] };
    const showEle = Boolean(ui.showElevationGraph && eleSeries.hasEle);

    const currIdxF = p * N;
    const currIdx = clamp(Math.floor(currIdxF), 0, N);
    const livePace = paceArr[currIdx];
    const liveHr = Math.round(hrArr[currIdx]);
    const liveGain = showEle ? (eleSeries.gainArr[currIdx] || 0) : 0;

    // Legend row above chart (3 metrics cleanly spaced)
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const legFont = showEle ? '700 18px "Pretendard", "Montserrat", sans-serif' : '700 20px "Pretendard", "Montserrat", sans-serif';
    ctx.font = legFont;

    // 1) White line legend (Pace)
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(gx, legY);
    ctx.lineTo(gx + 18, legY);
    ctx.stroke();

    ctx.fillStyle = 'rgba(241, 245, 249, 0.94)';
    ctx.fillText(`페이스 ${formatPace(livePace)}`, gx + 25, legY);

    // 2) Coral-Red line legend (HR)
    const hrLegX = showEle ? gx + 206 : gx + 245;
    ctx.strokeStyle = '#FF5252';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(hrLegX, legY);
    ctx.lineTo(hrLegX + 18, legY);
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 130, 130, 0.96)';
    ctx.fillText(`심박 ${liveHr > 0 ? liveHr + ' bpm' : '-'}`, hrLegX + 25, legY);

    // 3) Emerald mountain legend (Elevation Gain)
    if (showEle) {
      const eleLegX = gx + 422;
      ctx.fillStyle = '#34D399';
      ctx.beginPath();
      ctx.moveTo(eleLegX + 9, legY - 7);
      ctx.lineTo(eleLegX + 18, legY + 6);
      ctx.lineTo(eleLegX, legY + 6);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#6EE7B7';
      ctx.fillText(`상승고도 +${liveGain}m`, eleLegX + 25, legY);
    }

    // Baseline grid
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(gx, gy + gh);
    ctx.lineTo(gx + gw, gy + gh);
    ctx.moveTo(gx, gy + gh * 0.5);
    ctx.lineTo(gx + gw, gy + gh * 0.5);
    ctx.stroke();

    const endCount = Math.max(1, Math.round(p * N));

    // Draw Elevation mountain silhouette area FIRST (behind Pace & HR lines)
    if (showEle && eleSeries.eleArr.length > 1) {
      const eMin = Math.min(...eleSeries.eleArr);
      const eMax = Math.max(...eleSeries.eleArr);
      const eSpan = Math.max(4, eMax - eMin);
      const padMin = eMin - eSpan * 0.1;
      const padMax = eMax + eSpan * 0.12;

      ctx.save();
      ctx.beginPath();
      let lastX = gx;
      let lastY = gy + gh;
      for (let i = 0; i <= endCount; i++) {
        const x = gx + (i / N) * gw;
        const norm = (eleSeries.eleArr[i] - padMin) / Math.max(1, padMax - padMin);
        const y = gy + gh - clamp(norm, 0.08, 0.9) * gh;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        lastX = x;
        lastY = y;
      }

      // Soft emerald filled area under elevation profile
      ctx.save();
      ctx.lineTo(lastX, gy + gh);
      ctx.lineTo(gx, gy + gh);
      ctx.closePath();
      const eleGrad = ctx.createLinearGradient(0, gy, 0, gy + gh);
      eleGrad.addColorStop(0, 'rgba(52, 211, 153, 0.32)');
      eleGrad.addColorStop(1, 'rgba(52, 211, 153, 0.03)');
      ctx.fillStyle = eleGrad;
      ctx.fill();
      ctx.restore();

      // Crisp emerald ridge line
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.88)';
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();

      ctx.fillStyle = '#34D399';
      ctx.beginPath();
      ctx.arc(lastX, lastY, 3.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    const pMin = Math.min(...paceArr) - 10;
    const pMax = Math.max(...paceArr) + 10;
    const hMin = Math.min(...hrArr) - 8;
    const hMax = Math.max(...hrArr) + 8;

    const plotSeries = (arr, minV, maxV, invert, color, glow) => {
      ctx.save();
      ctx.beginPath();
      let lastX = gx;
      let lastY = gy + gh / 2;
      for (let i = 0; i <= endCount; i++) {
        const x = gx + (i / N) * gw;
        let norm = (arr[i] - minV) / Math.max(1, maxV - minV);
        if (invert) norm = 1 - norm;
        const y = gy + gh - clamp(norm, 0.06, 0.94) * gh;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        lastX = x;
        lastY = y;
      }
      ctx.strokeStyle = glow;
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();

      ctx.strokeStyle = color;
      ctx.lineWidth = 2.8;
      ctx.stroke();

      // Leading dot
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(lastX, lastY, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    // Faster pace goes higher (invert = true)
    plotSeries(paceArr, pMin, pMax, true, '#FFFFFF', 'rgba(255,255,255,0.18)');
    plotSeries(hrArr, hMin, hMax, false, '#FF5252', 'rgba(255,82,82,0.22)');
  }

  // ---------------------------------------------------------------------------
  // Reel Playback & MediaRecorder Video Export
  // ---------------------------------------------------------------------------
  function stopReelAnimation() {
    if (ui.rafId) {
      cancelAnimationFrame(ui.rafId);
      ui.rafId = null;
    }
    ui.isPlaying = false;
  }

  function startReelPlayback(forRecording) {
    stopReelAnimation();
    if (ui.progress >= 0.995 || forRecording) {
      ui.progress = 0;
    }
    ui.isPlaying = true;
    ui.finaleHoldMs = 0;
    const w = getSelectedWorkout();
    // 풀마라톤 등 장거리는 기본 13초, 일반 러닝은 10초 (0.75x 시 13.3~17.3초 여유롭게 재생!)
    const baseDurationMs = w && w.distance >= 20 ? 13000 : 10000;
    const totalMs = baseDurationMs / (ui.speed || 1);
    const startWallTs = performance.now() - ui.progress * totalMs;
    let finaleStartTs = 0;
    ui.lastFrameTs = performance.now();
    syncReelControlsUI();

    const step = (now) => {
      if (!ui.isPlaying) return;
      const elapsedWall = Math.max(0, now - startWallTs);
      ui.lastFrameTs = now;

      if (elapsedWall < totalMs) {
        ui.progress = clamp(elapsedWall / totalMs, 0, 1);
      } else {
        ui.progress = 1;
        if (ui.isRecording) {
          if (!finaleStartTs) finaleStartTs = now;
          ui.finaleHoldMs = now - finaleStartTs;
          if (ui.finaleHoldMs >= 1600) {
            ui.reelAnimTimeSec = elapsedWall / 1000;
            renderReelFrame(1);
            finishRecording();
            return;
          }
        } else {
          ui.reelAnimTimeSec = elapsedWall / 1000;
          renderReelFrame(1);
          ui.isPlaying = false;
          syncReelControlsUI();
          return;
        }
      }

      ui.reelAnimTimeSec = elapsedWall / 1000;
      if (ui.isRecording) {
        ui.recordElapsed = elapsedWall / 1000;
      }

      renderReelFrame(ui.progress);
      syncReelScrubberUI();
      ui.rafId = requestAnimationFrame(step);
    };

    ui.rafId = requestAnimationFrame(step);
  }

  function exportReelSnapshotPng() {
    const canvas = document.getElementById('rg-sns-reel-canvas');
    if (!canvas) return;
    if (ui.reelMascot && (ui.reelMascot.editMode || ui.reelMascot.dragging)) {
      ui.reelMascot.editMode = false;
      ui.reelMascot.dragging = false;
      renderReelFrame(ui.progress);
    }
    // Render crisp full-route snapshot if progress is at 0
    if (ui.progress < 0.05) {
      ui.progress = 1;
      renderReelFrame(1);
      syncReelScrubberUI();
    }
    const w = getSelectedWorkout();
    const filename = `kkulrun-satellite-${formatDateDot(w.date).replace(/\./g, '')}.png`;
    try {
      canvas.toBlob((blob) => {
        if (!blob) {
          toast('위성 스냅샷 생성에 실패했어요.');
          return;
        }
        triggerDownload(blob, filename);
        toast('고화질 위성 코스 스냅샷 PNG 저장 완료!');
      }, 'image/png', 1.0);
    } catch (err) {
      toast('브라우저 보안 정책으로 스냅샷 저장이 제한됐어요. 앱 또는 HTTPS 환경에서 이용해 주세요.');
    }
  }

  function detectSupportedVideoMime() {
    if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
      return '';
    }
    const mimeCandidates = [
      'video/webm;codecs=vp8',
      'video/webm;codecs=vp9',
      'video/webm',
      'video/mp4;codecs=avc1',
      'video/mp4'
    ];
    for (const m of mimeCandidates) {
      try {
        if (MediaRecorder.isTypeSupported(m)) return m;
      } catch (e) {}
    }
    return '';
  }

  window.onRunnergizerReelVideoSaved = function (payloadJson) {
    try {
      const data = typeof payloadJson === 'string' ? JSON.parse(payloadJson) : payloadJson;
      if (ui.recordingTarget === 'wrapped') {
        ui.wrapped.isRecording = false;
        ui.wrapped.isPlaying = false;
        ui.wrapped.nativeSessionId = '';
        if (data && data.ok) {
          ui.wrapped.hasNativeVideo = true;
          ui.wrapped.lastRecordedFilename = data.fileName || 'kkulrun-wrapped.mp4';
          syncWrappedControlsUI();
          toast(`결산 릴스 MP4(${data.durationSec || 13}초) 저장 완료! 인스타 릴스에 바로 올려보세요`);
        } else {
          syncWrappedControlsUI();
          toast((data && data.error) || '결산 릴스 MP4 저장에 실패했어요.');
        }
        return;
      }
      if (ui.recordingTarget === 'card') {
        ui.cardIsRecording = false;
        ui.cardNativeSessionId = '';
        if (data && data.ok) {
          ui.cardHasNativeVideo = true;
          ui.cardLastRecordedFilename = data.fileName || 'kkulrun-card.mp4';
          syncCardVideoControlsUI();
          toast(`움직이는 기록 카드 MP4(${data.durationSec || 5}초) 저장 완료! 인스타·카톡에 바로 올릴 수 있어요`);
        } else {
          syncCardVideoControlsUI();
          toast((data && data.error) || '카드 MP4 동영상 저장에 실패했어요.');
        }
        startCardAnimation();
        return;
      }
      ui.isRecording = false;
      ui.isPlaying = false;
      ui.nativeReelSessionId = '';
      if (data && data.ok) {
        ui.hasNativeReelVideo = true;
        ui.lastRecordedFilename = data.fileName || 'kkulrun-reel.mp4';
        syncReelControlsUI();
        toast(`전체 코스 릴스 MP4(${data.durationSec || 13}초) 저장 완료! 인스타·카톡에 바로 올릴 수 있어요`);
      } else {
        syncReelControlsUI();
        toast((data && data.error) || 'MP4 동영상 저장에 실패했어요.');
      }
    } catch (_) {
      ui.isRecording = false;
      ui.isPlaying = false;
      ui.nativeReelSessionId = '';
      ui.cardIsRecording = false;
      ui.cardNativeSessionId = '';
      syncReelControlsUI();
      syncCardVideoControlsUI();
    }
  };

  async function preloadReelRouteTiles(workout) {
    if (!workout || !Array.isArray(workout.gpsTrack) || workout.gpsTrack.length < 2) return;
    const mode = ui.mapMode;
    const keys = [];
    const seen = new Set();

    const samples = ui.cameraMode === 'full' ? [0.5] : [0, 0.14, 0.28, 0.42, 0.56, 0.7, 0.84, 1.0];
    samples.forEach((sp) => {
      const cam = computeCameraState(workout.gpsTrack, sp, ui.cameraMode);
      if (!cam) return;
      const tileZ = clamp(Math.ceil(cam.zoom), 10, 17);
      const scaleFactor = Math.pow(2, cam.zoom - tileZ);
      const maxTile = Math.pow(2, tileZ);
      const cw = latLngToWorldPx(cam.centerLat, cam.centerLng, cam.zoom);
      const halfSpan = ui.cameraMode === 'fly3d' ? 440 : 420;
      const txMin = Math.floor((cw.x - halfSpan) / scaleFactor / 256);
      const txMax = Math.floor((cw.x + halfSpan) / scaleFactor / 256);
      const tyMin = Math.floor((cw.y - halfSpan) / scaleFactor / 256);
      const tyMax = Math.floor((cw.y + halfSpan) / scaleFactor / 256);
      for (let ty = tyMin; ty <= tyMax; ty++) {
        if (ty < 0 || ty >= maxTile) continue;
        for (let tx = txMin; tx <= txMax; tx++) {
          const wtx = ((tx % maxTile) + maxTile) % maxTile;
          const key = `${mode}/${tileZ}/${wtx}/${ty}`;
          if (seen.has(key)) continue;
          seen.add(key);
          keys.push(key);
          if (!ui.tileCache.has(key)) {
            requestTileEntry(key, mode, tileZ, wtx, ty, 1);
          }
        }
      }
    });

    const deadline = Date.now() + 3200;
    while (Date.now() < deadline) {
      const pending = keys.filter((k) => {
        const e = ui.tileCache.get(k);
        return e && e.status === 'loading';
      });
      if (pending.length === 0) break;
      await new Promise((r) => setTimeout(r, 120));
    }
  }

  async function startNativeMp4Recording(canvas) {
    const nat = window.RunnergizerNative;
    const w = getSelectedWorkout();
    if (!nat || !w) return false;

    const fps = 20;
    const baseSec = w.distance >= 20 ? 13 : 10;
    const animSec = baseSec / (ui.speed || 1);
    const holdSec = 1.6;
    const animFrames = Math.max(40, Math.round(animSec * fps));
    const holdFrames = Math.round(holdSec * fps);
    const totalFrames = animFrames + holdFrames;
    const totalSecLabel = Math.round(animSec + holdSec);

    stopReelAnimation();
    if (ui.reelMascot && (ui.reelMascot.editMode || ui.reelMascot.dragging)) {
      ui.reelMascot.editMode = false;
      ui.reelMascot.dragging = false;
    }
    toast('지도 타일 미리 불러오는 중...');
    await preloadReelRouteTiles(w);
    if (ui.showReelMascot && ui.mascotAnim && ui.mascotAnim !== 'none') {
      await ensureCelebrationAtlasLoaded(ui.mascotAnim);
    }
    reelBgCacheKey = '';
    ui.reelAnimTimeSec = 0;
    renderReelFrame(0);

    const sessionId = nat.beginReelVideo(REEL_W, REEL_H, fps);
    if (!sessionId) return false;

    ui.recordingTarget = 'reel';
    ui.isRecording = true;
    ui.isPlaying = true;
    ui.nativeReelSessionId = sessionId;
    ui.hasNativeReelVideo = false;
    ui.recordElapsed = 0;
    syncReelControlsUI();
    toast(`전체 코스 릴스 MP4(${totalSecLabel}초) 생성 중... 잠시만 기다려 주세요!`);

    try {
      for (let f = 0; f < totalFrames; f++) {
        if (!ui.isRecording || ui.nativeReelSessionId !== sessionId) {
          nat.cancelReelVideo(sessionId);
          return true;
        }
        const p = f < animFrames ? (f / Math.max(1, animFrames - 1)) : 1;
        ui.progress = p;
        ui.recordElapsed = f / fps;
        ui.reelAnimTimeSec = f / fps;
        renderReelFrame(p);
        syncReelScrubberUI();

        const jpegUrl = canvas.toDataURL('image/jpeg', 0.88);
        const pureB64 = jpegUrl.includes(',') ? jpegUrl.slice(jpegUrl.indexOf(',') + 1) : jpegUrl;
        const ok = nat.encodeReelFrame(sessionId, pureB64);
        if (!ok) {
          nat.cancelReelVideo(sessionId);
          ui.isRecording = false;
          ui.isPlaying = false;
          ui.nativeReelSessionId = '';
          syncReelControlsUI();
          toast('프레임 인코딩 중 오류가 발생해 중단되었어요.');
          return true;
        }
        // UI 응답성과 진행률 표시를 위해 매 프레임 이벤트 루프 양보
        await new Promise((resolve) => setTimeout(resolve, 0));
      }

      const filename = `kkulrun-reel-${formatDateDot(w.date).replace(/\./g, '')}.mp4`;
      toast('고화질 MP4 파일 마무리 및 갤러리 저장 중...');
      nat.finishReelVideo(sessionId, filename);
      return true;
    } catch (err) {
      try {
        nat.cancelReelVideo(sessionId);
      } catch (_) {}
      ui.isRecording = false;
      ui.isPlaying = false;
      ui.nativeReelSessionId = '';
      syncReelControlsUI();
      toast('MP4 녹화 중 오류가 발생했어요.');
      return true;
    }
  }

  function startVideoRecording() {
    const canvas = document.getElementById('rg-sns-reel-canvas');
    if (!canvas) return;

    // 안드로이드 APK: WebView MediaRecorder 4초 잘림 문제를 원천 해결하는 네이티브 H.264 MP4 인코더 우선 사용!
    if (
      window.RunnergizerNative &&
      typeof window.RunnergizerNative.beginReelVideo === 'function' &&
      typeof window.RunnergizerNative.encodeReelFrame === 'function' &&
      typeof window.RunnergizerNative.finishReelVideo === 'function'
    ) {
      startNativeMp4Recording(canvas);
      return;
    }

    if (typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
      toast('이 기기는 동영상 녹화를 미지원해 고화질 위성 코스 PNG로 저장합니다');
      exportReelSnapshotPng();
      return;
    }

    const selectedMime = detectSupportedVideoMime();

    try {
      // 녹화 시작 전에 현재 지도 배경을 캐시 1회 확정
      reelBgCacheKey = '';
      renderReelFrame(0);

      const stream = canvas.captureStream(24);
      const options = selectedMime
        ? { mimeType: selectedMime, videoBitsPerSecond: 2200000 }
        : { videoBitsPerSecond: 2200000 };
      const recorder = new MediaRecorder(stream, options);

      ui.recordingTarget = 'reel';
      ui.recordedChunks = [];
      ui.recorder = recorder;
      ui.isRecording = true;
      ui.recordElapsed = 0;

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) ui.recordedChunks.push(e.data);
      };

      recorder.onstop = () => {
        const mime = selectedMime || (ui.recordedChunks[0] && ui.recordedChunks[0].type) || 'video/webm';
        const ext = mime.includes('mp4') ? 'mp4' : 'webm';
        const blob = new Blob(ui.recordedChunks, { type: mime });
        const w = getSelectedWorkout();
        const filename = `kkulrun-reel-${formatDateDot(w.date).replace(/\./g, '')}.${ext}`;
        ui.lastRecordedBlob = blob;
        ui.lastRecordedFilename = filename;
        ui.isRecording = false;
        ui.isPlaying = false;
        syncReelControlsUI();

        if (blob.size > 0) {
          triggerDownload(blob, filename);
          toast(`전체 코스 릴스(${ext.toUpperCase()}) 저장 중!`);
        } else {
          toast('동영상 녹화 데이터가 비어 있어 위성 스냅샷 PNG로 대신 저장해요');
          exportReelSnapshotPng();
        }
      };

      recorder.start();
      toast('전체 코스 릴스 녹화 시작! 끝까지 완료되면 자동 저장돼요');
      startReelPlayback(true);
    } catch (err) {
      ui.isRecording = false;
      syncReelControlsUI();
      toast('동영상 녹화를 지원하지 않는 환경이라 위성 스냅샷 PNG로 저장합니다');
      exportReelSnapshotPng();
    }
  }

  function finishRecording() {
    stopReelAnimation();
    if (ui.nativeReelSessionId) {
      const sid = ui.nativeReelSessionId;
      ui.isRecording = false;
      ui.isPlaying = false;
      ui.nativeReelSessionId = '';
      if (window.RunnergizerNative && typeof window.RunnergizerNative.cancelReelVideo === 'function') {
        try {
          window.RunnergizerNative.cancelReelVideo(sid);
        } catch (_) {}
      }
      toast('동영상 녹화를 중단했어요.');
      syncReelControlsUI();
      return;
    }
    if (ui.recorder && ui.recorder.state !== 'inactive') {
      try {
        ui.recorder.stop();
      } catch (e) {
        ui.isRecording = false;
      }
    } else {
      ui.isRecording = false;
    }
    syncReelControlsUI();
  }

  function syncReelScrubberUI() {
    const scrub = document.getElementById('rg-sns-reel-scrub');
    if (scrub) scrub.value = String(Math.round(ui.progress * 1000));
    const pct = document.getElementById('rg-sns-reel-pct');
    if (pct) pct.textContent = `${Math.round(ui.progress * 100)}%`;
    const recTimer = document.getElementById('rg-sns-rec-timer');
    if (recTimer && ui.isRecording) {
      const s = Math.floor(ui.recordElapsed);
      recTimer.textContent = `● REC 00:${String(s).padStart(2, '0')}`;
    }
  }

  function syncReelControlsUI() {
    const playBtn = document.getElementById('rg-sns-reel-play');
    const recBtn = document.getElementById('rg-sns-reel-rec');
    const recBadge = document.getElementById('rg-sns-rec-badge');
    const shareVidBtn = document.getElementById('rg-sns-reel-share');

    if (playBtn) {
      playBtn.textContent = ui.isPlaying ? '⏸ 일시정지' : '▶ 미리보기 재생';
      playBtn.disabled = ui.isRecording;
    }
    if (recBtn) {
      recBtn.innerHTML = ui.isRecording
        ? '⏹ 녹화 중단'
        : '코스 릴스 동영상 녹화 & 저장';
      recBtn.classList.toggle('is-recording', ui.isRecording);
    }
    if (recBadge) {
      recBadge.style.display = ui.isRecording ? 'inline-flex' : 'none';
    }
    if (shareVidBtn) {
      shareVidBtn.style.display = (ui.lastRecordedBlob || ui.hasNativeReelVideo) ? 'inline-flex' : 'none';
    }
    updateTileStatusBadge();
    syncReelScrubberUI();
  }

  // ---------------------------------------------------------------------------
  // Export & Share Actions (Android Native Gallery / FileProvider SNS Share + Web)
  // ---------------------------------------------------------------------------
  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result || ''));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  function sendBlobToNativeChunked(blob, filename, mode, mimeType, caption) {
    const nat = window.RunnergizerNative;
    return blobToDataUrl(blob).then((dataUrl) => {
      const pureB64 = dataUrl.includes(',') ? dataUrl.slice(dataUrl.indexOf(',') + 1) : dataUrl;
      // 10~15초 풀영상(3~6MB)도 Android Binder 1MB 제한에 걸리지 않게 180KB씩 안전 분할 전송!
      if (
        nat &&
        typeof nat.beginMediaUpload === 'function' &&
        typeof nat.appendMediaChunk === 'function' &&
        typeof nat.finishMediaUpload === 'function'
      ) {
        const uploadId = nat.beginMediaUpload(filename, mimeType || blob.type || 'application/octet-stream');
        const CHUNK_SIZE = 180000;
        for (let offset = 0; offset < pureB64.length; offset += CHUNK_SIZE) {
          nat.appendMediaChunk(uploadId, pureB64.slice(offset, offset + CHUNK_SIZE));
        }
        nat.finishMediaUpload(uploadId, mode, caption || '');
        return true;
      }
      if (mode === 'share' && nat && typeof nat.shareMediaDataUrl === 'function') {
        nat.shareMediaDataUrl(filename, mimeType || blob.type || 'application/octet-stream', dataUrl, caption || '');
        return true;
      }
      if (nat && typeof nat.saveMediaDataUrl === 'function') {
        nat.saveMediaDataUrl(filename, dataUrl);
        return true;
      }
      return false;
    });
  }

  function triggerDownload(blob, filename) {
    // 안드로이드 APK(WebView)에서는 청크 분할 전송으로 대용량 동영상도 갤러리(MediaStore)에 안전 저장!
    if (window.RunnergizerNative && (typeof window.RunnergizerNative.beginMediaUpload === 'function' || typeof window.RunnergizerNative.saveMediaDataUrl === 'function')) {
      sendBlobToNativeChunked(blob, filename, 'save', blob.type, '')
        .catch(() => toast('파일 저장 변환에 실패했어요.'));
      return;
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 1000);
  }

  function syncCardVideoControlsUI() {
    const btn = document.getElementById('rg-sns-save-card-video');
    const shareBtn = document.getElementById('rg-sns-share-card-video');
    if (btn) {
      btn.textContent = ui.cardIsRecording
        ? `움직이는 카드 영상 생성 중… (${Math.min(5, Math.floor(ui.cardRecordElapsed))}초/5초)`
        : '움직이는 카드 영상 저장 (MP4)';
      btn.disabled = ui.cardIsRecording;
    }
    if (shareBtn) {
      shareBtn.style.display = (ui.cardLastRecordedBlob || ui.cardHasNativeVideo) ? 'inline-flex' : 'none';
    }
  }

  async function startCardVideoRecording() {
    const canvas = document.getElementById('rg-sns-card-canvas');
    const w = getSelectedWorkout();
    if (!canvas || !w) return;
    if (ui.cardIsRecording) return;

    if (ui.cardMascot && (ui.cardMascot.editMode || ui.cardMascot.dragging)) {
      ui.cardMascot.editMode = false;
      ui.cardMascot.dragging = false;
    }

    const spec = CELEBRATION_ATLAS_SPEC[ui.mascotAnim];
    const durationSec = spec ? (spec.playDur + spec.holdDur - 0.30) : 4.6; // 페이드아웃 직전 피니시 포즈로 깔끔하게 끝남!
    const fps = 20;
    const totalFrames = Math.round(durationSec * fps);
    const filename = `kkulrun-card-anim-${formatDateDot(w.date).replace(/\./g, '')}.mp4`;

    stopCardAnimation();
    if (ui.mascotAnim && ui.mascotAnim !== 'none') {
      await ensureCelebrationAtlasLoaded(ui.mascotAnim);
    }
    ui.recordingTarget = 'card';
    ui.cardIsRecording = true;
    ui.cardRecordElapsed = 0;
    ui.cardHasNativeVideo = false;
    syncCardVideoControlsUI();

    // 1) 안드로이드 APK 네이티브 H.264 MP4 인코더 (9:16 → 720x1280 / 4:5 → 768x960, 모두 16배수)
    const nat = window.RunnergizerNative;
    if (
      nat &&
      typeof nat.beginReelVideo === 'function' &&
      typeof nat.encodeReelFrame === 'function' &&
      typeof nat.finishReelVideo === 'function'
    ) {
      const dims = getCardDims();
      const encW = dims.encW;
      const encH = dims.encH;
      const sessionId = nat.beginReelVideo(encW, encH, fps);
      if (sessionId) {
        ui.cardNativeSessionId = sessionId;
        const off = document.createElement('canvas');
        off.width = encW;
        off.height = encH;
        const octx = off.getContext('2d');
        toast('움직이는 기록 카드 MP4(5초) 생성 중... 잠시만 기다려 주세요!');
        try {
          for (let f = 0; f < totalFrames; f++) {
            if (!ui.cardIsRecording || ui.cardNativeSessionId !== sessionId) {
              nat.cancelReelVideo(sessionId);
              return;
            }
            const tSec = f / fps;
            ui.cardRecordElapsed = tSec;
            renderCardCanvas(tSec);
            octx.clearRect(0, 0, encW, encH);
            octx.drawImage(canvas, 0, 0, encW, encH);
            const jpegUrl = off.toDataURL('image/jpeg', 0.88);
            const pureB64 = jpegUrl.includes(',') ? jpegUrl.slice(jpegUrl.indexOf(',') + 1) : jpegUrl;
            const ok = nat.encodeReelFrame(sessionId, pureB64);
            if (!ok) {
              nat.cancelReelVideo(sessionId);
              ui.cardIsRecording = false;
              ui.cardNativeSessionId = '';
              syncCardVideoControlsUI();
              toast('카드 영상 인코딩 중 오류가 발생했어요.');
              startCardAnimation();
              return;
            }
            if (f % 10 === 0) syncCardVideoControlsUI();
            await new Promise((resolve) => setTimeout(resolve, 0));
          }
          toast('움직이는 카드 MP4 갤러리 저장 중...');
          nat.finishReelVideo(sessionId, filename);
          return;
        } catch (_) {
          try { nat.cancelReelVideo(sessionId); } catch (__) {}
          ui.cardIsRecording = false;
          ui.cardNativeSessionId = '';
          syncCardVideoControlsUI();
          toast('카드 영상 생성 중 오류가 발생했어요.');
          startCardAnimation();
          return;
        }
      }
    }

    // 2) 웹 브라우저 MediaRecorder 폴백
    if (typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
      ui.cardIsRecording = false;
      syncCardVideoControlsUI();
      toast('이 환경에서는 영상 녹화를 지원하지 않아 PNG 이미지로 저장합니다.');
      exportCardPng('download');
      startCardAnimation();
      return;
    }

    try {
      const selectedMime = detectSupportedVideoMime();
      const stream = canvas.captureStream(24);
      const options = selectedMime
        ? { mimeType: selectedMime, videoBitsPerSecond: 2600000 }
        : { videoBitsPerSecond: 2600000 };
      const recorder = new MediaRecorder(stream, options);
      const chunks = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = () => {
        const mime = selectedMime || (chunks[0] && chunks[0].type) || 'video/webm';
        const ext = mime.includes('mp4') ? 'mp4' : 'webm';
        const blob = new Blob(chunks, { type: mime });
        const outName = filename.replace(/\.mp4$/, `.${ext}`);
        ui.cardLastRecordedBlob = blob;
        ui.cardLastRecordedFilename = outName;
        ui.cardIsRecording = false;
        syncCardVideoControlsUI();
        if (blob.size > 0) {
          triggerDownload(blob, outName);
          toast(`움직이는 카드 영상(${ext.toUpperCase()}) 저장 완료!`);
        } else {
          toast('영상 데이터가 비어 있어 PNG로 저장합니다.');
          exportCardPng('download');
        }
        startCardAnimation();
      };
      recorder.start();
      toast('움직이는 카드 영상(5초) 녹화 중...');
      const startTs = performance.now();
      const stepRec = (now) => {
        const elapsed = (now - startTs) / 1000;
        ui.cardRecordElapsed = elapsed;
        renderCardCanvas(elapsed);
        syncCardVideoControlsUI();
        if (elapsed < durationSec) {
          requestAnimationFrame(stepRec);
        } else {
          try { recorder.stop(); } catch (_) { ui.cardIsRecording = false; syncCardVideoControlsUI(); }
        }
      };
      requestAnimationFrame(stepRec);
    } catch (_) {
      ui.cardIsRecording = false;
      syncCardVideoControlsUI();
      toast('영상 녹화 미지원 환경이라 PNG 이미지로 저장합니다.');
      exportCardPng('download');
      startCardAnimation();
    }
  }

  async function shareCardVideo() {
    const w = getSelectedWorkout();
    if (!w) return;
    const caption = `${w.distance.toFixed(2)}km · ${formatPace(w.avgPaceSec)}/km 완주!\n${ui.comment} #꿀런 #KKULRUN #오운완`;
    if (ui.cardHasNativeVideo && window.RunnergizerNative && typeof window.RunnergizerNative.shareLastReelVideo === 'function') {
      window.RunnergizerNative.shareLastReelVideo(caption);
      return;
    }
    if (!ui.cardLastRecordedBlob) {
      toast('먼저 움직이는 카드 영상을 저장해 주세요!');
      return;
    }
    const mime = ui.cardLastRecordedBlob.type || 'video/mp4';
    const file = new File([ui.cardLastRecordedBlob], ui.cardLastRecordedFilename || 'kkulrun-card.mp4', { type: mime });
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ title: '꿀런(KKULRUN) 움직이는 기록 카드', text: caption, files: [file] });
        toast('움직이는 카드 공유 완료!');
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    triggerDownload(ui.cardLastRecordedBlob, ui.cardLastRecordedFilename || 'kkulrun-card.mp4');
    toast('카드 영상을 저장했어요! 인스타 스토리·릴스에서 불러오세요');
  }

  function exportCardPng(mode) {
    const canvas = document.getElementById('rg-sns-card-canvas');
    if (!canvas) return;
    if (ui.cardMascot && (ui.cardMascot.editMode || ui.cardMascot.dragging)) {
      ui.cardMascot.editMode = false;
      ui.cardMascot.dragging = false;
      renderCardCanvas();
    }
    const w = getSelectedWorkout();
    if (!w) return;
    const filename = `kkulrun-card-${formatDateDot(w.date).replace(/\./g, '')}.png`;
    const shareText = `${w.distance.toFixed(2)}km · ${formatPace(w.avgPaceSec)}/km · ${formatDuration(w.durationSec)}\n${ui.comment} #꿀런 #KKULRUN #오운완 #즐런`;

    const handleBlob = async (blob) => {
      if (!blob) {
        toast('이미지 생성에 실패했어요.');
        return;
      }
      if (mode === 'share' && window.RunnergizerNative && typeof window.RunnergizerNative.shareMediaDataUrl === 'function') {
        try {
          const dataUrl = await blobToDataUrl(blob);
          window.RunnergizerNative.shareMediaDataUrl(filename, 'image/png', dataUrl, shareText);
          return;
        } catch (_) {}
      }
      if (mode === 'share' && navigator.share) {
        try {
          const file = new File([blob], filename, { type: 'image/png' });
          if (navigator.canShare && navigator.canShare({ files: [file] })) {
            await navigator.share({
              title: '꿀런(KKULRUN) 러닝 기록',
              text: shareText,
              files: [file]
            });
            toast('SNS 공유 완료!');
            return;
          }
          await navigator.share({ title: '꿀런(KKULRUN) 러닝 기록', text: shareText });
          toast('기록 텍스트 공유 완료!');
          return;
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
      }
      triggerDownload(blob, filename);
      if (mode === 'share' && navigator.clipboard) {
        navigator.clipboard.writeText(shareText).catch(() => {});
        toast('PNG 저장 + 공유 문구 복사 완료! 인스타/카톡에 바로 올려보세요');
      } else if (!(window.RunnergizerNative && typeof window.RunnergizerNative.saveMediaDataUrl === 'function')) {
        const dims = getCardDims();
        toast(`고화질 PNG(${dims.w}×${dims.h}) 저장 완료!`);
      }
    };

    try {
      canvas.toBlob((blob) => handleBlob(blob), 'image/png', 1.0);
    } catch (err) {
      toast('이미지 추출 중 오류가 발생했어요.');
    }
  }

  // ---------------------------------------------------------------------------
  // Mode 3: Run Receipt Canvas Renderer & Export (1080x1350)
  // ---------------------------------------------------------------------------
  function formatReceiptFoodText(kcal) {
    const k = Math.max(10, Number(kcal) || 0);
    if (ui.receiptFood === 'chicken') return `치킨 ${(k / 265).toFixed(1)}조각`;
    if (ui.receiptFood === 'coffee') return `아아 ${Math.max(1, Math.round(k / 10))}잔`;
    return `국밥 ${(k / 700).toFixed(1)}그릇`;
  }

  function pickReceiptSplits(splits, maxRows) {
    const list = Array.isArray(splits) ? splits.filter(Boolean) : [];
    if (list.length <= maxRows) return list;
    const picked = [];
    const step = (list.length - 1) / (maxRows - 1);
    const seen = new Set();
    for (let i = 0; i < maxRows; i++) {
      const idx = Math.min(list.length - 1, Math.round(i * step));
      if (!seen.has(idx)) {
        seen.add(idx);
        picked.push(list[idx]);
      }
    }
    return picked;
  }

  function drawReceiptJaggedPaper(ctx, x, y, w, h, toothW, toothH, fillColor) {
    const teeth = Math.max(8, Math.floor(w / toothW));
    const step = w / teeth;
    ctx.save();
    ctx.shadowColor = 'rgba(15, 23, 42, 0.24)';
    ctx.shadowBlur = 46;
    ctx.shadowOffsetY = 20;
    ctx.beginPath();
    ctx.moveTo(x, y + toothH);
    for (let i = 0; i < teeth; i++) {
      const x1 = x + i * step + step * 0.5;
      const x2 = x + (i + 1) * step;
      ctx.lineTo(x1, y);
      ctx.lineTo(x2, y + toothH);
    }
    ctx.lineTo(x + w, y + h - toothH);
    for (let i = teeth - 1; i >= 0; i--) {
      const x1 = x + i * step + step * 0.5;
      const x2 = x + i * step;
      ctx.lineTo(x1, y + h);
      ctx.lineTo(x2, y + h - toothH);
    }
    ctx.closePath();
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.restore();
  }

  function renderReceiptCanvas() {
    const canvas = document.getElementById('rg-sns-receipt-canvas');
    if (!canvas) return;
    const w = getSelectedWorkout();
    if (!w) return;

    const dims = getCardDims();
    if (canvas.width !== dims.w || canvas.height !== dims.h) {
      canvas.width = dims.w;
      canvas.height = dims.h;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = dims.w;
    const H = dims.h;
    const isStory = dims.isStory;
    const themes = {
      white: {
        stageTop: '#ECEEF3',
        stageBot: '#D8DDE6',
        paper: '#FFFFFF',
        ink: '#111827',
        sub: '#6B7280',
        line: '#D1D5DB',
        accent: '#FC4C02',
        softBg: 'rgba(252,76,2,0.08)'
      },
      cream: {
        stageTop: '#E9DFCF',
        stageBot: '#D5C7B2',
        paper: '#FDF7EA',
        ink: '#292524',
        sub: '#78716C',
        line: '#D6CFC2',
        accent: '#C43800',
        softBg: 'rgba(196,56,0,0.08)'
      },
      dark: {
        stageTop: '#060A12',
        stageBot: '#151E30',
        paper: '#111827',
        ink: '#F9FAFB',
        sub: '#9CA3AF',
        line: '#374151',
        accent: '#FF6E30',
        softBg: 'rgba(255,110,48,0.14)'
      }
    };
    const t = themes[ui.receiptPaper] || themes.white;

    // 1. Studio backdrop
    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, t.stageTop);
    bgGrad.addColorStop(1, t.stageBot);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // Subtle ambient glow
    const glow = ctx.createRadialGradient(W * 0.2, H * 0.12, 20, W * 0.2, H * 0.12, 540);
    glow.addColorStop(0, 'rgba(252, 76, 2, 0.14)');
    glow.addColorStop(1, 'rgba(252, 76, 2, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    // 2. Jagged receipt paper (스토리 9:16은 상·하단 UI 안전 여백 확보 후 중앙 배치)
    const px = 110;
    const py = isStory ? 264 : 56;
    const pw = W - 220;
    const ph = isStory ? 1392 : H - 112;
    drawReceiptJaggedPaper(ctx, px, py, pw, ph, 26, 16, t.paper);

    const padX = 64;
    const leftX = px + padX;
    const rightX = px + pw - padX;
    const innerW = pw - padX * 2;
    const monoFont = '"JetBrains Mono", "SFMono-Regular", Consolas, "Pretendard", monospace';
    const sansFont = '"Montserrat", "Pretendard", "Noto Sans KR", sans-serif';

    const drawDash = (yPos) => {
      ctx.save();
      ctx.strokeStyle = t.line;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([10, 9]);
      ctx.beginPath();
      ctx.moveTo(leftX, yPos);
      ctx.lineTo(rightX, yPos);
      ctx.stroke();
      ctx.restore();
    };

    // 3. Store Header
    let cy = py + 84;
    ctx.textAlign = 'center';
    ctx.fillStyle = t.accent;
    ctx.font = `900 40px ${sansFont}`;
    ctx.fillText('⚡ KKULRUN STORE', W / 2, cy);

    cy += 42;
    ctx.fillStyle = t.sub;
    ctx.font = `700 24px ${monoFont}`;
    ctx.fillText(`${formatDateDot(w.date)} · ${w.timeLabel || w.timeOfDay}`, W / 2, cy);

    cy += 42;
    ctx.fillStyle = t.ink;
    ctx.font = `800 28px ${sansFont}`;
    const safeTitle = String(w.title || '오늘의 꿀런').slice(0, 24);
    ctx.fillText(safeTitle, W / 2, cy);

    // Tilted "땀값 완납 ✓" Stamp
    ctx.save();
    ctx.translate(rightX - 92, py + 156);
    ctx.rotate(-0.2);
    roundRectPath(ctx, -104, -30, 208, 60, 14);
    ctx.fillStyle = t.softBg;
    ctx.fill();
    ctx.strokeStyle = t.accent;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fillStyle = t.accent;
    ctx.font = `900 27px ${sansFont}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('땀값 완납 ✓', 0, 2);
    ctx.restore();
    ctx.textBaseline = 'alphabetic';

    cy += 34;
    drawDash(cy);

    // 4. Itemized 1km Splits
    cy += 42;
    ctx.textAlign = 'left';
    ctx.fillStyle = t.sub;
    ctx.font = `800 22px ${monoFont}`;
    ctx.fillText('ITEM (구간 기록)', leftX, cy);
    ctx.textAlign = 'right';
    ctx.fillText('PACE / KM', rightX, cy);

    const splits = pickReceiptSplits(w.splits, 6);
    cy += 18;
    splits.forEach((sp) => {
      cy += 44;
      ctx.textAlign = 'left';
      ctx.fillStyle = t.ink;
      ctx.font = `700 26px ${monoFont}`;
      const kmLbl = `${String(sp.km).padStart(2, '0')}KM SPLIT`;
      ctx.fillText(kmLbl, leftX, cy);

      // dotted leader
      ctx.save();
      ctx.strokeStyle = t.line;
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 8]);
      ctx.beginPath();
      ctx.moveTo(leftX + 200, cy - 8);
      ctx.lineTo(rightX - 150, cy - 8);
      ctx.stroke();
      ctx.restore();

      ctx.textAlign = 'right';
      ctx.fillStyle = t.ink;
      ctx.font = `800 27px ${monoFont}`;
      ctx.fillText(formatPace(sp.paceSec), rightX, cy);
    });

    cy += 32;
    drawDash(cy);

    // 5. Runner Detail Rows
    const detailRows = [
      {
        label: '심박 / 케이던스',
        val: `${w.avgHr ? w.avgHr + ' bpm' : '-'} · ${w.cadence ? w.cadence + ' spm' : '-'}`,
        highlight: false
      },
      {
        label: '착용 러닝화',
        val: `${String(w.shoeName || '미지정').slice(0, 16)} (+${w.distance.toFixed(1)}k)`,
        highlight: false
      },
      {
        label: '소모 칼로리',
        val: `${w.calories} kcal (${formatReceiptFoodText(w.calories)})`,
        highlight: true
      }
    ];
    if (w.elevationGain > 0) {
      detailRows.push({
        label: '누적 상승고도',
        val: `+${w.elevationGain} m`,
        highlight: false
      });
    }

    detailRows.forEach((row) => {
      cy += 46;
      ctx.textAlign = 'left';
      ctx.fillStyle = t.sub;
      ctx.font = `700 24px ${sansFont}`;
      ctx.fillText(row.label, leftX, cy);
      ctx.textAlign = 'right';
      ctx.fillStyle = row.highlight ? t.accent : t.ink;
      ctx.font = `800 25px ${sansFont}`;
      ctx.fillText(row.val, rightX, cy);
    });

    cy += 34;
    drawDash(cy);

    // 6. Total Distance + Mini GPS Route + AI Score
    const totalTopY = cy + 44;
    ctx.textAlign = 'left';
    ctx.fillStyle = t.sub;
    ctx.font = `800 22px ${monoFont}`;
    ctx.fillText('TOTAL DISTANCE', leftX, totalTopY);

    ctx.fillStyle = t.ink;
    ctx.font = `900 84px ${sansFont}`;
    ctx.fillText(`${w.distance.toFixed(2)}`, leftX, totalTopY + 86);
    const numW = ctx.measureText(`${w.distance.toFixed(2)}`).width;
    ctx.font = `800 34px ${sansFont}`;
    ctx.fillStyle = t.sub;
    ctx.fillText('KM', leftX + numW + 12, totalTopY + 82);

    ctx.fillStyle = t.accent;
    ctx.font = `800 28px ${monoFont}`;
    ctx.fillText(`AVG ${formatPace(w.avgPaceSec)} · ${formatDuration(w.durationSec)}`, leftX, totalTopY + 132);

    // Mini GPS route on right
    const mapBoxW = 240;
    const mapBoxH = 114;
    const mapBoxX = rightX - mapBoxW;
    const mapBoxY = totalTopY - 8;
    const pts = (w.gpsTrack && w.gpsTrack.length >= 2) ? w.gpsTrack : synthesizeTrack(w.distance || 7, ui.selectedWorkoutIdx);
    let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
    pts.forEach((p) => {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lng < minLng) minLng = p.lng;
      if (p.lng > maxLng) maxLng = p.lng;
    });
    const latSpan = Math.max(0.0004, maxLat - minLat);
    const lngSpan = Math.max(0.0004, maxLng - minLng);

    ctx.save();
    roundRectPath(ctx, mapBoxX, mapBoxY, mapBoxW, mapBoxH, 18);
    ctx.fillStyle = t.softBg;
    ctx.fill();

    ctx.beginPath();
    pts.forEach((p, idx) => {
      const rx = mapBoxX + 24 + ((p.lng - minLng) / lngSpan) * (mapBoxW - 48);
      const ry = mapBoxY + 20 + ((maxLat - p.lat) / latSpan) * (mapBoxH - 40);
      if (idx === 0) ctx.moveTo(rx, ry);
      else ctx.lineTo(rx, ry);
    });
    ctx.strokeStyle = t.accent;
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();

    const p0 = pts[0];
    const pLast = pts[pts.length - 1];
    const sx = mapBoxX + 24 + ((p0.lng - minLng) / lngSpan) * (mapBoxW - 48);
    const sy = mapBoxY + 20 + ((maxLat - p0.lat) / latSpan) * (mapBoxH - 40);
    const ex = mapBoxX + 24 + ((pLast.lng - minLng) / lngSpan) * (mapBoxW - 48);
    const ey = mapBoxY + 20 + ((maxLat - pLast.lat) / latSpan) * (mapBoxH - 40);
    ctx.fillStyle = t.accent;
    ctx.beginPath();
    ctx.arc(sx, sy, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = t.paper;
    ctx.strokeStyle = t.accent;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(ex, ey, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.textAlign = 'right';
    ctx.fillStyle = t.ink;
    ctx.font = `900 25px ${monoFont}`;
    ctx.fillText(`AI SCORE ${w.aiScore}점`, rightX, mapBoxY + mapBoxH + 34);

    // 7. Barcode + Footer
    const barDashY = py + ph - 178;
    drawDash(barDashY);

    const barTop = barDashY + 24;
    const barH = 72;
    const seedStr = `${w.id || 'kr'}${w.distance.toFixed(2)}${w.avgPaceSec}${w.aiScore}`;
    let bx = leftX;
    let seedIdx = 0;
    ctx.fillStyle = t.ink;
    while (bx < rightX - 6) {
      const code = seedStr.charCodeAt(seedIdx % seedStr.length) + seedIdx * 17;
      const bw = [3, 5, 8, 4, 10, 6][code % 6];
      const gap = [4, 6, 3, 7][code % 4];
      if (bx + bw <= rightX) {
        ctx.fillRect(bx, barTop, bw, barH);
      }
      bx += bw + gap;
      seedIdx++;
    }

    ctx.textAlign = 'center';
    ctx.fillStyle = t.sub;
    ctx.font = `700 22px ${monoFont}`;
    ctx.fillText(`THANK YOU FOR RUNNING · ${getProfileNickname()} · #꿀런`, W / 2, barTop + barH + 38);
  }

  function exportReceiptPng(mode) {
    const canvas = document.getElementById('rg-sns-receipt-canvas');
    if (!canvas) return;
    renderReceiptCanvas();
    const w = getSelectedWorkout();
    if (!w) return;
    const filename = `kkulrun-receipt-${formatDateDot(w.date).replace(/\./g, '')}.png`;
    const shareText = `🧾 오늘의 꿀런 영수증 도착!\n${w.distance.toFixed(2)}km · ${formatPace(w.avgPaceSec)}/km · ${w.calories}kcal (${formatReceiptFoodText(w.calories)})\n땀값 완납! #꿀런 #KKULRUN #러닝영수증 #오운완`;

    const handleBlob = async (blob) => {
      if (!blob) {
        toast('영수증 이미지 생성에 실패했어요.');
        return;
      }
      if (mode === 'share' && window.RunnergizerNative && typeof window.RunnergizerNative.shareMediaDataUrl === 'function') {
        try {
          const dataUrl = await blobToDataUrl(blob);
          window.RunnergizerNative.shareMediaDataUrl(filename, 'image/png', dataUrl, shareText);
          return;
        } catch (_) {}
      }
      if (mode === 'share' && navigator.share) {
        try {
          const file = new File([blob], filename, { type: 'image/png' });
          if (navigator.canShare && navigator.canShare({ files: [file] })) {
            await navigator.share({
              title: '꿀런(KKULRUN) 러닝 영수증',
              text: shareText,
              files: [file]
            });
            toast('러닝 영수증 공유 완료!');
            return;
          }
          await navigator.share({ title: '꿀런(KKULRUN) 러닝 영수증', text: shareText });
          toast('영수증 텍스트 공유 완료!');
          return;
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
      }
      triggerDownload(blob, filename);
      if (mode === 'share' && navigator.clipboard) {
        navigator.clipboard.writeText(shareText).catch(() => {});
        toast('영수증 PNG 저장 + 공유 문구 복사 완료! 인스타/카톡에 올려보세요');
      } else if (!(window.RunnergizerNative && typeof window.RunnergizerNative.saveMediaDataUrl === 'function')) {
        toast('고화질 러닝 영수증 PNG(1080×1350) 저장 완료!');
      }
    };

    try {
      canvas.toBlob((blob) => handleBlob(blob), 'image/png', 1.0);
    } catch (err) {
      toast('영수증 이미지 추출 중 오류가 발생했어요.');
    }
  }

  async function shareRecordedVideo() {
    const w = getSelectedWorkout();
    if (!w) return;
    const caption = `${w.distance.toFixed(2)}km · ${formatPace(w.avgPaceSec)}/km 완주! #꿀런 #KKULRUN #오운완 #즐런`;

    // 안드로이드 APK 네이티브 H.264 MP4 파일 즉시 FileProvider 공유!
    if (ui.hasNativeReelVideo && window.RunnergizerNative && typeof window.RunnergizerNative.shareLastReelVideo === 'function') {
      window.RunnergizerNative.shareLastReelVideo(caption);
      return;
    }

    if (!ui.lastRecordedBlob) {
      toast('먼저 동영상을 녹화해 주세요!');
      return;
    }
    const mime = ui.lastRecordedBlob.type || 'video/mp4';

    // 안드로이드 APK: 대용량 동영상도 청크 분할 전송 후 FileProvider 공유 시트로 바로 전달!
    if (window.RunnergizerNative && (typeof window.RunnergizerNative.beginMediaUpload === 'function' || typeof window.RunnergizerNative.shareMediaDataUrl === 'function')) {
      try {
        toast('SNS 공유 준비 중...');
        await sendBlobToNativeChunked(ui.lastRecordedBlob, ui.lastRecordedFilename, 'share', mime, caption);
        return;
      } catch (_) {}
    }

    const file = new File([ui.lastRecordedBlob], ui.lastRecordedFilename, { type: mime });
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          title: '꿀런(KKULRUN) 코스 릴스',
          text: caption,
          files: [file]
        });
        toast('릴스 동영상 공유 완료!');
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    triggerDownload(ui.lastRecordedBlob, ui.lastRecordedFilename);
    toast('동영상 파일을 저장했어요! 인스타 릴스/스토리에서 불러오세요');
  }

  // ---------------------------------------------------------------------------
  // Mode 3: Crew Feed Actions & Mini Route SVG
  // ---------------------------------------------------------------------------
  function buildMiniRouteSvg(track, seed) {
    const pts = track && track.length >= 2 ? track : synthesizeTrack(8, seed || 0);
    let minLat = Infinity,
      maxLat = -Infinity,
      minLng = Infinity,
      maxLng = -Infinity;
    pts.forEach((p) => {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lng < minLng) minLng = p.lng;
      if (p.lng > maxLng) maxLng = p.lng;
    });
    const latS = Math.max(0.0005, maxLat - minLat);
    const lngS = Math.max(0.0005, maxLng - minLng);
    const d = pts
      .map((p, i) => {
        const x = 10 + ((p.lng - minLng) / lngS) * 80;
        const y = 10 + ((maxLat - p.lat) / latS) * 52;
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
    return `<svg viewBox="0 0 100 72" class="rg-sns-feed-svg" aria-hidden="true">
      <path d="${d}" fill="none" stroke="rgba(252,76,2,0.28)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="${d}" fill="none" stroke="#FC4C02" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;
  }

  function publishWorkoutToFeed(customText) {
    const RG = getRG();
    const w = getSelectedWorkout();
    const feed = ensureFeedData();
    const text = (customText ?? ui.feedDraft ?? ui.comment ?? '').trim() || '오늘도 완충 러닝 완료! 🔋';

    // Privacy-first payload: NEVER includes weight, height, age, or personal info
    const newPost = {
      id: `crew-${Date.now()}`,
      author: getProfileNickname(),
      avatarColor: '#FC4C02',
      timeAgo: '방금 전',
      location: w.location,
      distance: w.distance,
      pace: formatPace(w.avgPaceSec),
      duration: formatDuration(w.durationSec),
      shoe: w.shoeName,
      aiScore: w.aiScore,
      tag: ui.feedTag || '#완충러닝',
      comment: text,
      cheers: 1,
      energies: 1,
      likedFire: true,
      likedBolt: false,
      gpsTrack: w.gpsTrack,
      comments: []
    };

    feed.unshift(newPost);
    if (RG && RG.state) {
      RG.state.feed = feed;
      if (typeof RG.save === 'function') RG.save(true);
    }
    ui.feedDraft = '';
    ui.subMode = 'feed';
    render();
    toast('러너 크루 피드에 기록을 올렸어요! (신체정보 비공개 보호)');
  }

  // ---------------------------------------------------------------------------
  // Scoped Stylesheet Injection
  // ---------------------------------------------------------------------------
  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      .rg-sns-wrap {
        display: flex;
        flex-direction: column;
        gap: 14px;
        padding-bottom: 18px;
        color: var(--rg-ink, var(--rg-text, #111827));
      }
      .rg-sns-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
      }
      .rg-sns-title-group {
        display: flex;
        align-items: center;
        gap: 10px;
      }
      .rg-sns-title {
        font-size: 20px;
        font-weight: 800;
        letter-spacing: -0.02em;
        margin: 0;
      }
      .rg-sns-badge-live {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 4px 10px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 700;
        background: rgba(252, 76, 2, 0.12);
        color: #FC4C02;
      }
      .rg-sns-workout-bar {
        display: flex;
        align-items: center;
        gap: 8px;
        overflow-x: auto;
        padding-bottom: 2px;
        scrollbar-width: none;
      }
      .rg-sns-workout-bar::-webkit-scrollbar { display: none; }
      .rg-sns-w-chip {
        flex: 0 0 auto;
        border: 1.5px solid var(--rg-border, #E5E7EB);
        background: var(--rg-surface, #FFFFFF);
        color: var(--rg-ink, #111827);
        border-radius: 14px;
        padding: 8px 12px;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
        transition: all .18s ease;
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
      .rg-sns-w-chip.active {
        background: #FC4C02;
        border-color: #FC4C02;
        color: #FFFFFF;
        box-shadow: 0 6px 16px rgba(252, 76, 2, 0.28);
      }
      .rg-sns-workout-select {
        width: 100%;
        box-sizing: border-box;
        border: 1.5px solid var(--rg-border, #E5E7EB);
        background: var(--rg-surface, #FFFFFF);
        color: var(--rg-ink, #111827);
        border-radius: 12px;
        padding: 9px 12px;
        font-size: 12.5px;
        font-weight: 700;
        outline: none;
        cursor: pointer;
      }
      .rg-sns-workout-select:focus {
        border-color: #FC4C02;
      }
      .rg-sns-edit-bar {
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 10px 12px;
        border-radius: 14px;
        background: var(--rg-surface, #FFFFFF);
        border: 1px solid var(--rg-border, #E5E7EB);
      }
      .rg-sns-edit-toggle {
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: space-between;
        border: none;
        background: transparent;
        color: var(--rg-ink, #111827);
        font-size: 12.5px;
        font-weight: 800;
        padding: 0;
        cursor: pointer;
      }
      .rg-sns-edit-grid {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 8px;
      }
      .rg-sns-edit-field {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .rg-sns-edit-field label {
        font-size: 11px;
        font-weight: 700;
        color: var(--rg-muted, #6B7280);
      }
      .rg-sns-edit-field input {
        width: 100%;
        box-sizing: border-box;
        border: 1.5px solid var(--rg-border, rgba(148,163,184,0.3));
        background: var(--rg-surface-muted, rgba(148,163,184,0.08));
        color: var(--rg-ink, #111827);
        border-radius: 10px;
        padding: 7px 9px;
        font-size: 12.5px;
        font-weight: 700;
        outline: none;
      }
      .rg-sns-edit-field input:focus {
        border-color: #FC4C02;
      }
      .rg-sns-label-box {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .rg-sns-label-box input {
        flex: 1;
      }
      .rg-sns-seg {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 6px;
        padding: 5px;
        border-radius: 16px;
        background: var(--rg-surface-2, #F3F4F6);
        border: 1px solid var(--rg-border, #E5E7EB);
      }
      .rg-sns-seg-btn {
        border: none;
        background: transparent;
        color: var(--rg-muted, #6B7280);
        font-size: 13px;
        font-weight: 700;
        padding: 10px 6px;
        border-radius: 12px;
        cursor: pointer;
        transition: all .18s ease;
      }
      .rg-sns-seg-btn.active {
        background: var(--rg-surface, #FFFFFF);
        color: #FC4C02;
        box-shadow: 0 2px 10px rgba(0, 0, 0, 0.08);
      }
      .rg-sns-panel {
        background: var(--rg-surface, #FFFFFF);
        border: 1px solid var(--rg-border, #E5E7EB);
        border-radius: 22px;
        padding: 14px;
        display: flex;
        flex-direction: column;
        gap: 14px;
        box-shadow: var(--rg-shadow-sm, 0 4px 14px rgba(11, 15, 23, 0.06));
      }
      .rg-sns-tpl-grid {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 6px;
      }
      .rg-sns-tpl-btn {
        border: 1.5px solid var(--rg-border, rgba(148,163,184,0.25));
        background: transparent;
        color: var(--rg-text, #1E293B);
        border-radius: 12px;
        padding: 8px 4px;
        font-size: 11px;
        font-weight: 700;
        cursor: pointer;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 3px;
        transition: all .16s ease;
      }
      .rg-sns-tpl-btn span:first-child { font-size: 16px; }
      .rg-sns-tpl-btn.active {
        border-color: #FC4C02;
        background: rgba(252, 76, 2, 0.1);
        color: #FC4C02;
      }
      .rg-sns-stage {
        position: relative;
        width: 100%;
        border-radius: 18px;
        overflow: hidden;
        background: #080C17;
        box-shadow: 0 12px 30px rgba(0, 0, 0, 0.22);
      }
      .rg-sns-stage.card-ratio {
        aspect-ratio: 4 / 5;
        max-width: 440px;
        margin: 0 auto;
      }
      .rg-sns-stage.reel-ratio {
        aspect-ratio: 9 / 16;
        max-width: 340px;
        margin: 0 auto;
      }
      .rg-sns-stage canvas {
        width: 100%;
        height: 100%;
        display: block;
      }
      .rg-sns-stage-overlay {
        position: absolute;
        top: 10px;
        left: 10px;
        right: 10px;
        display: flex;
        justify-content: space-between;
        align-items: center;
        pointer-events: none;
      }
      .rg-sns-pill-dark {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 4px 10px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 700;
        background: rgba(8, 12, 22, 0.72);
        color: #F8FAFC;
        backdrop-filter: blur(8px);
        border: 1px solid rgba(255,255,255,0.14);
      }
      .rg-sns-rec-pill {
        display: none;
        align-items: center;
        gap: 5px;
        padding: 4px 10px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 800;
        background: #DC2626;
        color: #FFFFFF;
        animation: rgSnsPulse 1s infinite;
      }
      @keyframes rgSnsPulse {
        0%, 100% { opacity: 1; }
        50% { opacity: 0.55; }
      }
      .rg-sns-photo-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 10px 12px;
        border-radius: 14px;
        background: rgba(252, 76, 2, 0.08);
        border: 1px dashed rgba(252, 76, 2, 0.45);
        flex-wrap: wrap;
      }
      .rg-sns-upload-label {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 8px 14px;
        border-radius: 10px;
        background: #FC4C02;
        color: #FFFFFF;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
      }
      .rg-sns-scrim-group {
        display: flex;
        gap: 4px;
      }
      .rg-sns-mini-btn {
        border: 1px solid var(--rg-border, rgba(148,163,184,0.3));
        background: var(--rg-card, #FFFFFF);
        color: var(--rg-text, #334155);
        border-radius: 8px;
        padding: 5px 9px;
        font-size: 11px;
        font-weight: 700;
        cursor: pointer;
      }
      .rg-sns-mini-btn.active {
        background: #111827;
        color: #FFFFFF;
        border-color: #111827;
      }
      .rg-sns-mascot-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        flex-wrap: wrap;
        padding: 8px 10px;
        border-radius: 14px;
        background: var(--rg-surface-2, #F3F4F6);
        border: 1px solid var(--rg-border, #E5E7EB);
      }
      .rg-sns-anim-group {
        display: inline-flex;
        gap: 4px;
        flex-wrap: wrap;
      }
      .rg-sns-edit-mode-btn {
        border: 1.5px solid var(--rg-border, rgba(148,163,184,0.35));
        background: var(--rg-surface, #FFFFFF);
        color: var(--rg-ink, #111827);
        border-radius: 10px;
        padding: 6px 10px;
        font-size: 11.5px;
        font-weight: 800;
        cursor: pointer;
        transition: all .15s ease;
        white-space: nowrap;
      }
      .rg-sns-edit-mode-btn.active {
        background: #FC4C02;
        border-color: #FC4C02;
        color: #FFFFFF;
        box-shadow: 0 4px 12px rgba(252, 76, 2, 0.28);
      }
      .rg-sns-edit-hint {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 10px 12px;
        border-radius: 12px;
        background: rgba(252, 76, 2, 0.08);
        border: 1.5px solid rgba(252, 76, 2, 0.42);
      }
      .rg-sns-edit-hint-txt {
        font-size: 11.5px;
        font-weight: 700;
        color: #FC4C02;
      }
      .rg-sns-stage-edit-pill {
        position: absolute;
        bottom: 10px;
        left: 50%;
        transform: translateX(-50%);
        padding: 5px 12px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 800;
        background: rgba(252, 76, 2, 0.92);
        color: #FFFFFF;
        pointer-events: none;
        white-space: nowrap;
        box-shadow: 0 4px 14px rgba(0, 0, 0, 0.3);
      }
      .rg-sns-toggles {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
      .rg-sns-toggle-chip {
        border: 1.5px solid var(--rg-border, rgba(148,163,184,0.28));
        background: transparent;
        color: var(--rg-text-muted, #64748B);
        border-radius: 999px;
        padding: 6px 12px;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
        transition: all .15s ease;
      }
      .rg-sns-toggle-chip.on {
        border-color: #FC4C02;
        background: rgba(252, 76, 2, 0.12);
        color: #FC4C02;
      }
      .rg-sns-input-row {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .rg-sns-input {
        width: 100%;
        box-sizing: border-box;
        border: 1.5px solid var(--rg-border, rgba(148,163,184,0.3));
        background: var(--rg-surface-muted, rgba(148,163,184,0.08));
        color: var(--rg-text, #111827);
        border-radius: 12px;
        padding: 10px 14px;
        font-size: 13px;
        font-weight: 600;
        outline: none;
      }
      .rg-sns-input:focus {
        border-color: #FC4C02;
      }
      .rg-sns-presets {
        display: flex;
        gap: 6px;
        overflow-x: auto;
        scrollbar-width: none;
      }
      .rg-sns-presets::-webkit-scrollbar { display: none; }
      .rg-sns-preset-chip {
        flex: 0 0 auto;
        border: 1px solid var(--rg-border, rgba(148,163,184,0.25));
        background: transparent;
        color: var(--rg-text-muted, #64748B);
        border-radius: 999px;
        padding: 5px 10px;
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
      }
      .rg-sns-actions {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
      }
      .rg-sns-btn {
        border: none;
        border-radius: 14px;
        padding: 12px 14px;
        font-size: 13px;
        font-weight: 800;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        transition: transform .12s ease, opacity .15s ease;
      }
      .rg-sns-btn:active { transform: scale(0.98); }
      .rg-sns-btn:disabled { opacity: 0.5; cursor: not-allowed; }
      .rg-sns-btn-primary {
        background: linear-gradient(135deg, #FF6A1A, #FC4C02);
        color: #FFFFFF;
        box-shadow: 0 6px 18px rgba(252, 76, 2, 0.3);
      }
      .rg-sns-btn-dark {
        background: #111827;
        color: #FFFFFF;
      }
      .rg-sns-btn-outline {
        background: transparent;
        color: var(--rg-text, #111827);
        border: 1.5px solid var(--rg-border, rgba(148,163,184,0.35));
      }
      .rg-sns-btn-record {
        background: linear-gradient(135deg, #EF4444, #DC2626);
        color: #FFFFFF;
        box-shadow: 0 6px 18px rgba(220, 38, 38, 0.3);
        grid-column: 1 / -1;
      }
      .rg-sns-btn-record.is-recording {
        background: #111827;
        box-shadow: none;
      }
      .rg-sns-reel-toolbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
      }
      .rg-sns-pill-switch {
        display: inline-flex;
        padding: 3px;
        border-radius: 12px;
        background: var(--rg-surface-muted, rgba(148,163,184,0.14));
        gap: 3px;
      }
      .rg-sns-pill-switch button {
        border: none;
        background: transparent;
        color: var(--rg-text-muted, #64748B);
        padding: 6px 10px;
        border-radius: 9px;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
      }
      .rg-sns-pill-switch button.active {
        background: #FC4C02;
        color: #FFFFFF;
      }
      .rg-sns-scrub-row {
        display: flex;
        align-items: center;
        gap: 10px;
      }
      .rg-sns-scrub-row input[type="range"] {
        flex: 1;
        accent-color: #FC4C02;
        cursor: pointer;
      }
      .rg-sns-scrub-pct {
        font-size: 12px;
        font-weight: 800;
        color: #FC4C02;
        min-width: 38px;
        text-align: right;
      }
      /* Crew Feed */
      .rg-sns-privacy-banner {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 10px 14px;
        border-radius: 14px;
        background: rgba(16, 185, 129, 0.1);
        border: 1px solid rgba(16, 185, 129, 0.28);
        color: #059669;
        font-size: 12px;
        font-weight: 700;
      }
      .rg-sns-feed-card {
        background: var(--rg-card, #FFFFFF);
        border: 1px solid var(--rg-border, rgba(148,163,184,0.2));
        border-radius: 20px;
        padding: 14px;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .rg-sns-feed-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
      }
      .rg-sns-feed-user {
        display: flex;
        align-items: center;
        gap: 10px;
      }
      .rg-sns-avatar {
        width: 38px;
        height: 38px;
        border-radius: 50%;
        color: #FFFFFF;
        font-weight: 800;
        font-size: 15px;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .rg-sns-feed-name { font-size: 14px; font-weight: 800; }
      .rg-sns-feed-meta { font-size: 11px; color: var(--rg-text-muted, #64748B); }
      .rg-sns-feed-tag {
        font-size: 11px;
        font-weight: 700;
        color: #FC4C02;
        background: rgba(252, 76, 2, 0.1);
        padding: 4px 9px;
        border-radius: 999px;
      }
      .rg-sns-feed-body {
        display: grid;
        grid-template-columns: 1fr 96px;
        gap: 10px;
        align-items: center;
        background: var(--rg-surface-muted, rgba(148,163,184,0.08));
        border-radius: 14px;
        padding: 12px;
      }
      .rg-sns-feed-dist {
        font-size: 26px;
        font-weight: 900;
        letter-spacing: -0.02em;
      }
      .rg-sns-feed-dist span { font-size: 13px; color: #FC4C02; margin-left: 2px; }
      .rg-sns-feed-stats {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        font-size: 12px;
        font-weight: 700;
        color: var(--rg-text-muted, #475569);
        margin-top: 4px;
      }
      .rg-sns-feed-svg {
        width: 96px;
        height: 68px;
        background: rgba(15, 23, 42, 0.85);
        border-radius: 12px;
      }
      .rg-sns-feed-comment {
        font-size: 13px;
        font-weight: 600;
        line-height: 1.45;
        margin: 0;
      }
      .rg-sns-feed-actions {
        display: flex;
        align-items: center;
        gap: 8px;
        padding-top: 4px;
        border-top: 1px solid var(--rg-border, rgba(148,163,184,0.16));
      }
      .rg-sns-react-btn {
        border: 1px solid var(--rg-border, rgba(148,163,184,0.28));
        background: transparent;
        color: var(--rg-text, #334155);
        border-radius: 999px;
        padding: 6px 12px;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
        transition: all .15s ease;
      }
      .rg-sns-react-btn.active {
        background: rgba(252, 76, 2, 0.14);
        border-color: #FC4C02;
        color: #FC4C02;
      }
      .rg-sns-comments-box {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 10px;
        border-radius: 12px;
        background: var(--rg-surface-muted, rgba(148,163,184,0.08));
      }
      .rg-sns-cmt-item {
        font-size: 12px;
        line-height: 1.4;
      }
      .rg-sns-cmt-form {
        display: flex;
        gap: 6px;
        margin-top: 4px;
      }
    `;
    document.head.appendChild(style);
  }

  // ---------------------------------------------------------------------------
  // HTML View Builders
  // ---------------------------------------------------------------------------
  function buildReceiptModeHtml() {
    const dims = getCardDims();
    const papers = [
      { id: 'white', label: '감열지 화이트' },
      { id: 'cream', label: '빈티지 크림' },
      { id: 'dark', label: '블랙 영수증' }
    ];
    const foods = [
      { id: 'gukbap', label: '🍲 국밥 환산' },
      { id: 'chicken', label: '🍗 치킨 환산' },
      { id: 'coffee', label: '☕ 아아 환산' }
    ];

    return `
      <div class="rg-sns-panel">
        <div class="rg-sns-stage ${dims.ratioClass}">
          <canvas id="rg-sns-receipt-canvas" width="${dims.w}" height="${dims.h}"></canvas>
        </div>

        <div class="rg-sns-controls-row" style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
          <button type="button" class="rg-sns-tpl-btn ${ui.cardAspect === 'story' ? 'active' : ''}" data-card-aspect="story">
            <span>인스타 스토리 (9:16)</span>
          </button>
          <button type="button" class="rg-sns-tpl-btn ${ui.cardAspect === 'feed' ? 'active' : ''}" data-card-aspect="feed">
            <span>인스타 피드 (4:5)</span>
          </button>
        </div>

        <div class="rg-sns-controls-row" style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;">
          ${papers
            .map(
              (p) => `
            <button type="button" class="rg-sns-tpl-btn ${ui.receiptPaper === p.id ? 'active' : ''}" data-receipt-paper="${p.id}">
              <span>${p.label}</span>
            </button>`
            )
            .join('')}
        </div>

        <div class="rg-sns-controls-row" style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;">
          ${foods
            .map(
              (f) => `
            <button type="button" class="rg-sns-tpl-btn ${ui.receiptFood === f.id ? 'active' : ''}" data-receipt-food="${f.id}">
              <span>${f.label}</span>
            </button>`
            )
            .join('')}
        </div>

        <div class="rg-sns-actions" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <button type="button" id="rg-sns-save-receipt" class="rg-sns-btn rg-sns-btn-primary">
            🧾 영수증 PNG 저장
          </button>
          <button type="button" id="rg-sns-share-receipt" class="rg-sns-btn rg-sns-btn-dark">
            SNS 바로 공유
          </button>
        </div>
      </div>
    `;
  }

  function buildCardModeHtml() {
    const tpls = [
      { id: 'mascot', label: '캐릭터' },
      { id: 'photo', label: '내 사진' },
      { id: 'poster', label: '포스터' },
      { id: 'minimal', label: '미니멀' }
    ];
    const toggleList = [
      { key: 'hr', label: '심박' },
      { key: 'cadence', label: '케이던스' },
      { key: 'shoe', label: '신발' },
      { key: 'ai', label: 'AI 점수' },
      { key: 'mascot', label: '캐릭터' }
    ];

    const animOptions = [
      { id: 'siuuu', label: '호우' },
      { id: 'slide', label: '슬라이딩' },
      { id: 'bounce', label: '찰칵' },
      { id: 'none', label: '정지' }
    ];
    const isEditingMascot = Boolean(ui.toggles.mascot && ui.cardMascot.editMode);
    const dims = getCardDims();

    return `
      <div class="rg-sns-panel">
        <div class="rg-sns-stage ${dims.ratioClass}">
          <canvas id="rg-sns-card-canvas" width="${dims.w}" height="${dims.h}" style="cursor:${isEditingMascot ? 'grab' : 'default'};touch-action:${isEditingMascot ? 'none' : 'pan-y'};user-select:none;-webkit-user-select:none;"></canvas>
          ${isEditingMascot ? `<div class="rg-sns-stage-edit-pill">캐릭터 드래그 이동 · 두 손가락 크기 조절 중</div>` : ''}
        </div>

        <div class="rg-sns-controls-row" style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
          <button type="button" class="rg-sns-tpl-btn ${ui.cardAspect === 'story' ? 'active' : ''}" data-card-aspect="story">
            <span>인스타 스토리 (9:16)</span>
          </button>
          <button type="button" class="rg-sns-tpl-btn ${ui.cardAspect === 'feed' ? 'active' : ''}" data-card-aspect="feed">
            <span>인스타 피드 (4:5)</span>
          </button>
        </div>

        ${
          ui.toggles.mascot
            ? `
          <div class="rg-sns-mascot-bar">
            <div class="rg-sns-anim-group" role="group" aria-label="마스코트 움직임 선택">
              ${animOptions
                .map(
                  (a) =>
                    `<button type="button" class="rg-sns-mini-btn ${ui.mascotAnim === a.id ? 'active' : ''}" data-mascot-anim="${a.id}">${a.label}</button>`
                )
                .join('')}
            </div>
            <button type="button" id="rg-sns-mascot-edit-toggle" class="rg-sns-edit-mode-btn ${isEditingMascot ? 'active' : ''}">
              ${isEditingMascot ? '✓ 조절 완료' : '캐릭터 위치·크기 조절'}
            </button>
          </div>
          ${
            isEditingMascot
              ? `
            <div class="rg-sns-edit-hint" id="rg-sns-mascot-ctrl">
              <div class="rg-sns-edit-hint-txt">카드 위 캐릭터를 드래그해 이동하거나 아래에서 크기를 조절하세요. (완료 후 다시 화면 스크롤 가능)</div>
              <div style="display:flex;align-items:center;gap:8px;">
                <span style="font-size:12px;font-weight:700;color:var(--rg-ink);white-space:nowrap;">크기</span>
                <input id="rg-sns-mascot-scale" type="range" min="45" max="170" step="5" value="${Math.round((ui.cardMascot.scale || 1) * 100)}" style="flex:1;accent-color:#FC4C02;min-width:80px;" />
                <span id="rg-sns-mascot-scale-val" style="font-size:11.5px;font-weight:700;color:var(--rg-primary);min-width:36px;text-align:right;">${Math.round((ui.cardMascot.scale || 1) * 100)}%</span>
                <button type="button" id="rg-sns-mascot-reset" class="rg-sns-mini-btn" style="padding:4px 8px;font-size:11px;white-space:nowrap;">초기화</button>
              </div>
            </div>`
              : ''
          }`
            : ''
        }

        <div class="rg-sns-tpl-grid">
          ${tpls
            .map(
              (t) => `
            <button type="button" class="rg-sns-tpl-btn ${ui.template === t.id ? 'active' : ''}" data-tpl="${t.id}">
              <span>${t.label}</span>
            </button>`
            )
            .join('')}
        </div>

        ${
          ui.template === 'photo'
            ? `
          <div class="rg-sns-photo-bar">
            <label class="rg-sns-upload-label">
              갤러리 사진 선택
              <input id="rg-sns-photo-input" type="file" accept="image/*" style="display:none;" />
            </label>
            <div class="rg-sns-scrim-group">
              ${[
                { id: 'light', txt: '밝게' },
                { id: 'normal', txt: '보통' },
                { id: 'dark', txt: '어둡게' }
              ]
                .map(
                  (s) =>
                    `<button type="button" class="rg-sns-mini-btn ${ui.photoScrim === s.id ? 'active' : ''}" data-scrim="${s.id}">${s.txt}</button>`
                )
                .join('')}
            </div>
          </div>`
            : ''
        }

        <div class="rg-sns-actions">
          <button type="button" id="rg-sns-save-png" class="rg-sns-btn rg-sns-btn-outline">이미지 저장 (PNG)</button>
          <button type="button" id="rg-sns-share-png" class="rg-sns-btn rg-sns-btn-outline">이미지 공유</button>
          ${
            ui.toggles.mascot && ui.mascotAnim !== 'none'
              ? `
            <button type="button" id="rg-sns-save-card-video" class="rg-sns-btn rg-sns-btn-primary" style="grid-column:1/-1;" ${ui.cardIsRecording ? 'disabled' : ''}>
              ${ui.cardIsRecording ? '움직이는 카드 영상 생성 중…' : '움직이는 카드 영상 저장 (MP4)'}
            </button>
            <button type="button" id="rg-sns-share-card-video" class="rg-sns-btn rg-sns-btn-dark" style="grid-column:1/-1;display:${ui.cardLastRecordedBlob || ui.cardHasNativeVideo ? 'inline-flex' : 'none'};">
              움직이는 카드 공유하기
            </button>`
              : ''
          }
        </div>

        <details class="st-accordion">
          <summary class="st-accordion-summary">
            <span>카드 꾸미기 (표시 항목 · 한줄 문구)</span>
            <svg class="st-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg>
          </summary>
          <div class="st-accordion-body">
            <div class="rg-sns-toggles">
              ${toggleList
                .map(
                  (tg) => `
                <button type="button" class="rg-sns-toggle-chip ${ui.toggles[tg.key] ? 'on' : ''}" data-toggle="${tg.key}">
                  ${tg.label}
                </button>`
                )
                .join('')}
            </div>
            <div class="rg-sns-input-row">
              <input id="rg-sns-comment-input" class="rg-sns-input" type="text" maxlength="44"
                placeholder="한 줄 코멘트 입력" value="${escapeHtml(ui.comment)}" />
              <div class="rg-sns-presets">
                ${COMMENT_PRESETS.map(
                  (p) => `<button type="button" class="rg-sns-preset-chip" data-preset="${escapeHtml(p)}">${escapeHtml(p)}</button>`
                ).join('')}
              </div>
            </div>
          </div>
        </details>
      </div>
    `;
  }

  function useCurrentLocationTrack() {
    if (!navigator.geolocation) {
      toast('이 브라우저는 위치 기능을 지원하지 않아 기본 코스로 표시합니다.');
      return;
    }
    ui.geoLoading = true;
    const geoBtn = document.getElementById('rg-sns-reel-geo');
    if (geoBtn) geoBtn.textContent = '위치 확인 중…';

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        ui.geoLoading = false;
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        if (!isValidCoord(lat, lng)) {
          toast('유효한 GPS 좌표를 받지 못해 기본 코스로 유지합니다.');
          render();
          return;
        }
        const base = getSelectedWorkout();
        ui.customTrack = {
          track: synthesizeTrackAround(lat, lng, base.distance),
          label: `내 위치 (${lat.toFixed(3)}, ${lng.toFixed(3)})`,
          source: 'geo',
          distanceKm: base.distance
        };
        ui.progress = 0.72;
        render();
        toast('내 현재 위치 위성지도로 코스를 맞췄어요!');
      },
      () => {
        ui.geoLoading = false;
        toast('위치 권한이 거부되어 기존 러닝 GPS 코스로 안전하게 표시합니다.');
        if (geoBtn) geoBtn.textContent = '내 위치';
      },
      { enableHighAccuracy: false, timeout: 6000, maximumAge: 60000 }
    );
  }

  function buildReelModeHtml() {
    const w = getSelectedWorkout();
    const hasTrack = Array.isArray(w.gpsTrack) && w.gpsTrack.length >= 2;
    const gpsLabel =
      w.gpsSource === 'gpx'
        ? `GPX (${w.gpsTrack.length}pt)`
        : w.gpsSource === 'geo'
        ? `내 위치 (${w.gpsTrack.length}pt)`
        : w.gpsSource === 'real'
        ? `실측 GPS (${w.gpsTrack.length}pt)`
        : `GPS 없음`;

    const isEditingReelMascot = Boolean(ui.showReelMascot && ui.reelMascot && ui.reelMascot.editMode);

    return `
      <div class="rg-sns-panel">
        <div class="rg-sns-stage reel-ratio">
          <canvas id="rg-sns-reel-canvas" width="${REEL_W}" height="${REEL_H}" style="cursor:${isEditingReelMascot ? 'grab' : 'default'};touch-action:${isEditingReelMascot ? 'none' : 'pan-y'};user-select:none;-webkit-user-select:none;"></canvas>
          <div class="rg-sns-stage-overlay">
            <span id="rg-sns-tile-badge" class="rg-sns-pill-dark">${hasTrack ? escapeHtml(gpsLabel) : 'GPS 미포함'}</span>
            <span id="rg-sns-rec-badge" class="rg-sns-rec-pill"><span id="rg-sns-rec-timer">REC 00:00</span></span>
          </div>
          ${isEditingReelMascot ? `<div class="rg-sns-stage-edit-pill">캐릭터 드래그 이동 · 두 손가락 크기 조절 중</div>` : ''}
        </div>

        <div class="rg-sns-scrub-row">
          <button type="button" id="rg-sns-reel-reset" class="rg-sns-mini-btn" title="처음부터">↺</button>
          <input id="rg-sns-reel-scrub" type="range" min="0" max="1000" value="${Math.round(ui.progress * 1000)}" />
          <span id="rg-sns-reel-pct" class="rg-sns-scrub-pct">${Math.round(ui.progress * 100)}%</span>
        </div>

        <div class="rg-sns-reel-toolbar" style="justify-content:center;gap:6px;">
          <div class="rg-sns-pill-switch">
            <button type="button" data-mapmode="roadmap" class="${ui.mapMode === 'roadmap' ? 'active' : ''}">로드맵</button>
            <button type="button" data-mapmode="satellite" class="${ui.mapMode === 'satellite' ? 'active' : ''}">위성</button>
            <button type="button" data-mapmode="dark" class="${ui.mapMode === 'dark' ? 'active' : ''}">다크</button>
          </div>
          <div class="rg-sns-pill-switch">
            <button type="button" data-cammode="follow" class="${ui.cameraMode === 'follow' ? 'active' : ''}">드론 추적</button>
            <button type="button" data-cammode="fly3d" class="${ui.cameraMode === 'fly3d' ? 'active' : ''}">3D 비행</button>
            <button type="button" data-cammode="full" class="${ui.cameraMode === 'full' ? 'active' : ''}">전체</button>
          </div>
        </div>

        ${
          ui.showReelMascot
            ? `
          <div style="display:flex;justify-content:center;">
            <button type="button" id="rg-sns-reel-mascot-edit-toggle" class="rg-sns-edit-mode-btn ${isEditingReelMascot ? 'active' : ''}" style="width:100%;justify-content:center;">
              ${isEditingReelMascot ? '✓ 캐릭터 조절 완료' : '캐릭터 위치·크기 조절'}
            </button>
          </div>
          ${
            isEditingReelMascot
              ? `
            <div class="rg-sns-edit-hint" id="rg-sns-reel-mascot-ctrl">
              <div class="rg-sns-edit-hint-txt">릴스 화면 위 캐릭터를 드래그해 이동하거나 아래에서 크기를 조절하세요.</div>
              <div style="display:flex;align-items:center;gap:8px;">
                <span style="font-size:12px;font-weight:700;color:var(--rg-ink);white-space:nowrap;">크기</span>
                <input id="rg-sns-reel-mascot-scale" type="range" min="45" max="170" step="5" value="${Math.round((ui.reelMascot.scale || 1) * 100)}" style="flex:1;accent-color:#FC4C02;min-width:80px;" />
                <span id="rg-sns-reel-mascot-scale-val" style="font-size:11.5px;font-weight:700;color:var(--rg-primary);min-width:36px;text-align:right;">${Math.round((ui.reelMascot.scale || 1) * 100)}%</span>
                <button type="button" id="rg-sns-reel-mascot-reset" class="rg-sns-mini-btn" style="padding:4px 8px;font-size:11px;white-space:nowrap;">초기화</button>
              </div>
            </div>`
              : ''
          }`
            : ''
        }

        <div class="rg-sns-actions">
          ${
            !hasTrack && w.routeNeedsConsent && w.hcSessionId
              ? `<button type="button" id="rg-sns-reel-consent-main" class="rg-sns-btn rg-sns-btn-primary" style="grid-column:1/-1;background:linear-gradient(135deg,#10B981,#059669);box-shadow:0 6px 18px rgba(16,185,129,0.28);" data-hc-id="${escapeHtml(w.hcSessionId)}">
                  헬스 커넥트 GPS 경로 1탭 불러오기
                </button>`
              : ''
          }
          <button type="button" id="rg-sns-reel-play" class="rg-sns-btn rg-sns-btn-outline">
            ${ui.isPlaying ? '일시정지' : '미리보기 재생'}
          </button>
          <button type="button" id="rg-sns-reel-snap" class="rg-sns-btn rg-sns-btn-outline">
            스냅샷 저장
          </button>
          <button type="button" id="rg-sns-reel-rec" class="rg-sns-btn rg-sns-btn-primary ${ui.isRecording ? 'is-recording' : ''}" style="grid-column:1/-1;">
            ${ui.isRecording ? '녹화 중단' : '코스 릴스 영상 저장'}
          </button>
          <button type="button" id="rg-sns-reel-share" class="rg-sns-btn rg-sns-btn-outline" style="grid-column:1/-1;display:${ui.lastRecordedBlob ? 'inline-flex' : 'none'};">
            녹화 영상 공유하기
          </button>
        </div>

        <details class="st-accordion">
          <summary class="st-accordion-summary">
            <span>릴스 꾸미기 (지도 · 배속 · GPX · 문구)</span>
            <svg class="st-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg>
          </summary>
          <div class="st-accordion-body">
            <div class="rg-sns-reel-toolbar">
              <div class="rg-sns-pill-switch">
                <button type="button" data-reeltheme="pace" class="${ui.reelTheme === 'pace' ? 'active' : ''}">페이스색</button>
                <button type="button" data-reeltheme="energy" class="${ui.reelTheme === 'energy' ? 'active' : ''}">오렌지</button>
              </div>
              <div class="rg-sns-pill-switch">
                ${[0.75, 1, 1.5, 2]
                  .map(
                    (sp) =>
                      `<button type="button" data-speed="${sp}" class="${ui.speed === sp ? 'active' : ''}">${sp}x</button>`
                  )
                  .join('')}
              </div>
            </div>
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
              <button type="button" id="rg-sns-reel-safe-toggle" class="rg-sns-mini-btn ${ui.instaSafeArea ? 'active' : ''}">${ui.instaSafeArea ? '✓ ' : ''}인스타 안전 여백</button>
              <button type="button" id="rg-sns-reel-ele-toggle" class="rg-sns-mini-btn ${ui.showElevationGraph ? 'active' : ''}">${ui.showElevationGraph ? '✓ ' : ''}고도 그래프</button>
              <button type="button" id="rg-sns-reel-mascot-toggle" class="rg-sns-mini-btn ${ui.showReelMascot ? 'active' : ''}">${ui.showReelMascot ? '✓ ' : ''}캐릭터 스티커</button>
              ${
                w.routeNeedsConsent && w.hcSessionId
                  ? `<button type="button" id="rg-sns-reel-consent" class="rg-sns-mini-btn active" data-hc-id="${escapeHtml(w.hcSessionId)}">GPS 불러오기</button>`
                  : ''
              }
              <button type="button" id="rg-sns-reel-gpx-btn" class="rg-sns-mini-btn" style="cursor:pointer;">GPX 파일</button>
              <input id="rg-sns-reel-gpx" type="file" accept="*/*" style="display:none;" />
              ${
                ui.customTrack
                  ? `<button type="button" id="rg-sns-reel-clear-custom" class="rg-sns-mini-btn">원래 코스</button>`
                  : ''
              }
            </div>
            ${
              ui.showReelMascot
                ? `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;padding:6px 8px;border-radius:10px;background:var(--rg-surface-2,#F3F4F6);">
                <span style="font-size:11.5px;font-weight:700;color:var(--rg-muted,#64748B);">캐릭터 세레머니</span>
                <div class="rg-sns-anim-group">
                  ${[
                    { id: 'siuuu', label: '호우' },
                    { id: 'slide', label: '슬라이딩' },
                    { id: 'bounce', label: '찰칵' },
                    { id: 'none', label: '정지' }
                  ]
                    .map(
                      (a) =>
                        `<button type="button" class="rg-sns-mini-btn ${ui.mascotAnim === a.id ? 'active' : ''}" data-reel-anim="${a.id}">${a.label}</button>`
                    )
                    .join('')}
                </div>
              </div>`
                : ''
            }
            <div class="rg-sns-label-box">
              <input id="rg-sns-reel-custom-label" class="rg-sns-input" type="text" maxlength="32"
                placeholder="영상 제목 문구 입력 (예: 2026 서울마라톤)"
                value="${escapeHtml(w.customLabel || '')}" />
            </div>
          </div>
        </details>
      </div>
    `;
  }

  function buildFeedModeHtml() {
    const w = getSelectedWorkout();
    const feed = ensureFeedData();

    return `
      <div class="rg-sns-privacy-banner">
        <span>🔒</span>
        <span>신체정보 비공개 보호 중 · 체중·키·나이는 피드에 노출되지 않습니다</span>
      </div>

      <div class="rg-sns-panel">
        <div style="display:flex;align-items:center;justify-content:space-between;">
          <strong style="font-size:14px;">내 기록 크루에 자랑하기</strong>
          <span class="rg-sns-badge-live">${w.distance.toFixed(2)}km · ${formatPace(w.avgPaceSec)}</span>
        </div>
        <div class="rg-sns-presets">
          ${FEED_TAGS.map(
            (tg) =>
              `<button type="button" class="rg-sns-toggle-chip ${ui.feedTag === tg ? 'on' : ''}" data-feedtag="${tg}">${tg}</button>`
          ).join('')}
        </div>
        <input id="rg-sns-feed-input" class="rg-sns-input" type="text" maxlength="80"
          placeholder="오늘 러닝 소감을 짧게 남겨보세요!" value="${escapeHtml(ui.feedDraft)}" />
        <button type="button" id="rg-sns-feed-submit" class="rg-sns-btn rg-sns-btn-primary">
          크루 피드에 공유
        </button>
      </div>

      ${feed.length === 0
        ? `<div class="rg-sns-panel" style="text-align:center;padding:24px 16px;color:var(--rg-muted,#6B7280);font-size:13px;">
            아직 올라온 피드 기록이 없어요.<br>위에서 첫 러닝 기록을 공유해 보세요!
          </div>`
        : feed
        .map((post) => {
          const commentsOpen = ui.openCommentPostIds.has(post.id);
          return `
          <article class="rg-sns-feed-card" data-post-id="${escapeHtml(post.id)}">
            <div class="rg-sns-feed-head">
              <div class="rg-sns-feed-user">
                <div class="rg-sns-avatar" style="background:${escapeHtml(post.avatarColor || '#FC4C02')};">
                  ${escapeHtml((post.author || 'R').slice(0, 1))}
                </div>
                <div>
                  <div class="rg-sns-feed-name">${escapeHtml(post.author)}</div>
                  <div class="rg-sns-feed-meta">${escapeHtml(post.timeAgo)} · ${escapeHtml(post.location)}</div>
                </div>
              </div>
              <span class="rg-sns-feed-tag">${escapeHtml(post.tag || '#오운완')}</span>
            </div>

            <div class="rg-sns-feed-body">
              <div>
                <div class="rg-sns-feed-dist">${Number(post.distance).toFixed(2)}<span>km</span></div>
                <div class="rg-sns-feed-stats">
                  <span>⏱ ${escapeHtml(post.duration)}</span>
                  <span>${escapeHtml(post.pace)}/km</span>
                  <span>${escapeHtml(post.shoe)}</span>
                  <span style="color:#FC4C02;">AI ${post.aiScore}점</span>
                </div>
              </div>
              ${buildMiniRouteSvg(post.gpsTrack, post.routeSeed)}
            </div>

            <p class="rg-sns-feed-comment">${escapeHtml(post.comment)}</p>

            <div class="rg-sns-feed-actions">
              <button type="button" class="rg-sns-react-btn ${post.likedFire ? 'active' : ''}" data-react="fire" data-id="${escapeHtml(post.id)}">
                응원 ${post.cheers}
              </button>
              <button type="button" class="rg-sns-react-btn ${post.likedBolt ? 'active' : ''}" data-react="bolt" data-id="${escapeHtml(post.id)}">
                에너지 ${post.energies}
              </button>
              <button type="button" class="rg-sns-react-btn" data-toggle-cmt="${escapeHtml(post.id)}" style="margin-left:auto;">
                댓글 ${post.comments.length}
              </button>
            </div>

            ${
              commentsOpen
                ? `
              <div class="rg-sns-comments-box">
                ${
                  post.comments.length === 0
                    ? `<div class="rg-sns-cmt-item" style="color:var(--rg-text-muted,#64748B);">첫 응원의 댓글을 남겨보세요!</div>`
                    : post.comments
                        .map(
                          (c) => `
                    <div class="rg-sns-cmt-item">
                      <strong>${escapeHtml(c.author)}</strong> ${escapeHtml(c.text)}
                      <span style="font-size:10px;color:#94A3B8;margin-left:4px;">${escapeHtml(c.time)}</span>
                    </div>`
                        )
                        .join('')
                }
                <form class="rg-sns-cmt-form" data-cmt-form="${escapeHtml(post.id)}">
                  <input class="rg-sns-input" type="text" placeholder="응원 한마디..." maxlength="60" style="padding:8px 10px;font-size:12px;" />
                  <button type="submit" class="rg-sns-btn rg-sns-btn-primary" style="padding:8px 14px;font-size:12px;">등록</button>
                </form>
              </div>`
                : ''
            }
          </article>`;
        })
        .join('')}
    `;
  }

  // ---------------------------------------------------------------------------
  // MODE 4: WRAPPED REEL STUDIO (2026/월간 결산 릴스 — 팝인 결산 & 하늘 드론쇼)
  // ---------------------------------------------------------------------------
  function hashSeedInt(str) {
    let h = 2166136261;
    const s = String(str || 'kkulrun');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function makeSeededRng(seed) {
    let a = (seed >>> 0) || 123456789;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function normalizeTrackToMiniRoute(track) {
    if (!Array.isArray(track) || track.length < 2) return null;
    let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
    const raw = [];
    for (let i = 0; i < track.length; i++) {
      const p = track[i];
      if (!p) continue;
      const lat = Array.isArray(p) ? Number(p[0]) : Number(p.lat ?? p.latitude);
      const lng = Array.isArray(p) ? Number(p[1]) : Number(p.lng ?? p.lon ?? p.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      raw.push([lat, lng]);
    }
    if (raw.length < 2) return null;
    const latSpan = Math.max(0.0002, maxLat - minLat);
    const cosLat = Math.max(0.2, Math.cos(((minLat + maxLat) / 2) * (Math.PI / 180)));
    const lngSpan = Math.max(0.0002, (maxLng - minLng) * cosLat);
    const maxSpan = Math.max(latSpan, lngSpan);
    const ox = (maxSpan - lngSpan) / 2;
    const oy = (maxSpan - latSpan) / 2;
    const maxPts = 28;
    const step = raw.length > maxPts ? (raw.length - 1) / (maxPts - 1) : 1;
    const cnt = Math.min(maxPts, raw.length);
    const out = [];
    for (let k = 0; k < cnt; k++) {
      const pt = raw[Math.min(raw.length - 1, Math.round(k * step))];
      const nx = clamp(((pt[1] - minLng) * cosLat + ox) / maxSpan, 0, 1);
      const ny = clamp(((maxLat - pt[0]) + oy) / maxSpan, 0, 1);
      out.push([nx, ny]);
    }
    return out;
  }

  function synthesizeMiniRoute(seedKey, distKm) {
    const rng = makeSeededRng(hashSeedInt(seedKey));
    const shape = Math.floor(rng() * 5);
    const pts = [];
    const n = 22;
    const rot = rng() * Math.PI * 2;
    const cosR = Math.cos(rot);
    const sinR = Math.sin(rot);
    const aspect = 0.55 + rng() * 0.55;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      let x = 0, y = 0;
      if (shape === 0) {
        // 유기적 공원 루프
        const ang = t * Math.PI * 1.92;
        const r = 0.42 + Math.sin(ang * 2 + rot) * 0.08 + Math.cos(ang * 3) * 0.05;
        x = Math.cos(ang) * r;
        y = Math.sin(ang) * r * aspect;
      } else if (shape === 1) {
        // 강변 왕복 (out-and-back)
        const u = t <= 0.5 ? t * 2 : (1 - t) * 2;
        const side = t <= 0.5 ? 0.04 : -0.04;
        x = (u - 0.5) * 0.92;
        y = Math.sin(u * Math.PI * 1.7 + rot) * 0.24 + side;
      } else if (shape === 2) {
        // 8자 / 트랙 2랩
        const ang = t * Math.PI * 2.2;
        x = Math.sin(ang) * 0.44;
        y = Math.sin(ang * 2) * 0.28 + Math.cos(ang) * 0.14;
      } else if (shape === 3) {
        // 도심 사각 블록 순환
        const p = t * 4;
        if (p < 1) { x = -0.4 + p * 0.8; y = -0.32 + Math.sin(p * Math.PI) * 0.06; }
        else if (p < 2) { x = 0.4; y = -0.32 + (p - 1) * 0.64; }
        else if (p < 3) { x = 0.4 - (p - 2) * 0.8; y = 0.32; }
        else { x = -0.4; y = 0.32 - (p - 3) * 0.64; }
      } else {
        // S자 트레일 코스
        x = (t - 0.5) * 0.9;
        y = Math.sin(t * Math.PI * 2.4 + rot) * 0.34;
      }
      const rx = x * cosR - y * sinR;
      const ry = x * sinR + y * cosR;
      pts.push([rx, ry]);
    }
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    pts.forEach(([px, py]) => {
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    });
    const span = Math.max(0.01, maxX - minX, maxY - minY);
    const ox = (span - (maxX - minX)) / 2;
    const oy = (span - (maxY - minY)) / 2;
    return pts.map(([px, py]) => [(px - minX + ox) / span, (py - minY + oy) / span]);
  }

  function getWrappedDataset() {
    const RG = getRG();
    const year = ui.wrapped.year || new Date().getFullYear();
    const yearStr = String(year);
    const now = new Date();
    const monthPrefix = `${yearStr}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const isMonth = ui.wrapped.period === 'month';

    const byKey = new Map();

    // 1) Health Connect 연간 일괄 조회 데이터 (2026년 전체 기록)
    const recap = RG && RG.state && RG.state.yearlyRecap && RG.state.yearlyRecap[yearStr];
    if (recap && Array.isArray(recap.runs)) {
      recap.runs.forEach((r, idx) => {
        if (!r || !r.date) return;
        const dStr = String(r.date).slice(0, 10);
        if (isMonth ? !dStr.startsWith(monthPrefix) : !dStr.startsWith(yearStr)) return;
        const distKm = Number(r.distKm || r.distance || 0);
        if (distKm < 0.1) return;
        const key = r.id || `${dStr}_${Math.round(distKm * 10)}`;
        const hasReal = Array.isArray(r.miniRoute) && r.miniRoute.length >= 2;
        byKey.set(key, {
          id: key,
          date: dStr,
          distKm,
          durationSec: Number(r.durationSec || 0),
          eleM: Number(r.eleM || 0),
          calories: Number(r.calories || Math.round(distKm * 65)),
          hasRealGps: hasReal,
          miniRoute: hasReal ? r.miniRoute : null
        });
      });
    }

    // 2) 앱 내 저장된 상세 workouts (GPS 트랙·GPX 고도가 있으면 우선 병합!)
    const localWorkouts = getWorkouts();
    localWorkouts.forEach((w) => {
      const dStr = formatDateDot(w.date).replace(/\./g, '-');
      if (isMonth ? !dStr.startsWith(monthPrefix) : !dStr.startsWith(yearStr)) return;
      if (!w.distance || w.distance < 0.1) return;
      const mini = (w.gpsTrack && w.gpsTrack.length >= 2) ? normalizeTrackToMiniRoute(w.gpsTrack) : null;
      let matchKey = w.id && byKey.has(w.id) ? w.id : null;
      if (!matchKey) {
        for (const [k, item] of byKey.entries()) {
          if (item.date === dStr && Math.abs(item.distKm - w.distance) <= 0.35) {
            matchKey = k;
            break;
          }
        }
      }
      if (matchKey) {
        const prev = byKey.get(matchKey);
        const chosenRoute = mini || prev.miniRoute;
        byKey.set(matchKey, {
          id: matchKey,
          date: dStr,
          distKm: w.distance,
          durationSec: w.durationSec || prev.durationSec,
          eleM: w.elevationGain > 0 ? w.elevationGain : prev.eleM,
          calories: w.calories || prev.calories,
          hasRealGps: Boolean(mini || prev.hasRealGps),
          miniRoute: chosenRoute
        });
      } else {
        const key = w.id || `${dStr}_${Math.round(w.distance * 10)}`;
        byKey.set(key, {
          id: key,
          date: dStr,
          distKm: w.distance,
          durationSec: w.durationSec || Math.round(w.distance * 360),
          eleM: w.elevationGain || 0,
          calories: w.calories || Math.round(w.distance * 65),
          hasRealGps: Boolean(mini),
          miniRoute: mini
        });
      }
    });

    const runs = Array.from(byKey.values()).sort((a, b) => a.date.localeCompare(b.date));
    const realGpsRuns = runs.filter((r) => r.hasRealGps && r.miniRoute && r.miniRoute.length >= 2);
    runs.forEach((r, idx) => {
      if (!r.miniRoute) {
        // 실제 GPS 기록이 1건 이상 있으면 가짜 도형 대신 실제 내 코스 풀에서 순환 참조(최후 폴백만 생성)
        if (realGpsRuns.length >= 3) {
          r.miniRoute = realGpsRuns[idx % realGpsRuns.length].miniRoute;
        } else {
          r.miniRoute = synthesizeMiniRoute(`${r.id}_${r.date}_${idx}`, r.distKm);
        }
      }
    });

    const totalRuns = runs.length;
    const realGpsCount = realGpsRuns.length;
    const totalKm = runs.reduce((s, r) => s + r.distKm, 0);
    const totalDurationSec = runs.reduce((s, r) => s + (r.durationSec || 0), 0);
    const totalEleM = runs.reduce((s, r) => s + (r.eleM || 0), 0);
    const totalCalories = runs.reduce((s, r) => s + (r.calories || 0), 0);
    const firstDate = runs.length ? runs[0].date : '';
    const lastDate = runs.length ? runs[runs.length - 1].date : '';

    return {
      year,
      periodLabel: isMonth ? `${year}.${String(now.getMonth() + 1).padStart(2, '0')}` : String(year),
      hasYearlyFetched: Boolean(recap && Array.isArray(recap.runs) && recap.runs.length > 0),
      yearlySource: (recap && recap.source) || '',
      partial30DaysOnly: Boolean(recap && recap.partial30DaysOnly),
      firstDate,
      lastDate,
      runs,
      totalRuns,
      realGpsCount,
      totalKm,
      totalDurationSec,
      totalEleM,
      totalCalories
    };
  }

  function drawCoverMedia(ctx, media, mediaW, mediaH, targetW, targetH) {
    if (!media || !mediaW || !mediaH) return;
    const srcRatio = mediaW / Math.max(1, mediaH);
    const dstRatio = targetW / targetH;
    let sx = 0, sy = 0, sw = mediaW, sh = mediaH;
    if (srcRatio > dstRatio) {
      sw = mediaH * dstRatio;
      sx = (mediaW - sw) / 2;
    } else {
      sh = mediaW / dstRatio;
      sy = (mediaH - sh) / 2;
    }
    ctx.drawImage(media, sx, sy, sw, sh, 0, 0, targetW, targetH);
  }

  function drawMiniRoutePolyline(ctx, miniRoute, x, y, w, h, color, glowColor, lineWidth) {
    if (!miniRoute || miniRoute.length < 2) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < miniRoute.length; i++) {
      const px = x + miniRoute[i][0] * w;
      const py = y + miniRoute[i][1] * h;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    if (glowColor) {
      ctx.shadowColor = glowColor;
      ctx.shadowBlur = lineWidth * 3.2;
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
    ctx.restore();
  }

  function buildPopinSlots(count, seedBase) {
    // 중앙 '2026' + km 카운터 + 러너 안전영역을 피해 상·하·좌우로 유기적 산포 배치
    const slots = [];
    const rng = makeSeededRng(seedBase || 2026);
    const safeMinX = 155, safeMaxX = 565, safeMinY = 420, safeMaxY = 855;
    const minSpacing = count > 80 ? 58 : (count > 40 ? 74 : 92);

    for (let i = 0; i < count; i++) {
      let bestX = 120, bestY = 180;
      let placed = false;
      for (let attempt = 0; attempt < 28; attempt++) {
        // 상단(하늘 46%), 하단(바닥 36%), 좌우 측면(18%) 균형 분포
        const zoneRoll = (i + attempt * 0.37) % 10;
        let cx, cy;
        if (zoneRoll < 4.8) {
          cx = 64 + rng() * (REEL_W - 128);
          cy = 108 + rng() * 290;
        } else if (zoneRoll < 8.4) {
          cx = 64 + rng() * (REEL_W - 128);
          cy = 875 + rng() * 275;
        } else {
          const leftSide = rng() < 0.5;
          cx = leftSide ? (58 + rng() * 88) : (REEL_W - 146 + rng() * 88);
          cy = 420 + rng() * 430;
        }
        if (cx > safeMinX && cx < safeMaxX && cy > safeMinY && cy < safeMaxY) continue;
        let tooClose = false;
        for (let j = Math.max(0, slots.length - 45); j < slots.length; j++) {
          if (Math.hypot(slots[j].x - cx, slots[j].y - cy) < minSpacing) {
            tooClose = true;
            break;
          }
        }
        bestX = cx;
        bestY = cy;
        if (!tooClose) {
          placed = true;
          break;
        }
      }
      const size = count > 90 ? (44 + rng() * 16) : (count > 40 ? (54 + rng() * 22) : (66 + rng() * 26));
      slots.push({ x: bestX, y: bestY, size, rot: (rng() - 0.5) * 0.22, placed });
    }
    return slots;
  }

  // 360x640 고해상도 정밀 경계 하늘 분리 + 바다/호수 수면 반사 마스크 (재사용 버퍼로 GC 없이 초고속!)
  let _skySampleCanvas = null;
  let _skyMaskAlphaCanvas = null;
  let _waterMaskAlphaCanvas = null;
  let _skyLayerCanvas = null;
  let _waterReflCanvas = null;
  let _maskBuf = null;

  function ensureMaskBuffers(mw, mh) {
    const total = mw * mh;
    if (_maskBuf && _maskBuf.mw === mw && _maskBuf.mh === mh) return _maskBuf;
    _maskBuf = {
      mw,
      mh,
      luma: new Float32Array(total),
      visited: new Uint8Array(total),
      isSky: new Uint8Array(total),
      queue: new Int32Array(total),
      skyAlpha: new Float32Array(total),
      waterAlpha: new Float32Array(total),
      tmpAlpha: new Float32Array(total)
    };
    return _maskBuf;
  }

  function buildSkyAndWaterMasks(media, mediaW, mediaH, horizonRatio, useAutoMask, needWater) {
    const mw = 360;
    const mh = 640;
    if (!_skySampleCanvas || _skySampleCanvas.width !== mw || _skySampleCanvas.height !== mh) {
      _skySampleCanvas = document.createElement('canvas');
      _skySampleCanvas.width = mw;
      _skySampleCanvas.height = mh;
    }
    if (!_skyMaskAlphaCanvas || _skyMaskAlphaCanvas.width !== mw || _skyMaskAlphaCanvas.height !== mh) {
      _skyMaskAlphaCanvas = document.createElement('canvas');
      _skyMaskAlphaCanvas.width = mw;
      _skyMaskAlphaCanvas.height = mh;
    }
    if (!_waterMaskAlphaCanvas || _waterMaskAlphaCanvas.width !== mw || _waterMaskAlphaCanvas.height !== mh) {
      _waterMaskAlphaCanvas = document.createElement('canvas');
      _waterMaskAlphaCanvas.width = mw;
      _waterMaskAlphaCanvas.height = mh;
    }
    const actx = _skyMaskAlphaCanvas.getContext('2d', { willReadFrequently: true });
    const wctx = _waterMaskAlphaCanvas.getContext('2d', { willReadFrequently: true });
    if (!actx || !wctx) return { sky: null, water: null };

    const horizonRow = clamp(Math.round(mh * horizonRatio), 72, mh - 56);

    // 자동 분리 OFF 또는 업로드 미디어 없음 → 지평선 기준 부드러운 그라데이션 마스크
    if (!useAutoMask || !media || !mediaW || !mediaH) {
      actx.clearRect(0, 0, mw, mh);
      const fadeEnd = Math.min(mh, horizonRow + 36);
      const g = actx.createLinearGradient(0, 0, 0, fadeEnd);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(clamp((horizonRow - 28) / Math.max(1, fadeEnd), 0.1, 0.92), 'rgba(255,255,255,1)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      actx.fillStyle = g;
      actx.fillRect(0, 0, mw, fadeEnd);
      wctx.clearRect(0, 0, mw, mh);
      return { sky: _skyMaskAlphaCanvas, water: null };
    }

    try {
      const sctx = _skySampleCanvas.getContext('2d', { willReadFrequently: true });
      if (!sctx) return { sky: null, water: null };
      sctx.clearRect(0, 0, mw, mh);
      drawCoverMedia(sctx, media, mediaW, mediaH, mw, mh);
      const src = sctx.getImageData(0, 0, mw, mh).data;

      const buf = ensureMaskBuffers(mw, mh);
      const { luma, visited, isSky, queue, skyAlpha, waterAlpha, tmpAlpha } = buf;
      const total = mw * mh;
      const maxSearchRow = Math.min(mh - 1, Math.round(horizonRow + mh * 0.04));
      const waterMaxRow = Math.min(mh - 1, Math.round(horizonRow + mh * 0.20));
      const calcMaxRow = Math.max(maxSearchRow, needWater ? waterMaxRow : maxSearchRow);

      visited.fill(0);
      isSky.fill(0);
      skyAlpha.fill(0);
      if (needWater) waterAlpha.fill(0);

      const topRows = Math.max(18, Math.floor(horizonRow * 0.16));
      let topSum = 0, topSqSum = 0, topCnt = 0;
      const topSample = [];

      for (let y = 0; y <= calcMaxRow; y++) {
        const rowOff = y * mw;
        for (let x = 0; x < mw; x++) {
          const i = rowOff + x;
          const p = i * 4;
          const l = 0.299 * src[p] + 0.587 * src[p + 1] + 0.114 * src[p + 2];
          luma[i] = l;
          if (y < topRows && (x & 1) === 0 && (y & 1) === 0) {
            topSample.push(l);
          }
        }
      }

      topSample.sort((a, b) => a - b);
      const refSkyLum = topSample.length ? topSample[Math.floor(topSample.length * 0.70)] : 170;
      const brightPickMin = refSkyLum * 0.78;
      let sumR = 0, sumG = 0, sumB = 0, skyCnt = 0;
      for (let y = 0; y < topRows; y += 2) {
        const rowOff = y * mw;
        for (let x = 0; x < mw; x += 2) {
          const i = rowOff + x;
          const l = luma[i];
          if (l >= brightPickMin) {
            const p = i * 4;
            sumR += src[p];
            sumG += src[p + 1];
            sumB += src[p + 2];
            topSum += l;
            topSqSum += l * l;
            skyCnt++;
            topCnt++;
          }
        }
      }
      const skyR = skyCnt > 0 ? sumR / skyCnt : 175;
      const skyG = skyCnt > 0 ? sumG / skyCnt : 185;
      const skyB = skyCnt > 0 ? sumB / skyCnt : 200;
      const skyMean = topCnt > 0 ? topSum / topCnt : refSkyLum;
      const skyVar = topCnt > 1 ? Math.max(0, topSqSum / topCnt - skyMean * skyMean) : 100;
      const skyStd = Math.sqrt(skyVar);

      // 정밀 엣지 차단 BFS: 회색 구름(refSkyLum * 0.77 이상)은 구멍 없이 모두 포함하고, 어두운 건물·산·유리빌딩 엣지에서 정지!
      let qHead = 0;
      let qTail = 0;
      const isBrightSky = refSkyLum > 76;
      const skyFloor = isBrightSky
        ? Math.max(58, Math.min(refSkyLum * 0.77, refSkyLum - Math.max(36, skyStd * 2.5)))
        : Math.max(0, refSkyLum - 32);
      const maxColorDist = clamp(skyStd * 3.0, 38, 62);

      for (let x = 0; x < mw; x++) {
        const l = luma[x];
        const ok = isBrightSky ? (l >= skyFloor - 12) : (Math.abs(l - refSkyLum) <= 36);
        if (ok) {
          visited[x] = 1;
          isSky[x] = 1;
          queue[qTail++] = x;
        }
      }
      if (qTail < 24) {
        for (let x = 0; x < mw; x++) {
          if (!visited[x]) {
            visited[x] = 1;
            isSky[x] = 1;
            queue[qTail++] = x;
          }
        }
      }

      const dirs = [-1, 1, -mw, mw];
      while (qHead < qTail) {
        const cur = queue[qHead++];
        const cx = cur % mw;
        const cy = (cur - cx) / mw;
        const curLum = luma[cur];

        for (let d = 0; d < 4; d++) {
          const next = cur + dirs[d];
          if (d === 0 && cx === 0) continue;
          if (d === 1 && cx === mw - 1) continue;
          if (d === 2 && cy === 0) continue;
          if (d === 3 && cy >= maxSearchRow) continue;
          if (next < 0 || next >= total || visited[next]) continue;
          visited[next] = 1;

          const p = next * 4;
          const r = src[p], g = src[p + 1], b = src[p + 2];
          const nLum = luma[next];
          const cDist = Math.abs(r - skyR) * 0.35 + Math.abs(g - skyG) * 0.35 + Math.abs(b - skyB) * 0.3;

          let pass = false;
          if (isBrightSky) {
            const looksFoliage = (g > r + 11 && g > b + 9 && nLum < refSkyLum * 0.90);
            const stepDrop = curLum - nLum;
            // 부드러운 회색 구름(완만한 밝기 변화)은 통과, 건물 지붕·전봇대 엣지(급격한 밝기 낙차)에서는 정지!
            if (nLum >= skyFloor && !looksFoliage && stepDrop <= 17) {
              if (nLum >= refSkyLum * 0.80 || cDist <= maxColorDist) {
                pass = true;
              }
            }
          } else {
            if (Math.abs(nLum - refSkyLum) <= 34 && Math.abs(curLum - nLum) <= 16 && cDist <= 38) {
              pass = true;
            }
          }

          if (pass) {
            isSky[next] = 1;
            queue[qTail++] = next;
          }
        }
      }

      // 각 열(column)의 가장 아래쪽 하늘 경계(skyBottomRow) 기록 + 하늘 내부에 고립된 작은 회색 구름 구멍 자동 메우기
      const skyBottomRow = new Int16Array(mw);
      skyBottomRow.fill(Math.round(horizonRow * 0.55));
      for (let x = 0; x < mw; x++) {
        let lastSkyY = -1;
        for (let y = 0; y <= maxSearchRow; y++) {
          if (isSky[y * mw + x]) lastSkyY = y;
        }
        if (lastSkyY > 0) {
          skyBottomRow[x] = lastSkyY;
          // 같은 열에서 위·아래가 모두 하늘인데 중간에 낀 얇은 구름 조각(밝기 skyFloor - 18 이상)이면 구멍 메움
          for (let y = 2; y < lastSkyY; y++) {
            const idx = y * mw + x;
            if (!isSky[idx] && luma[idx] >= skyFloor - 20) {
              isSky[idx] = 1;
            }
          }
        }
      }

      // 경계 1픽셀만 밝기 비율로 서브픽셀 안티앨리어싱 + 지평선 부드러운 페더링
      const fadeStart = Math.max(0, horizonRow - 28);
      const fadeEnd = Math.min(mh - 1, horizonRow + 18);
      const fadeSpan = Math.max(1, fadeEnd - fadeStart);

      for (let y = 0; y <= maxSearchRow; y++) {
        const rawFade = y <= fadeStart ? 1 : (y >= fadeEnd ? 0 : (1 - (y - fadeStart) / fadeSpan));
        const hFade = rawFade * rawFade * (3 - 2 * rawFade);
        const rowOff = y * mw;
        for (let x = 0; x < mw; x++) {
          const idx = rowOff + x;
          if (isSky[idx]) {
            skyAlpha[idx] = hFade;
          } else if (hFade > 0.01) {
            const adjSky =
              (x > 0 && isSky[idx - 1]) ||
              (x < mw - 1 && isSky[idx + 1]) ||
              (y > 0 && isSky[idx - mw]) ||
              (y < maxSearchRow && isSky[idx + mw]);
            if (adjSky) {
              const soft = isBrightSky
                ? smoothstep01(skyFloor - 22, skyFloor + 4, luma[idx])
                : smoothstep01(refSkyLum - 42, refSkyLum - 20, luma[idx]);
              skyAlpha[idx] = soft * hFade;
            }
          }
        }
      }

      const outImg = actx.createImageData(mw, mh);
      const od = outImg.data;
      for (let y = 0; y <= maxSearchRow; y++) {
        const rowOff = y * mw;
        for (let x = 0; x < mw; x++) {
          const i = rowOff + x;
          const a = skyAlpha[i];
          if (a > 0.004) {
            const p = i * 4;
            od[p] = 255;
            od[p + 1] = 255;
            od[p + 2] = 255;
            od[p + 3] = Math.round(clamp(a, 0, 1) * 255);
          }
        }
      }
      actx.putImageData(outImg, 0, 0);

      // 수면(바다·호수) 지평선 연동 열 스캔: 어두운 다리 난간·도로를 만나면 즉시 차단해 흰 차선 번짐 0% + 바다 위 선명한 반사!
      let waterCanvasOut = null;
      if (needWater) {
        const wMinLum = isBrightSky ? Math.max(64, refSkyLum * 0.36) : Math.max(20, refSkyLum * 0.45);
        const wMaxLum = isBrightSky ? Math.min(222, refSkyLum * 0.85) : Math.min(175, refSkyLum + 55);
        const darkBarrierLum = isBrightSky ? Math.max(52, refSkyLum * 0.34) : 22;
        const maxShoreSkip = Math.round(mh * 0.11); // 먼 건물·해안선 아래로 수면 탐색 허용 폭
        const wBandTop = Math.max(2, horizonRow - Math.round(mh * 0.06));

        for (let x = 1; x < mw - 1; x++) {
          const startY = Math.max(wBandTop, Math.min(horizonRow, skyBottomRow[x] + 2));
          let foundWater = false;
          let shoreSkipped = 0;
          let darkStreak = 0;

          for (let y = startY; y <= waterMaxRow; y++) {
            const i = y * mw + x;
            if (skyAlpha[i] > 0.35) continue;
            const l = luma[i];
            const p = i * 4;
            const r = src[p], g = src[p + 1], b = src[p + 2];
            const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
            const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
            const sat = maxC - minC;
            const hDiff = Math.abs(l - luma[i - 1]) + Math.abs(l - luma[i + 1]);

            const isWaterPx = (l >= wMinLum && l <= wMaxLum && sat <= 30 && hDiff <= 18);

            if (isWaterPx) {
              foundWater = true;
              darkStreak = 0;
              const botFade = 1 - smoothstep01(waterMaxRow - Math.round(mh * 0.05), waterMaxRow, y);
              const flatBoost = 1 - smoothstep01(8, 20, hDiff);
              waterAlpha[i] = clamp(0.65 + flatBoost * 0.35, 0, 1) * botFade;
            } else if (!foundWater) {
              shoreSkipped++;
              if (shoreSkipped > maxShoreSkip) break;
            } else {
              // 수면 아래 어두운 다리 난간·아스팔트 도로·러너 장벽을 만나면 이 열 탐색 즉시 중단 (아래 차선 보호!)
              if (l < darkBarrierLum || sat > 36 || hDiff > 26) {
                darkStreak++;
                if (darkStreak >= 5) break;
              } else {
                darkStreak++;
                if (darkStreak >= 9) break;
              }
            }
          }
        }

        // 수면 마스크 부드러운 2-pass 페더링
        const wStart = wBandTop;
        for (let pass = 0; pass < 2; pass++) {
          for (let y = wStart; y <= waterMaxRow; y++) {
            const rowOff = y * mw;
            for (let x = 1; x < mw - 1; x++) {
              tmpAlpha[rowOff + x] = (waterAlpha[rowOff + x - 1] + waterAlpha[rowOff + x] * 2 + waterAlpha[rowOff + x + 1]) * 0.25;
            }
          }
          for (let y = wStart + 1; y < waterMaxRow; y++) {
            const rM = (y - 1) * mw, rC = y * mw, rP = (y + 1) * mw;
            for (let x = 1; x < mw - 1; x++) {
              waterAlpha[rC + x] = (tmpAlpha[rM + x] + tmpAlpha[rC + x] * 2 + tmpAlpha[rP + x]) * 0.25;
            }
          }
        }

        const wImg = wctx.createImageData(mw, mh);
        const wd = wImg.data;
        for (let y = wStart; y <= waterMaxRow; y++) {
          const rowOff = y * mw;
          for (let x = 0; x < mw; x++) {
            const i = rowOff + x;
            const a = waterAlpha[i];
            if (a > 0.015) {
              const p = i * 4;
              wd[p] = 255;
              wd[p + 1] = 255;
              wd[p + 2] = 255;
              wd[p + 3] = Math.round(clamp(a, 0, 1) * 255);
            }
          }
        }
        wctx.putImageData(wImg, 0, 0);
        waterCanvasOut = _waterMaskAlphaCanvas;
      }

      return { sky: _skyMaskAlphaCanvas, water: waterCanvasOut };
    } catch (_) {
      return { sky: null, water: null };
    }
  }

  // 초슬림 정밀 LED 드론 코스 드로잉 (실제 바운딩 박스 정중앙 정렬 + 얇고 선명한 @fromwesley 와이어프레임!)
  function drawDroneMiniRouteFast(ctx, miniRoute, x, y, w, h, alpha) {
    if (!miniRoute || miniRoute.length < 2) return;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < miniRoute.length; i++) {
      const rx = miniRoute[i][0];
      const ry = miniRoute[i][1];
      if (rx < minX) minX = rx;
      if (rx > maxX) maxX = rx;
      if (ry < minY) minY = ry;
      if (ry > maxY) maxY = ry;
    }
    const spanX = Math.max(0.06, maxX - minX);
    const spanY = Math.max(0.06, maxY - minY);
    const scale = Math.min(w / spanX, h / spanY);
    const drawW = spanX * scale;
    const drawH = spanY * scale;
    const ox = x + (w - drawW) * 0.5;
    const oy = y + (h - drawH) * 0.5;

    ctx.beginPath();
    for (let i = 0; i < miniRoute.length; i++) {
      const px = ox + (miniRoute[i][0] - minX) * scale;
      const py = oy + (miniRoute[i][1] - minY) * scale;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    // 1패스: 아주 은은한 코랄 아우터 글로우 (뭉개짐 방지)
    ctx.strokeStyle = `rgba(255, 76, 56, ${(0.20 * alpha).toFixed(3)})`;
    ctx.lineWidth = 2.0;
    ctx.stroke();
    // 2패스: 원작처럼 가늘고 또렷한 LED 코어
    ctx.strokeStyle = `rgba(255, 118, 92, ${(0.95 * alpha).toFixed(3)})`;
    ctx.lineWidth = 0.92;
    ctx.stroke();
  }

  function smoothstep01(edge0, edge1, x) {
    const t = clamp((x - edge0) / Math.max(0.0001, edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function evalDroneSceneShape(sceneId, u, v, localP) {
    const cx = (u - 0.5) * 2;
    const cy = (v - 0.5) * 2;
    if (sceneId === 0) {
      // 오프닝 정적 (밝은 원본 낮 영상 → 황혼 전환 직전)
      return 0;
    }
    if (sceneId === 1) {
      // 더블 웨이브 리본 (@fromwesley 오프닝 패턴)
      const waveY1 = Math.sin(u * Math.PI * 2.4 - localP * Math.PI * 3.6) * 0.34 - 0.14;
      const waveY2 = Math.sin(u * Math.PI * 2.4 - localP * Math.PI * 3.6 + 1.55) * 0.34 + 0.18;
      const d = Math.min(Math.abs(cy - waveY1), Math.abs(cy - waveY2));
      return 1 - smoothstep01(0.11, 0.21, d);
    }
    if (sceneId === 2) {
      // 회전하는 5날개 바람개비 (Vortex)
      const r = Math.hypot(cx, cy);
      const ang = Math.atan2(cy, cx) - localP * Math.PI * 2.3 + r * 2.0;
      const blade = Math.sin(ang * 5);
      const ringOk = smoothstep01(0.08, 0.18, r) * (1 - smoothstep01(0.88, 1.0, r));
      return ringOk * smoothstep01(0.12, 0.42, blade);
    }
    if (sceneId === 3) {
      // 거대한 두근거리는 하트 (@fromwesley 대표 컷)
      const pulse = 0.86 + Math.sin(localP * Math.PI) * 0.10;
      const hx = cx / (0.82 * pulse);
      const hy = -(cy + 0.06) / (0.76 * pulse);
      const eq = Math.pow(hx * hx + hy * hy - 1, 3) - hx * hx * Math.pow(hy, 3);
      return 1 - smoothstep01(-0.04, 0.08, eq);
    }
    if (sceneId === 4) {
      // 대각선 레이싱 스트라이프
      const band = Math.sin((u * 1.15 + v) * Math.PI * 4.4 - localP * Math.PI * 4.8);
      return smoothstep01(0.05, 0.36, band);
    }
    if (sceneId === 5) {
      // 거대한 네온 링 / 헤일로 (O)
      const r = Math.hypot(cx, cy * 0.94);
      const targetR = 0.66 + Math.sin(localP * Math.PI) * 0.07;
      return 1 - smoothstep01(0.11, 0.20, Math.abs(r - targetR));
    }
    // sceneId === 6: 하늘 가득 채우는 초고밀도 풀 매트릭스 피날레!
    const waveReveal = (u * 0.45 + (1 - v) * 0.55);
    return 1 - smoothstep01(localP * 1.35 - 0.22, localP * 1.35 + 0.02, waveReveal);
  }

  function evaluateDronePatternMask(u, v, tSec) {
    // 14초 시네마틱 타임라인: 0~2.8초 밝은 낮→황혼 전환 후, 장면 간 부드러운 크로스페이드!
    const scenes = [
      { id: 0, start: 0.0, end: 2.8 },
      { id: 1, start: 2.8, end: 4.7 },
      { id: 2, start: 4.7, end: 6.5 },
      { id: 3, start: 6.5, end: 8.5 },
      { id: 4, start: 8.5, end: 10.1 },
      { id: 5, start: 10.1, end: 11.7 },
      { id: 6, start: 11.7, end: 14.0 }
    ];
    let idx = scenes.length - 1;
    for (let i = 0; i < scenes.length; i++) {
      if (tSec < scenes[i].end) {
        idx = i;
        break;
      }
    }
    const cur = scenes[idx];
    const localP = clamp((tSec - cur.start) / Math.max(0.1, cur.end - cur.start), 0, 1);
    const curVal = evalDroneSceneShape(cur.id, u, v, localP);

    // 이전 장면과 0.38초 부드러운 LED 크로스페이드 (뚝뚝 끊김 제거!)
    const fadeDur = 0.38;
    if (idx > 0 && tSec - cur.start < fadeDur) {
      const prev = scenes[idx - 1];
      const blend = smoothstep01(0, fadeDur, tSec - cur.start);
      const prevVal = evalDroneSceneShape(prev.id, u, v, 1.0);
      return prevVal * (1 - blend) + curVal * blend;
    }
    return curVal;
  }

  function renderWrappedFrame(progressRaw) {
    const canvas = document.getElementById('rg-sns-wrapped-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = REEL_W;
    const H = REEL_H;
    const ds = getWrappedDataset();
    const p = clamp(Number(progressRaw) || 0, 0, 1);
    const isDrone = ui.wrapped.theme === 'drone';
    const totalDur = isDrone ? 14.0 : 13.0;
    const tSec = p * totalDur;

    ctx.clearRect(0, 0, W, H);

    if (isDrone) {
      // ===== THEME B: 하늘 드론쇼 (Link 1 @fromwesley — 0~1.8초 100% 밝은 원본 낮 영상 → 1.8~2.9초 황혼 전환 → 16x16 시네마틱 드론쇼) =====
      const horizonRatio = clamp(ui.wrapped.skyHorizonPct || 56, 35, 80) / 100;
      const horizonY = Math.round(H * horizonRatio);
      const mood = ui.wrapped.droneMood || 'twilight';
      const videoReady = ui.wrapped.bgType === 'video' && ui.wrapped.bgVideo && ui.wrapped.bgVideo.readyState >= 2;
      const imgReady = ui.wrapped.bgType === 'image' && ui.wrapped.bgImg;
      const hasUserBg = Boolean(videoReady || imgReady);
      const mediaEl = videoReady ? ui.wrapped.bgVideo : (imgReady ? ui.wrapped.bgImg : null);
      const mediaW = videoReady ? ui.wrapped.bgVideo.videoWidth : (imgReady ? ui.wrapped.bgImg.width : 0);
      const mediaH = videoReady ? ui.wrapped.bgVideo.videoHeight : (imgReady ? ui.wrapped.bgImg.height : 0);

      // 핵심 시네마틱 전환: 0~1.8초는 100% 환한 원본 그대로(nightMix=0), 1.8~2.9초에 황혼·밤하늘로 극적 전환(nightMix: 0→1)!
      const nightMix = hasUserBg ? smoothstep01(1.8, 2.95, tSec) : 1.0;

      // 1) 전경 레이어: 처음엔 100% 원본 밝기 유지, 전환 후에도 시커멓게 죽이지 않고 러너·배경이 살아있는 부드러운 황혼 톤!
      if (hasUserBg) {
        drawCoverMedia(ctx, mediaEl, mediaW, mediaH, W, H);
        if ((mood === 'twilight' || mood === 'night') && nightMix > 0.01) {
          // 전경 밝기를 30~35%만 자연스럽게 내려 러너·옷 색감·건물 디테일을 살림 (과거 시커멓던 #444E68 제거!)
          const mixCh = (target) => Math.round(255 + (target - 255) * nightMix);
          const cTop = mood === 'night'
            ? `rgb(${mixCh(126)},${mixCh(138)},${mixCh(168)})`
            : `rgb(${mixCh(152)},${mixCh(142)},${mixCh(168)})`;
          const cMid = mood === 'night'
            ? `rgb(${mixCh(138)},${mixCh(148)},${mixCh(176)})`
            : `rgb(${mixCh(166)},${mixCh(154)},${mixCh(178)})`;
          const cBot = mood === 'night'
            ? `rgb(${mixCh(108)},${mixCh(116)},${mixCh(140)})`
            : `rgb(${mixCh(128)},${mixCh(122)},${mixCh(140)})`;

          ctx.save();
          ctx.globalCompositeOperation = 'multiply';
          const duskExp = ctx.createLinearGradient(0, 0, 0, H);
          duskExp.addColorStop(0, cTop);
          duskExp.addColorStop(horizonRatio, cMid);
          duskExp.addColorStop(1, cBot);
          ctx.fillStyle = duskExp;
          ctx.fillRect(0, 0, W, H);
          ctx.restore();

          // 하단 아주 은은한 비네팅만
          const botVig = ctx.createLinearGradient(0, H * 0.76, 0, H);
          botVig.addColorStop(0, 'rgba(6, 6, 14, 0)');
          botVig.addColorStop(1, `rgba(6, 6, 14, ${(0.34 * nightMix).toFixed(3)})`);
          ctx.fillStyle = botVig;
          ctx.fillRect(0, H * 0.76, W, H * 0.24);
        }
      } else {
        // 업로드 전 깔끔한 황혼 대기 배경
        const waitBg = ctx.createLinearGradient(0, 0, 0, H);
        waitBg.addColorStop(0, '#04081A');
        waitBg.addColorStop(horizonRatio * 0.68, '#101744');
        waitBg.addColorStop(horizonRatio, '#7D2486');
        waitBg.addColorStop(Math.min(0.96, horizonRatio + 0.08), '#181426');
        waitBg.addColorStop(1, '#070812');
        ctx.fillStyle = waitBg;
        ctx.fillRect(0, 0, W, H);
      }

      // 2) 하늘 전용 오프스크린 레이어 (nightMix > 0일 때만 서서히 황혼 하늘 + 드론쇼 합성!)
      if (nightMix > 0.01) {
        if (!_skyLayerCanvas) {
          _skyLayerCanvas = document.createElement('canvas');
          _skyLayerCanvas.width = W;
          _skyLayerCanvas.height = H;
        }
        const sctx = _skyLayerCanvas.getContext('2d');
        sctx.clearRect(0, 0, W, H);

        // 2-A) 하늘 전용 컬러 교체 (@fromwesley 실제 색감: 딥네이비 → 로열 인디고 → 풍성한 황혼 보라·마젠타 지평선)
        if (mood === 'twilight') {
          const skyGrad = sctx.createLinearGradient(0, 0, 0, horizonY + 34);
          skyGrad.addColorStop(0, 'rgba(4, 8, 24, 0.96)');
          skyGrad.addColorStop(0.42, 'rgba(13, 20, 58, 0.95)');
          skyGrad.addColorStop(0.72, 'rgba(48, 20, 92, 0.93)');
          skyGrad.addColorStop(0.90, 'rgba(116, 32, 128, 0.88)');
          skyGrad.addColorStop(1, 'rgba(146, 44, 140, 0.72)');
          sctx.fillStyle = skyGrad;
          sctx.fillRect(0, 0, W, horizonY + 40);

          // 지평선 중앙의 은은하고 풍성한 보라-마젠타 대기광 (피날레에서 살짝 더 화사해짐)
          const finaleBoost = tSec >= 11.7 ? 1.28 : 1.0;
          const hGlow = sctx.createRadialGradient(W * 0.5, horizonY + 6, 18, W * 0.5, horizonY + 6, W * 0.72);
          hGlow.addColorStop(0, `rgba(186, 56, 162, ${(0.32 * finaleBoost).toFixed(3)})`);
          hGlow.addColorStop(0.55, `rgba(104, 28, 124, ${(0.14 * finaleBoost).toFixed(3)})`);
          hGlow.addColorStop(1, 'rgba(12, 18, 48, 0)');
          sctx.fillStyle = hGlow;
          sctx.fillRect(0, 0, W, horizonY + 40);
        } else if (mood === 'night') {
          const nightGrad = sctx.createLinearGradient(0, 0, 0, horizonY + 34);
          nightGrad.addColorStop(0, 'rgba(3, 7, 22, 0.96)');
          nightGrad.addColorStop(0.62, 'rgba(11, 24, 62, 0.94)');
          nightGrad.addColorStop(1, 'rgba(32, 62, 118, 0.82)');
          sctx.fillStyle = nightGrad;
          sctx.fillRect(0, 0, W, horizonY + 40);
        } else {
          // 'original' 모드: 원본 하늘 그대로 두고 상단만 살짝 어둡혀 네온 가독성 확보
          const softDim = sctx.createLinearGradient(0, 0, 0, horizonY + 26);
          softDim.addColorStop(0, 'rgba(5, 9, 24, 0.42)');
          softDim.addColorStop(0.72, 'rgba(6, 10, 26, 0.18)');
          softDim.addColorStop(1, 'rgba(6, 10, 26, 0)');
          sctx.fillStyle = softDim;
          sctx.fillRect(0, 0, W, horizonY + 30);
        }

        // 2-B) 여유롭고 섬세한 16x16 드론 코스 매트릭스 + LED 반짝임(Twinkle)
        const cols = 16;
        const rows = 16;
        const topPad = 44;
        const usableH = Math.max(240, horizonY - topPad - 12);
        const sidePad = 12;
        const cellW = (W - sidePad * 2) / cols;
        const cellH = usableH / rows;
        const runsList = ds.runs.length > 0 ? ds.runs : [{ id: 'demo', distKm: 5.0, miniRoute: synthesizeMiniRoute('kkulrun-demo', 5.0) }];

        sctx.save();
        sctx.lineCap = 'round';
        sctx.lineJoin = 'round';
        sctx.textAlign = 'center';
        sctx.textBaseline = 'top';
        sctx.font = '700 6.2px "Montserrat", "Pretendard", sans-serif';

        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const u = (c + 0.5) / cols;
            const v = (r + 0.5) / rows;
            const maskAlpha = evaluateDronePatternMask(u, v, tSec);
            if (maskAlpha <= 0.02) continue;

            const idxCell = r * cols + c;
            const run = runsList[idxCell % runsList.length];
            const archOffset = Math.sin(u * Math.PI) * -12 * (1 - v * 0.72);
            const padX = Math.max(6, cellW * 0.18);
            const x = sidePad + c * cellW + padX;
            const y = topPad + r * cellH + archOffset + 2;
            const drawW = Math.max(10, cellW - padX * 2);
            const drawH = Math.max(10, cellH - 14);

            const edgeFade = v > 0.88 ? clamp((1 - v) / 0.12, 0.25, 1) : 1;
            const twinkle = 0.88 + 0.12 * Math.sin(tSec * 4.8 + idxCell * 1.37);
            const alpha = maskAlpha * edgeFade * twinkle;
            if (alpha <= 0.04) continue;

            drawDroneMiniRouteFast(sctx, run.miniRoute, x, y, drawW, drawH, alpha);

            sctx.fillStyle = `rgba(255, 255, 255, ${(0.84 * alpha).toFixed(3)})`;
            sctx.fillText(`${run.distKm.toFixed(1)}km`, sidePad + c * cellW + cellW * 0.5, y + drawH + 1.5);
          }
        }
        sctx.restore();

        // 2-C) 360x640 정밀 하늘 마스크 + 바다/호수 수면 마스크 동시 추출
        const needWater = Boolean(ui.wrapped.waterReflection && hasUserBg);
        const masks = buildSkyAndWaterMasks(mediaEl, mediaW, mediaH, horizonRatio, Boolean(ui.wrapped.autoSkyMask && hasUserBg), needWater);

        // 2-D) 수면 반사 렌더링 (하늘 마스크로 자르기 전, 원본 _skyLayerCanvas의 밤하늘+드론쇼를 상하 반전·물결 일렁임으로 수면에 투영!)
        if (needWater && masks.water) {
          if (!_waterReflCanvas) {
            _waterReflCanvas = document.createElement('canvas');
            _waterReflCanvas.width = W;
            _waterReflCanvas.height = H;
          }
          const rctx = _waterReflCanvas.getContext('2d');
          rctx.clearRect(0, 0, W, H);

          const reflMaxH = Math.min(H - horizonY, Math.round(H * 0.27));
          const stripH = 4;
          const vCompress = 0.62;
          for (let dy = 0; dy < reflMaxH; dy += stripH) {
            const dstY = horizonY + dy - 10;
            if (dstY < 0 || dstY >= H) continue;
            const srcY = Math.round(horizonY - (dy / vCompress));
            if (srcY < 0 || srcY >= horizonY) continue;
            const waveAmp = 2.2 + (dy / Math.max(1, reflMaxH)) * 9.5;
            const dx = Math.sin(dy * 0.16 + tSec * 4.4) * waveAmp;
            const srcSliceH = Math.min(Math.round(stripH / vCompress) + 1, horizonY - srcY);
            if (srcSliceH <= 0) continue;
            rctx.drawImage(_skyLayerCanvas, 0, srcY, W, srcSliceH, dx - 6, dstY, W + 12, stripH + 1);
          }

          // 수면 픽셀 마스크로 정밀 컷아웃 (다리 난간·도로·러너에는 번지지 않고 바다·호수 위에서만 반짝임!)
          rctx.save();
          rctx.globalCompositeOperation = 'destination-in';
          rctx.imageSmoothingEnabled = true;
          rctx.drawImage(masks.water, 0, 0, W, H);
          rctx.restore();

          // 수면에 풍성한 보라빛 황혼 반사 + 일렁이는 주황 드론 네온 반사 합성
          ctx.save();
          ctx.globalAlpha = 0.44 * nightMix;
          ctx.drawImage(_waterReflCanvas, 0, 0);
          ctx.globalCompositeOperation = 'screen';
          ctx.globalAlpha = 0.72 * nightMix;
          ctx.drawImage(_waterReflCanvas, 0, 0);
          ctx.restore();
        }

        // 2-E) 픽셀 하늘 마스크로 정밀 컷아웃 (유리 빌딩·전봇대·러너 머리가 깨짐 없이 칼같이 앞으로!)
        if (masks.sky) {
          sctx.save();
          sctx.globalCompositeOperation = 'destination-in';
          sctx.imageSmoothingEnabled = true;
          sctx.drawImage(masks.sky, 0, 0, W, H);
          sctx.restore();
        }

        // 3) 하늘 레이어를 nightMix 강도로 부드럽게 원본 전경 위에 최종 합성!
        ctx.save();
        ctx.globalAlpha = nightMix;
        ctx.drawImage(_skyLayerCanvas, 0, 0);
        ctx.restore();
      }

      // 4) 0~2.2초 밝은 오프닝 하늘 문구 (원작 @fromwesley의 오프닝 훅 연출, 입력 시 표시)
      const introTxt = (ui.wrapped.droneIntroText || '').trim();
      if (introTxt && tSec < 2.4) {
        const inA = smoothstep01(0.05, 0.35, tSec);
        const outA = 1 - smoothstep01(1.65, 2.25, tSec);
        const txtA = inA * outA;
        if (txtA > 0.02) {
          ctx.save();
          ctx.globalAlpha = txtA;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.font = '800 34px "Pretendard", "Montserrat", sans-serif';
          ctx.shadowColor = 'rgba(0,0,0,0.45)';
          ctx.shadowBlur = 12;
          ctx.fillStyle = '#FFFFFF';
          ctx.fillText(introTxt, W / 2, horizonY * 0.54);
          ctx.restore();
        }
      }

      // 영상/사진 미업로드 시 안내 힌트 칩
      if (!hasUserBg) {
        ctx.save();
        roundRectPath(ctx, W / 2 - 235, horizonY + 54, 470, 48, 24);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.26)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.font = '700 16.5px "Pretendard", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('러닝 영상을 올리면 0~2초 원본→황혼 드론쇼로 전환돼요', W / 2, horizonY + 78);
        ctx.restore();
      }

      // 하단 피날레 결산 자막 (선택 옵션 ON일 때 피날레 11.7초 이후에만 깔끔하게 페이드인!)
      if (ui.wrapped.showDroneCaption && tSec >= 11.7) {
        const capAlpha = smoothstep01(11.7, 12.4, tSec);
        ctx.save();
        ctx.globalAlpha = capAlpha;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.shadowColor = 'rgba(0,0,0,0.78)';
        ctx.shadowBlur = 14;
        ctx.fillStyle = '#FCE98F';
        ctx.font = '900 42px "Montserrat", "Pretendard", sans-serif';
        ctx.fillText(ds.periodLabel, W / 2, H - 170);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '800 22px "Montserrat", "Pretendard", sans-serif';
        const hrs = Math.round(ds.totalDurationSec / 3600);
        ctx.fillText(`${Math.round(ds.totalKm).toLocaleString()} km  ·  ${ds.totalRuns} runs  ·  ${hrs} hrs`, W / 2, H - 124);
        ctx.restore();
      }
      return;
    }

    // ===== THEME A: 팝인 결산 (Link 2 @kalanasw) =====
    if (ui.wrapped.bgType === 'video' && ui.wrapped.bgVideo && ui.wrapped.bgVideo.readyState >= 2) {
      drawCoverMedia(ctx, ui.wrapped.bgVideo, ui.wrapped.bgVideo.videoWidth, ui.wrapped.bgVideo.videoHeight, W, H);
    } else if (ui.wrapped.bgType === 'image' && ui.wrapped.bgImg) {
      drawCoverMedia(ctx, ui.wrapped.bgImg, ui.wrapped.bgImg.width, ui.wrapped.bgImg.height, W, H);
    } else {
      // 모던 애슬레틱 브릿지/트랙 그라데이션 기본 배경
      const bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, '#0D1324');
      bg.addColorStop(0.5, '#19223A');
      bg.addColorStop(1, '#0A0D18');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      const glow = ctx.createRadialGradient(W * 0.5, H * 0.45, 30, W * 0.5, H * 0.45, 420);
      glow.addColorStop(0, 'rgba(252, 76, 2, 0.24)');
      glow.addColorStop(1, 'rgba(252, 76, 2, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, W, H);
    }

    // 은은한 가독성 비네팅
    const vig = ctx.createLinearGradient(0, 0, 0, H);
    vig.addColorStop(0, 'rgba(0,0,0,0.34)');
    vig.addColorStop(0.5, 'rgba(0,0,0,0.14)');
    vig.addColorStop(1, 'rgba(0,0,0,0.46)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H);

    const runs = ds.runs;
    const totalCount = runs.length;
    const phase1End = 9.2;
    const fadeOutDur = 0.65;

    // Phase 1: 코스 타다닥 팝인 (0 ~ 9.2초, 9.2~9.85초 페이드아웃)
    const slots = buildPopinSlots(Math.max(1, totalCount), hashSeedInt(ds.periodLabel + '_' + totalCount));
    const popProgress = clamp(tSec / (phase1End - 0.5), 0, 1);
    const visibleCount = totalCount > 0 ? Math.min(totalCount, Math.floor(popProgress * totalCount) + (tSec > 0.15 ? 1 : 0)) : 0;
    const routesGlobalAlpha = tSec < phase1End ? 1 : clamp(1 - (tSec - phase1End) / fadeOutDur, 0, 1);

    let runningKmSum = 0;
    for (let i = 0; i < visibleCount; i++) {
      runningKmSum += runs[i].distKm;
    }
    const displayKm = tSec >= phase1End ? ds.totalKm : runningKmSum;

    if (routesGlobalAlpha > 0.02 && visibleCount > 0) {
      ctx.save();
      ctx.globalAlpha = routesGlobalAlpha;
      for (let i = 0; i < visibleCount; i++) {
        const run = runs[i];
        const slot = slots[i];
        const appearT = (i / Math.max(1, totalCount)) * (phase1End - 0.5);
        const age = clamp((tSec - appearT) / 0.22, 0, 1);
        const sc = easeOutBack(age);
        if (sc <= 0.02) continue;

        ctx.save();
        ctx.translate(slot.x, slot.y);
        ctx.rotate(slot.rot);
        ctx.scale(sc, sc);

        const s = slot.size;
        drawMiniRoutePolyline(ctx, run.miniRoute, -s / 2, -s / 2, s, s, '#FC4C02', 'rgba(0, 0, 0, 0.55)', 3.6);

        ctx.fillStyle = '#FFFFFF';
        ctx.font = '800 13px "Montserrat", "Pretendard", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
        ctx.shadowBlur = 6;
        ctx.fillText(`${run.distKm.toFixed(1)} km`, 0, s / 2 + 4);
        ctx.restore();
      }
      ctx.restore();
    }

    // 중앙 타이포그래피: '2026' (파스텔 버터옐로우) + 실시간 누적 km + Phase 2 피날레 총결산 스택!
    const finaleT = clamp((tSec - (phase1End + 0.35)) / 0.75, 0, 1);
    const centerShiftY = -easeOutCubic(finaleT) * 78;

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // 대형 연도 ('2026')
    const yearY = H * 0.44 + centerShiftY;
    ctx.font = '900 134px "Montserrat", "Pretendard", sans-serif';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(10, 14, 24, 0.55)';
    ctx.lineWidth = 10;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 18;
    ctx.strokeText(ds.periodLabel, W / 2, yearY);
    ctx.fillStyle = '#FCE98F';
    ctx.fillText(ds.periodLabel, W / 2, yearY);

    // 누적 km 카운터
    const kmY = yearY + 98;
    const kmStr = `${Math.round(displayKm).toLocaleString()} km`;
    ctx.font = '900 68px "Montserrat", "Pretendard", sans-serif';
    ctx.strokeStyle = 'rgba(10, 14, 24, 0.6)';
    ctx.lineWidth = 8;
    ctx.strokeText(kmStr, W / 2, kmY);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(kmStr, W / 2, kmY);

    // Phase 2 피날레 총결산 (runs / hours / m climbed)
    if (finaleT > 0.02) {
      const hoursVal = Math.max(1, Math.round(ds.totalDurationSec / 3600));
      const statLines = [
        `${ds.totalRuns.toLocaleString()} runs`,
        `${hoursVal.toLocaleString()} hours`,
        ds.totalEleM > 0
          ? `${ds.totalEleM.toLocaleString()} m climbed`
          : `${ds.totalCalories.toLocaleString()} kcal`
      ];
      statLines.forEach((line, idx) => {
        const lineP = clamp((tSec - (phase1End + 0.55 + idx * 0.32)) / 0.42, 0, 1);
        if (lineP <= 0.01) return;
        const alpha = easeOutCubic(lineP);
        const yPos = kmY + 86 + idx * 62 + (1 - alpha) * 18;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = '800 42px "Montserrat", "Pretendard", sans-serif';
        ctx.strokeStyle = 'rgba(10, 14, 24, 0.58)';
        ctx.lineWidth = 6;
        ctx.strokeText(line, W / 2, yPos);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(line, W / 2, yPos);
        ctx.restore();
      });
    }

    // 하단 미니 워터마크
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.font = '800 15px "Montserrat", sans-serif';
    ctx.fillText('KKULRUN', W / 2, H - 72);
    ctx.restore();
  }

  function stopWrappedAnimation() {
    ui.wrapped.isPlaying = false;
    if (ui.wrapped.rafId) {
      cancelAnimationFrame(ui.wrapped.rafId);
      ui.wrapped.rafId = null;
    }
    if (ui.wrapped.bgVideo && !ui.wrapped.bgVideo.paused) {
      try { ui.wrapped.bgVideo.pause(); } catch (_) {}
    }
  }

  function syncWrappedControlsUI() {
    const playBtn = document.getElementById('rg-sns-wrapped-play');
    const recBtn = document.getElementById('rg-sns-wrapped-rec');
    const shareBtn = document.getElementById('rg-sns-wrapped-share');
    const scrub = document.getElementById('rg-sns-wrapped-scrub');
    const pctEl = document.getElementById('rg-sns-wrapped-pct');
    const totalDur = ui.wrapped.theme === 'drone' ? 14 : 13;

    if (playBtn) {
      playBtn.textContent = ui.wrapped.isPlaying ? '⏸ 일시정지' : '▶ 처음부터 미리보기 재생';
      playBtn.disabled = ui.wrapped.isRecording;
    }
    if (recBtn) {
      recBtn.textContent = ui.wrapped.isRecording
        ? `결산 릴스 MP4 생성 중… (${Math.min(totalDur, Math.floor(ui.wrapped.recordElapsed))}초/${totalDur}초)`
        : `결산 릴스 MP4 저장 (${totalDur}초)`;
      recBtn.disabled = ui.wrapped.isRecording;
    }
    if (shareBtn) {
      shareBtn.style.display = (ui.wrapped.lastRecordedBlob || ui.wrapped.hasNativeVideo) ? 'inline-flex' : 'none';
    }
    if (scrub) scrub.value = String(Math.round(ui.wrapped.progress * 100));
    if (pctEl) pctEl.textContent = `${Math.round(ui.wrapped.progress * 100)}%`;
  }

  function startWrappedPlayback(fromStart) {
    if (ui.wrapped.isRecording) return;
    stopWrappedAnimation();
    if (fromStart || ui.wrapped.progress >= 0.99) ui.wrapped.progress = 0;
    ui.wrapped.isPlaying = true;
    ui.wrapped.lastFrameTs = performance.now();
    if (ui.wrapped.bgType === 'video' && ui.wrapped.bgVideo) {
      try {
        const dur = ui.wrapped.bgVideo.duration || 10;
        const totalDur = ui.wrapped.theme === 'drone' ? 14 : 13;
        ui.wrapped.bgVideo.currentTime = (ui.wrapped.progress * totalDur) % dur;
        ui.wrapped.bgVideo.play().catch(() => {});
      } catch (_) {}
    }
    syncWrappedControlsUI();

    const tick = (now) => {
      if (!ui.wrapped.isPlaying || ui.subMode !== 'wrapped') {
        ui.wrapped.rafId = null;
        return;
      }
      const dt = Math.min(0.1, (now - ui.wrapped.lastFrameTs) / 1000);
      ui.wrapped.lastFrameTs = now;
      const totalDur = ui.wrapped.theme === 'drone' ? 14 : 13;
      ui.wrapped.progress = Math.min(1, ui.wrapped.progress + dt / totalDur);
      renderWrappedFrame(ui.wrapped.progress);
      syncWrappedControlsUI();
      if (ui.wrapped.progress >= 1) {
        stopWrappedAnimation();
        syncWrappedControlsUI();
        return;
      }
      ui.wrapped.rafId = requestAnimationFrame(tick);
    };
    ui.wrapped.rafId = requestAnimationFrame(tick);
  }

  function seekVideoToSec(videoEl, sec) {
    return new Promise((resolve) => {
      if (!videoEl || videoEl.readyState < 1) { resolve(); return; }
      const dur = Number.isFinite(videoEl.duration) && videoEl.duration > 0.2 ? videoEl.duration : 10;
      const target = sec % dur;
      if (Math.abs((videoEl.currentTime || 0) - target) < 0.025) { resolve(); return; }
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        videoEl.removeEventListener('seeked', finish);
        resolve();
      };
      videoEl.addEventListener('seeked', finish, { once: true });
      setTimeout(finish, 140);
      try { videoEl.currentTime = target; } catch (_) { finish(); }
    });
  }

  async function startWrappedVideoRecording() {
    const canvas = document.getElementById('rg-sns-wrapped-canvas');
    if (!canvas || ui.wrapped.isRecording) return;

    const ds = getWrappedDataset();
    const isDrone = ui.wrapped.theme === 'drone';
    const durationSec = isDrone ? 14 : 13;
    const fps = 20;
    const totalFrames = durationSec * fps;
    const nowTag = new Date();
    const hhmmss = `${String(nowTag.getHours()).padStart(2, '0')}${String(nowTag.getMinutes()).padStart(2, '0')}${String(nowTag.getSeconds()).padStart(2, '0')}`;
    const filename = `kkulrun-wrapped-${ds.periodLabel.replace(/\./g, '')}-${ui.wrapped.theme}-${hhmmss}.mp4`;

    stopWrappedAnimation();
    ui.recordingTarget = 'wrapped';
    ui.wrapped.isRecording = true;
    ui.wrapped.recordElapsed = 0;
    ui.wrapped.hasNativeVideo = false;
    syncWrappedControlsUI();

    const nat = window.RunnergizerNative;
    if (
      nat &&
      typeof nat.beginReelVideo === 'function' &&
      typeof nat.encodeReelFrame === 'function' &&
      typeof nat.finishReelVideo === 'function'
    ) {
      const sessionId = nat.beginReelVideo(REEL_W, REEL_H, fps);
      if (sessionId) {
        ui.wrapped.nativeSessionId = sessionId;
        toast(`결산 릴스 MP4(${durationSec}초) 생성 중... 잠시만 기다려 주세요!`);
        try {
          for (let f = 0; f < totalFrames; f++) {
            if (!ui.wrapped.isRecording || ui.wrapped.nativeSessionId !== sessionId) {
              nat.cancelReelVideo(sessionId);
              return;
            }
            const tSec = f / fps;
            ui.wrapped.recordElapsed = tSec;
            ui.wrapped.progress = f / Math.max(1, totalFrames - 1);
            if (ui.wrapped.bgType === 'video' && ui.wrapped.bgVideo) {
              await seekVideoToSec(ui.wrapped.bgVideo, tSec);
            }
            renderWrappedFrame(ui.wrapped.progress);
            const jpegUrl = canvas.toDataURL('image/jpeg', 0.88);
            const pureB64 = jpegUrl.includes(',') ? jpegUrl.slice(jpegUrl.indexOf(',') + 1) : jpegUrl;
            const ok = nat.encodeReelFrame(sessionId, pureB64);
            if (!ok) {
              nat.cancelReelVideo(sessionId);
              ui.wrapped.isRecording = false;
              ui.wrapped.nativeSessionId = '';
              syncWrappedControlsUI();
              toast('결산 릴스 인코딩 중 오류가 발생했어요.');
              return;
            }
            if (f % 10 === 0) syncWrappedControlsUI();
            await new Promise((r) => setTimeout(r, 0));
          }
          toast('결산 릴스 MP4 갤러리 저장 중...');
          nat.finishReelVideo(sessionId, filename);
          return;
        } catch (_) {
          try { nat.cancelReelVideo(sessionId); } catch (__) {}
          ui.wrapped.isRecording = false;
          ui.wrapped.nativeSessionId = '';
          syncWrappedControlsUI();
          toast('결산 릴스 생성 중 오류가 발생했어요.');
          return;
        }
      }
    }

    // 웹 브라우저 MediaRecorder 폴백
    if (typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
      ui.wrapped.isRecording = false;
      syncWrappedControlsUI();
      toast('이 브라우저에서는 동영상 녹화를 지원하지 않습니다.');
      return;
    }
    try {
      const selectedMime = detectSupportedVideoMime();
      const stream = canvas.captureStream(24);
      const options = selectedMime ? { mimeType: selectedMime, videoBitsPerSecond: 3200000 } : { videoBitsPerSecond: 3200000 };
      const recorder = new MediaRecorder(stream, options);
      const chunks = [];
      recorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };
      recorder.onstop = () => {
        const mime = selectedMime || (chunks[0] && chunks[0].type) || 'video/webm';
        const ext = mime.includes('mp4') ? 'mp4' : 'webm';
        const blob = new Blob(chunks, { type: mime });
        const outName = filename.replace(/\.mp4$/, `.${ext}`);
        ui.wrapped.lastRecordedBlob = blob;
        ui.wrapped.lastRecordedFilename = outName;
        ui.wrapped.isRecording = false;
        syncWrappedControlsUI();
        if (blob.size > 0) {
          triggerDownload(blob, outName);
          toast(`결산 릴스 영상(${ext.toUpperCase()}) 저장 완료!`);
        }
      };
      recorder.start();
      toast(`결산 릴스 영상(${durationSec}초) 녹화 중...`);
      const startTs = performance.now();
      if (ui.wrapped.bgType === 'video' && ui.wrapped.bgVideo) {
        try { ui.wrapped.bgVideo.currentTime = 0; ui.wrapped.bgVideo.play().catch(() => {}); } catch (_) {}
      }
      const stepRec = (now) => {
        const elapsed = (now - startTs) / 1000;
        ui.wrapped.recordElapsed = elapsed;
        ui.wrapped.progress = clamp(elapsed / durationSec, 0, 1);
        renderWrappedFrame(ui.wrapped.progress);
        syncWrappedControlsUI();
        if (elapsed < durationSec) {
          requestAnimationFrame(stepRec);
        } else {
          try { recorder.stop(); } catch (_) { ui.wrapped.isRecording = false; syncWrappedControlsUI(); }
        }
      };
      requestAnimationFrame(stepRec);
    } catch (_) {
      ui.wrapped.isRecording = false;
      syncWrappedControlsUI();
      toast('영상 녹화 중 오류가 발생했어요.');
    }
  }

  async function shareWrappedVideo() {
    const ds = getWrappedDataset();
    const caption = `${ds.periodLabel} 러닝 결산 · ${Math.round(ds.totalKm)}km · ${ds.totalRuns}회 완주! #꿀런 #KKULRUN #러닝결산`;
    if (ui.wrapped.hasNativeVideo && window.RunnergizerNative && typeof window.RunnergizerNative.shareLastReelVideo === 'function') {
      window.RunnergizerNative.shareLastReelVideo(caption);
      return;
    }
    if (!ui.wrapped.lastRecordedBlob) {
      toast('먼저 결산 릴스 MP4를 저장해 주세요!');
      return;
    }
    const mime = ui.wrapped.lastRecordedBlob.type || 'video/mp4';
    const file = new File([ui.wrapped.lastRecordedBlob], ui.wrapped.lastRecordedFilename || 'kkulrun-wrapped.mp4', { type: mime });
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ title: '꿀런(KKULRUN) 러닝 결산 릴스', text: caption, files: [file] });
        toast('결산 릴스 공유 완료!');
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    triggerDownload(ui.wrapped.lastRecordedBlob, ui.wrapped.lastRecordedFilename || 'kkulrun-wrapped.mp4');
  }

  function buildWrappedModeHtml() {
    const ds = getWrappedDataset();
    const isDrone = ui.wrapped.theme === 'drone';
    const totalDur = isDrone ? 14 : 13;
    const rangeTxt = ds.firstDate && ds.lastDate ? `${ds.firstDate.replace(/-/g, '.')} ~ ${ds.lastDate.slice(5).replace(/-/g, '.')}` : '';
    const gpsBadge = ds.realGpsCount > 0 ? ` · 실제 GPS ${ds.realGpsCount}건` : ' · 실제 GPS 미연동';
    return `
      <div class="rg-sns-panel">
        <div class="rg-sns-stage reel-ratio">
          <canvas id="rg-sns-wrapped-canvas" width="${REEL_W}" height="${REEL_H}"></canvas>
        </div>

        <div style="display:flex;flex-direction:column;gap:8px;padding:11px 12px;border-radius:14px;background:rgba(252,76,2,0.08);border:1px solid rgba(252,76,2,0.24);">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <div style="min-width:0;">
              <div style="font-size:13px;font-weight:800;color:var(--rg-ink,#111827);">
                ${escapeHtml(ds.periodLabel)} 결산 · ${ds.totalRuns}회 · ${ds.totalKm.toFixed(1)} km
              </div>
              <div style="font-size:11px;color:var(--rg-muted,#6B7280);margin-top:2px;">
                ${rangeTxt ? `${escapeHtml(rangeTxt)}${gpsBadge}` : '삼성헬스 데이터 폴더를 불러오면 1년 전체와 실제 코스 모양이 반영돼요'}
              </div>
            </div>
          </div>
          <div style="display:grid;grid-template-columns:1.35fr 0.65fr;gap:6px;">
            <button type="button" id="rg-sns-wrapped-samsung-folder" class="rg-sns-btn rg-sns-btn-primary" style="padding:8px 10px;font-size:12px;" ${ui.wrapped.loadingYear ? 'disabled' : ''}>
              ${ui.wrapped.loadingYear ? '분석 중…' : '삼성헬스 폴더 불러오기 (1년+GPS)'}
            </button>
            <button type="button" id="rg-sns-wrapped-fetch-year" class="rg-sns-mini-btn" style="padding:8px 6px;font-size:11.5px;" ${ui.wrapped.loadingYear ? 'disabled' : ''}>
              헬스커넥트 조회
            </button>
          </div>
          <div style="font-size:10.5px;color:var(--rg-muted,#6B7280);line-height:1.4;">
            삼성헬스 앱 → <b>설정 → 개인 데이터 다운로드</b> 후 생성된 <code>Download/Samsung Health</code> 안의 폴더를 선택하면 2026년 1~12월 전체와 실제 GPS 경로가 자동 반영됩니다.
          </div>
        </div>

        <div class="rg-sns-controls-row" style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
          <button type="button" class="rg-sns-tpl-btn ${ui.wrapped.theme === 'popin' ? 'active' : ''}" data-wrapped-theme="popin">
            <span>팝인 결산 릴스</span>
          </button>
          <button type="button" class="rg-sns-tpl-btn ${ui.wrapped.theme === 'drone' ? 'active' : ''}" data-wrapped-theme="drone">
            <span>하늘 드론쇼 릴스</span>
          </button>
        </div>

        <div class="rg-sns-controls-row" style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
          <button type="button" class="rg-sns-mini-btn ${ui.wrapped.period === 'year' ? 'active' : ''}" data-wrapped-period="year" style="padding:8px;">
            ${ds.year} 연간 결산
          </button>
          <button type="button" class="rg-sns-mini-btn ${ui.wrapped.period === 'month' ? 'active' : ''}" data-wrapped-period="month" style="padding:8px;">
            이번 달 결산
          </button>
        </div>

        <div class="rg-sns-photo-bar">
          <label class="rg-sns-upload-label">
            내 러닝 영상·사진 올리기
            <input id="rg-sns-wrapped-bg-input" type="file" accept="image/*,video/*" style="display:none;" />
          </label>
          <button type="button" id="rg-sns-wrapped-bg-reset" class="rg-sns-mini-btn">배경 비우기</button>
        </div>

        ${isDrone ? `
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;">
            <button type="button" class="rg-sns-mini-btn ${ui.wrapped.droneMood === 'twilight' ? 'active' : ''}" data-drone-mood="twilight" style="padding:7px;">노을 하늘 교체</button>
            <button type="button" class="rg-sns-mini-btn ${ui.wrapped.droneMood === 'night' ? 'active' : ''}" data-drone-mood="night" style="padding:7px;">밤하늘 교체</button>
            <button type="button" class="rg-sns-mini-btn ${ui.wrapped.droneMood === 'original' ? 'active' : ''}" data-drone-mood="original" style="padding:7px;">원본 하늘 유지</button>
          </div>
          <div class="rg-sns-scrub-row" style="padding:0 4px;">
            <span style="font-size:11.5px;font-weight:700;white-space:nowrap;color:var(--rg-muted);">하늘 경계선</span>
            <input id="rg-sns-wrapped-horizon" type="range" min="35" max="80" step="1" value="${ui.wrapped.skyHorizonPct}" />
            <span id="rg-sns-wrapped-horizon-val" class="rg-sns-scrub-pct">${ui.wrapped.skyHorizonPct}%</span>
          </div>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;">
            <button type="button" id="rg-sns-wrapped-skymask" class="rg-sns-mini-btn ${ui.wrapped.autoSkyMask ? 'active' : ''}" style="padding:6px 4px;font-size:11px;">
              ${ui.wrapped.autoSkyMask ? '✓ 하늘 분리' : '하늘 분리 OFF'}
            </button>
            <button type="button" id="rg-sns-wrapped-water" class="rg-sns-mini-btn ${ui.wrapped.waterReflection ? 'active' : ''}" style="padding:6px 4px;font-size:11px;">
              ${ui.wrapped.waterReflection ? '✓ 수면 반사' : '수면 반사 OFF'}
            </button>
            <button type="button" id="rg-sns-wrapped-caption" class="rg-sns-mini-btn ${ui.wrapped.showDroneCaption ? 'active' : ''}" style="padding:6px 4px;font-size:11px;">
              ${ui.wrapped.showDroneCaption ? '✓ 피날레 자막' : '자막 OFF'}
            </button>
          </div>
          <input id="rg-sns-wrapped-intro-text" class="rg-sns-input" type="text" maxlength="26"
            placeholder="0~2초 오프닝 문구 (예: 2026년 나의 러닝 · 비우면 없음)"
            value="${escapeHtml(ui.wrapped.droneIntroText || '')}" style="padding:8px 10px;font-size:12px;" />
        ` : ''}

        <div class="rg-sns-scrub-row" style="padding:0 4px;">
          <button type="button" id="rg-sns-wrapped-rewind" class="rg-sns-mini-btn" style="padding:4px 8px;" title="0초로">↺</button>
          <span style="font-size:11.5px;font-weight:700;white-space:nowrap;color:var(--rg-muted);">진행</span>
          <input id="rg-sns-wrapped-scrub" type="range" min="0" max="100" step="1" value="${Math.round(ui.wrapped.progress * 100)}" />
          <span id="rg-sns-wrapped-pct" class="rg-sns-scrub-pct">${Math.round(ui.wrapped.progress * 100)}%</span>
        </div>

        <div class="rg-sns-actions">
          <button type="button" id="rg-sns-wrapped-play" class="rg-sns-btn rg-sns-btn-dark" style="grid-column:1/-1;">
            ${ui.wrapped.isPlaying ? '⏸ 일시정지' : '▶ 처음부터 미리보기 재생'}
          </button>
          <button type="button" id="rg-sns-wrapped-rec" class="rg-sns-btn rg-sns-btn-primary" style="grid-column:1/-1;" ${ui.wrapped.isRecording ? 'disabled' : ''}>
            ${ui.wrapped.isRecording ? '결산 릴스 MP4 생성 중…' : `결산 릴스 MP4 저장 (${totalDur}초)`}
          </button>
          <button type="button" id="rg-sns-wrapped-share" class="rg-sns-btn rg-sns-btn-outline" style="grid-column:1/-1;display:${ui.wrapped.lastRecordedBlob || ui.wrapped.hasNativeVideo ? 'inline-flex' : 'none'};">
            결산 릴스 바로 공유하기
          </button>
        </div>
      </div>
    `;
  }

  // ---------------------------------------------------------------------------
  // Main Render & DOM Binding
  // ---------------------------------------------------------------------------
  function render() {
    const slot = document.getElementById(SLOT_ID);
    if (!slot) return;

    injectStyles();
    if (ui.subMode !== 'card' && ui.subMode !== 'reel' && ui.subMode !== 'receipt' && ui.subMode !== 'wrapped') {
      ui.subMode = 'card';
    }
    if (ui.subMode !== 'reel') {
      stopReelAnimation();
    }
    if (ui.subMode !== 'card') {
      stopCardAnimation();
    }
    if (ui.subMode !== 'wrapped') {
      stopWrappedAnimation();
    }

    const workouts = getWorkouts();
    if (!workouts.length) {
      slot.innerHTML = `
        <div class="rg-sns-wrap">
          <div class="rg-sns-header">
            <div class="rg-sns-title-group">
              <h2 class="rg-sns-title">SNS 스튜디오</h2>
              <span class="rg-sns-badge-live">HD · 릴스</span>
            </div>
          </div>
          <div class="rg-sns-panel" style="text-align:center;padding:30px 18px;align-items:center;">
            <img src="${escapeHtml(getMascotPath('sns'))}" alt="SNS 스튜디오" style="width:76px;height:76px;object-fit:contain;" onerror="this.style.display='none'" />
            <h3 style="margin:6px 0 0;font-size:17px;font-weight:800;">공유할 러닝 기록이 없어요</h3>
            <p style="margin:0;font-size:13px;line-height:1.5;color:var(--rg-muted,#6B7280);">
              기기를 연동하면 고화질 기록 카드와 코스 릴스를 바로 만들 수 있어요.
            </p>
            <button type="button" id="rg-sns-goto-sync" class="rg-sns-btn rg-sns-btn-primary" style="margin-top:8px;">
              기기 연동하러 가기
            </button>
          </div>
        </div>
      `;
      const goSync = slot.querySelector('#rg-sns-goto-sync');
      if (goSync) {
        goSync.addEventListener('click', () => {
          const RG = getRG();
          if (RG && typeof RG.navigate === 'function') RG.navigate('gear', 'sync');
        });
      }
      return;
    }

    if (ui.selectedWorkoutIdx >= workouts.length) ui.selectedWorkoutIdx = 0;
    const curW = getSelectedWorkout();

    slot.innerHTML = `
      <div class="rg-sns-wrap">
        <div class="rg-sns-header">
          <div>
            <h2 class="rg-sns-title">SNS 스튜디오</h2>
            <div style="font-size:12.5px;color:var(--rg-muted);margin-top:2px;" class="st-num">
              ${curW ? `${formatDateDot(curW.date)} · ${curW.distance.toFixed(2)} km · ${formatPace(curW.avgPaceSec)}/km` : ''}
            </div>
          </div>
          ${workouts.length > 1 ? `<button type="button" id="rg-sns-toggle-picker" class="st-wk-btn">기록 변경 (${workouts.length})</button>` : ''}
        </div>

        ${ui.showWorkoutPicker ? `
          <div class="rg-sns-workout-bar" role="listbox" aria-label="공유할 러닝 기록 선택">
            ${workouts
              .map(
                (w, idx) => `
              <button type="button" class="rg-sns-w-chip ${idx === ui.selectedWorkoutIdx ? 'active' : ''}" data-widx="${idx}">
                <span>${w.distance.toFixed(2)}km</span>
                <span style="opacity:.78;font-weight:600;">${formatDateDot(w.date).slice(5)}</span>
              </button>`
              )
              .join('')}
          </div>
        ` : ''}

        <div class="rg-sns-seg" role="tablist">
          <button type="button" class="rg-sns-seg-btn ${ui.subMode === 'card' ? 'active' : ''}" data-submode="card">기록 카드</button>
          <button type="button" class="rg-sns-seg-btn ${ui.subMode === 'reel' ? 'active' : ''}" data-submode="reel">코스 릴스</button>
          <button type="button" class="rg-sns-seg-btn ${ui.subMode === 'wrapped' ? 'active' : ''}" data-submode="wrapped">결산 릴스</button>
          <button type="button" class="rg-sns-seg-btn ${ui.subMode === 'receipt' ? 'active' : ''}" data-submode="receipt">🧾 영수증</button>
        </div>

        ${
          ui.subMode === 'reel'
            ? buildReelModeHtml()
            : ui.subMode === 'wrapped'
              ? buildWrappedModeHtml()
              : ui.subMode === 'receipt'
                ? buildReceiptModeHtml()
                : buildCardModeHtml()
        }

        ${curW ? `
          <div class="rg-sns-edit-bar">
            <button type="button" id="rg-sns-toggle-stats-edit" class="rg-sns-edit-toggle">
              <span>기록 수치 보정</span>
              <span style="color:var(--rg-primary);">${ui.showStatsEditor ? '접기' : '열기'}</span>
            </button>
            ${
              ui.showStatsEditor
                ? `
              <form id="rg-sns-stats-form" style="display:flex;flex-direction:column;gap:8px;">
                <div class="rg-sns-edit-grid">
                  <div class="rg-sns-edit-field">
                    <label for="rg-edit-dist">거리 (km)</label>
                    <input id="rg-edit-dist" type="number" step="0.01" min="0.1" value="${curW.distance.toFixed(2)}" required />
                  </div>
                  <div class="rg-sns-edit-field">
                    <label for="rg-edit-dur">운동 시간</label>
                    <input id="rg-edit-dur" type="text" placeholder="34:25" value="${escapeHtml(formatDuration(curW.durationSec))}" required />
                  </div>
                  <div class="rg-sns-edit-field">
                    <label for="rg-edit-hr">평균 심박</label>
                    <input id="rg-edit-hr" type="number" step="1" min="0" max="230" value="${curW.avgHr || ''}" />
                  </div>
                  <div class="rg-sns-edit-field">
                    <label for="rg-edit-cad">케이던스</label>
                    <input id="rg-edit-cad" type="number" step="1" min="0" max="240" value="${curW.cadence || ''}" />
                  </div>
                  <div class="rg-sns-edit-field">
                    <label for="rg-edit-kcal">칼로리</label>
                    <input id="rg-edit-kcal" type="number" step="1" min="0" value="${curW.calories || ''}" />
                  </div>
                  <div class="rg-sns-edit-field">
                    <label for="rg-edit-ele">누적 상승 (m)</label>
                    <input id="rg-edit-ele" type="number" step="1" min="0" value="${curW.elevationGain || 0}" />
                  </div>
                </div>
                <button type="submit" class="rg-sns-btn rg-sns-btn-primary" style="padding:9px 12px;font-size:12.5px;">
                  수치 반영하기
                </button>
              </form>`
                : ''
            }
          </div>
        ` : ''}
      </div>
    `;

    bindSlotEvents(slot);

    const workoutBar = slot.querySelector('.rg-sns-workout-bar');
    const activeChip = workoutBar && workoutBar.querySelector('.rg-sns-w-chip.active');
    if (workoutBar && activeChip) {
      workoutBar.scrollLeft = Math.max(0, (activeChip.offsetLeft - workoutBar.offsetLeft) - (workoutBar.clientWidth - activeChip.clientWidth) / 2);
    }

    if (ui.subMode === 'card') {
      renderCardCanvas();
      startCardAnimation();
    } else if (ui.subMode === 'reel') {
      renderReelFrame(ui.progress);
      syncReelControlsUI();
    } else if (ui.subMode === 'wrapped') {
      renderWrappedFrame(ui.wrapped.progress);
      syncWrappedControlsUI();
    } else if (ui.subMode === 'receipt') {
      renderReceiptCanvas();
    }
  }

  function bindSlotEvents(slot) {
    const pickerToggle = slot.querySelector('#rg-sns-toggle-picker');
    if (pickerToggle) {
      pickerToggle.addEventListener('click', () => {
        ui.showWorkoutPicker = !ui.showWorkoutPicker;
        render();
      });
    }

    // Workout selector dropdown (전체 기록 빠른 선택)
    const workoutSelect = slot.querySelector('#rg-sns-workout-select');
    if (workoutSelect) {
      workoutSelect.addEventListener('change', (e) => {
        const idx = parseInt(e.target.value, 10);
        if (Number.isFinite(idx)) {
          stopReelAnimation();
          ui.selectedWorkoutIdx = idx;
          ui.customTrack = null;
          ui.progress = ui.subMode === 'reel' ? 0.72 : ui.progress;
          render();
        }
      });
    }

    // Workout selector chips
    slot.querySelectorAll('[data-widx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.getAttribute('data-widx'), 10);
        if (Number.isFinite(idx)) {
          stopReelAnimation();
          ui.selectedWorkoutIdx = idx;
          ui.customTrack = null;
          ui.progress = ui.subMode === 'reel' ? 0.72 : ui.progress;
          render();
        }
      });
    });

    // Collapsible official workout stats editor (syncs both Card & Reel)
    const toggleStatsBtn = slot.querySelector('#rg-sns-toggle-stats-edit');
    if (toggleStatsBtn) {
      toggleStatsBtn.addEventListener('click', () => {
        ui.showStatsEditor = !ui.showStatsEditor;
        render();
      });
    }

    const statsForm = slot.querySelector('#rg-sns-stats-form');
    if (statsForm) {
      statsForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const RG = getRG();
        const rawList = RG && RG.state && Array.isArray(RG.state.workouts) ? RG.state.workouts : [];
        const target = rawList[ui.selectedWorkoutIdx];
        if (!target) return;

        const distVal = parseFloat(slot.querySelector('#rg-edit-dist')?.value);
        const durStr = String(slot.querySelector('#rg-edit-dur')?.value || '').trim();
        const hrVal = parseInt(slot.querySelector('#rg-edit-hr')?.value, 10);
        const cadVal = parseInt(slot.querySelector('#rg-edit-cad')?.value, 10);
        const kcalVal = parseInt(slot.querySelector('#rg-edit-kcal')?.value, 10);
        const eleVal = parseInt(slot.querySelector('#rg-edit-ele')?.value, 10);

        const newDist = Number.isFinite(distVal) && distVal > 0.05 ? Number(distVal.toFixed(2)) : Number(target.distance || target.distanceKm || 1);
        const oldDur = Number(target.durationSec || target.duration || 0);
        const newDur = parseDurationToSec(durStr, newDist, target.avgPaceSec || 330);
        const oldAvgPace = Number(target.avgPaceSec || (oldDur > 0 && target.distance > 0 ? Math.round(oldDur / target.distance) : 330));
        const newAvgPace = Math.max(120, Math.min(1200, Math.round(newDur / Math.max(0.1, newDist))));
        const paceRatio = oldAvgPace > 0 ? (newAvgPace / oldAvgPace) : 1;

        target.distance = newDist;
        target.distanceKm = newDist;
        target.durationSec = newDur;
        target.duration = newDur;
        target.durationText = formatDuration(newDur);
        target.avgPaceSec = newAvgPace;
        target.avgPace = formatPace(newAvgPace).replace(/'/g, ':').replace(/"/g, '');
        target.pace = target.avgPace;
        if (Number.isFinite(hrVal) && hrVal >= 0) target.avgHr = hrVal;
        if (Number.isFinite(cadVal) && cadVal >= 0) target.cadence = cadVal;
        if (Number.isFinite(kcalVal) && kcalVal > 0) target.calories = kcalVal;
        if (Number.isFinite(eleVal) && eleVal >= 0) {
          target.elevationGain = eleVal;
          target.elevation = eleVal;
        }
        // 기존 1km 스플릿 페이스도 공식 평균 페이스 비율에 맞춰 자연스럽게 정렬
        if (Array.isArray(target.splits) && target.splits.length > 0 && Math.abs(paceRatio - 1) > 0.002 && paceRatio > 0.7 && paceRatio < 1.35) {
          target.splits = target.splits.map((sp) => {
            const pSec = Math.max(150, Math.min(960, Math.round((Number(sp.paceSec) || newAvgPace) * paceRatio)));
            return Object.assign({}, sp, {
              paceSec: pSec,
              pace: formatPace(pSec).replace(/'/g, ':').replace(/"/g, '')
            });
          });
        }

        ui.showStatsEditor = false;
        if (RG && typeof RG.save === 'function') RG.save();
        render();
        toast(`${newDist.toFixed(2)}km · ${formatDuration(newDur)} (${formatPace(newAvgPace)}/km) 반영 완료!`);
      });
    }

    // Sub-mode tabs
    slot.querySelectorAll('[data-submode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-submode');
        if (next && next !== ui.subMode) {
          if (ui.isRecording) finishRecording();
          stopReelAnimation();
          stopCardAnimation();
          ui.cardMascot.editMode = false;
          ui.subMode = next;
          render();
        }
      });
    });

    // Mode 1: Card Studio events
    if (ui.subMode === 'card') {
      slot.querySelectorAll('[data-card-aspect]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextAspect = btn.getAttribute('data-card-aspect');
          if (nextAspect && nextAspect !== ui.cardAspect) {
            ui.cardAspect = nextAspect;
            ui.cardMascot.dx = 0;
            ui.cardMascot.dy = 0;
            ui.cardMascot.editMode = false;
            render();
          }
        });
      });

      slot.querySelectorAll('[data-tpl]').forEach((btn) => {
        btn.addEventListener('click', () => {
          ui.template = btn.getAttribute('data-tpl');
          ui.cardMascot.dx = 0;
          ui.cardMascot.dy = 0;
          ui.cardMascot.scale = 1.0;
          ui.cardMascot.editMode = false;
          render();
        });
      });

      // Mascot celebration animation mode buttons
      slot.querySelectorAll('[data-mascot-anim]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextAnim = btn.getAttribute('data-mascot-anim') || 'none';
          ui.mascotAnim = nextAnim;
          ui.cardAnimTimeSec = 0;
          render();
        });
      });

      // Mascot edit mode button (only unlock dragging/pinching when user explicitly clicks this button!)
      const editToggleBtn = slot.querySelector('#rg-sns-mascot-edit-toggle');
      if (editToggleBtn) {
        editToggleBtn.addEventListener('click', () => {
          ui.cardMascot.editMode = !ui.cardMascot.editMode;
          ui.cardMascot.dragging = false;
          render();
          if (ui.cardMascot.editMode) {
            toast('캐릭터 위치·크기 조절 모드 ON! 완료 후 버튼을 다시 눌러주세요');
          } else {
            toast('캐릭터 위치 고정 완료! 이제 편하게 스크롤할 수 있어요');
          }
        });
      }

      slot.querySelectorAll('[data-scrim]').forEach((btn) => {
        btn.addEventListener('click', () => {
          ui.photoScrim = btn.getAttribute('data-scrim');
          slot.querySelectorAll('[data-scrim]').forEach((b) => b.classList.toggle('active', b === btn));
          renderCardCanvas();
        });
      });

      const photoInput = slot.querySelector('#rg-sns-photo-input');
      if (photoInput) {
        photoInput.addEventListener('change', (e) => {
          const file = e.target.files && e.target.files[0];
          if (!file) return;
          const reader = new FileReader();
          reader.onload = () => {
            const img = new Image();
            img.onload = () => {
              ui.photoDataUrl = reader.result;
              ui.photoImg = img;
              renderCardCanvas();
              toast('📷 내 러닝 사진이 합성됐어요!');
            };
            img.src = reader.result;
          };
          reader.readAsDataURL(file);
        });
      }

      slot.querySelectorAll('[data-toggle]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const k = btn.getAttribute('data-toggle');
          if (k in ui.toggles) {
            ui.toggles[k] = !ui.toggles[k];
            if (k === 'mascot') {
              render();
              return;
            }
            btn.classList.toggle('on', ui.toggles[k]);
            const baseLabel = btn.textContent.replace(/^✓\s*/, '');
            btn.textContent = (ui.toggles[k] ? '✓ ' : '') + baseLabel;
            renderCardCanvas();
          }
        });
      });

      // Mascot free resize slider & reset
      const scaleSlider = slot.querySelector('#rg-sns-mascot-scale');
      const scaleValEl = slot.querySelector('#rg-sns-mascot-scale-val');
      if (scaleSlider) {
        scaleSlider.addEventListener('input', (e) => {
          const pct = Math.max(45, Math.min(170, Number(e.target.value) || 100));
          ui.cardMascot.scale = pct / 100;
          if (scaleValEl) scaleValEl.textContent = pct + '%';
          renderCardCanvas();
        });
      }
      const resetMascotBtn = slot.querySelector('#rg-sns-mascot-reset');
      if (resetMascotBtn) {
        resetMascotBtn.addEventListener('click', () => {
          ui.cardMascot.scale = 1.0;
          ui.cardMascot.dx = 0;
          ui.cardMascot.dy = 0;
          if (scaleSlider) scaleSlider.value = '100';
          if (scaleValEl) scaleValEl.textContent = '100%';
          renderCardCanvas();
        });
      }

      // Mascot direct drag & 2-finger pinch ONLY when editMode is ON (normal state lets page scroll freely!)
      const cardCanvas = slot.querySelector('#rg-sns-card-canvas');
      if (cardCanvas) {
        const toCanvasPt = (clientX, clientY) => {
          const rect = cardCanvas.getBoundingClientRect();
          const dims = getCardDims();
          return {
            x: ((clientX - rect.left) / Math.max(1, rect.width)) * dims.w,
            y: ((clientY - rect.top) / Math.max(1, rect.height)) * dims.h
          };
        };

        const activePointers = new Map();
        let dragOrigin = null;
        let pinchOrigin = null;

        cardCanvas.addEventListener('pointerdown', (e) => {
          if (!ui.toggles.mascot || !ui.cardMascot.editMode) return;
          e.preventDefault();
          try { cardCanvas.setPointerCapture(e.pointerId); } catch (_) {}
          const pt = toCanvasPt(e.clientX, e.clientY);
          activePointers.set(e.pointerId, pt);

          if (activePointers.size === 2) {
            const pts = Array.from(activePointers.values());
            const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
            if (dist > 20) {
              pinchOrigin = { dist, startScale: ui.cardMascot.scale || 1 };
              dragOrigin = null;
              ui.cardMascot.dragging = true;
            }
          } else if (activePointers.size === 1) {
            dragOrigin = {
              x: pt.x,
              y: pt.y,
              startDx: ui.cardMascot.dx || 0,
              startDy: ui.cardMascot.dy || 0
            };
            pinchOrigin = null;
            ui.cardMascot.dragging = true;
            cardCanvas.style.cursor = 'grabbing';
            renderCardCanvas();
          }
        });

        cardCanvas.addEventListener('pointermove', (e) => {
          if (!ui.cardMascot.editMode || !activePointers.has(e.pointerId)) return;
          e.preventDefault();
          const pt = toCanvasPt(e.clientX, e.clientY);
          activePointers.set(e.pointerId, pt);

          if (pinchOrigin && activePointers.size >= 2) {
            const pts = Array.from(activePointers.values());
            const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
            const nextScale = Math.max(0.45, Math.min(1.75, pinchOrigin.startScale * (dist / pinchOrigin.dist)));
            ui.cardMascot.scale = nextScale;
            const pct = Math.round(nextScale * 100);
            if (scaleSlider) scaleSlider.value = String(pct);
            if (scaleValEl) scaleValEl.textContent = pct + '%';
            renderCardCanvas();
          } else if (dragOrigin && activePointers.size === 1) {
            const dims = getCardDims();
            ui.cardMascot.dx = Math.max(-dims.w, Math.min(dims.w, dragOrigin.startDx + (pt.x - dragOrigin.x)));
            ui.cardMascot.dy = Math.max(-dims.h, Math.min(dims.h, dragOrigin.startDy + (pt.y - dragOrigin.y)));
            renderCardCanvas();
          }
        });

        const endPointer = (e) => {
          activePointers.delete(e.pointerId);
          try { cardCanvas.releasePointerCapture(e.pointerId); } catch (_) {}
          if (activePointers.size < 2) pinchOrigin = null;
          if (activePointers.size === 0 && ui.cardMascot.dragging) {
            ui.cardMascot.dragging = false;
            dragOrigin = null;
            cardCanvas.style.cursor = ui.cardMascot.editMode ? 'grab' : 'default';
            renderCardCanvas();
          }
        };
        cardCanvas.addEventListener('pointerup', endPointer);
        cardCanvas.addEventListener('pointercancel', endPointer);

        // Fallback preventDefault on touchmove ONLY while editMode is active
        cardCanvas.addEventListener('touchmove', (e) => {
          if (ui.toggles.mascot && ui.cardMascot.editMode) e.preventDefault();
        }, { passive: false });
      }

      const commentInput = slot.querySelector('#rg-sns-comment-input');
      if (commentInput) {
        commentInput.addEventListener('input', (e) => {
          ui.comment = e.target.value;
          renderCardCanvas();
        });
      }

      slot.querySelectorAll('[data-preset]').forEach((btn) => {
        btn.addEventListener('click', () => {
          ui.comment = btn.getAttribute('data-preset');
          if (commentInput) commentInput.value = ui.comment;
          renderCardCanvas();
        });
      });

      const saveBtn = slot.querySelector('#rg-sns-save-png');
      if (saveBtn) saveBtn.addEventListener('click', () => exportCardPng('download'));

      const shareBtn = slot.querySelector('#rg-sns-share-png');
      if (shareBtn) shareBtn.addEventListener('click', () => exportCardPng('share'));

      const saveCardVideoBtn = slot.querySelector('#rg-sns-save-card-video');
      if (saveCardVideoBtn) saveCardVideoBtn.addEventListener('click', () => startCardVideoRecording());

      const shareCardVideoBtn = slot.querySelector('#rg-sns-share-card-video');
      if (shareCardVideoBtn) shareCardVideoBtn.addEventListener('click', () => shareCardVideo());

      const postCrewBtn = slot.querySelector('#rg-sns-post-crew');
      if (postCrewBtn) postCrewBtn.addEventListener('click', () => publishWorkoutToFeed(ui.comment));
    }

    // Mode 3: Run Receipt events
    if (ui.subMode === 'receipt') {
      slot.querySelectorAll('[data-card-aspect]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextAspect = btn.getAttribute('data-card-aspect');
          if (nextAspect && nextAspect !== ui.cardAspect) {
            ui.cardAspect = nextAspect;
            render();
          }
        });
      });

      slot.querySelectorAll('[data-receipt-paper]').forEach((btn) => {
        btn.addEventListener('click', () => {
          ui.receiptPaper = btn.getAttribute('data-receipt-paper') || 'white';
          slot.querySelectorAll('[data-receipt-paper]').forEach((b) => b.classList.toggle('active', b === btn));
          renderReceiptCanvas();
        });
      });

      slot.querySelectorAll('[data-receipt-food]').forEach((btn) => {
        btn.addEventListener('click', () => {
          ui.receiptFood = btn.getAttribute('data-receipt-food') || 'gukbap';
          slot.querySelectorAll('[data-receipt-food]').forEach((b) => b.classList.toggle('active', b === btn));
          renderReceiptCanvas();
        });
      });

      const saveReceiptBtn = slot.querySelector('#rg-sns-save-receipt');
      if (saveReceiptBtn) {
        saveReceiptBtn.addEventListener('click', () => exportReceiptPng('download'));
      }
      const shareReceiptBtn = slot.querySelector('#rg-sns-share-receipt');
      if (shareReceiptBtn) {
        shareReceiptBtn.addEventListener('click', () => exportReceiptPng('share'));
      }
    }

    // Mode 2: Course Reel events
    if (ui.subMode === 'reel') {
      slot.querySelectorAll('[data-mapmode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          ui.mapMode = btn.getAttribute('data-mapmode') || 'roadmap';
          reelBgCacheKey = '';
          slot.querySelectorAll('[data-mapmode]').forEach((b) => b.classList.toggle('active', b === btn));
          renderReelFrame(ui.progress);
          updateTileStatusBadge();
        });
      });

      slot.querySelectorAll('[data-cammode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          ui.cameraMode = btn.getAttribute('data-cammode') || 'follow';
          reelBgCacheKey = '';
          slot.querySelectorAll('[data-cammode]').forEach((b) => b.classList.toggle('active', b === btn));
          renderReelFrame(ui.progress);
          updateTileStatusBadge();
        });
      });

      // Reel mascot edit mode toggle, scale slider, reset & direct drag/pinch
      const reelMascotEditBtn = slot.querySelector('#rg-sns-reel-mascot-edit-toggle');
      if (reelMascotEditBtn) {
        reelMascotEditBtn.addEventListener('click', () => {
          if (ui.isPlaying) stopReelAnimation();
          ui.reelMascot.editMode = !ui.reelMascot.editMode;
          ui.reelMascot.dragging = false;
          render();
          if (ui.reelMascot.editMode) {
            toast('릴스 위 캐릭터를 드래그해 옮기고 크기를 조절해 보세요!');
          }
        });
      }

      const reelScaleSlider = slot.querySelector('#rg-sns-reel-mascot-scale');
      const reelScaleValEl = slot.querySelector('#rg-sns-reel-mascot-scale-val');
      if (reelScaleSlider) {
        reelScaleSlider.addEventListener('input', (e) => {
          const pct = Math.max(45, Math.min(170, Number(e.target.value) || 100));
          ui.reelMascot.scale = pct / 100;
          if (reelScaleValEl) reelScaleValEl.textContent = pct + '%';
          renderReelFrame(ui.progress);
        });
      }

      const reelResetMascotBtn = slot.querySelector('#rg-sns-reel-mascot-reset');
      if (reelResetMascotBtn) {
        reelResetMascotBtn.addEventListener('click', () => {
          ui.reelMascot.scale = 1.0;
          ui.reelMascot.dx = 0;
          ui.reelMascot.dy = 0;
          if (reelScaleSlider) reelScaleSlider.value = '100';
          if (reelScaleValEl) reelScaleValEl.textContent = '100%';
          renderReelFrame(ui.progress);
        });
      }

      const reelCanvas = slot.querySelector('#rg-sns-reel-canvas');
      if (reelCanvas) {
        const toReelPt = (clientX, clientY) => {
          const rect = reelCanvas.getBoundingClientRect();
          return {
            x: ((clientX - rect.left) / Math.max(1, rect.width)) * REEL_W,
            y: ((clientY - rect.top) / Math.max(1, rect.height)) * REEL_H
          };
        };

        const activePts = new Map();
        let dragOrigin = null;
        let pinchOrigin = null;

        reelCanvas.addEventListener('pointerdown', (e) => {
          if (!ui.showReelMascot || !ui.reelMascot.editMode) return;
          e.preventDefault();
          try { reelCanvas.setPointerCapture(e.pointerId); } catch (_) {}
          const pt = toReelPt(e.clientX, e.clientY);
          activePts.set(e.pointerId, pt);

          if (activePts.size === 2) {
            const pts = Array.from(activePts.values());
            const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
            if (dist > 16) {
              pinchOrigin = { dist, startScale: ui.reelMascot.scale || 1 };
              dragOrigin = null;
              ui.reelMascot.dragging = true;
            }
          } else if (activePts.size === 1) {
            dragOrigin = {
              x: pt.x,
              y: pt.y,
              startDx: ui.reelMascot.dx || 0,
              startDy: ui.reelMascot.dy || 0
            };
            pinchOrigin = null;
            ui.reelMascot.dragging = true;
            reelCanvas.style.cursor = 'grabbing';
            renderReelFrame(ui.progress);
          }
        });

        reelCanvas.addEventListener('pointermove', (e) => {
          if (!ui.reelMascot.editMode || !activePts.has(e.pointerId)) return;
          e.preventDefault();
          const pt = toReelPt(e.clientX, e.clientY);
          activePts.set(e.pointerId, pt);

          if (pinchOrigin && activePts.size >= 2) {
            const pts = Array.from(activePts.values());
            const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
            const nextScale = Math.max(0.45, Math.min(1.75, pinchOrigin.startScale * (dist / pinchOrigin.dist)));
            ui.reelMascot.scale = nextScale;
            const pct = Math.round(nextScale * 100);
            if (reelScaleSlider) reelScaleSlider.value = String(pct);
            if (reelScaleValEl) reelScaleValEl.textContent = pct + '%';
            renderReelFrame(ui.progress);
          } else if (dragOrigin && activePts.size === 1) {
            ui.reelMascot.dx = Math.max(-REEL_W, Math.min(REEL_W, dragOrigin.startDx + (pt.x - dragOrigin.x)));
            ui.reelMascot.dy = Math.max(-REEL_H, Math.min(REEL_H, dragOrigin.startDy + (pt.y - dragOrigin.y)));
            renderReelFrame(ui.progress);
          }
        });

        const endReelPointer = (e) => {
          activePts.delete(e.pointerId);
          try { reelCanvas.releasePointerCapture(e.pointerId); } catch (_) {}
          if (activePts.size < 2) pinchOrigin = null;
          if (activePts.size === 0 && ui.reelMascot.dragging) {
            ui.reelMascot.dragging = false;
            dragOrigin = null;
            reelCanvas.style.cursor = ui.reelMascot.editMode ? 'grab' : 'default';
            renderReelFrame(ui.progress);
          }
        };
        reelCanvas.addEventListener('pointerup', endReelPointer);
        reelCanvas.addEventListener('pointercancel', endReelPointer);

        reelCanvas.addEventListener('touchmove', (e) => {
          if (ui.showReelMascot && ui.reelMascot.editMode) e.preventDefault();
        }, { passive: false });
      }

      slot.querySelectorAll('[data-reeltheme]').forEach((btn) => {
        btn.addEventListener('click', () => {
          ui.reelTheme = btn.getAttribute('data-reeltheme') || 'pace';
          slot.querySelectorAll('[data-reeltheme]').forEach((b) => b.classList.toggle('active', b === btn));
          renderReelFrame(ui.progress);
        });
      });

      const safeToggleBtn = slot.querySelector('#rg-sns-reel-safe-toggle');
      if (safeToggleBtn) {
        safeToggleBtn.addEventListener('click', () => {
          ui.instaSafeArea = !ui.instaSafeArea;
          reelBgCacheKey = '';
          safeToggleBtn.classList.toggle('active', ui.instaSafeArea);
          safeToggleBtn.textContent = (ui.instaSafeArea ? '✓ ' : '') + '인스타 안전 여백';
          renderReelFrame(ui.progress);
          toast(ui.instaSafeArea ? '인스타 스토리 안전 여백 ON (상·하단 가림 방지)' : '전체 화면 여백 모드로 전환했어요');
        });
      }

      const eleToggleBtn = slot.querySelector('#rg-sns-reel-ele-toggle');
      if (eleToggleBtn) {
        eleToggleBtn.addEventListener('click', () => {
          ui.showElevationGraph = !ui.showElevationGraph;
          eleToggleBtn.classList.toggle('active', ui.showElevationGraph);
          eleToggleBtn.textContent = (ui.showElevationGraph ? '✓ ' : '') + '고도 그래프';
          renderReelFrame(ui.progress);
        });
      }

      const mascotToggleBtn = slot.querySelector('#rg-sns-reel-mascot-toggle');
      if (mascotToggleBtn) {
        mascotToggleBtn.addEventListener('click', () => {
          ui.showReelMascot = !ui.showReelMascot;
          render();
        });
      }

      slot.querySelectorAll('[data-reel-anim]').forEach((btn) => {
        btn.addEventListener('click', () => {
          ui.mascotAnim = btn.getAttribute('data-reel-anim') || 'none';
          ui.reelAnimTimeSec = 1.55;
          slot.querySelectorAll('[data-reel-anim]').forEach((b) => b.classList.toggle('active', b === btn));
          renderReelFrame(ui.progress);
        });
      });

      // 한글 입력(IME) 조합 깨짐 방지를 위해 render() 호출 없이 캔버스와 저장소만 즉시 갱신!
      const customLabelInput = slot.querySelector('#rg-sns-reel-custom-label');
      if (customLabelInput) {
        customLabelInput.addEventListener('input', (e) => {
          const val = String(e.target.value || '');
          const RG = getRG();
          const rawList = RG && RG.state && Array.isArray(RG.state.workouts) ? RG.state.workouts : [];
          const target = rawList[ui.selectedWorkoutIdx];
          if (target) {
            target.customLabel = val;
            if (RG && typeof RG.save === 'function') RG.save(true);
          }
          renderReelFrame(ui.progress);
        });
      }

      const consentBtn = slot.querySelector('#rg-sns-reel-consent');
      const consentMainBtn = slot.querySelector('#rg-sns-reel-consent-main');
      [consentBtn, consentMainBtn].filter(Boolean).forEach((btn) => {
        btn.addEventListener('click', () => {
          const hcId = btn.getAttribute('data-hc-id');
          if (window.RGSyncEngine && typeof window.RGSyncEngine.requestExerciseRoute === 'function') {
            window.RGSyncEngine.requestExerciseRoute(hcId);
          }
        });
      });

      slot.querySelectorAll('[data-speed]').forEach((btn) => {
        btn.addEventListener('click', () => {
          ui.speed = parseFloat(btn.getAttribute('data-speed')) || 1;
          slot.querySelectorAll('[data-speed]').forEach((b) => b.classList.toggle('active', b === btn));
        });
      });

      const scrub = slot.querySelector('#rg-sns-reel-scrub');
      if (scrub) {
        scrub.addEventListener('input', (e) => {
          if (ui.isRecording) return;
          stopReelAnimation();
          ui.progress = clamp(parseInt(e.target.value, 10) / 1000, 0, 1);
          renderReelFrame(ui.progress);
          syncReelControlsUI();
        });
      }

      const resetBtn = slot.querySelector('#rg-sns-reel-reset');
      if (resetBtn) {
        resetBtn.addEventListener('click', () => {
          if (ui.isRecording) return;
          stopReelAnimation();
          ui.progress = 0;
          renderReelFrame(0);
          syncReelControlsUI();
        });
      }

      const playBtn = slot.querySelector('#rg-sns-reel-play');
      if (playBtn) {
        playBtn.addEventListener('click', () => {
          if (ui.isRecording) return;
          if (ui.isPlaying) {
            stopReelAnimation();
            syncReelControlsUI();
          } else {
            startReelPlayback(false);
          }
        });
      }

      const recBtn = slot.querySelector('#rg-sns-reel-rec');
      if (recBtn) {
        recBtn.addEventListener('click', () => {
          if (ui.isRecording) {
            finishRecording();
          } else {
            startVideoRecording();
          }
        });
      }

      const shareVidBtn = slot.querySelector('#rg-sns-reel-share');
      if (shareVidBtn) {
        shareVidBtn.addEventListener('click', () => shareRecordedVideo());
      }

      const snapBtn = slot.querySelector('#rg-sns-reel-snap');
      if (snapBtn) {
        snapBtn.addEventListener('click', () => exportReelSnapshotPng());
      }

      const geoBtn = slot.querySelector('#rg-sns-reel-geo');
      if (geoBtn) {
        geoBtn.addEventListener('click', () => useCurrentLocationTrack());
      }

      const clearCustomBtn = slot.querySelector('#rg-sns-reel-clear-custom');
      if (clearCustomBtn) {
        clearCustomBtn.addEventListener('click', () => {
          ui.customTrack = null;
          render();
          toast('원래 러닝 기록 코스로 복원했어요.');
        });
      }

      const gpxBtn = slot.querySelector('#rg-sns-reel-gpx-btn');
      const gpxInput = slot.querySelector('#rg-sns-reel-gpx');
      if (gpxBtn) {
        gpxBtn.addEventListener('click', () => {
          // OTA로 최신화된 웹 GPX 파서(sync-engine.js)를 즉시 사용하도록 <input> 우선 실행
          if (gpxInput) {
            gpxInput.value = '';
            gpxInput.click();
          } else if (window.RunnergizerNative && typeof window.RunnergizerNative.openWorkoutFilePicker === 'function') {
            window.RunnergizerNative.openWorkoutFilePicker();
          }
        });
      }
      if (gpxInput) {
        gpxInput.addEventListener('change', (e) => {
          const file = e.target.files && e.target.files[0];
          if (!file) return;
          toast('GPX 기록을 정밀 분석하고 있어요...');
          const reader = new FileReader();
          reader.onload = () => {
            const rawText = String(reader.result || '');
            // sync-engine으로 전달해 최신 거리·시간·상승고도·스플릿을 계산 및 영구 반영!
            if (window.RGSyncEngine && typeof window.RGSyncEngine.parseGPX === 'function' && typeof window.RGSyncEngine.commitSyncedWorkout === 'function') {
              try {
                const fullParsed = window.RGSyncEngine.parseGPX(rawText, file.name);
                window.RGSyncEngine.commitSyncedWorkout(fullParsed, false);
                ui.customTrack = null;
                ui.progress = 0.75;
                render();
                return;
              } catch (err) {
                toast(`GPX 분석 오류: ${err && err.message ? err.message : '파일 형식 확인 필요'}`);
                return;
              }
            }
            const parsed = parseGpxToTrack(rawText);
            if (!parsed) {
              toast('유효한 GPX 좌표가 없는 파일이에요.');
              return;
            }
            ui.customTrack = {
              track: parsed.track,
              label: parsed.label,
              source: 'gpx',
              distanceKm: parsed.distanceKm
            };
            ui.progress = 0.75;
            render();
            toast(`GPX 코스(${parsed.track.length}포인트) 지도에 반영 완료!`);
          };
          reader.readAsText(file, 'utf-8');
        });
      }
    }

    // Mode 4: Wrapped Reel Studio events
    if (ui.subMode === 'wrapped') {
      slot.querySelectorAll('[data-wrapped-theme]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const next = btn.getAttribute('data-wrapped-theme');
          if (next && next !== ui.wrapped.theme) {
            stopWrappedAnimation();
            ui.wrapped.theme = next;
            ui.wrapped.progress = next === 'drone' ? 0.42 : 0.58;
            render();
          }
        });
      });

      slot.querySelectorAll('[data-wrapped-period]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const next = btn.getAttribute('data-wrapped-period');
          if (next && next !== ui.wrapped.period) {
            stopWrappedAnimation();
            ui.wrapped.period = next;
            render();
          }
        });
      });

      const samsungFolderBtn = slot.querySelector('#rg-sns-wrapped-samsung-folder');
      if (samsungFolderBtn) {
        samsungFolderBtn.addEventListener('click', () => {
          if (window.RGSyncEngine && typeof window.RGSyncEngine.pickSamsungExportFolder === 'function') {
            ui.wrapped.loadingYear = true;
            render();
            const ok = window.RGSyncEngine.pickSamsungExportFolder(ui.wrapped.year || new Date().getFullYear());
            if (!ok) {
              ui.wrapped.loadingYear = false;
              render();
            } else {
              setTimeout(() => {
                if (ui.wrapped.loadingYear) {
                  ui.wrapped.loadingYear = false;
                  if (ui.subMode === 'wrapped') render();
                }
              }, 35000);
            }
          }
        });
      }

      slot.querySelectorAll('[data-drone-mood]').forEach((btn) => {
        btn.addEventListener('click', () => {
          ui.wrapped.droneMood = btn.getAttribute('data-drone-mood') || 'twilight';
          slot.querySelectorAll('[data-drone-mood]').forEach((b) => b.classList.toggle('active', b === btn));
          renderWrappedFrame(ui.wrapped.progress);
        });
      });

      const skyMaskBtn = slot.querySelector('#rg-sns-wrapped-skymask');
      if (skyMaskBtn) {
        skyMaskBtn.addEventListener('click', () => {
          ui.wrapped.autoSkyMask = !ui.wrapped.autoSkyMask;
          skyMaskBtn.classList.toggle('active', ui.wrapped.autoSkyMask);
          skyMaskBtn.textContent = ui.wrapped.autoSkyMask ? '✓ 하늘 분리' : '하늘 분리 OFF';
          renderWrappedFrame(ui.wrapped.progress);
        });
      }

      const waterBtn = slot.querySelector('#rg-sns-wrapped-water');
      if (waterBtn) {
        waterBtn.addEventListener('click', () => {
          ui.wrapped.waterReflection = !ui.wrapped.waterReflection;
          waterBtn.classList.toggle('active', ui.wrapped.waterReflection);
          waterBtn.textContent = ui.wrapped.waterReflection ? '✓ 수면 반사' : '수면 반사 OFF';
          renderWrappedFrame(ui.wrapped.progress);
        });
      }

      const droneCapBtn = slot.querySelector('#rg-sns-wrapped-caption');
      if (droneCapBtn) {
        droneCapBtn.addEventListener('click', () => {
          ui.wrapped.showDroneCaption = !ui.wrapped.showDroneCaption;
          droneCapBtn.classList.toggle('active', ui.wrapped.showDroneCaption);
          droneCapBtn.textContent = ui.wrapped.showDroneCaption ? '✓ 피날레 자막' : '자막 OFF';
          renderWrappedFrame(ui.wrapped.progress);
        });
      }

      const introTextInput = slot.querySelector('#rg-sns-wrapped-intro-text');
      if (introTextInput) {
        introTextInput.addEventListener('input', (e) => {
          ui.wrapped.droneIntroText = String(e.target.value || '');
          renderWrappedFrame(ui.wrapped.progress);
        });
      }

      const fetchYearBtn = slot.querySelector('#rg-sns-wrapped-fetch-year');
      if (fetchYearBtn) {
        fetchYearBtn.addEventListener('click', () => {
          if (window.RGSyncEngine && typeof window.RGSyncEngine.syncYearRuns === 'function') {
            ui.wrapped.loadingYear = true;
            render();
            const ok = window.RGSyncEngine.syncYearRuns(ui.wrapped.year || new Date().getFullYear());
            if (!ok) {
              ui.wrapped.loadingYear = false;
              render();
            } else {
              setTimeout(() => {
                if (ui.wrapped.loadingYear) {
                  ui.wrapped.loadingYear = false;
                  if (ui.subMode === 'wrapped') render();
                }
              }, 22000);
            }
          }
        });
      }

      const bgInput = slot.querySelector('#rg-sns-wrapped-bg-input');
      if (bgInput) {
        bgInput.addEventListener('change', (e) => {
          const file = e.target.files && e.target.files[0];
          if (!file) return;
          stopWrappedAnimation();
          if (file.type && file.type.startsWith('video/')) {
            if (ui.wrapped.bgVideoUrl) {
              try { URL.revokeObjectURL(ui.wrapped.bgVideoUrl); } catch (_) {}
            }
            const vUrl = URL.createObjectURL(file);
            const v = document.createElement('video');
            v.muted = true;
            v.playsInline = true;
            v.loop = true;
            v.preload = 'auto';
            v.src = vUrl;
            v.onloadeddata = () => {
              ui.wrapped.bgVideo = v;
              ui.wrapped.bgVideoUrl = vUrl;
              ui.wrapped.bgImg = null;
              ui.wrapped.bgType = 'video';
              renderWrappedFrame(ui.wrapped.progress);
              toast('배경 러닝 영상이 적용됐어요! 미리보기 재생을 눌러보세요');
            };
            v.onerror = () => toast('영상을 읽지 못했어요. MP4 세로 영상을 선택해 주세요.');
          } else {
            const reader = new FileReader();
            reader.onload = () => {
              const img = new Image();
              img.onload = () => {
                ui.wrapped.bgImg = img;
                ui.wrapped.bgVideo = null;
                ui.wrapped.bgType = 'image';
                renderWrappedFrame(ui.wrapped.progress);
                toast('배경 사진이 적용됐어요!');
              };
              img.src = reader.result;
            };
            reader.readAsDataURL(file);
          }
          e.target.value = '';
        });
      }

      const bgReset = slot.querySelector('#rg-sns-wrapped-bg-reset');
      if (bgReset) {
        bgReset.addEventListener('click', () => {
          stopWrappedAnimation();
          ui.wrapped.bgType = 'preset';
          ui.wrapped.bgImg = null;
          ui.wrapped.bgVideo = null;
          renderWrappedFrame(ui.wrapped.progress);
          toast('기본 감성 배경으로 되돌렸어요');
        });
      }

      const horizonRange = slot.querySelector('#rg-sns-wrapped-horizon');
      const horizonVal = slot.querySelector('#rg-sns-wrapped-horizon-val');
      if (horizonRange) {
        horizonRange.addEventListener('input', (e) => {
          ui.wrapped.skyHorizonPct = clamp(Number(e.target.value) || 62, 38, 80);
          if (horizonVal) horizonVal.textContent = `${ui.wrapped.skyHorizonPct}%`;
          renderWrappedFrame(ui.wrapped.progress);
        });
      }

      const rewindBtn = slot.querySelector('#rg-sns-wrapped-rewind');
      if (rewindBtn) {
        rewindBtn.addEventListener('click', () => {
          stopWrappedAnimation();
          ui.wrapped.progress = 0;
          if (ui.wrapped.bgType === 'video' && ui.wrapped.bgVideo) {
            try { ui.wrapped.bgVideo.currentTime = 0; } catch (_) {}
          }
          renderWrappedFrame(0);
          syncWrappedControlsUI();
        });
      }

      const scrub = slot.querySelector('#rg-sns-wrapped-scrub');
      if (scrub) {
        scrub.addEventListener('input', (e) => {
          stopWrappedAnimation();
          ui.wrapped.progress = clamp((Number(e.target.value) || 0) / 100, 0, 1);
          if (ui.wrapped.bgType === 'video' && ui.wrapped.bgVideo && ui.wrapped.bgVideo.duration) {
            const totalDur = ui.wrapped.theme === 'drone' ? 14 : 13;
            try { ui.wrapped.bgVideo.currentTime = (ui.wrapped.progress * totalDur) % ui.wrapped.bgVideo.duration; } catch (_) {}
          }
          renderWrappedFrame(ui.wrapped.progress);
          syncWrappedControlsUI();
        });
      }

      const playBtn = slot.querySelector('#rg-sns-wrapped-play');
      if (playBtn) {
        playBtn.addEventListener('click', () => {
          if (ui.wrapped.isPlaying) {
            stopWrappedAnimation();
            syncWrappedControlsUI();
          } else {
            startWrappedPlayback(true);
          }
        });
      }

      const recBtn = slot.querySelector('#rg-sns-wrapped-rec');
      if (recBtn) recBtn.addEventListener('click', () => startWrappedVideoRecording());

      const shareBtn = slot.querySelector('#rg-sns-wrapped-share');
      if (shareBtn) shareBtn.addEventListener('click', () => shareWrappedVideo());
    }

    // Mode 3: Crew Feed events
    if (ui.subMode === 'feed') {
      slot.querySelectorAll('[data-feedtag]').forEach((btn) => {
        btn.addEventListener('click', () => {
          ui.feedTag = btn.getAttribute('data-feedtag');
          slot.querySelectorAll('[data-feedtag]').forEach((b) => b.classList.toggle('on', b === btn));
        });
      });

      const feedInput = slot.querySelector('#rg-sns-feed-input');
      if (feedInput) {
        feedInput.addEventListener('input', (e) => {
          ui.feedDraft = e.target.value;
        });
      }

      const submitBtn = slot.querySelector('#rg-sns-feed-submit');
      if (submitBtn) {
        submitBtn.addEventListener('click', () => publishWorkoutToFeed(ui.feedDraft));
      }

      slot.querySelectorAll('[data-react]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const type = btn.getAttribute('data-react');
          const id = btn.getAttribute('data-id');
          const feed = ensureFeedData();
          const post = feed.find((p) => p.id === id);
          if (!post) return;
          if (type === 'fire') {
            post.likedFire = !post.likedFire;
            post.cheered = post.likedFire;
            post.cheers += post.likedFire ? 1 : -1;
          } else if (type === 'bolt') {
            post.likedBolt = !post.likedBolt;
            post.bolted = post.likedBolt;
            post.energies += post.likedBolt ? 1 : -1;
            post.bolts = post.energies;
          }
          const RG = getRG();
          if (RG && typeof RG.save === 'function') RG.save(true);
          render();
        });
      });

      slot.querySelectorAll('[data-toggle-cmt]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-toggle-cmt');
          if (ui.openCommentPostIds.has(id)) ui.openCommentPostIds.delete(id);
          else ui.openCommentPostIds.add(id);
          render();
        });
      });

      slot.querySelectorAll('[data-cmt-form]').forEach((form) => {
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const id = form.getAttribute('data-cmt-form');
          const input = form.querySelector('input');
          const text = input ? input.value.trim() : '';
          if (!text) return;
          const feed = ensureFeedData();
          const post = feed.find((p) => p.id === id);
          if (!post) return;
          post.comments.push({
            author: getProfileNickname(),
            text,
            time: '방금 전'
          });
          ui.openCommentPostIds.add(id);
          const RG = getRG();
          if (RG && typeof RG.save === 'function') RG.save(true);
          render();
          toast('응원 댓글을 남겼어요!');
        });
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Global Event Integration & Module Registration
  // ---------------------------------------------------------------------------
  function init() {
    if (ui.eventsBound) return;
    ui.eventsBound = true;
    ui.initialized = true;

    // Preload mascot celebration images & active 3D celebration atlas
    ['sns', 'run', 'siuuu', 'slide'].forEach((k) => {
      loadMascotImage(k, () => {
        if (ui.subMode === 'card') renderCardCanvas();
        else if (ui.subMode === 'reel' && !ui.isPlaying) renderReelFrame(ui.progress);
      });
    });
    loadCelebrationAtlas(ui.mascotAnim || 'siuuu', () => {
      if (ui.subMode === 'card') renderCardCanvas();
      else if (ui.subMode === 'reel' && !ui.isPlaying) renderReelFrame(ui.progress);
    });

    const onDataRefresh = (e) => {
      const synced = e && e.detail && e.detail.workout;
      const RG = getRG();
      const isOnSns = RG && RG.state && RG.state.activeTab === 'sns';
      let nextIdx = 0;
      if (synced && isOnSns) {
        const list = getWorkouts();
        const syncedDist = Number(synced.distance || synced.distanceKm || 0);
        const found = list.findIndex((w) =>
          (synced.id && w.id === synced.id) ||
          (synced.date && w.rawDate === synced.date && Math.abs(w.distance - syncedDist) < 0.25)
        );
        if (found >= 0) nextIdx = found;
      }
      ui.selectedWorkoutIdx = nextIdx;
      ui.customTrack = null;
      if (ui.subMode === 'reel') ui.progress = 0.72;
      render();
    };

    window.addEventListener('rg:workout-synced', onDataRefresh);
    window.addEventListener('rg:yearly-recap-loaded', () => {
      ui.wrapped.loadingYear = false;
      if (ui.subMode === 'wrapped') {
        render();
      }
    });
    window.addEventListener('rg:shoe-updated', () => render());
    window.addEventListener('rg:goal-changed', () => render());
    window.addEventListener('rg:state-changed', () => {
      // Avoid interrupting active video recording
      if (!ui.isRecording && !ui.isPlaying && !ui.wrapped.isRecording && !ui.wrapped.isPlaying) render();
    });
    window.addEventListener('rg:tab-changed', (e) => {
      const tab = e?.detail?.tab || e?.detail;
      if (tab !== 'sns') {
        if (ui.isRecording) finishRecording();
        stopReelAnimation();
        stopCardAnimation();
        stopWrappedAnimation();
        ui.cardMascot.editMode = false;
        if (ui.reelMascot) ui.reelMascot.editMode = false;
      } else {
        ui.subMode = 'card';
        render();
      }
    });
  }

  function register() {
    const RG = getRG();
    if (RG && typeof RG.registerModule === 'function') {
      RG.registerModule(MODULE_NAME, { init, render });
      return true;
    }
    return false;
  }

  if (!register()) {
    document.addEventListener('DOMContentLoaded', () => {
      if (!register()) {
        init();
        render();
      }
    });
  }
})();
