/* ==========================================================================
   KKULRUN (꿀런) — Direct Samsung Health (Health Connect) & Watch Sync Engine
   Mount slots: #slot-home-sync, #slot-gear-sync
   Direct Connect: Samsung Health (Health Connect SDK), Garmin Connect,
                   Nike Run Club (NRC), Strava, Apple HealthKit
   Optional Secondary: GPX / TCX / CSV direct file parser
   ========================================================================== */
(function () {
  'use strict';

  const MODULE_NAME = 'sync-engine';

  const PLATFORMS = [
    {
      id: 'apple',
      name: '애플건강',
      sub: 'Apple Watch · HealthKit',
      color: '#D83D3D',
      os: 'ios',
      icon: 'H',
      guide: '아이폰 건강 앱 → 공유 → 앱 → 꿀런 읽기 허용'
    },
    {
      id: 'samsung',
      name: '삼성헬스',
      sub: 'Galaxy Watch · Health Connect',
      color: '#096D4B',
      os: 'android',
      icon: 'S',
      guide: '삼성헬스 → 설정 → 헬스 커넥트 켜기 → 꿀런 권한 허용'
    },
    {
      id: 'garmin',
      name: '가민 커넥트',
      sub: 'Forerunner · Fenix',
      color: '#3473DB',
      os: 'both',
      icon: 'G',
      guide: '가민 커넥트 → 설정 → 연결된 앱 → 헬스 커넥트 또는 Apple 건강 허용'
    },
    {
      id: 'nrc',
      name: '나이키 런 클럽',
      sub: 'Nike Run Club',
      color: '#111827',
      os: 'both',
      icon: 'N',
      guide: 'NRC → 설정 → 파트너 → 헬스 커넥트 또는 Apple 건강 공유 켜기'
    },
    {
      id: 'strava',
      name: '스트라바',
      sub: 'Strava',
      color: '#FC4C02',
      os: 'both',
      icon: 'ST',
      guide: '스트라바 → 설정 → 다른 서비스 연결 → 헬스 커넥트 또는 Apple 건강 활성화'
    }
  ];

  let isSyncing = false;
  let isSilentSync = false;
  let lastAutoSyncMs = 0;
  let nativeStatus = null;
  let otaStatus = null;
  let otaBannerData = null;
  let selectedPlatform = null;
  let fileDrawerOpen = false;
  let workoutsDrawerOpen = false;
  let advancedDrawerOpen = false;
  let otaDrawerOpen = false;
  let openGuideId = null;

  function detectClientOs() {
    const bridge = getNativeBridge();
    if (bridge && typeof bridge.getPlatform === 'function') {
      const p = String(bridge.getPlatform() || '').toLowerCase();
      if (p === 'ios' || p === 'android') return p;
    }
    const ua = navigator.userAgent || '';
    if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
    if (/Android/i.test(ua)) return 'android';
    return 'web';
  }

  function getOrderedPlatforms() {
    const os = detectClientOs();
    if (os === 'android') {
      // 안드로이드에서는 삼성헬스를 앞으로, 아이폰·웹에서는 애플건강과 삼성헬스를 나란히 배치
      const order = ['samsung', 'apple', 'garmin', 'nrc', 'strava'];
      return order.map((id) => PLATFORMS.find((p) => p.id === id)).filter(Boolean);
    }
    return PLATFORMS;
  }

  function getDefaultPlatformForOs() {
    return detectClientOs() === 'ios' ? 'apple' : 'samsung';
  }

  // ------------------------------------------------------------------------
  // Utilities
  // ------------------------------------------------------------------------
  function getRG() {
    return window.RG || null;
  }

  function ensureSyncState() {
    const RG = getRG();
    if (!RG || !RG.state) return null;
    if (!Array.isArray(RG.state.workouts)) RG.state.workouts = [];
    if (!RG.state.sync || typeof RG.state.sync !== 'object') {
      RG.state.sync = {
        activePlatform: null,
        connected: { samsung: false, apple: false, garmin: false, nrc: false, strava: false },
        lastSyncAt: null,
        lastSource: null
      };
    }
    if (!RG.state.sync.connected || typeof RG.state.sync.connected !== 'object') {
      RG.state.sync.connected = { samsung: false, apple: false, garmin: false, nrc: false, strava: false };
    }
    if (RG.state.sync.activePlatform && PLATFORMS.some((p) => p.id === RG.state.sync.activePlatform)) {
      selectedPlatform = RG.state.sync.activePlatform;
    } else if (!selectedPlatform) {
      selectedPlatform = getDefaultPlatformForOs();
    }
    return RG.state.sync;
  }

  function hasAnyConnectedPlatform(syncState) {
    if (nativeStatus && (nativeStatus.permissionsGranted || nativeStatus.authorized)) return true;
    const conn = (syncState && syncState.connected) || {};
    return Object.keys(conn).some((k) => Boolean(conn[k]));
  }

  function formatPace(secPerKm) {
    if (!Number.isFinite(secPerKm) || secPerKm <= 0) return '5:30';
    const rounded = Math.round(secPerKm);
    const m = Math.floor(rounded / 60);
    const s = rounded % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function formatDuration(totalSec) {
    if (!Number.isFinite(totalSec) || totalSec <= 0) return '00:00';
    const sec = Math.round(totalSec);
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) {
      return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function formatToday() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return { date: `${y}-${m}-${day}`, time: `${hh}:${mm}` };
  }

  function formatRelativeTime(iso) {
    if (!iso) return '아직 동기화 기록 없음';
    try {
      const diffMin = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
      if (diffMin < 1) return '방금 전 동기화';
      if (diffMin < 60) return `${diffMin}분 전 동기화`;
      const diffHr = Math.floor(diffMin / 60);
      if (diffHr < 24) return `${diffHr}시간 전 동기화`;
      return `${Math.floor(diffHr / 24)}일 전 동기화`;
    } catch (_) {
      return '동기화 완료';
    }
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function haversineKm(lat1, lng1, lat2, lng2) {
    const R = 6371;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function interpolateWaypoints(waypoints, targetPoints, durationSec) {
    if (!Array.isArray(waypoints) || waypoints.length < 2) return [];
    const pts = [];
    const segs = waypoints.length - 1;
    const stepsPerSeg = Math.max(4, Math.floor(targetPoints / segs));
    let idx = 0;
    const total = segs * stepsPerSeg;

    for (let s = 0; s < segs; s++) {
      const [lat1, lng1, ele1] = waypoints[s];
      const [lat2, lng2, ele2] = waypoints[s + 1];
      for (let k = 0; k < stepsPerSeg; k++) {
        if (s > 0 && k === 0) continue;
        const frac = k / stepsPerSeg;
        const wave = Math.sin(frac * Math.PI) * 0.00025;
        const lat = lat1 + (lat2 - lat1) * frac + wave;
        const lng = lng1 + (lng2 - lng1) * frac - wave * 0.6;
        const ele = ele1 + (ele2 - ele1) * frac;
        pts.push({
          lat: Number(lat.toFixed(6)),
          lng: Number(lng.toFixed(6)),
          ele: Number(ele.toFixed(1)),
          t: Math.round((idx / Math.max(1, total)) * durationSec)
        });
        idx++;
      }
    }
    const last = waypoints[waypoints.length - 1];
    pts.push({
      lat: Number(last[0].toFixed(6)),
      lng: Number(last[1].toFixed(6)),
      ele: Number(last[2].toFixed(1)),
      t: Math.round(durationSec)
    });
    return pts;
  }

  function downsampleTrack(track, maxPoints) {
    if (!Array.isArray(track) || track.length <= maxPoints) return track || [];
    const out = [];
    const step = (track.length - 1) / (maxPoints - 1);
    for (let i = 0; i < maxPoints; i++) {
      out.push(track[Math.round(i * step)]);
    }
    return out;
  }

  function getNativeBridge() {
    if (window.RunnergizerNative) return window.RunnergizerNative;
    if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.RunnergizerNative) {
      return {
        isNativeIOS: () => true,
        isNativeAndroid: () => false,
        getPlatform: () => 'ios',
        requestHealthPermissions: () => window.webkit.messageHandlers.RunnergizerNative.postMessage({ action: 'requestPermissions' }),
        openHealthConnectSettings: () => window.webkit.messageHandlers.RunnergizerNative.postMessage({ action: 'openHealthSettings' }),
        syncTodayRuns: (platform) => {
          window.webkit.messageHandlers.RunnergizerNative.postMessage({ action: 'syncTodayRuns', platform });
          return JSON.stringify({ ok: true, async: true });
        }
      };
    }
    return null;
  }

  function isNativeEnv() {
    return Boolean(getNativeBridge());
  }

  function getPlatformMeta(id) {
    return PLATFORMS.find((p) => p.id === id) || PLATFORMS[0];
  }

  // ------------------------------------------------------------------------
  // Workout Normalization & Commit (triggers rg:workout-synced!)
  // ------------------------------------------------------------------------
  function normalizeWorkout(raw) {
    const now = formatToday();
    const distance = Math.max(0.1, Number(Number(raw.distance || raw.distanceKm || 5.0).toFixed(2)));
    let durationSec = Math.round(Number(raw.durationSec || 0));
    if (!durationSec && raw.avgPaceSec) {
      durationSec = Math.round(distance * Number(raw.avgPaceSec));
    }
    if (!durationSec) durationSec = Math.round(distance * 320);

    const avgPaceSec = raw.avgPaceSec
      ? Math.round(Number(raw.avgPaceSec))
      : Math.floor(durationSec / Math.max(0.1, distance) + 1e-4);
    const avgPaceStr = formatPace(avgPaceSec);
    const durationStr = formatDuration(durationSec);
    const avgHr = Number(raw.avgHr) > 30 ? Math.round(Number(raw.avgHr)) : 0;
    const maxHr = Number(raw.maxHr) > 30 ? Math.max(avgHr, Math.round(Number(raw.maxHr))) : (avgHr ? avgHr + 12 : 0);
    const cadence = Number(raw.cadence) > 30 ? Math.round(Number(raw.cadence)) : 0;
    const elevationGain = Math.max(0, Math.round(Number(raw.elevationGain || raw.elevation || 0)));
    const calories = Number(raw.calories) > 0 ? Math.round(Number(raw.calories)) : Math.round(distance * 65);

    let gpsTrack = Array.isArray(raw.gpsTrack) ? raw.gpsTrack : [];
    gpsTrack = gpsTrack
      .map((pt) => {
        if (!pt) return null;
        const lat = Number(Array.isArray(pt) ? pt[0] : (pt.lat ?? pt.latitude));
        const lng = Number(Array.isArray(pt) ? pt[1] : (pt.lng ?? pt.lon ?? pt.longitude));
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001)) {
          return null;
        }
        return {
          lat: Number(lat.toFixed(6)),
          lng: Number(lng.toFixed(6)),
          ele: Number(Number(Array.isArray(pt) ? (pt[2] ?? 0) : (pt.ele ?? pt.elevation ?? 0)).toFixed(1)),
          t: Math.max(0, Math.round(Number(pt.t ?? 0))),
          hr: pt.hr && Number(pt.hr) > 35 ? Math.round(Number(pt.hr)) : 0,
          paceSec: pt.paceSec && Number(pt.paceSec) > 100 ? Math.round(Number(pt.paceSec)) : 0
        };
      })
      .filter(Boolean);

    if (gpsTrack.length > 360) {
      gpsTrack = downsampleTrack(gpsTrack, 360);
    }

    let splits = Array.isArray(raw.splits) ? raw.splits : [];
    if (!splits.length && gpsTrack.length >= 2) {
      splits = computeSplitsFromPoints(gpsTrack);
    }
    splits = splits.map((s, idx) => {
      const pSec = Math.round(Number(s.paceSec || avgPaceSec));
      return {
        km: Number(s.km || idx + 1),
        distKm: s.distKm != null ? Number(s.distKm) : 1,
        paceSec: pSec,
        pace: s.pace || formatPace(pSec),
        hr: Number(s.hr) > 35 ? Math.round(Number(s.hr)) : avgHr,
        eleDiff: Math.round(Number(s.eleDiff || 0))
      };
    });

    const startTimeVal = raw.startTime || raw.time || now.time;
    const platId = raw.source || selectedPlatform || getDefaultPlatformForOs();
    return {
      id: raw.id || `sync_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      hcSessionId: raw.hcSessionId || null,
      routeNeedsConsent: Boolean(raw.routeNeedsConsent),
      routeStatus: raw.routeStatus || (gpsTrack.length >= 2 ? 'data' : (raw.routeNeedsConsent ? 'consent_required' : 'no_data')),
      hasGps: gpsTrack.length >= 2,
      gpxRawDistKm: raw.gpxRawDistKm != null ? Number(raw.gpxRawDistKm) : null,
      date: raw.date || now.date,
      startTime: startTimeVal,
      time: startTimeVal,
      title: raw.title || '러닝 기록',
      location: raw.location || (gpsTrack.length >= 2 ? 'GPS 기록' : '실내/위치 정보 없음'),
      source: platId,
      sourceName: raw.sourceName || getPlatformMeta(platId).name,
      distance,
      distanceKm: distance,
      durationSec,
      duration: durationSec,
      durationText: durationStr,
      avgPaceSec,
      avgPace: avgPaceStr,
      pace: avgPaceStr,
      avgHr,
      maxHr,
      cadence,
      elevationGain,
      elevation: elevationGain,
      hasOfficialElevation: Boolean(raw.hasOfficialElevation),
      elevationSource: raw.elevationSource || (raw.hasOfficialElevation ? 'hc_official' : ''),
      calories,
      weather: raw.weather || '',
      shoeId: raw.shoeId || null,
      customLabel: raw.customLabel || '',
      memo: raw.memo || '',
      splits,
      gpsTrack,
      route: gpsTrack.map((p) => [p.lat, p.lng]),
      hcDebug: raw.hcDebug || null
    };
  }

  function sortWorkoutsDesc(list) {
    list.sort((a, b) => {
      const ka = `${a.date || '0000-00-00'} ${a.startTime || a.time || '00:00'}`;
      const kb = `${b.date || '0000-00-00'} ${b.startTime || b.time || '00:00'}`;
      return kb.localeCompare(ka);
    });
  }

  function findMatchingWorkoutForGpx(list, incoming) {
    if (!Array.isArray(list) || !incoming) return -1;
    const isFile = incoming.source === 'gpx' || incoming.source === 'tcx';
    if (!isFile) return -1;
    const inDist = Number(incoming.distance || incoming.distanceKm || 0);
    // 1순위: 같은 날짜 + 거리 일치
    const exactIdx = list.findIndex((w) => {
      if (!w || w.date !== incoming.date) return false;
      const wDist = Number(w.distance || w.distanceKm || 0);
      if (wDist <= 0 || inDist <= 0) return false;
      const diff = Math.abs(wDist - inDist);
      return diff <= Math.max(2.0, wDist * 0.2);
    });
    if (exactIdx !== -1) return exactIdx;

    // 2순위: UTC/자정 걸침(±1일)이면서 거리가 매우 가깝고(±0.6km) 아직 GPS가 없는 기록에 스마트 매칭
    const inDateMs = Date.parse(`${incoming.date}T00:00:00`);
    if (!Number.isFinite(inDateMs) || inDist <= 0) return -1;
    return list.findIndex((w) => {
      if (!w || !w.date || (w.gpsTrack && w.gpsTrack.length >= 2)) return false;
      const wDateMs = Date.parse(`${w.date}T00:00:00`);
      if (!Number.isFinite(wDateMs) || Math.abs(wDateMs - inDateMs) > 86400000) return false;
      const wDist = Number(w.distance || w.distanceKm || 0);
      if (wDist <= 0) return false;
      return Math.abs(wDist - inDist) <= Math.max(0.6, wDist * 0.08);
    });
  }

  function findMatchingGpxForHealthConnect(list, incoming) {
    if (!Array.isArray(list) || !incoming) return -1;
    const isOfficial = incoming.source !== 'gpx' && incoming.source !== 'tcx' && incoming.source !== 'csv';
    if (!isOfficial) return -1;
    const inDist = Number(incoming.distance || incoming.distanceKm || 0);
    return list.findIndex((w) => {
      if (!w || (w.source !== 'gpx' && w.source !== 'tcx') || w.date !== incoming.date) return false;
      const wDist = Number(w.distance || w.distanceKm || 0);
      if (wDist <= 0 || inDist <= 0) return false;
      const diff = Math.abs(wDist - inDist);
      return diff <= Math.max(2.5, inDist * 0.2);
    });
  }

  function isSplitsComplete(splits, distKm) {
    if (!Array.isArray(splits) || !splits.length) return false;
    const d = Number(distKm || 0);
    if (d <= 0) return splits.length > 0;
    const expectedFull = Math.floor(d);
    const covered = splits.reduce((sum, sp) => sum + (Number(sp && sp.distKm) || 1), 0);
    if (expectedFull >= 1 && splits.length < expectedFull) return false;
    return covered >= d * 0.82;
  }

  function scaleSplitsToOfficial(splits, targetDurationSec, fallbackHr, hrSourceSplits) {
    if (!Array.isArray(splits) || !splits.length) return [];
    const totalSplitSec = splits.reduce((sum, sp) => {
      const p = Number(sp && sp.paceSec) || 0;
      const d = Number(sp && sp.distKm) || 1;
      return sum + (p > 0 ? p * d : 0);
    }, 0);
    const rawRatio = (targetDurationSec > 60 && totalSplitSec > 30) ? (targetDurationSec / totalSplitSec) : 1;
    const scale = (rawRatio >= 0.82 && rawRatio <= 1.22 && Math.abs(rawRatio - 1) >= 0.004) ? rawRatio : 1;
    const hrSrc = Array.isArray(hrSourceSplits) ? hrSourceSplits : [];
    return splits.map((sp, i) => {
      const basePace = Number(sp.paceSec) || 330;
      const adjPace = Math.max(150, Math.min(960, Math.round(basePace * scale)));
      const srcSp = hrSrc[i];
      const hrVal = (srcSp && Number(srcSp.hr) > 35)
        ? Math.round(Number(srcSp.hr))
        : (Number(sp.hr) > 35 ? Math.round(Number(sp.hr)) : (fallbackHr || 0));
      return {
        km: Number(sp.km || i + 1),
        distKm: sp.distKm != null ? Number(sp.distKm) : 1,
        paceSec: adjPace,
        pace: formatPace(adjPace),
        hr: hrVal,
        eleDiff: Math.round(Number(sp.eleDiff || 0))
      };
    });
  }

  function mergeHealthConnectIntoGpx(gpxPrev, officialIncoming) {
    // 삼성헬스(헬스 커넥트) 공식 수치(거리·시간·페이스·심박·케이던스·칼로리·기압계 고도)를 최우선 적용하고,
    // 기존 GPX의 실측 GPS 경로·사용자 직접 입력 제목(customLabel)·신발·메모를 보존해 완벽 합체!
    const merged = Object.assign({}, officialIncoming);
    merged.shoeId = gpxPrev.shoeId || officialIncoming.shoeId || null;
    merged.memo = gpxPrev.memo || officialIncoming.memo || '';
    merged.customLabel = gpxPrev.customLabel || officialIncoming.customLabel || '';
    if ((!merged.gpsTrack || merged.gpsTrack.length < 2) && Array.isArray(gpxPrev.gpsTrack) && gpxPrev.gpsTrack.length >= 2) {
      merged.gpsTrack = gpxPrev.gpsTrack;
      merged.route = gpxPrev.route;
      merged.hasGps = true;
      merged.routeNeedsConsent = false;
      merged.routeStatus = 'data';
    }
    // 삼성헬스 공식 기압계 상승고도(hasOfficialElevation=true면 0m 포함!) 최우선 보존, 공식 고도가 전혀 없을 때만 GPX 상승고도 유지
    if (!merged.hasOfficialElevation && (!merged.elevationGain || merged.elevationGain <= 0) && gpxPrev.elevationGain > 0) {
      merged.elevationGain = gpxPrev.elevationGain;
      merged.elevation = gpxPrev.elevationGain;
    }
    // GPX 1km 스플릿이 온전하고 공식 쪽에 GPS 스플릿이 없거나 부족하면 GPX 스플릿 + 공식 심박·공식 총시간으로 정밀 결합
    const gpxComplete = isSplitsComplete(gpxPrev.splits, merged.distance);
    const offComplete = isSplitsComplete(officialIncoming.splits, merged.distance);
    if (gpxComplete && (!officialIncoming.hasGps || !offComplete)) {
      merged.splits = scaleSplitsToOfficial(
        gpxPrev.splits,
        merged.durationSec,
        merged.avgHr || 0,
        officialIncoming.splits
      );
    }
    return merged;
  }

  function mergeGpxIntoWorkout(prev, incoming) {
    // 기존 기록도 단독 GPX/TCX 파일이었던 경우(헬스 커넥트 공식 기록이 아님) -> 새 파서 계산값으로 거리·시간·고도·칼로리까지 전부 최신화!
    if (prev && (prev.source === 'gpx' || prev.source === 'tcx')) {
      return Object.assign({}, incoming, {
        id: prev.id,
        shoeId: prev.shoeId || incoming.shoeId || null,
        memo: prev.memo || incoming.memo || '',
        customLabel: prev.customLabel || incoming.customLabel || ''
      });
    }

    const merged = Object.assign({}, prev);
    // 실제 GPS 경로는 GPX 실측값으로 채움
    if (Array.isArray(incoming.gpsTrack) && incoming.gpsTrack.length >= 2) {
      merged.gpsTrack = incoming.gpsTrack;
      merged.route = incoming.route;
      merged.hasGps = true;
      merged.routeNeedsConsent = false;
      merged.routeStatus = 'data';
    }
    // 삼성헬스 공식 기압계 고도(hasOfficialElevation=true)는 절대 보존하고, 공식 고도가 없을 때는 GPX 고도로 최신화!
    if (!prev.hasOfficialElevation && incoming.elevationGain > 0) {
      merged.elevationGain = incoming.elevationGain;
      merged.elevation = incoming.elevationGain;
      merged.elevationSource = 'gpx';
    }
    // 삼성헬스 공식 운동시간은 항상 보존! (기존 기록에 시간이 비어있을 때만 GPX 시간 사용)
    if ((!prev.durationSec || prev.durationSec < 60) && incoming.durationSec > 60) {
      merged.durationSec = incoming.durationSec;
      merged.duration = incoming.durationSec;
      merged.durationText = formatDuration(incoming.durationSec);
      const dist = Number(merged.distance || merged.distanceKm || 1);
      merged.avgPaceSec = Math.round(incoming.durationSec / Math.max(0.1, dist));
      merged.avgPace = formatPace(merged.avgPaceSec);
      merged.pace = merged.avgPace;
    }
    // GPX 1km 정밀 페이스·고도 + 기존 삼성헬스 공식 운동시간·구간 심박수를 1:1 결합!
    const incomingComplete = isSplitsComplete(incoming.splits, merged.distance);
    const prevComplete = isSplitsComplete(prev.splits, merged.distance);
    if (incomingComplete || (!prevComplete && Array.isArray(incoming.splits) && incoming.splits.length > 0)) {
      const hrSrc = prevComplete ? prev.splits : [];
      merged.splits = scaleSplitsToOfficial(
        incoming.splits,
        merged.durationSec,
        prev.avgHr || incoming.avgHr || 0,
        hrSrc
      );
    }
    // 심박·칼로리·케이던스는 기존 삼성헬스 값 우선 보존 (없을 때만 GPX 값 사용)
    if (!merged.avgHr && incoming.avgHr > 35) merged.avgHr = incoming.avgHr;
    if (!merged.maxHr && incoming.maxHr > 35) merged.maxHr = incoming.maxHr;
    if (!merged.cadence && incoming.cadence > 35) merged.cadence = incoming.cadence;
    if (!merged.location || merged.location === prev.sourceName || merged.location === '실내/위치 정보 없음') {
      merged.location = 'GPS 야외 코스';
    }
    return merged;
  }

  function upsertSyncedWorkouts(rawList, askShoeForLatest) {
    const RG = getRG();
    if (!RG || !RG.state || !Array.isArray(rawList) || !rawList.length) return { added: 0, updated: 0, merged: 0, latest: null };
    const syncState = ensureSyncState();

    let added = 0;
    let updated = 0;
    let merged = 0;
    let latestAdded = null;
    let latestUpdated = null;

    rawList.forEach((raw) => {
      const workout = normalizeWorkout(raw);
      if (typeof RG.isWorkoutDeleted === 'function' && RG.isWorkoutDeleted(workout)) {
        return;
      }
      const idx = RG.state.workouts.findIndex((w) => w.id === workout.id);
      if (idx === -1) {
        const matchIdx = findMatchingWorkoutForGpx(RG.state.workouts, workout);
        const matchGpxIdx = matchIdx === -1 ? findMatchingGpxForHealthConnect(RG.state.workouts, workout) : -1;
        if (matchIdx !== -1) {
          const combined = mergeGpxIntoWorkout(RG.state.workouts[matchIdx], workout);
          RG.state.workouts[matchIdx] = combined;
          merged++;
          latestAdded = combined;
        } else if (matchGpxIdx !== -1) {
          const combined = mergeHealthConnectIntoGpx(RG.state.workouts[matchGpxIdx], workout);
          RG.state.workouts[matchGpxIdx] = combined;
          merged++;
          latestAdded = combined;
        } else {
          RG.state.workouts.push(workout);
          added++;
          if (!latestAdded) latestAdded = workout;
        }
      } else {
        // 기존에 사용자가 지정한 신발·메모·직접 입력 제목·GPX 경로/고도/정밀 스플릿을 보존하면서 공식 수치 최신화
        const prev = RG.state.workouts[idx];
        workout.shoeId = prev.shoeId || workout.shoeId;
        workout.memo = prev.memo || workout.memo;
        workout.customLabel = prev.customLabel || workout.customLabel || '';
        const keptPrevGps = Boolean(prev.gpsTrack && prev.gpsTrack.length >= 2 && workout.gpsTrack.length < 2);
        if (keptPrevGps) {
          workout.gpsTrack = prev.gpsTrack;
          workout.route = prev.route;
          workout.hasGps = true;
          workout.routeNeedsConsent = false;
          workout.routeStatus = 'data';
        }
        // 재동기화 시: 새 기록에 삼성헬스 공식 고도(hasOfficialElevation=true, 0m 포함!)가 있으면 무조건 공식값으로 최신화!
        // 공식 고도가 전혀 없을 때만 기존 GPX 고도를 보존
        if (!workout.hasOfficialElevation && prev.elevationGain > 0 && (!workout.elevationGain || workout.elevationGain === 0)) {
          workout.elevationGain = prev.elevationGain;
          workout.elevation = prev.elevationGain;
        }
        // 재동기화 시 기존 GPX 정밀 스플릿을 헬스 커넥트의 불완전한 스플릿으로 덮어쓰지 않고,
        // 기존 스플릿이 깨져 있던 경우에는 저장된 GPS 트랙에서 자동 복구!
        const incomingComplete = isSplitsComplete(workout.splits, workout.distance);
        const prevComplete = isSplitsComplete(prev.splits, workout.distance);
        if (keptPrevGps) {
          if (prevComplete) {
            workout.splits = scaleSplitsToOfficial(
              prev.splits,
              workout.durationSec,
              workout.avgHr || 0,
              incomingComplete ? workout.splits : []
            );
          } else if (prev.gpsTrack.length >= 4) {
            const recomputed = computeSplitsFromPoints(prev.gpsTrack);
            if (isSplitsComplete(recomputed, workout.distance)) {
              workout.splits = scaleSplitsToOfficial(
                recomputed,
                workout.durationSec,
                workout.avgHr || 0,
                incomingComplete ? workout.splits : []
              );
            }
          }
        }
        RG.state.workouts[idx] = workout;
        updated++;
        if (!latestUpdated) latestUpdated = workout;
      }

      if (syncState && syncState.connected && workout.source in syncState.connected) {
        syncState.connected[workout.source] = true;
      }
      if (RG.state.syncConfig && RG.state.syncConfig.connected && workout.source in RG.state.syncConfig.connected) {
        RG.state.syncConfig.connected[workout.source] = true;
      }
    });

    sortWorkoutsDesc(RG.state.workouts);
    const topWorkout = latestAdded || (rawList.length === 1 ? latestUpdated : null) || RG.state.workouts[0] || null;
    if (syncState && topWorkout) {
      syncState.lastSyncAt = new Date().toISOString();
      syncState.lastSource = topWorkout.sourceName;
    }
    if (RG.state.syncConfig) {
      RG.state.syncConfig.lastSyncAt = new Date().toISOString();
    }

    if (typeof RG.save === 'function') RG.save();

    if (topWorkout) {
      window.dispatchEvent(
        new CustomEvent('rg:workout-synced', {
          detail: { workout: topWorkout, addedCount: added, updatedCount: updated, mergedCount: merged, askShoe: Boolean(askShoeForLatest && added > 0) }
        })
      );
    }
    window.dispatchEvent(
      new CustomEvent('rg:state-changed', {
        detail: { source: MODULE_NAME, workout: topWorkout }
      })
    );

    render();
    return { added, updated, merged, latest: topWorkout };
  }

  function syncDateOfficialStats(dateYmd, platformId) {
    const bridge = getNativeBridge();
    const RG = getRG();
    const cleanDate = String(dateYmd || '').trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) return false;
    if (bridge && typeof bridge.syncDateRuns === 'function') {
      const targetPlatform = platformId || selectedPlatform || getDefaultPlatformForOs();
      bridge.syncDateRuns(targetPlatform, cleanDate);
      if (RG && RG.toast) RG.toast(`${cleanDate} 삼성헬스 공식 기록을 불러오고 있어요...`);
      return true;
    }
    return false;
  }

  function syncYearRuns(year, platformId) {
    const bridge = getNativeBridge();
    const RG = getRG();
    const y = Number(year) || new Date().getFullYear();
    if (bridge && typeof bridge.syncYearRuns === 'function') {
      const targetPlatform = platformId || selectedPlatform || getDefaultPlatformForOs();
      bridge.syncYearRuns(targetPlatform, y);
      if (RG && RG.toast) RG.toast(`${y}년 전체 삼성헬스 러닝 기록을 불러오고 있어요...`);
      return true;
    }
    if (RG && RG.toast) RG.toast('안드로이드 앱에서 2026년 전체 기록을 바로 불러올 수 있어요! (현재 저장된 기록으로 결산합니다)');
    return false;
  }

  function pickSamsungExportFolder(year) {
    const bridge = getNativeBridge();
    const RG = getRG();
    const y = Number(year) || new Date().getFullYear();
    if (bridge && typeof bridge.pickSamsungExportFolder === 'function') {
      bridge.pickSamsungExportFolder(y);
      return true;
    }
    if (RG && RG.toast) RG.toast('안드로이드 앱에서 삼성헬스 데이터 폴더(Download/Samsung Health)를 바로 선택할 수 있어요!');
    return false;
  }

  function commitSyncedWorkout(rawWorkout, askShoe) {
    const res = upsertSyncedWorkouts([rawWorkout], askShoe !== false);
    const RG = getRG();
    if (res.latest && RG && typeof RG.toast === 'function') {
      if (res.merged > 0) {
        RG.toast(`${res.latest.distance.toFixed(2)}km · 상승고도(+${res.latest.elevationGain}m) 반영 완료!`);
      } else {
        RG.toast(`${res.latest.sourceName} ${res.latest.distance.toFixed(2)}km 불러오기 완료!`);
      }
    }
    // 단독 GPX 파일이 새로 들어온 경우, 해당 날짜의 삼성헬스 공식 수치(거리·시간·칼로리·케이던스·기압계 고도)도 자동 조회·합체!
    if (res.latest && res.latest.source === 'gpx' && res.latest.date) {
      const bridge = getNativeBridge();
      if (bridge && typeof bridge.syncDateRuns === 'function') {
        try {
          bridge.syncDateRuns('samsung', res.latest.date);
        } catch (_) {}
      }
    }
    return res.latest;
  }

  // ------------------------------------------------------------------------
  // GPX / TCX / CSV Real File Parsers (Optional Secondary Feature)
  // ------------------------------------------------------------------------
  function computeMovingMaskForPoints(points) {
    const n = points.length;
    const isMoving = new Array(n).fill(true);
    isMoving[0] = false;
    let lowRunStart = -1;
    let lowRunSec = 0;

    for (let i = 1; i < n; i++) {
      const prev = points[i - 1];
      const curr = points[i];
      const dt = Math.max(0, (curr.t || 0) - (prev.t || 0));
      const segM = haversineKm(prev.lat, prev.lng, curr.lat, curr.lng) * 1000;
      if (dt <= 0) {
        isMoving[i] = false;
        continue;
      }
      if (dt > 30) {
        if (lowRunStart >= 1 && lowRunSec < 20) {
          for (let k = lowRunStart; k < i; k++) isMoving[k] = true;
        }
        lowRunStart = -1;
        lowRunSec = 0;
        // 제자리 정지 공백(< 15m)만 일시정지, 이동한 공백(>= 15m)은 달린 시간으로 유지
        isMoving[i] = segM >= 15;
        continue;
      }
      const v = segM / dt;
      if (v < 0.15) {
        if (lowRunStart < 0) lowRunStart = i;
        lowRunSec += dt;
        isMoving[i] = false;
      } else {
        if (lowRunStart >= 1 && lowRunSec < 20) {
          for (let k = lowRunStart; k < i; k++) isMoving[k] = true;
        }
        lowRunStart = -1;
        lowRunSec = 0;
        isMoving[i] = true;
      }
    }
    if (lowRunStart >= 1 && lowRunSec < 20) {
      for (let k = lowRunStart; k < n; k++) isMoving[k] = true;
    }
    return isMoving;
  }

  function computeAdaptiveElevationGain(eleArr) {
    if (!Array.isArray(eleArr) || eleArr.length < 3) return 0;
    let minE = Infinity;
    let maxE = -Infinity;
    for (let i = 0; i < eleArr.length; i++) {
      if (eleArr[i] < minE) minE = eleArr[i];
      if (eleArr[i] > maxE) maxE = eleArr[i];
    }
    const span = maxE - minE;
    if (!Number.isFinite(span) || span < 0.5) return 0;
    const halfWin = span < 15 ? 2 : 3;
    const threshold = span < 15 ? 1.0 : (span < 40 ? 1.8 : 2.5);
    const smArr = eleArr.map((_, idx) => {
      const lo = Math.max(0, idx - halfWin);
      const hi = Math.min(eleArr.length - 1, idx + halfWin);
      let sum = 0;
      for (let k = lo; k <= hi; k++) sum += eleArr[k];
      return sum / (hi - lo + 1);
    });
    let gain = 0;
    let refEle = smArr[0];
    for (let i = 1; i < smArr.length; i++) {
      const diff = smArr[i] - refEle;
      if (diff >= threshold && diff < 30) {
        gain += diff;
        refEle = smArr[i];
      } else if (diff <= -threshold) {
        refEle = smArr[i];
      }
    }
    return gain;
  }

  function computeSplitsFromPoints(points) {
    const splits = [];
    if (!Array.isArray(points) || points.length < 2) return splits;

    const movingMask = computeMovingMaskForPoints(points);
    let cumDist = 0;
    let nextKm = 1;
    let splitStartIdx = 0;
    let splitStartEle = points[0].ele || 0;
    let splitActiveSec = 0;

    for (let i = 1; i < points.length; i++) {
      const prev = points[i - 1];
      const curr = points[i];
      const d = haversineKm(prev.lat, prev.lng, curr.lat, curr.lng);
      const dtSeg = Math.max(0, (curr.t || 0) - (prev.t || 0));
      if (d >= 1.5 || (dtSeg > 0 && dtSeg <= 10 && (d * 1000 / dtSeg) > 25)) continue;

      const isMoving = movingMask[i];
      const prevCum = cumDist;
      cumDist += d;

      let consumedDt = 0;
      while (cumDist >= nextKm && nextKm <= 60) {
        const frac = d > 0.0001 ? Math.min(1, Math.max(0, (nextKm - prevCum) / d)) : 1;
        const dtPart = isMoving ? dtSeg * frac : 0;
        const splitSec = Math.round(Math.max(150, Math.min(960, splitActiveSec + (dtPart - consumedDt))));
        const segPts = points.slice(splitStartIdx, i + 1);
        const hrs = segPts.map((p) => p.hr).filter((v) => v > 35);
        const avgSplitHr = hrs.length ? Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length) : 0;
        const crossEle = (prev.ele || 0) + ((curr.ele || 0) - (prev.ele || 0)) * frac;
        const eleDiff = Math.round(crossEle - splitStartEle);

        splits.push({
          km: nextKm,
          distKm: 1.0,
          paceSec: splitSec,
          pace: formatPace(splitSec),
          hr: avgSplitHr,
          eleDiff
        });
        splitStartIdx = i;
        splitStartEle = crossEle;
        consumedDt = dtPart;
        splitActiveSec = 0;
        nextKm++;
      }
      if (isMoving) splitActiveSec += (dtSeg - consumedDt);
    }

    // 마지막 1km 미만 잔여 구간(>= 50m) 포함 (예: 5.36km의 6번 구간 0.36km)
    const remKm = cumDist - (nextKm - 1);
    if (remKm >= 0.05 && splitActiveSec >= 10) {
      const paceSec = Math.round(Math.max(150, Math.min(960, splitActiveSec / remKm)));
      const segPts = points.slice(splitStartIdx);
      const hrs = segPts.map((p) => p.hr).filter((v) => v > 35);
      const avgSplitHr = hrs.length ? Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length) : 0;
      const lastEle = points[points.length - 1].ele || 0;
      splits.push({
        km: nextKm,
        distKm: Number(remKm.toFixed(2)),
        paceSec,
        pace: formatPace(paceSec),
        hr: avgSplitHr,
        eleDiff: Math.round(lastEle - splitStartEle)
      });
    }
    return splits;
  }

  function parseGPX(xmlText, fileName) {
    const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
    if (doc.querySelector('parsererror')) {
      throw new Error('올바른 GPX XML 형식이 아닙니다.');
    }

    const trkpts = Array.from(doc.getElementsByTagName('trkpt'));
    if (trkpts.length < 2) {
      throw new Error('GPX 파일에 GPS 트랙 포인트(trkpt)가 부족합니다.');
    }

    const nameEl = doc.querySelector('trk > name') || doc.querySelector('metadata > name');
    const rawName = ((nameEl && nameEl.textContent.trim()) || (fileName || 'GPX 러닝')).replace(/\.gpx$/i, '').trim();
    const title = /^\d{8}[_-]?\d{4,6}$/.test(rawName) ? '' : rawName;

    let startMs = null;
    let totalDist = 0;
    let eleGain = 0;
    let lastEle = null;
    const hrValues = [];
    const cadValues = [];
    const points = [];

    trkpts.forEach((pt, idx) => {
      const lat = parseFloat(pt.getAttribute('lat'));
      const lng = parseFloat(pt.getAttribute('lon'));
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

      const eleNode = pt.getElementsByTagName('ele')[0];
      const ele = eleNode ? parseFloat(eleNode.textContent) : 20;

      const timeNode = pt.getElementsByTagName('time')[0];
      const tMs = timeNode ? Date.parse(timeNode.textContent) : NaN;
      if (startMs === null && Number.isFinite(tMs)) startMs = tMs;
      const tSec = Number.isFinite(tMs) && startMs !== null
        ? Math.max(0, Math.round((tMs - startMs) / 1000))
        : idx * 5;

      let hr = 0;
      const allChildren = pt.getElementsByTagName('*');
      for (let c = 0; c < allChildren.length; c++) {
        const local = (allChildren[c].localName || allChildren[c].nodeName || '').toLowerCase();
        if (local === 'hr' || local === 'heartrate') {
          const val = parseFloat(allChildren[c].textContent);
          if (val > 40 && val < 230) {
            hr = val;
            hrValues.push(val);
          }
        } else if (local === 'cad' || local === 'cadence' || local === 'runcadence') {
          let val = parseFloat(allChildren[c].textContent);
          if (val > 40 && val < 240) {
            if (val < 120) val *= 2;
            cadValues.push(val);
          }
        }
      }

      if (points.length > 0) {
        const prev = points[points.length - 1];
        const horizKm = haversineKm(prev.lat, prev.lng, lat, lng);
        const dEleKm = (Number.isFinite(ele) && Number.isFinite(prev.ele))
          ? Math.max(-0.02, Math.min(0.02, (ele - prev.ele) / 1000))
          : 0;
        const seg = Math.sqrt(horizKm * horizKm + dEleKm * dEleKm);
        const dtSeg = Math.max(0, tSec - (prev.t || 0));
        // 명백한 GPS 순간이동 오류(1.5km 이상 또는 10초 이내 초속 25m 이상)만 제외해 터널·계곡 복구 거리가 빠지지 않게 보정
        const isJump = seg >= 1.5 || (dtSeg > 0 && dtSeg <= 10 && (seg * 1000 / dtSeg) > 25);
        if (!isJump) totalDist += seg;
      }
      if (lastEle !== null && Number.isFinite(ele)) {
        const diff = ele - lastEle;
        if (diff > 0.6 && diff < 25) eleGain += diff;
      }
      if (Number.isFinite(ele)) lastEle = ele;

      points.push({
        lat,
        lng,
        ele: Number.isFinite(ele) ? ele : 20,
        t: tSec,
        hr
      });
    });

    // 확실한 장시간 정지(20초 이상 < 0.15 m/s 또는 제자리 정지 공백)만 제외
    const movingMask = computeMovingMaskForPoints(points);
    let movingSec = 0;
    for (let i = 1; i < points.length; i++) {
      if (movingMask[i]) {
        const dt = Math.max(0, points[i].t - points[i - 1].t);
        if (dt > 0) movingSec += dt;
      }
    }
    const elapsedSec = points.length > 1
      ? Math.max(60, points[points.length - 1].t - points[0].t)
      : Math.round(totalDist * 320);
    const durationSec = (movingSec >= 60 && movingSec >= elapsedSec * 0.6) ? Math.round(movingSec) : elapsedSec;

    const startDate = startMs ? new Date(startMs) : new Date();
    const date = `${startDate.getFullYear()}-${String(startDate.getMonth() + 1).padStart(2, '0')}-${String(startDate.getDate()).padStart(2, '0')}`;
    const time = `${String(startDate.getHours()).padStart(2, '0')}:${String(startDate.getMinutes()).padStart(2, '0')}`;
    const resolvedTitle = title || `${startDate.getMonth() + 1}월 ${startDate.getDate()}일 야외 러닝`;

    const avgHr = hrValues.length ? Math.round(hrValues.reduce((a, b) => a + b, 0) / hrValues.length) : 0;
    const maxHr = hrValues.length ? Math.round(Math.max(...hrValues)) : 0;
    const cadence = cadValues.length ? Math.round(cadValues.reduce((a, b) => a + b, 0) / cadValues.length) : 0;
    const splits = computeSplitsFromPoints(points);

    // 지형 고저차에 따른 적응형 이동평균 + 히스테리시스 (평지 3m도 누락 방지!)
    const validEles = points.map((p) => p.ele).filter((v) => Number.isFinite(v));
    const smoothEleGain = computeAdaptiveElevationGain(validEles);
    const finalEleGain = Math.round(smoothEleGain > 0 ? smoothEleGain : eleGain);
    const RG = getRG();
    const profW = Number(RG?.state?.profile?.weight) || 72;
    const profAge = Number(RG?.state?.profile?.age) || 35;
    const estCalories = avgHr > 60
      ? Math.round(Math.max(
          ((-55.0969 + 0.6309 * avgHr + 0.1988 * profW + 0.2017 * profAge) / 4.184) * (durationSec / 60) + finalEleGain * 0.45,
          totalDist * 72 + finalEleGain * 0.45
        ))
      : Math.round(totalDist * 72 + finalEleGain * 0.45);

    return {
      date,
      time,
      title: resolvedTitle,
      location: 'GPS 야외 코스',
      source: 'gpx',
      sourceName: 'GPX 파일',
      distance: Number(Math.max(0.1, totalDist).toFixed(2)),
      durationSec,
      avgPaceSec: Math.round(durationSec / Math.max(0.1, totalDist)),
      avgHr,
      maxHr,
      cadence,
      elevationGain: finalEleGain,
      calories: estCalories,
      splits,
      gpsTrack: points.map(({ lat, lng, ele, t, hr }) => ({ lat, lng, ele, t, hr }))
    };
  }

  function parseTCX(xmlText, fileName) {
    const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
    if (doc.querySelector('parsererror')) {
      throw new Error('올바른 TCX XML 형식이 아닙니다.');
    }

    const tps = Array.from(doc.getElementsByTagName('Trackpoint'));
    const laps = Array.from(doc.getElementsByTagName('Lap'));
    const title = (fileName || 'TCX 러닝').replace(/\.tcx$/i, '');

    let startMs = null;
    let totalDistM = 0;
    let eleGain = 0;
    let lastEle = null;
    const hrValues = [];
    const cadValues = [];
    const points = [];

    tps.forEach((tp, idx) => {
      const timeNode = tp.getElementsByTagName('Time')[0];
      const tMs = timeNode ? Date.parse(timeNode.textContent) : NaN;
      if (startMs === null && Number.isFinite(tMs)) startMs = tMs;
      const tSec = Number.isFinite(tMs) && startMs !== null
        ? Math.max(0, Math.round((tMs - startMs) / 1000))
        : idx * 5;

      const distNode = tp.getElementsByTagName('DistanceMeters')[0];
      if (distNode) {
        const dVal = parseFloat(distNode.textContent);
        if (Number.isFinite(dVal) && dVal > totalDistM) totalDistM = dVal;
      }

      const hrParent = tp.getElementsByTagName('HeartRateBpm')[0];
      let hr = 0;
      if (hrParent) {
        const valNode = hrParent.getElementsByTagName('Value')[0];
        const v = valNode ? parseFloat(valNode.textContent) : NaN;
        if (v > 40 && v < 230) {
          hr = v;
          hrValues.push(v);
        }
      }

      const allNodes = tp.getElementsByTagName('*');
      for (let i = 0; i < allNodes.length; i++) {
        const ln = (allNodes[i].localName || allNodes[i].nodeName || '').toLowerCase();
        if (ln === 'runcadence' || ln === 'cadence') {
          let c = parseFloat(allNodes[i].textContent);
          if (c > 40 && c < 240) {
            if (c < 120) c *= 2;
            cadValues.push(c);
          }
        }
      }

      const latNode = tp.getElementsByTagName('LatitudeDegrees')[0];
      const lngNode = tp.getElementsByTagName('LongitudeDegrees')[0];
      const altNode = tp.getElementsByTagName('AltitudeMeters')[0];
      const ele = altNode ? parseFloat(altNode.textContent) : 20;

      if (lastEle !== null && Number.isFinite(ele)) {
        const diff = ele - lastEle;
        if (diff > 0.6 && diff < 25) eleGain += diff;
      }
      if (Number.isFinite(ele)) lastEle = ele;

      if (latNode && lngNode) {
        const lat = parseFloat(latNode.textContent);
        const lng = parseFloat(lngNode.textContent);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          points.push({ lat, lng, ele: Number.isFinite(ele) ? ele : 20, t: tSec, hr });
        }
      }
    });

    let lapTimeSec = 0;
    let lapDistM = 0;
    laps.forEach((lap) => {
      const tNode = lap.getElementsByTagName('TotalTimeSeconds')[0];
      const dNode = lap.getElementsByTagName('DistanceMeters')[0];
      if (tNode) lapTimeSec += parseFloat(tNode.textContent) || 0;
      if (dNode) lapDistM += parseFloat(dNode.textContent) || 0;
    });

    let distanceKm = Math.max(totalDistM, lapDistM) / 1000;
    if (distanceKm < 0.05 && points.length > 1) {
      let d = 0;
      for (let i = 1; i < points.length; i++) {
        d += haversineKm(points[i - 1].lat, points[i - 1].lng, points[i].lat, points[i].lng);
      }
      distanceKm = d;
    }
    if (distanceKm < 0.05) {
      throw new Error('TCX 파일에서 유효한 거리 데이터를 찾지 못했습니다.');
    }

    const durationSec = lapTimeSec > 30
      ? Math.round(lapTimeSec)
      : (points.length > 1 ? Math.max(60, points[points.length - 1].t) : Math.round(distanceKm * 320));

    const startDate = startMs ? new Date(startMs) : new Date();
    const date = `${startDate.getFullYear()}-${String(startDate.getMonth() + 1).padStart(2, '0')}-${String(startDate.getDate()).padStart(2, '0')}`;
    const time = `${String(startDate.getHours()).padStart(2, '0')}:${String(startDate.getMinutes()).padStart(2, '0')}`;

    const avgHr = hrValues.length ? Math.round(hrValues.reduce((a, b) => a + b, 0) / hrValues.length) : 154;
    const maxHr = hrValues.length ? Math.round(Math.max(...hrValues)) : avgHr + 18;
    const cadence = cadValues.length ? Math.round(cadValues.reduce((a, b) => a + b, 0) / cadValues.length) : 176;
    const splits = points.length >= 2 ? computeSplitsFromPoints(points) : [];

    return {
      date,
      time,
      title,
      location: 'TCX 기기 파일',
      source: 'tcx',
      sourceName: 'TCX 파일',
      distance: Number(distanceKm.toFixed(2)),
      durationSec,
      avgPaceSec: Math.round(durationSec / distanceKm),
      avgHr,
      maxHr,
      cadence,
      elevationGain: Math.round(eleGain),
      splits,
      gpsTrack: points.map(({ lat, lng, ele, t, hr }) => ({ lat, lng, ele, t, hr }))
    };
  }

  function parseTimeStringToSec(str) {
    if (!str) return 0;
    const s = String(str).trim();
    if (/^\d+(\.\d+)?$/.test(s)) return Math.round(parseFloat(s));
    const parts = s.split(':').map((n) => parseFloat(n));
    if (parts.some((n) => !Number.isFinite(n))) return 0;
    if (parts.length === 3) return Math.round(parts[0] * 3600 + parts[1] * 60 + parts[2]);
    if (parts.length === 2) return Math.round(parts[0] * 60 + parts[1]);
    return 0;
  }

  function parseCSV(csvText, fileName) {
    const lines = csvText
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length < 2) {
      throw new Error('CSV 파일에 헤더와 최소 1줄 이상의 데이터가 필요합니다.');
    }

    const splitRow = (line) => {
      const cells = [];
      let cur = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          inQuotes = !inQuotes;
        } else if (ch === ',' && !inQuotes) {
          cells.push(cur.trim());
          cur = '';
        } else {
          cur += ch;
        }
      }
      cells.push(cur.trim());
      return cells;
    };

    const headers = splitRow(lines[0]).map((h) => h.toLowerCase());
    const findCol = (patterns) => headers.findIndex((h) => patterns.some((p) => h.includes(p)));

    const idxLat = findCol(['lat', '위도']);
    const idxLng = findCol(['lng', 'lon', '경도']);
    const idxEle = findCol(['ele', 'alt', '고도']);
    const idxDist = findCol(['distance', 'dist', '거리', 'km']);
    const idxDur = findCol(['duration', 'moving', 'elapsed', '시간', 'time']);
    const idxPace = findCol(['pace', '페이스']);
    const idxHr = findCol(['hr', 'heart', '심박']);
    const idxCad = findCol(['cad', '케이던스', 'spm']);
    const idxDate = findCol(['date', '날짜']);
    const idxTitle = findCol(['title', 'name', '제목', '활동']);

    if (idxLat >= 0 && idxLng >= 0 && lines.length >= 4) {
      const pts = [];
      const hrs = [];
      const cads = [];
      let totalDist = 0;
      let eleGain = 0;
      let lastEle = null;

      for (let r = 1; r < lines.length; r++) {
        const row = splitRow(lines[r]);
        const lat = parseFloat(row[idxLat]);
        const lng = parseFloat(row[idxLng]);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
        const ele = idxEle >= 0 ? (parseFloat(row[idxEle]) || 20) : 20;
        const hr = idxHr >= 0 ? (parseFloat(row[idxHr]) || 0) : 0;
        if (hr > 40 && hr < 230) hrs.push(hr);
        if (idxCad >= 0) {
          let c = parseFloat(row[idxCad]);
          if (c > 40 && c < 240) {
            if (c < 120) c *= 2;
            cads.push(c);
          }
        }
        if (pts.length > 0) {
          const d = haversineKm(pts[pts.length - 1].lat, pts[pts.length - 1].lng, lat, lng);
          if (d < 0.5) totalDist += d;
        }
        if (lastEle !== null && ele - lastEle > 0.6) eleGain += ele - lastEle;
        lastEle = ele;
        pts.push({ lat, lng, ele, t: (r - 1) * 5, hr });
      }
      if (pts.length >= 2) {
        const durationSec = Math.max(60, pts[pts.length - 1].t);
        const avgHr = hrs.length ? Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length) : 152;
        return {
          title: (fileName || 'CSV 트랙 러닝').replace(/\.csv$/i, ''),
          location: 'CSV 트랙 업로드',
          source: 'csv',
          sourceName: 'CSV 파일',
          distance: Number(Math.max(0.1, totalDist).toFixed(2)),
          durationSec,
          avgPaceSec: Math.round(durationSec / Math.max(0.1, totalDist)),
          avgHr,
          maxHr: hrs.length ? Math.round(Math.max(...hrs)) : avgHr + 16,
          cadence: cads.length ? Math.round(cads.reduce((a, b) => a + b, 0) / cads.length) : 176,
          elevationGain: Math.round(eleGain),
          splits: computeSplitsFromPoints(pts),
          gpsTrack: pts.map(({ lat, lng, ele, t, hr }) => ({ lat, lng, ele, t, hr }))
        };
      }
    }

    const row = splitRow(lines[1]);
    if (idxDist < 0 && idxDur < 0 && idxPace < 0) {
      throw new Error('올바른 러닝 CSV 형식이 아니에요. 거리 또는 시간 열이 필요합니다.');
    }
    let dist = idxDist >= 0 ? parseFloat(String(row[idxDist]).replace(/[^0-9.]/g, '')) : NaN;
    if (!Number.isFinite(dist) || dist <= 0) {
      throw new Error('CSV에서 유효한 러닝 거리를 찾을 수 없어요.');
    }
    if (dist > 200) dist = dist / 1000;

    let durationSec = idxDur >= 0 ? parseTimeStringToSec(row[idxDur]) : 0;
    const paceSec = idxPace >= 0 ? parseTimeStringToSec(row[idxPace]) : 0;
    if (!durationSec && paceSec > 0) durationSec = Math.round(dist * paceSec);
    if (!durationSec) durationSec = Math.round(dist * 320);

    const avgHr = idxHr >= 0 ? (parseInt(row[idxHr], 10) || 152) : 152;
    let cadence = idxCad >= 0 ? (parseInt(row[idxCad], 10) || 176) : 176;
    if (cadence < 120 && cadence > 50) cadence *= 2;
    const elevationGain = idxEle >= 0 ? (parseInt(row[idxEle], 10) || 35) : 35;

    const rawDate = idxDate >= 0 ? String(row[idxDate]).trim().slice(0, 10) : '';
    const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : formatToday().date;
    const title = (idxTitle >= 0 && row[idxTitle]) || (fileName || 'CSV 러닝 기록').replace(/\.csv$/i, '');

    return {
      date,
      title,
      location: 'CSV 기록 가져오기',
      source: 'csv',
      sourceName: 'CSV 파일',
      distance: Number(dist.toFixed(2)),
      durationSec,
      avgPaceSec: Math.round(durationSec / dist),
      avgHr,
      maxHr: avgHr + 18,
      cadence,
      elevationGain
    };
  }

  function parseWorkoutFileContent(fileName, text) {
    const lower = String(fileName || '').toLowerCase();
    if (/\.(apk|zip|rar|7z|pdf|jpg|jpeg|png|webp|mp4|mov|exe|msi|bin)$/i.test(lower)) {
      throw new Error('러닝 기록 파일(GPX, TCX, CSV)만 불러올 수 있어요.');
    }
    const rawText = String(text || '');
    if (rawText.indexOf('\u0000') >= 0 || rawText.slice(0, 4) === 'PK\u0003\u0004') {
      throw new Error('바이너리 파일은 러닝 기록으로 읽을 수 없어요. GPX/TCX/CSV 파일을 선택해 주세요.');
    }
    const trimmed = rawText.trim();
    if (!trimmed) throw new Error('파일 내용이 비어 있습니다.');

    if (lower.endsWith('.gpx') || trimmed.includes('<gpx')) {
      return parseGPX(trimmed, fileName);
    }
    if (lower.endsWith('.tcx') || trimmed.includes('<TrainingCenterDatabase')) {
      return parseTCX(trimmed, fileName);
    }
    if (lower.endsWith('.csv')) {
      return parseCSV(trimmed, fileName);
    }
    throw new Error('지원하지 않는 파일입니다. GPX, TCX, CSV 파일을 올려주세요.');
  }

  // ------------------------------------------------------------------------
  // Sync Actions (Direct Native Health Connect / Apple HealthKit)
  // ------------------------------------------------------------------------
  function runRealtimeSync(platformId, opts) {
    if (isSyncing) return;
    const silent = Boolean(opts && opts.silent);
    const targetPlatform = platformId || selectedPlatform || getDefaultPlatformForOs();
    selectedPlatform = targetPlatform;

    const syncState = ensureSyncState();
    if (syncState) syncState.activePlatform = targetPlatform;

    const bridge = getNativeBridge();
    const RG = getRG();

    // 최초 수동 워치 연동 시 개인정보보호법·Health Connect 심사 기준에 맞춰 민감정보 별도 동의 확인
    if (!silent && bridge && RG && typeof RG.ensureHealthConsent === 'function' && typeof RG.hasHealthConsent === 'function' && !RG.hasHealthConsent()) {
      RG.ensureHealthConsent(() => {
        runRealtimeSync(targetPlatform, opts);
      });
      return;
    }

    if (bridge && typeof bridge.syncTodayRuns === 'function') {
      isSyncing = true;
      isSilentSync = silent;
      lastAutoSyncMs = Date.now();
      if (!silent) render();
      try {
        const resStr = bridge.syncTodayRuns(targetPlatform);
        const res = resStr ? JSON.parse(resStr) : null;
        if (res && res.ok && !res.async) {
          isSyncing = false;
          isSilentSync = false;
          if (Array.isArray(res.workouts) && res.workouts.length) {
            const summary = upsertSyncedWorkouts(res.workouts, true);
            if (RG && RG.toast && (!silent || summary.added > 0)) {
              RG.toast(`러닝 기록 ${summary.added}건 새로 불러옴!`);
            }
          } else if (res.workout) {
            commitSyncedWorkout(res.workout, true);
          }
          return;
        }
        // Async Android Health Connect / iOS HealthKit response arrives via window.onRunnergizerNativeSync
        setTimeout(() => {
          if (isSyncing) {
            isSyncing = false;
            isSilentSync = false;
            render();
          }
        }, 18000);
        return;
      } catch (e) {
        isSyncing = false;
        isSilentSync = false;
        render();
        if (!silent && RG && RG.toast) RG.toast('연동 중 오류가 발생했어요. 권한 설정을 확인해 주세요.');
        return;
      }
    }

    if (silent) return;

    // 웹 브라우저 환경: 가짜 기록을 넣지 않고 실제 연동 방법 안내
    fileDrawerOpen = true;
    render();
    if (RG && RG.toast) {
      RG.toast('모바일 앱에서 헬스 커넥트/Apple 건강과 직접 연동하거나, GPX·TCX·CSV 파일을 불러와 보세요!');
    }
  }

  function maybeAutoSyncFromNative() {
    if (isSyncing) return;
    if (!nativeStatus || !(nativeStatus.permissionsGranted || nativeStatus.authorized)) return;
    const bridge = getNativeBridge();
    if (!bridge || typeof bridge.syncTodayRuns !== 'function') return;

    const now = Date.now();
    // 같은 세션 내 최소 3분 쿨다운 (동기화 직후 refreshHealthConnectStatusAsync 재호출 무한루프 방지)
    if (now - lastAutoSyncMs < 3 * 60 * 1000) return;

    const RG = getRG();
    const syncState = ensureSyncState();
    const lastIso = (syncState && syncState.lastSyncAt) || (RG && RG.state && RG.state.syncConfig && RG.state.syncConfig.lastSyncAt) || null;
    const lastMs = lastIso ? Date.parse(lastIso) : 0;
    const isStale = !Number.isFinite(lastMs) || lastMs <= 0 || (now - lastMs >= 5 * 60 * 1000);

    const today = (RG && typeof RG.todayYmd === 'function') ? RG.todayYmd() : formatToday().date;
    const cond = (RG && RG.state && RG.state.condition) || {};
    const needsTodaySleep = cond.date !== today || cond.sleepHours == null;

    if (!isStale && !needsTodaySleep) return;

    lastAutoSyncMs = now;
    const targetPlatform = (syncState && syncState.activePlatform) || selectedPlatform || getDefaultPlatformForOs();
    setTimeout(() => {
      if (!isSyncing) {
        runRealtimeSync(targetPlatform, { silent: true });
      }
    }, 350);
  }

  function requestExerciseRoute(hcSessionId) {
    const bridge = getNativeBridge();
    const RG = getRG();
    if (bridge && typeof bridge.requestExerciseRoute === 'function' && hcSessionId) {
      bridge.requestExerciseRoute(String(hcSessionId));
      if (RG && RG.toast) RG.toast('GPS 경로 접근 동의를 요청하고 있어요...');
      return true;
    }
    if (RG && RG.toast) RG.toast('모바일 앱에서 GPS 경로 동의를 진행할 수 있어요.');
    return false;
  }

  function handleFileUpload(file) {
    const RG = getRG();
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = parseWorkoutFileContent(file.name, String(reader.result || ''));
        commitSyncedWorkout(parsed, true);
      } catch (err) {
        if (RG && RG.toast) RG.toast(`파일 파싱 오류: ${err.message}`);
      }
    };
    reader.onerror = () => {
      if (RG && RG.toast) RG.toast('파일을 읽는 중 오류가 발생했어요.');
    };
    reader.readAsText(file, 'UTF-8');
  }

  // ------------------------------------------------------------------------
  // Global Native Bridge Callbacks (Android Health Connect / iOS HealthKit)
  // ------------------------------------------------------------------------
  window.onRunnergizerNativeReady = function (statusJson) {
    try {
      nativeStatus = typeof statusJson === 'string' ? JSON.parse(statusJson) : statusJson;
      render();
      maybeAutoSyncFromNative();
    } catch (_) {}
  };

  function applyNativeRecovery(recovery) {
    const RG = getRG();
    if (!RG || !RG.state || !recovery || typeof recovery !== 'object') return false;
    const sleepHours = (recovery.sleepHours != null && Number.isFinite(Number(recovery.sleepHours)))
      ? Number(Number(recovery.sleepHours).toFixed(1))
      : null;
    const hrvMs = (recovery.hrvMs != null && Number.isFinite(Number(recovery.hrvMs)))
      ? Math.round(Number(recovery.hrvMs))
      : null;
    const restingHr = (recovery.restingHr != null && Number.isFinite(Number(recovery.restingHr)))
      ? Math.round(Number(recovery.restingHr))
      : null;
    const deepMin = (recovery.deepMin != null && Number.isFinite(Number(recovery.deepMin)))
      ? Math.round(Number(recovery.deepMin))
      : null;
    const remMin = (recovery.remMin != null && Number.isFinite(Number(recovery.remMin)))
      ? Math.round(Number(recovery.remMin))
      : null;
    if (sleepHours === null && hrvMs === null && restingHr === null) return false;

    const today = (typeof RG.todayYmd === 'function') ? RG.todayYmd() : formatToday().date;
    const recDate = String(recovery.date || today).slice(0, 10) || today;
    const prev = (RG.state.condition && RG.state.condition.date === recDate) ? RG.state.condition : {};
    RG.state.condition = {
      date: recDate,
      mood: prev.mood || null,
      sleepHours: sleepHours !== null ? sleepHours : (prev.sleepHours != null ? prev.sleepHours : null),
      deepMin: deepMin !== null ? deepMin : (prev.deepMin != null ? prev.deepMin : null),
      remMin: remMin !== null ? remMin : (prev.remMin != null ? prev.remMin : null),
      hrvMs: hrvMs !== null ? hrvMs : (prev.hrvMs != null ? prev.hrvMs : null),
      restingHr: restingHr !== null ? restingHr : (prev.restingHr != null ? prev.restingHr : null),
      source: 'hc'
    };
    if (typeof RG.save === 'function') RG.save(true);
    if (typeof RG.renderHomeConclusion === 'function') RG.renderHomeConclusion();
    if (typeof RG.emit === 'function') {
      RG.emit('rg:condition-changed', RG.state.condition);
    } else {
      window.dispatchEvent(new CustomEvent('rg:condition-changed', { detail: RG.state.condition }));
    }
    return true;
  }

  window.onRunnergizerNativeSync = function (payloadJson) {
    const wasSilent = isSilentSync;
    isSyncing = false;
    isSilentSync = false;
    try {
      const data = typeof payloadJson === 'string' ? JSON.parse(payloadJson) : payloadJson;
      const RG = getRG();
      const prevSleep = RG && RG.state && RG.state.condition ? RG.state.condition.sleepHours : null;
      const hadRecovery = Boolean(data && data.recovery && applyNativeRecovery(data.recovery));
      const newSleep = RG && RG.state && RG.state.condition ? RG.state.condition.sleepHours : null;
      if (data && data.ok) {
        const list = Array.isArray(data.workouts) && data.workouts.length
          ? data.workouts
          : (data.workout ? [data.workout] : []);
        if (list.length) {
          if (nativeStatus && typeof data.historyPermissionGranted === 'boolean') {
            nativeStatus.historyPermissionGranted = data.historyPermissionGranted;
          }
          const summary = upsertSyncedWorkouts(list, !data.dateTargeted);
          if (RG && typeof RG.syncPersonalBestsFromWorkouts === 'function') {
            const pbs = data.personalBests || null;
            const hasNativePbs = Boolean(pbs && (pbs.pb10kSec || pbs.pbHalfSec || pbs.pbFullSec));
            RG.syncPersonalBestsFromWorkouts(pbs, hasNativePbs);
          }
          if (RG && RG.toast) {
            if (wasSilent) {
              if (summary.added > 0) {
                RG.toast(`새 러닝 기록 ${summary.added}건 자동 동기화 완료!`);
              } else if (summary.merged > 0) {
                RG.toast(`GPS 경로 ${summary.merged}건 자동 합체 완료!`);
              } else if (hadRecovery && prevSleep == null && newSleep != null) {
                RG.toast(`오늘 수면 ${newSleep}시간 자동 반영 완료!`);
              }
            } else if (data.dateTargeted && summary.latest) {
              RG.toast(`${data.dateTargeted} 삼성헬스 공식 기록(${summary.latest.distance.toFixed(2)}km · ${summary.latest.durationText})을 정확하게 맞췄어요!`);
            } else if (summary.merged > 0) {
              RG.toast(`삼성헬스 공식 기록과 GPS 경로 ${summary.merged}건을 합쳤어요!`);
            } else if (summary.added > 0) {
              RG.toast(`실제 러닝 기록 ${summary.added}건을 불러왔어요!`);
            } else if (summary.updated > 0) {
              RG.toast(`최신 러닝 기록 ${summary.updated}건을 정확하게 갱신했어요!`);
            } else {
              RG.toast('이미 최신 기록이 모두 반영되어 있어요');
            }
          }
          // 수동 동기화 직후 최신 기록에 GPS 경로 동의가 필요하면 GPX 다운로드 없이 1회 바로 동의 창 연결!
          if (!wasSilent && !data.dateTargeted && summary.latest && summary.latest.routeNeedsConsent && summary.latest.hcSessionId && !summary.latest.hasGps) {
            const sid = String(summary.latest.hcSessionId);
            setTimeout(() => {
              requestExerciseRoute(sid);
            }, 450);
          }
          return;
        }
      }
      if (!wasSilent && data && data.error && !(data.empty && data.dateTargeted)) {
        if (RG && RG.toast) RG.toast(data.error);
      }
      render();
    } catch (_) {
      render();
    }
  };

  window.onRunnergizerRouteLoaded = function (payloadJson) {
    try {
      const data = typeof payloadJson === 'string' ? JSON.parse(payloadJson) : payloadJson;
      const RG = getRG();
      if (data && data.ok && data.workoutId && Array.isArray(data.gpsTrack) && data.gpsTrack.length >= 2) {
        const workouts = (RG && RG.state && Array.isArray(RG.state.workouts)) ? RG.state.workouts : [];
        const target = workouts.find((w) => w.id === data.workoutId || w.hcSessionId === data.hcSessionId);
        if (target) {
          let nextDurationSec = target.durationSec || target.duration;
          let nextAvgPaceSec = target.avgPaceSec;
          const routeAct = Number(data.routeActiveDurationSec || 0);
          const wasUnfilteredElapsed = !target.hcDebug || target.hcDebug.method === 'elapsed';
          if (wasUnfilteredElapsed && routeAct >= 60 && routeAct < nextDurationSec - 10 && routeAct >= nextDurationSec * 0.15) {
            nextDurationSec = Math.round(routeAct);
            const rawDistKm = (target.hcDebug && Number(target.hcDebug.rawDistM) > 50)
              ? (Number(target.hcDebug.rawDistM) / 1000)
              : Number(target.distance || target.distanceKm || 1);
            nextAvgPaceSec = Math.floor(nextDurationSec / Math.max(0.1, rawDistKm) + 1e-4);
          }
          const nextSplits = Array.isArray(data.splits) && isSplitsComplete(data.splits, target.distance || target.distanceKm)
            ? scaleSplitsToOfficial(data.splits, nextDurationSec, target.avgHr || 0, target.splits)
            : target.splits;
          const nextEle = (target.hasOfficialElevation || target.elevationGain > 0)
            ? target.elevationGain
            : (data.elevationGain != null ? data.elevationGain : target.elevationGain);
          const normalized = normalizeWorkout(Object.assign({}, target, {
            durationSec: nextDurationSec,
            avgPaceSec: nextAvgPaceSec,
            gpsTrack: data.gpsTrack,
            splits: nextSplits,
            elevationGain: nextEle,
            location: data.location || target.location,
            routeNeedsConsent: false,
            routeStatus: 'data'
          }));
          Object.assign(target, normalized);
          if (typeof RG.save === 'function') RG.save();
          window.dispatchEvent(new CustomEvent('rg:state-changed', { detail: { source: MODULE_NAME, workout: target } }));
          if (RG.toast) RG.toast(`GPS 경로(${target.gpsTrack.length}개 지점)를 GPX 없이 바로 불러왔어요!`);
          render();
          return;
        }
      }
      if (data && data.error && RG && RG.toast) RG.toast(data.error);
    } catch (_) {}
  };

  window.onRunnergizerNativeWorkoutJson = function (payloadJson) {
    const RG = getRG();
    try {
      const data = typeof payloadJson === 'string' ? JSON.parse(payloadJson) : payloadJson;
      if (data && data.ok && data.workout) {
        commitSyncedWorkout(data.workout, false);
        if (RG && typeof RG.syncPersonalBestsFromWorkouts === 'function') {
          RG.syncPersonalBestsFromWorkouts(null, false);
        }
      } else if (data && data.error) {
        if (RG && RG.toast) RG.toast(data.error);
      }
    } catch (err) {
      if (RG && RG.toast) RG.toast(`GPX 처리 오류: ${err.message}`);
    }
  };

  window.onRunnergizerYearlyRunsLoaded = function (payloadJson) {
    const RG = getRG();
    try {
      const data = typeof payloadJson === 'string' ? JSON.parse(payloadJson) : payloadJson;
      if (data && data.ok && Array.isArray(data.runs)) {
        const y = String(data.year || new Date().getFullYear());
        if (RG && RG.state) {
          if (!RG.state.yearlyRecap || typeof RG.state.yearlyRecap !== 'object') {
            RG.state.yearlyRecap = {};
          }
          RG.state.yearlyRecap[y] = {
            year: Number(y),
            source: data.source || 'hc',
            fetchedAt: new Date().toISOString(),
            partial30DaysOnly: Boolean(data.partial30DaysOnly),
            totalRuns: Number(data.totalRuns || data.runs.length),
            realGpsCount: Number(data.realGpsCount || 0),
            totalKm: Number(data.totalKm || 0),
            totalDurationSec: Number(data.totalDurationSec || 0),
            totalElevationM: Number(data.totalElevationM || 0),
            totalCalories: Number(data.totalCalories || 0),
            runs: data.runs
          };
          if (typeof RG.save === 'function') RG.save(true);
        }
        window.dispatchEvent(new CustomEvent('rg:yearly-recap-loaded', { detail: data }));
        if (RG && RG.toast) {
          const gpsNote = data.realGpsCount > 0 ? ` · 실제 GPS ${data.realGpsCount}건` : '';
          const note = data.partial30DaysOnly ? ' (최근 30일만 조회됨)' : '';
          RG.toast(`${y}년 러닝 ${data.totalRuns}건 · 총 ${Number(data.totalKm || 0).toFixed(1)}km${gpsNote} 불러오기 완료!${note}`);
        }
        return;
      }
      if (data && data.error && RG && RG.toast) {
        RG.toast(data.error);
      }
      window.dispatchEvent(new CustomEvent('rg:yearly-recap-loaded', { detail: data || { ok: false } }));
    } catch (err) {
      if (RG && RG.toast) RG.toast(`연간 기록 처리 오류: ${err.message}`);
    }
  };

  window.onRunnergizerNativeFileLoaded = function (fileName, content) {
    const RG = getRG();
    try {
      const parsed = parseWorkoutFileContent(fileName, content);
      commitSyncedWorkout(parsed, true);
      if (RG && typeof RG.syncPersonalBestsFromWorkouts === 'function') {
        RG.syncPersonalBestsFromWorkouts(null, false);
      }
    } catch (err) {
      if (RG && RG.toast) RG.toast(`파일 파싱 오류: ${err.message}`);
    }
  };

  // ------------------------------------------------------------------------
  // App Data JSON Backup / Restore & Optional OTA Update
  // ------------------------------------------------------------------------
  function exportAppBackup() {
    const RG = getRG();
    if (!RG || !RG.state) return;
    const today = formatToday().date;
    const fileName = `kkulrun-backup-${today}.json`;
    const payload = JSON.stringify({
      app: 'KKULRUN',
      schemaVersion: 3,
      exportedAt: new Date().toISOString(),
      state: RG.state
    }, null, 2);

    const bridge = getNativeBridge();
    if (bridge && typeof bridge.saveStateBackupFile === 'function') {
      bridge.saveStateBackupFile(fileName, payload);
      return;
    }

    try {
      const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (RG.toast) RG.toast('꿀런 백업 파일(JSON)을 저장했어요!');
    } catch (err) {
      if (RG.toast) RG.toast(`백업 저장 오류: ${err.message}`);
    }
  }

  function restoreAppBackupJson(rawText) {
    const RG = getRG();
    if (!RG || !RG.state) return false;
    try {
      const parsed = JSON.parse(String(rawText || '').trim());
      const incoming = (parsed && parsed.state && typeof parsed.state === 'object') ? parsed.state : parsed;
      if (!incoming || typeof incoming !== 'object' || (!Array.isArray(incoming.workouts) && !incoming.profile)) {
        throw new Error('올바른 꿀런 백업(JSON) 파일이 아닙니다.');
      }
      Object.assign(RG.state, incoming);
      RG.state.hasEnteredApp = true;
      if (typeof RG.save === 'function') RG.save();
      if (typeof RG.renderAll === 'function') {
        RG.renderAll();
      } else {
        window.dispatchEvent(new CustomEvent('rg:state-changed', { detail: { source: 'backup-restore' } }));
        render();
      }
      if (RG.toast) RG.toast('백업 데이터를 안전하게 복원했어요!');
      return true;
    } catch (err) {
      if (RG.toast) RG.toast(`복원 실패: ${err.message}`);
      return false;
    }
  }

  window.onRunnergizerStateRestored = function (jsonText) {
    restoreAppBackupJson(jsonText);
  };

  // ------------------------------------------------------------------------
  // Automatic OTA Update Banner & Status Callbacks
  // ------------------------------------------------------------------------
  function renderOtaBanner() {
    let el = document.getElementById('rg-ota-banner');
    if (!otaBannerData) {
      if (el) el.remove();
      return;
    }
    if (!el) {
      el = document.createElement('div');
      el.id = 'rg-ota-banner';
      el.className = 'rgsync-ota-banner';
      document.body.appendChild(el);
    }
    const verLabel = otaBannerData.version ? `v${escapeHtml(otaBannerData.version)}` : '최신 버전';
    const noteText = otaBannerData.notes ? escapeHtml(otaBannerData.notes) : '최신 화면과 기능이 자동으로 준비되었어요';
    el.innerHTML = `
      <div class="rgsync-ota-banner-inner">
        <div class="rgsync-ota-banner-copy">
          <div class="rgsync-ota-banner-title">${verLabel} 자동 업데이트 완료!</div>
          <div class="rgsync-ota-banner-sub">${noteText}</div>
        </div>
        <button type="button" class="rgsync-ota-apply-btn" id="rg-ota-apply-now">지금 새로고침</button>
        <button type="button" class="rgsync-ota-close-btn" id="rg-ota-dismiss" aria-label="닫기">✕</button>
      </div>
    `;
    const applyBtn = el.querySelector('#rg-ota-apply-now');
    if (applyBtn) {
      applyBtn.addEventListener('click', () => {
        const bridge = getNativeBridge();
        if (bridge && typeof bridge.applyOtaNow === 'function') {
          bridge.applyOtaNow();
        } else {
          window.location.reload();
        }
      });
    }
    const closeBtn = el.querySelector('#rg-ota-dismiss');
    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        otaBannerData = null;
        renderOtaBanner();
      });
    }
  }

  window.onRunnergizerOtaReady = function (version, notes) {
    otaBannerData = {
      version: String(version || '').trim(),
      notes: String(notes || '').trim()
    };
    renderOtaBanner();
    renderGearSync();
  };

  window.onRunnergizerOtaStatus = function (statusJson) {
    try {
      otaStatus = typeof statusJson === 'string' ? JSON.parse(statusJson) : statusJson;
      if (otaStatus && otaStatus.otaActive && otaStatus.restartNeeded && otaStatus.appliedVersionName && !otaBannerData) {
        otaBannerData = {
          version: otaStatus.appliedVersionName,
          notes: otaStatus.appliedNotes || '새 버전이 자동 적용 준비되었어요'
        };
        renderOtaBanner();
      } else if (otaStatus && (!otaStatus.otaActive || !otaStatus.restartNeeded) && otaBannerData) {
        otaBannerData = null;
        renderOtaBanner();
      }
      renderGearSync();
    } catch (_) {}
  };

  // ------------------------------------------------------------------------
  // Scoped Styles
  // ------------------------------------------------------------------------
  function injectStyles() {
    if (document.getElementById('rg-sync-engine-styles')) return;
    const style = document.createElement('style');
    style.id = 'rg-sync-engine-styles';
    style.textContent = `
      .rgsync-home-bar {
        display: flex;
        flex-direction: column;
        gap: 11px;
        background: var(--rg-surface, #FFFFFF);
        border: 1px solid var(--rg-border-soft, rgba(17,24,39,0.06));
        border-radius: var(--rg-radius-lg, 24px);
        padding: 15px 16px;
        box-shadow: var(--rg-shadow-sm, 0 4px 14px rgba(11,15,23,0.06));
      }
      .rgsync-home-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
      }
      .rgsync-home-info { min-width: 0; flex: 1; }
      .rgsync-live-pill {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 11px;
        font-weight: 800;
        color: #059669;
        background: #ECFDF5;
        border: 1px solid #A7F3D0;
        padding: 3px 9px;
        border-radius: 999px;
      }
      .rgsync-live-dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: #10B981;
        box-shadow: 0 0 6px #10B981;
      }
      .rgsync-live-dot.is-syncing {
        background: #FC4C02;
        box-shadow: 0 0 8px #FC4C02;
        animation: rgPulseDot 0.7s infinite;
      }
      .rgsync-home-meta {
        margin: 5px 0 0;
        font-size: 12px;
        color: var(--rg-muted, #6B7280);
        font-weight: 600;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .rgsync-home-actions { display: flex; align-items: center; gap: 8px; }
      .rgsync-one-tap-btn {
        flex: 1;
        height: 44px;
        border: 0;
        border-radius: 14px;
        background: linear-gradient(135deg, #FC4C02 0%, #FF6E30 100%);
        color: #FFFFFF;
        font-size: 13.5px;
        font-weight: 800;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 7px;
        box-shadow: 0 6px 16px rgba(252, 76, 2, 0.25);
        transition: transform 0.14s ease, opacity 0.18s ease;
      }
      .rgsync-one-tap-btn:active { transform: scale(0.97); }
      .rgsync-one-tap-btn:disabled { opacity: 0.7; cursor: wait; }
      .rgsync-hub-btn {
        height: 44px;
        padding: 0 13px;
        border-radius: 14px;
        border: 1px solid var(--rg-border, #E5E7EB);
        background: var(--rg-surface-2, #F9FAFB);
        color: var(--rg-ink-2, #374151);
        font-size: 12.5px;
        font-weight: 700;
        white-space: nowrap;
      }
      .rgsync-chip-row {
        display: flex;
        gap: 6px;
        overflow-x: auto;
        padding-bottom: 2px;
        scrollbar-width: none;
      }
      .rgsync-chip-row::-webkit-scrollbar { display: none; }
      .rgsync-chip {
        flex-shrink: 0;
        border: 1px solid var(--rg-border, #E5E7EB);
        background: var(--rg-surface-2, #F9FAFB);
        color: var(--rg-ink-2, #374151);
        border-radius: 999px;
        padding: 5px 11px;
        font-size: 11.5px;
        font-weight: 700;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        transition: all 0.16s ease;
      }
      .rgsync-chip.is-active {
        background: var(--rg-orange-soft, #FFF3ED);
        border-color: var(--rg-orange, #FC4C02);
        color: var(--rg-orange, #FC4C02);
      }

      .rgsync-live-pill.is-idle {
        color: #6B7280;
        background: #F3F4F6;
        border-color: #E5E7EB;
      }
      .rgsync-live-dot.is-idle {
        background: #9CA3AF;
        box-shadow: none;
      }
      .rgsync-hub-hero {
        position: relative;
        overflow: hidden;
        padding: 18px;
        border-radius: var(--rg-radius-lg, 24px);
        background: linear-gradient(145deg, #111827 0%, #1F2937 100%);
        color: #FFFFFF;
        box-shadow: var(--rg-shadow-md, 0 10px 28px rgba(11,15,23,0.12));
        border: 1px solid rgba(255, 255, 255, 0.08);
      }
      .rgsync-hub-hero::after {
        content: '';
        position: absolute;
        top: -36px;
        right: -28px;
        width: 140px;
        height: 140px;
        border-radius: 50%;
        background: radial-gradient(circle, rgba(252,76,2,0.28), rgba(252,76,2,0) 70%);
        pointer-events: none;
      }
      .rgsync-hub-primary {
        width: 100%;
        height: 46px;
        border: 0;
        border-radius: 14px;
        background: linear-gradient(135deg, #FC4C02 0%, #FF6E30 100%);
        color: #FFFFFF;
        font-size: 14px;
        font-weight: 800;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 7px;
        box-shadow: 0 8px 20px rgba(252, 76, 2, 0.3);
      }
      .rgsync-hub-primary:active { transform: scale(0.98); }
      .rgsync-hub-primary:disabled { opacity: 0.7; cursor: wait; }
      .rgsync-route-btn {
        margin-top: 6px;
        border: 1px solid rgba(252, 76, 2, 0.35);
        background: #FFF3ED;
        color: #FC4C02;
        border-radius: 8px;
        padding: 4px 8px;
        font-size: 11px;
        font-weight: 800;
      }
      .rgsync-hub-stack { display: flex; flex-direction: column; gap: 14px; }
      .rgsync-samsung-hero {
        position: relative;
        overflow: hidden;
        padding: 18px;
        border-radius: var(--rg-radius-lg, 24px);
        background: linear-gradient(135deg, #0B1320 0%, #102A26 58%, #1C2029 100%);
        color: #FFFFFF;
        box-shadow: var(--rg-shadow-md, 0 10px 28px rgba(11,15,23,0.12));
        border: 1px solid rgba(16, 185, 129, 0.35);
      }
      .rgsync-samsung-hero::after {
        content: '';
        position: absolute;
        top: -40px;
        right: -30px;
        width: 150px;
        height: 150px;
        border-radius: 50%;
        background: radial-gradient(circle, rgba(16,185,129,0.35), rgba(16,185,129,0) 70%);
        pointer-events: none;
      }
      .rgsync-hero-top-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 10px;
        position: relative;
        z-index: 2;
      }
      .rgsync-direct-badge {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 4px 10px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 800;
        background: rgba(16, 185, 129, 0.2);
        color: #6EE7B7;
        border: 1px solid rgba(110, 231, 183, 0.3);
      }
      .rgsync-env-pill {
        font-size: 10.5px;
        font-weight: 800;
        padding: 3px 9px;
        border-radius: 999px;
        background: rgba(252, 76, 2, 0.22);
        color: #FDBA74;
      }
      .rgsync-samsung-title {
        margin: 0;
        font-size: 18px;
        font-weight: 900;
        letter-spacing: -0.02em;
        position: relative;
        z-index: 2;
      }
      .rgsync-samsung-desc {
        margin: 6px 0 14px;
        font-size: 12.5px;
        line-height: 1.5;
        color: #CBD5E1;
        position: relative;
        z-index: 2;
      }
      .rgsync-samsung-actions {
        display: flex;
        flex-direction: column;
        gap: 8px;
        position: relative;
        z-index: 2;
      }
      .rgsync-samsung-primary {
        width: 100%;
        height: 46px;
        border: 0;
        border-radius: 14px;
        background: linear-gradient(135deg, #10B981 0%, #059669 100%);
        color: #FFFFFF;
        font-size: 14px;
        font-weight: 800;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 7px;
        box-shadow: 0 8px 20px rgba(16, 185, 129, 0.32);
      }
      .rgsync-samsung-primary:active { transform: scale(0.98); }
      .rgsync-samsung-primary:disabled { opacity: 0.7; cursor: wait; }
      .rgsync-samsung-sub-row {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 8px;
      }
      .rgsync-samsung-sec {
        height: 36px;
        border-radius: 11px;
        border: 1px solid rgba(255, 255, 255, 0.16);
        background: rgba(255, 255, 255, 0.08);
        color: #E2E8F0;
        font-size: 11.5px;
        font-weight: 700;
      }
      .rgsync-steps-strip {
        margin-top: 12px;
        padding: 10px 12px;
        border-radius: 12px;
        background: rgba(255, 255, 255, 0.06);
        font-size: 11.5px;
        color: #D1FAE5;
        line-height: 1.5;
        position: relative;
        z-index: 2;
      }

      /* Other 4 Direct Platforms Grid */
      .rgsync-grid {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 10px;
      }
      .rgsync-plat-card {
        background: var(--rg-surface, #FFFFFF);
        border: 1.5px solid var(--rg-border-soft, rgba(17,24,39,0.06));
        border-radius: 18px;
        padding: 13px;
        display: flex;
        flex-direction: column;
        gap: 8px;
        box-shadow: var(--rg-shadow-xs, 0 1px 2px rgba(11,15,23,0.04));
        transition: border-color 0.18s ease;
      }
      .rgsync-plat-card.is-selected {
        border-color: var(--rg-orange, #FC4C02);
        background: #FFFAF7;
      }
      .rgsync-plat-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
      }
      .rgsync-plat-icon {
        width: 34px;
        height: 34px;
        border-radius: 11px;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 16px;
      }
      .rgsync-status-tag {
        font-size: 10px;
        font-weight: 800;
        padding: 3px 7px;
        border-radius: 999px;
        background: #F3F4F6;
        color: #6B7280;
      }
      .rgsync-status-tag.is-on {
        background: #ECFDF5;
        color: #059669;
      }
      .rgsync-plat-name {
        font-size: 13.5px;
        font-weight: 800;
        color: var(--rg-ink, #111827);
        margin: 0;
      }
      .rgsync-plat-sub {
        font-size: 11px;
        color: var(--rg-muted, #6B7280);
        margin: 1px 0 0;
      }
      .rgsync-guide-box {
        font-size: 11px;
        line-height: 1.45;
        color: var(--rg-ink-2, #374151);
        background: #F3F4F6;
        border-radius: 10px;
        padding: 7px 9px;
      }
      .rgsync-plat-btn-row {
        display: flex;
        gap: 5px;
        margin-top: auto;
      }
      .rgsync-plat-btn {
        flex: 1;
        height: 34px;
        border-radius: 10px;
        border: 0;
        font-size: 12px;
        font-weight: 800;
        background: var(--rg-orange-soft, #FFF3ED);
        color: var(--rg-orange, #FC4C02);
      }
      .rgsync-plat-card.is-selected .rgsync-plat-btn {
        background: var(--rg-orange, #FC4C02);
        color: #FFFFFF;
      }
      .rgsync-guide-toggle {
        width: 34px;
        height: 34px;
        border-radius: 10px;
        border: 1px solid var(--rg-border, #E5E7EB);
        background: #FFFFFF;
        color: var(--rg-muted, #6B7280);
        font-size: 12px;
        font-weight: 800;
      }

      /* Collapsible Secondary File Import Card */
      .rgsync-collapse-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        cursor: pointer;
        user-select: none;
      }
      .rgsync-dropzone {
        margin-top: 12px;
        border: 2px dashed var(--rg-orange-border, #FFD6C4);
        background: var(--rg-orange-soft, #FFF3ED);
        border-radius: 16px;
        padding: 16px 14px;
        text-align: center;
        cursor: pointer;
      }
      .rgsync-dropzone.is-drag {
        border-color: var(--rg-orange, #FC4C02);
        background: #FFE5D8;
      }
      .rgsync-drop-title { font-size: 13.5px; font-weight: 800; color: var(--rg-ink, #111827); margin: 0; }
      .rgsync-drop-sub { font-size: 11.5px; color: var(--rg-muted, #6B7280); margin: 4px 0 10px; }
      .rgsync-row-gap { display: flex; gap: 8px; align-items: center; }
      .rgsync-recent-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 11px 12px;
        border-radius: 14px;
        background: var(--rg-surface-2, #F9FAFB);
        border: 1px solid var(--rg-border-soft, rgba(17,24,39,0.06));
      }
      .rgsync-recent-left { min-width: 0; flex: 1; }
      .rgsync-recent-title {
        font-size: 13px;
        font-weight: 800;
        color: var(--rg-ink, #111827);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .rgsync-recent-meta { font-size: 11px; color: var(--rg-muted, #6B7280); margin-top: 2px; }
      .rgsync-recent-dist {
        font-family: var(--rg-font-display, Montserrat, sans-serif);
        font-size: 15px;
        font-weight: 900;
        color: var(--rg-orange, #FC4C02);
        text-align: right;
        white-space: nowrap;
      }
      .rgsync-recent-pace { font-size: 10.5px; color: var(--rg-muted, #6B7280); text-align: right; }
      .rgsync-btn-pair { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }
      .rgsync-sec-list { display: flex; flex-direction: column; gap: 7px; }
      .rgsync-sec-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 9px 11px;
        border-radius: 12px;
        background: var(--rg-surface-2, #F9FAFB);
        font-size: 12px;
        font-weight: 700;
        color: var(--rg-ink-2, #374151);
      }
      .rgsync-sec-ok {
        font-size: 11px;
        font-weight: 800;
        color: #059669;
        background: #ECFDF5;
        padding: 2px 8px;
        border-radius: 999px;
        flex-shrink: 0;
      }
      .rgsync-tip-box {
        margin-top: 10px;
        padding: 11px 12px;
        border-radius: 12px;
        background: #FFF7ED;
        border: 1px solid #FED7AA;
        font-size: 11.5px;
        line-height: 1.55;
        color: #7C2D12;
      }
      .rgsync-ota-banner {
        position: fixed;
        top: calc(env(safe-area-inset-top, 0px) + 10px);
        left: 50%;
        transform: translateX(-50%);
        width: calc(100% - 24px);
        max-width: 456px;
        z-index: 450;
        animation: rgFadeUp 0.28s cubic-bezier(0.16, 1, 0.3, 1);
      }
      .rgsync-ota-banner-inner {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 11px 12px;
        border-radius: 16px;
        background: linear-gradient(135deg, #FC4C02 0%, #FF782C 100%);
        color: #FFFFFF;
        box-shadow: 0 12px 28px rgba(252, 76, 2, 0.38);
      }
      .rgsync-ota-banner-copy { min-width: 0; flex: 1; }
      .rgsync-ota-banner-title { font-size: 13px; font-weight: 900; line-height: 1.25; }
      .rgsync-ota-banner-sub {
        font-size: 11px;
        opacity: 0.92;
        margin-top: 2px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .rgsync-ota-apply-btn {
        flex-shrink: 0;
        border: 0;
        border-radius: 10px;
        padding: 7px 11px;
        background: #FFFFFF;
        color: #FC4C02;
        font-size: 11.5px;
        font-weight: 900;
      }
      .rgsync-ota-close-btn {
        flex-shrink: 0;
        width: 26px;
        height: 26px;
        border: 0;
        border-radius: 50%;
        background: rgba(255, 255, 255, 0.22);
        color: #FFFFFF;
        font-size: 12px;
        font-weight: 800;
      }
    `;
    document.head.appendChild(style);
  }

  // ------------------------------------------------------------------------
  // Rendering (#slot-home-sync 비움: 기기연동은 [신발·더보기 → 기기연동]으로 단일화)
  // ------------------------------------------------------------------------
  function renderHomeSync() {
    const slot = document.getElementById('slot-home-sync');
    if (!slot) return;
    slot.innerHTML = '';
    slot.style.display = 'none';
    return;
  }

  function _legacyRenderHomeSyncUnused() {
    const slot = document.getElementById('slot-home-sync');
    if (!slot) return;
    const syncState = ensureSyncState();
    const native = isNativeEnv();
    const ordered = getOrderedPlatforms();
    const meta = getPlatformMeta(selectedPlatform);
    const connected = hasAnyConnectedPlatform(syncState);
    const lastText = syncState && syncState.lastSyncAt
      ? `${syncState.lastSource || meta.name} · ${formatRelativeTime(syncState.lastSyncAt)}`
      : connected
        ? `${meta.name} 연결됨 · 기록을 불러올 수 있어요`
        : '연동된 헬스 앱이 없어요 · 아래에서 연결해 보세요';

    slot.innerHTML = `
      <div class="rgsync-home-bar">
        <div class="rgsync-home-top">
          <div class="rgsync-home-info">
            <span class="rgsync-live-pill ${connected ? '' : 'is-idle'}">
              <span class="rgsync-live-dot ${isSyncing ? 'is-syncing' : (connected ? '' : 'is-idle')}"></span>
              ${connected ? '실시간 연동됨' : '연동 대기'}
            </span>
            <p class="rgsync-home-meta">${escapeHtml(lastText)}</p>
          </div>
          <button type="button" class="rg-btn rg-btn-ghost rg-btn-sm" data-rgsync-action="goto-hub">
            연동 관리
          </button>
        </div>

        <div class="rgsync-chip-row">
          ${ordered.map((p) => `
            <button type="button"
              class="rgsync-chip ${p.id === selectedPlatform ? 'is-active' : ''}"
              data-rgsync-select="${p.id}">
              <span>${p.icon}</span><span>${escapeHtml(p.name)}</span>
            </button>
          `).join('')}
        </div>

        <div class="rgsync-home-actions">
          <button type="button" class="rgsync-one-tap-btn" data-rgsync-action="sync-now" ${isSyncing ? 'disabled' : ''}>
            ${isSyncing
              ? '기록 불러오는 중...'
              : native
                ? `${escapeHtml(meta.name)} 기록 불러오기`
                : `${escapeHtml(meta.name)} 연동하기`}
          </button>
          <button type="button" class="rgsync-hub-btn" data-rgsync-action="open-file" title="GPX/TCX/CSV 파일">
            파일
          </button>
        </div>
        <input type="file" id="rgsync-home-file-input" accept=".gpx,.tcx,.csv,application/gpx+xml,text/xml,text/csv" style="display:none" />
      </div>
    `;

    bindSlotEvents(slot);
  }

  function renderGearSync() {
    const slot = document.getElementById('slot-gear-sync');
    if (!slot) return;
    const RG = getRG();
    const syncState = ensureSyncState();
    const native = isNativeEnv();
    const bridge = getNativeBridge();
    const os = detectClientOs();
    const gpxFolderLinked = Boolean(native && os === 'android' && bridge && typeof bridge.hasGpxFolder === 'function' && bridge.hasGpxFolder());
    const installedMap = (nativeStatus && nativeStatus.installedApps) || {};
    const permGranted = Boolean(nativeStatus && (nativeStatus.permissionsGranted || nativeStatus.authorized));
    const connected = hasAnyConnectedPlatform(syncState);
    const workouts = (RG && RG.state && Array.isArray(RG.state.workouts)) ? RG.state.workouts : [];
    const orderedPlatforms = getOrderedPlatforms();
    const activeMeta = getPlatformMeta(selectedPlatform);

    const statusBadgeText = connected
      ? (syncState && syncState.lastSyncAt ? formatRelativeTime(syncState.lastSyncAt) : '연결됨')
      : '미연동';

    const heroSub = os === 'ios'
      ? 'Apple 건강(HealthKit)과 연결하면 내 러닝 거리·페이스·심박·GPS 경로가 자동으로 동기화됩니다.'
      : os === 'android'
        ? 'Health Connect와 연결하면 거리·시간·페이스·심박·케이던스·GPS 경로를 불러옵니다. (GPS 자동 수신은 헬스 커넥트 → 꿀런 → 운동 경로 "항상 허용" 필요)'
        : '아이폰(Apple 건강) · 안드로이드(Health Connect) 워치 및 러닝 앱 기록을 한곳에서 연동합니다.';
    const pendingRouteWorkout = workouts.find((w) => w && w.routeNeedsConsent && w.hcSessionId && !w.hasGps);

    slot.innerHTML = `
      <div class="rgsync-hub-stack">
        <!-- 멀티플랫폼 통합 연동 카드 (iOS · Android 중립) -->
        <div class="rgsync-hub-hero">
          <div class="rgsync-hero-top-row">
            <span class="rgsync-direct-badge" style="${connected ? '' : 'background:rgba(255,255,255,0.12);color:#E5E7EB;border-color:rgba(255,255,255,0.2);'}">
              <span>${connected ? '●' : '○'}</span>
              <span>${escapeHtml(statusBadgeText)}</span>
            </span>
            <span class="rgsync-env-pill">
              ${os === 'ios' ? 'Apple 건강' : os === 'android' ? 'Health Connect' : 'iOS · Android'}
            </span>
          </div>

          <h3 class="rgsync-samsung-title">워치 · 헬스 앱 실시간 연동</h3>
          <p class="rgsync-samsung-desc">${escapeHtml(heroSub)}</p>

          <div class="rgsync-samsung-actions">
            <button type="button" class="rgsync-hub-primary" data-rgsync-sync-plat="${escapeHtml(activeMeta.id)}" ${isSyncing ? 'disabled' : ''}>
              ${isSyncing
                ? '기록 불러오는 중...'
                : native
                  ? (permGranted ? `${escapeHtml(activeMeta.name)} 최근 기록 불러오기` : `${escapeHtml(activeMeta.name)} 권한 허용 & 연결`)
                  : `${escapeHtml(activeMeta.name)} 기록 연결`}
            </button>

            ${native && pendingRouteWorkout ? `
              <button type="button" class="rgsync-samsung-sec" style="height:40px;background:rgba(16,185,129,0.22);border-color:rgba(110,231,183,0.45);color:#A7F3D0;font-weight:800;" data-rgsync-route-id="${escapeHtml(pendingRouteWorkout.hcSessionId)}">
                최근 기록 GPS 경로 1탭 불러오기 (GPX 다운로드 불필요)
              </button>
            ` : ''}

            ${native ? `
              <details class="st-accordion" style="margin-top:8px;border-top-color:var(--rg-dark-outline);">
                <summary class="st-accordion-summary" style="color:#CBD5E1;font-size:13px;">
                  <span>권한 · GPX 폴더 설정</span>
                  <svg class="st-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg>
                </summary>
                <div class="st-accordion-body">
                  <div class="rgsync-samsung-sub-row">
                    <button type="button" class="rgsync-samsung-sec" data-rgsync-action="open-hc-settings">
                      ${os === 'ios' ? 'Apple 건강 설정' : '헬스 커넥트 설정'}
                    </button>
                    <button type="button" class="rgsync-samsung-sec" data-rgsync-action="request-perms">
                      권한 다시 확인
                    </button>
                  </div>
                  ${os === 'android' ? `
                    <div class="rgsync-samsung-sub-row" style="grid-template-columns:${gpxFolderLinked ? '1.35fr 0.65fr' : '1fr'};">
                      <button type="button" class="rgsync-samsung-sec" data-rgsync-action="${gpxFolderLinked ? 'scan-gpx-folder' : 'pick-gpx-folder'}">
                        ${gpxFolderLinked ? 'GPX 폴더 연결됨 · 스캔' : '삼성헬스 GPX 폴더 연결'}
                      </button>
                      ${gpxFolderLinked ? `
                        <button type="button" class="rgsync-samsung-sec" data-rgsync-action="pick-gpx-folder">
                          폴더 변경
                        </button>
                      ` : ''}
                    </div>
                  ` : ''}
                </div>
              </details>
            ` : ''}
          </div>
        </div>

        <!-- 5대 플랫폼 동등 선택 (애플건강 · 삼성헬스 · 가민 · NRC · 스트라바) -->
        <div class="rg-card">
          <div class="rg-section-head">
            <div>
              <h3 class="rg-section-title">지원 워치 · 러닝 앱</h3>
              <p class="rg-section-sub">사용 중인 앱을 선택해 기록을 가져오세요</p>
            </div>
            <span class="rg-badge">5개 앱 지원</span>
          </div>

          <div class="rgsync-list-clean">
            ${orderedPlatforms.map((p) => {
              const isConnected = Boolean(syncState && syncState.connected && syncState.connected[p.id]);
              const isInstalled = Boolean(installedMap[p.id]);
              const isSelected = p.id === selectedPlatform;
              const showGuide = openGuideId === p.id;
              const tagLabel = isConnected ? '연동됨' : (isInstalled ? '설치됨' : '미연동');
              return `
                <div class="rgsync-plat-row ${isSelected ? 'is-selected' : ''}" data-rgsync-card="${p.id}">
                  <div class="rgsync-plat-row-main">
                    <div class="rgsync-plat-icon" style="background:${p.color}14;color:${p.color};">${p.icon}</div>
                    <div style="min-width:0;flex:1;">
                      <div style="display:flex;align-items:center;gap:6px;">
                        <p class="rgsync-plat-name" style="margin:0;">${escapeHtml(p.name)}</p>
                        ${isConnected ? '<span class="rgsync-status-tag is-on">연동됨</span>' : ''}
                      </div>
                      <p class="rgsync-plat-sub" style="margin:2px 0 0;">${escapeHtml(p.sub)}${!isConnected ? ' · ' + tagLabel : ''}</p>
                    </div>
                    <button type="button" class="rgsync-plat-btn" style="flex:none;padding:7px 12px;" data-rgsync-sync-plat="${p.id}" ${isSyncing ? 'disabled' : ''}>
                      ${isSyncing && isSelected ? '연동 중' : (isConnected ? '동기화' : '연결하기')}
                    </button>
                  </div>
                  ${showGuide ? `<div class="rgsync-guide-box" style="margin-top:8px;">${escapeHtml(p.guide)}</div>` : ''}
                </div>
              `;
            }).join('')}
          </div>
        </div>

        <!-- 보조: GPX / TCX / CSV 파일 가져오기 -->
        <div class="rg-card">
          <div class="rgsync-collapse-head" data-rgsync-action="toggle-file-drawer">
            <div>
              <h3 class="rg-section-title" style="font-size:14.5px;">GPX · TCX · CSV 파일 가져오기</h3>
              <p class="rg-section-sub">기록 파일을 직접 불러올 수 있어요</p>
            </div>
            <span class="rg-badge">${fileDrawerOpen ? '접기' : '열기'}</span>
          </div>

          ${fileDrawerOpen ? `
            <div class="rgsync-dropzone" id="rgsync-dropzone" data-rgsync-action="open-gear-file">
              <p class="rgsync-drop-title">GPX / TCX / CSV 파일 선택</p>
              <p class="rgsync-drop-sub">거리 · 구간 페이스 · 심박 · 케이던스 · 고도 · GPS 경로 자동 분석</p>
              <div class="rgsync-row-gap" style="justify-content:center;">
                <button type="button" class="rg-btn rg-btn-primary rg-btn-sm" data-rgsync-action="open-gear-file">
                  파일 선택하기
                </button>
              </div>
            </div>
            <input type="file" id="rgsync-gear-file-input" accept=".gpx,.tcx,.csv,application/gpx+xml,text/xml,text/csv" style="display:none" />
          ` : ''}
        </div>

        <!-- 접이식: 불러온 내 러닝 기록 -->
        <div class="rg-card">
          <div class="rgsync-collapse-head" data-rgsync-action="toggle-workouts-drawer">
            <div>
              <h3 class="rg-section-title" style="font-size:14.5px;">내 러닝 기록 관리</h3>
              <p class="rg-section-sub">잘못 기록된 운동을 수정하거나 삭제할 수 있어요</p>
            </div>
            <span class="rg-badge">${workouts.length}건 · ${workoutsDrawerOpen ? '접기' : '열기'}</span>
          </div>
          ${workoutsDrawerOpen ? `
            <div style="display:flex;flex-direction:column;gap:8px;margin-top:12px;">
              ${workouts.slice(0, 30).map((w) => `
                <div class="rgsync-recent-item">
                  <div class="rgsync-recent-left">
                    <div class="rgsync-recent-title">${escapeHtml(w.customLabel || w.title || '러닝 기록')}</div>
                    <div class="rgsync-recent-meta">
                      ${escapeHtml(w.date || '')}${w.startTime ? ' ' + escapeHtml(w.startTime) : ''} · ${escapeHtml(w.sourceName || w.source || '동기화')}
                      ${w.gpsTrack && w.gpsTrack.length >= 2 ? ` · GPS ${w.gpsTrack.length}pt` : ''}
                    </div>
                    <div class="st-wk-actions">
                      <button type="button" class="st-wk-btn" data-rgsync-edit-w="${escapeHtml(w.id)}">수정</button>
                      <button type="button" class="st-wk-btn is-danger" data-rgsync-del-w="${escapeHtml(w.id)}">삭제</button>
                      ${w.routeNeedsConsent && w.hcSessionId && native ? `
                        <button type="button" class="st-wk-btn" data-rgsync-route-id="${escapeHtml(w.hcSessionId)}">GPS 경로</button>
                      ` : ''}
                    </div>
                  </div>
                  <div>
                    <div class="rgsync-recent-dist">${Number(w.distance || w.distanceKm || 0).toFixed(2)} km</div>
                    <div class="rgsync-recent-pace">${escapeHtml(w.avgPace || w.pace || formatPace(w.avgPaceSec))}/km${w.avgHr ? ` · ${w.avgHr}bpm` : ''}</div>
                  </div>
                </div>
              `).join('') || `<p class="rg-section-sub" style="text-align:center;padding:14px 0;">아직 불러온 러닝 기록이 없어요.</p>`}
              ${workouts.length > 30 ? `<p class="rg-section-sub" style="text-align:center;margin-top:4px;">최근 30건 표시 중</p>` : ''}
            </div>
          ` : ''}
        </div>

        <!-- 접이식: 백업 · 업데이트 · 앱 관리 -->
        <div class="rg-card">
          <div class="rgsync-collapse-head" data-rgsync-action="toggle-advanced-drawer">
            <div>
              <h3 class="rg-section-title" style="font-size:14.5px;">데이터 백업 · 앱 업데이트</h3>
              <p class="rg-section-sub">JSON 백업/복원 및 버전 관리 (v${escapeHtml((otaStatus && otaStatus.appliedVersionName) || '2.2.0')})</p>
            </div>
            <span class="rg-badge">${advancedDrawerOpen ? '접기' : '열기'}</span>
          </div>

          ${advancedDrawerOpen ? `
            <div style="display:flex;flex-direction:column;gap:12px;margin-top:12px;">
              <div class="rgsync-btn-pair">
                <button type="button" class="rg-btn rg-btn-primary rg-btn-sm" data-rgsync-action="export-backup" style="height:40px;">
                  백업 저장
                </button>
                <button type="button" class="rg-btn rg-btn-secondary rg-btn-sm" data-rgsync-action="import-backup" style="height:40px;">
                  백업 복원
                </button>
              </div>
              <input type="file" id="rgsync-backup-file-input" accept=".json,application/json" style="display:none" />

              ${native ? `
                <div class="rgsync-btn-pair">
                  <button type="button" class="rg-btn rg-btn-secondary rg-btn-sm" data-rgsync-action="check-ota-now" style="height:38px;">
                    업데이트 확인
                  </button>
                  <button type="button" class="rg-btn rg-btn-ghost rg-btn-sm" data-rgsync-action="rollback-ota" style="height:38px;">
                    기본 버전 복구
                  </button>
                </div>
                <button type="button" class="rg-btn rg-btn-ghost rg-btn-sm" data-rgsync-action="copy-hc-debug" style="height:36px;width:100%;font-size:12px;">
                  최신 기록 삼성헬스 진단 정보 복사
                </button>
                ${otaStatus && otaStatus.lastResult ? `<p class="rg-section-sub">${escapeHtml(otaStatus.lastResult)}</p>` : ''}
                <div>
                  <div class="rgsync-collapse-head" data-rgsync-action="toggle-ota-drawer">
                    <span style="font-size:11.5px;font-weight:700;color:var(--rg-muted);">업데이트 주소 설정</span>
                    <span style="font-size:11px;font-weight:700;color:var(--rg-primary);">${otaDrawerOpen ? '접기' : '열기'}</span>
                  </div>
                  ${otaDrawerOpen ? `
                    <div class="rgsync-row-gap" style="margin-top:6px;">
                      <input type="url" class="rg-input" id="rgsync-ota-url" placeholder="https://.../ota-manifest.json" value="${escapeHtml((otaStatus && otaStatus.manifestOverride) || '')}" style="height:38px;font-size:12px;" />
                      <button type="button" class="rg-btn rg-btn-primary rg-btn-sm" data-rgsync-action="save-ota-url" style="height:38px;flex-shrink:0;">적용</button>
                    </div>
                  ` : ''}
                </div>
              ` : ''}
            </div>
          ` : ''}
        </div>

        <!-- 개인정보처리방침 · 건강 데이터 안내 푸터 -->
        <div style="text-align:center;padding:4px 0 8px;">
          <button type="button" data-rgsync-action="open-privacy" style="background:none;border:0;color:var(--rg-muted,#6B7280);font-size:12px;font-weight:600;text-decoration:underline;cursor:pointer;">
            개인정보처리방침 · 건강 데이터 안내
          </button>
        </div>
      </div>
    `;

    bindSlotEvents(slot);
  }

  function bindSlotEvents(root) {
    root.querySelectorAll('[data-rgsync-select]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedPlatform = btn.getAttribute('data-rgsync-select');
        const syncState = ensureSyncState();
        if (syncState) syncState.activePlatform = selectedPlatform;
        renderHomeSync();
      });
    });

    root.querySelectorAll('[data-rgsync-sync-plat]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const platId = btn.getAttribute('data-rgsync-sync-plat');
        runRealtimeSync(platId);
      });
    });

    root.querySelectorAll('[data-rgsync-guide]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.getAttribute('data-rgsync-guide');
        openGuideId = openGuideId === id ? null : id;
        renderGearSync();
      });
    });

    root.querySelectorAll('[data-rgsync-card]').forEach((card) => {
      card.addEventListener('click', () => {
        selectedPlatform = card.getAttribute('data-rgsync-card');
        const syncState = ensureSyncState();
        if (syncState) syncState.activePlatform = selectedPlatform;
        render();
      });
    });

    root.querySelectorAll('[data-rgsync-route-id]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        requestExerciseRoute(btn.getAttribute('data-rgsync-route-id'));
      });
    });

    root.querySelectorAll('[data-rgsync-edit-w]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const RG = getRG();
        if (RG && typeof RG.openWorkoutEditModal === 'function') {
          RG.openWorkoutEditModal(btn.getAttribute('data-rgsync-edit-w'));
        }
      });
    });

    root.querySelectorAll('[data-rgsync-del-w]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const RG = getRG();
        if (RG && typeof RG.deleteWorkout === 'function') {
          RG.deleteWorkout(btn.getAttribute('data-rgsync-del-w'));
        }
      });
    });

    root.querySelectorAll('[data-rgsync-action]').forEach((el) => {
      el.addEventListener('click', (e) => {
        const action = el.getAttribute('data-rgsync-action');
        const bridge = getNativeBridge();

        if (action === 'sync-now') {
          e.stopPropagation();
          runRealtimeSync(selectedPlatform);
        } else if (action === 'goto-hub') {
          const RG = getRG();
          if (RG && typeof RG.navigate === 'function') RG.navigate('gear', 'sync');
        } else if (action === 'toggle-file-drawer') {
          fileDrawerOpen = !fileDrawerOpen;
          renderGearSync();
        } else if (action === 'toggle-workouts-drawer') {
          workoutsDrawerOpen = !workoutsDrawerOpen;
          renderGearSync();
        } else if (action === 'toggle-advanced-drawer') {
          advancedDrawerOpen = !advancedDrawerOpen;
          renderGearSync();
        } else if (action === 'open-privacy') {
          const RG = getRG();
          if (RG && typeof RG.openPrivacyModal === 'function') {
            RG.openPrivacyModal({ requireConsent: false });
          }
        } else if (action === 'request-perms') {
          const RG = getRG();
          const goPerms = () => {
            if (bridge && typeof bridge.requestHealthPermissions === 'function') {
              bridge.requestHealthPermissions();
            }
          };
          if (RG && typeof RG.ensureHealthConsent === 'function') {
            RG.ensureHealthConsent(goPerms);
          } else {
            goPerms();
          }
        } else if (action === 'open-hc-settings') {
          if (bridge && typeof bridge.openHealthConnectSettings === 'function') {
            bridge.openHealthConnectSettings();
          }
        } else if (action === 'pick-gpx-folder') {
          if (bridge && typeof bridge.pickGpxFolder === 'function') {
            bridge.pickGpxFolder();
          }
        } else if (action === 'scan-gpx-folder') {
          if (bridge && typeof bridge.scanGpxFolderNow === 'function') {
            bridge.scanGpxFolderNow();
          }
        } else if (action === 'open-file') {
          const inp = root.querySelector('#rgsync-home-file-input');
          if (inp) {
            inp.value = '';
            inp.click();
          } else if (bridge && typeof bridge.openWorkoutFilePicker === 'function') {
            bridge.openWorkoutFilePicker();
          }
        } else if (action === 'open-gear-file') {
          e.stopPropagation();
          const inp = root.querySelector('#rgsync-gear-file-input');
          if (inp) {
            inp.value = '';
            inp.click();
          } else if (bridge && typeof bridge.openWorkoutFilePicker === 'function') {
            bridge.openWorkoutFilePicker();
          }
        } else if (action === 'export-backup') {
          exportAppBackup();
        } else if (action === 'import-backup') {
          if (bridge && typeof bridge.openStateRestorePicker === 'function') {
            bridge.openStateRestorePicker();
          } else {
            const bInp = root.querySelector('#rgsync-backup-file-input');
            if (bInp) bInp.click();
          }
        } else if (action === 'toggle-ota-drawer') {
          otaDrawerOpen = !otaDrawerOpen;
          renderGearSync();
        } else if (action === 'check-ota-now') {
          const RG = getRG();
          if (bridge && typeof bridge.checkOtaUpdateNow === 'function') {
            bridge.checkOtaUpdateNow();
            if (RG && RG.toast) RG.toast('최신 자동 업데이트를 확인하고 있어요...');
          } else {
            if (RG && RG.toast) RG.toast('이미 최신 버전입니다');
          }
        } else if (action === 'rollback-ota') {
          const RG = getRG();
          if (bridge && typeof bridge.rollbackToBundled === 'function') {
            bridge.rollbackToBundled();
          } else {
            otaBannerData = null;
            renderOtaBanner();
            if (RG && RG.toast) RG.toast('초기 내장 버전 상태입니다');
          }
        } else if (action === 'copy-hc-debug') {
          const RG = getRG();
          const list = (RG && RG.state && Array.isArray(RG.state.workouts)) ? RG.state.workouts.slice(0, 3) : [];
          const summary = list.map((w) => ({
            date: w.date,
            time: w.startTime,
            dist: w.distance,
            dur: w.durationText,
            durSec: w.durationSec,
            pace: w.avgPace,
            hr: w.avgHr,
            cad: w.cadence,
            kcal: w.calories,
            ele: w.elevationGain,
            hcDebug: w.hcDebug || null
          }));
          const text = JSON.stringify(summary, null, 2);
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(() => {
              if (RG && RG.toast) RG.toast('최신 3건 삼성헬스 진단 정보를 복사했어요!');
            }).catch(() => {
              window.prompt('진단 정보를 복사해 주세요:', text);
            });
          } else {
            window.prompt('진단 정보를 복사해 주세요:', text);
          }
        } else if (action === 'save-ota-url') {
          const urlEl = root.querySelector('#rgsync-ota-url');
          const RG = getRG();
          if (urlEl && bridge && typeof bridge.setOtaUrl === 'function') {
            const ok = bridge.setOtaUrl(urlEl.value.trim());
            if (RG && RG.toast) {
              RG.toast(ok ? '업데이트 주소를 저장했어요!' : 'https:// 로 시작하는 주소만 입력할 수 있어요.');
            }
          }
        }
      });
    });

    root.querySelectorAll('input[type="file"]').forEach((inp) => {
      inp.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        if (file) {
          if (inp.id === 'rgsync-backup-file-input') {
            const reader = new FileReader();
            reader.onload = () => restoreAppBackupJson(String(reader.result || ''));
            reader.readAsText(file, 'UTF-8');
          } else {
            handleFileUpload(file);
          }
        }
        e.target.value = '';
      });
    });

    const dropzone = root.querySelector('#rgsync-dropzone');
    if (dropzone) {
      dropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropzone.classList.add('is-drag');
      });
      dropzone.addEventListener('dragleave', () => {
        dropzone.classList.remove('is-drag');
      });
      dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzone.classList.remove('is-drag');
        const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (file) handleFileUpload(file);
      });
    }
  }

  // ------------------------------------------------------------------------
  // Module Lifecycle
  // ------------------------------------------------------------------------
  function init() {
    injectStyles();
    ensureSyncState();

    const bridge = getNativeBridge();
    if (bridge && typeof bridge.getHealthConnectStatusJson === 'function') {
      try {
        nativeStatus = JSON.parse(bridge.getHealthConnectStatusJson());
      } catch (_) {}
    }
    if (bridge && typeof bridge.getOtaStatusJson === 'function') {
      try {
        otaStatus = JSON.parse(bridge.getOtaStatusJson());
      } catch (_) {}
    }

    window.addEventListener('rg:state-changed', (e) => {
      if (!e.detail || e.detail.source !== MODULE_NAME) render();
    });
    window.addEventListener('rg:tab-changed', () => render());
  }

  function render() {
    renderHomeSync();
    renderGearSync();
  }

  window.RGSyncEngine = {
    parseGPX,
    parseTCX,
    parseCSV,
    parseWorkoutFileContent,
    commitSyncedWorkout,
    runRealtimeSync,
    syncDateOfficialStats,
    syncYearRuns,
    pickSamsungExportFolder,
    requestExerciseRoute
  };

  function register() {
    if (window.RG && typeof window.RG.registerModule === 'function') {
      window.RG.registerModule(MODULE_NAME, { init, render });
    }
  }

  if (window.RG && typeof window.RG.registerModule === 'function') {
    register();
  } else {
    document.addEventListener('DOMContentLoaded', register);
  }
})();
