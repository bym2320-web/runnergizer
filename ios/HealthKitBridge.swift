import CoreLocation
import Foundation
import HealthKit
import WebKit

/// 러너자이져(RUNNERGIZER) iOS Apple HealthKit <-> WKWebView 브릿지
/// JS 측에서 `window.webkit.messageHandlers.RunnergizerNative.postMessage({ action, platform })`
/// 또는 자동 주입된 `window.RunnergizerNative` 객체를 통해 호출합니다.
final class HealthKitBridge: NSObject, WKScriptMessageHandler {

    static let handlerName = "RunnergizerNative"

    private let healthStore = HKHealthStore()
    private weak var webView: WKWebView?

    init(webView: WKWebView) {
        self.webView = webView
        super.init()
    }

    /// iOS WKWebView에 Android와 동일한 window.RunnergizerNative API를 노출하는 주입 스크립트
    static func makeBridgeUserScript() -> WKUserScript {
        let js = """
        (function () {
          if (window.RunnergizerNative) return;
          const post = (payload) => {
            try {
              window.webkit.messageHandlers.RunnergizerNative.postMessage(payload);
            } catch (e) {
              console.warn('[Runnergizer iOS Bridge]', e);
            }
          };
          window.RunnergizerNative = {
            isNativeAndroid: () => false,
            isNativeIOS: () => true,
            getPlatform: () => 'ios',
            getAppVersion: () => '2.1.0',
            getHealthConnectStatusJson: () => JSON.stringify({
              platform: 'ios',
              healthKitAvailable: true,
              installedApps: { apple: true, nrc: true, strava: true, garmin: true }
            }),
            requestHealthPermissions: () => post({ action: 'requestPermissions' }),
            openHealthConnectSettings: () => post({ action: 'openHealthSettings' }),
            syncTodayRuns: (platform) => {
              post({ action: 'syncTodayRuns', platform: platform || 'apple' });
              return JSON.stringify({ ok: true, async: true, platform: platform || 'apple' });
            },
            openPartnerApp: (appId) => {
              post({ action: 'openPartnerApp', appId: appId });
              return true;
            },
            showToast: (msg) => post({ action: 'toast', message: String(msg || '') })
          };
        })();
        """
        return WKUserScript(source: js, injectionTime: .atDocumentStart, forForMainFrameOnly: true)
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == Self.handlerName,
              let body = message.body as? [String: Any],
              let action = body["action"] as? String else { return }

        switch action {
        case "requestPermissions":
            requestAuthorization { [weak self] granted, errorMessage in
                self?.sendStatusToWeb(authorized: granted, error: errorMessage)
            }
        case "syncTodayRuns":
            let platform = (body["platform"] as? String) ?? "apple"
            fetchLatestRunningWorkout(platform: platform)
        case "openHealthSettings":
            if let url = URL(string: "x-apple-health://") {
                DispatchQueue.main.async {
                    UIApplication.shared.open(url, options: [:], completionHandler: nil)
                }
            }
        case "openPartnerApp":
            if let appId = body["appId"] as? String {
                openPartnerApp(appId: appId)
            }
        default:
            break
        }
    }

    func requestAuthorization(completion: @escaping (Bool, String?) -> Void) {
        guard HKHealthStore.isHealthDataAvailable() else {
            completion(false, "이 기기에서는 Apple 건강(HealthKit)을 사용할 수 없습니다.")
            return
        }

        var readTypes = Set<HKObjectType>([
            HKObjectType.workoutType(),
            HKSeriesType.workoutRoute()
        ])
        let quantityIds: [HKQuantityTypeIdentifier] = [
            .distanceWalkingRunning,
            .heartRate,
            .activeEnergyBurned,
            .runningSpeed,
            .stepCount
        ]
        for id in quantityIds {
            if let qt = HKObjectType.quantityType(forIdentifier: id) {
                readTypes.insert(qt)
            }
        }

        healthStore.requestAuthorization(toShare: nil, read: readTypes) { success, error in
            completion(success, error?.localizedDescription)
        }
    }

    private func fetchLatestRunningWorkout(platform: String) {
        guard HKHealthStore.isHealthDataAvailable() else {
            dispatchSyncError("Apple 건강(HealthKit)을 사용할 수 없습니다.")
            return
        }

        let startWindow = Calendar.current.date(byAdding: .day, value: -30, to: Date()) ?? Date.distantPast
        let datePred = HKQuery.predicateForSamples(withStart: startWindow, end: Date(), options: .strictStartDate)
        let typePred = HKQuery.predicateForWorkouts(with: .running)
        let predicate = NSCompoundPredicate(andPredicateWithSubpredicates: [typePred, datePred])
        let sort = NSSortDescriptor(key: HKSampleSortIdentifierEndDate, ascending: false)

        let query = HKSampleQuery(
            sampleType: HKObjectType.workoutType(),
            predicate: predicate,
            limit: 20,
            sortDescriptors: [sort]
        ) { [weak self] _, samples, error in
            guard let self = self else { return }
            if let error = error {
                self.dispatchSyncError(error.localizedDescription)
                return
            }
            let workouts = (samples as? [HKWorkout]) ?? []
            if workouts.isEmpty {
                self.dispatchSyncError("최근 30일간 Apple 건강 러닝 기록이 없습니다.")
                return
            }

            let outerGroup = DispatchGroup()
            var built: [(Date, [String: Any])] = []
            let lock = NSLock()

            for workout in workouts {
                outerGroup.enter()
                self.buildWorkoutDictionary(workout: workout, platform: platform) { dict in
                    lock.lock()
                    built.append((workout.startDate, dict))
                    lock.unlock()
                    outerGroup.leave()
                }
            }

            outerGroup.notify(queue: .main) {
                let sorted = built.sorted { $0.0 > $1.0 }.map { $0.1 }
                var payload: [String: Any] = [
                    "ok": true,
                    "native": true,
                    "sessionCount": sorted.count,
                    "workouts": sorted
                ]
                if let first = sorted.first {
                    payload["workout"] = first
                }
                self.dispatchJsonCallback("window.onRunnergizerNativeSync", object: payload)
            }
        }
        healthStore.execute(query)
    }

    private func buildWorkoutDictionary(
        workout: HKWorkout,
        platform: String,
        completion: @escaping ([String: Any]) -> Void
    ) {
        let distanceKm = (workout.totalDistance?.doubleValue(for: .meter()) ?? 0.0) / 1000.0
        let durationSec = max(60, Int(workout.duration))
        let calories = Int(workout.totalEnergyBurned?.doubleValue(for: .kilocalorie()) ?? (distanceKm * 65.0))
        let avgPaceSec = distanceKm > 0.05 ? Int(Double(durationSec) / distanceKm) : 330

        fetchHeartRateSamplesAndRoute(for: workout) { hrSamples, locations in
            let avgHr = hrSamples.isEmpty ? 0 : Int((hrSamples.map { $0.1 }.reduce(0, +) / Double(hrSamples.count)).rounded())
            let maxHr = hrSamples.isEmpty ? 0 : Int((hrSamples.map { $0.1 }.max() ?? 0).rounded())

            var eleGain = 0.0
            var gpsTrack: [[String: Any]] = []
            var splits: [[String: Any]] = []

            if locations.count >= 2 {
                var cumM = 0.0
                var nextKm = 1
                var splitStartTime = locations.first!.timestamp
                var splitStartAlt = locations.first!.altitude
                var lastAlt = locations.first!.altitude

                for i in 1..<locations.count {
                    let prev = locations[i - 1]
                    let curr = locations[i]
                    let segM = curr.distance(from: prev)
                    if segM < 500.0 { cumM += segM }
                    let diffAlt = curr.altitude - lastAlt
                    if diffAlt > 0.6 && diffAlt < 25.0 { eleGain += diffAlt }
                    lastAlt = curr.altitude

                    while cumM >= Double(nextKm * 1000) && nextKm <= 60 {
                        let dt = max(150, min(960, Int(curr.timestamp.timeIntervalSince(splitStartTime).rounded())))
                        let hr = self.avgHrInRange(hrSamples, start: splitStartTime, end: curr.timestamp, fallback: avgHr)
                        splits.append([
                            "km": nextKm,
                            "paceSec": dt,
                            "hr": hr,
                            "eleDiff": Int((curr.altitude - splitStartAlt).rounded())
                        ])
                        splitStartTime = curr.timestamp
                        splitStartAlt = curr.altitude
                        nextKm += 1
                    }
                }

                let maxPts = 320
                let step = locations.count > maxPts ? Double(locations.count - 1) / Double(maxPts - 1) : 1.0
                let count = min(maxPts, locations.count)
                for idx in 0..<count {
                    let loc = locations[min(locations.count - 1, Int((Double(idx) * step).rounded()))]
                    let hr = self.nearestHr(hrSamples, target: loc.timestamp, fallback: avgHr)
                    var item: [String: Any] = [
                        "lat": (loc.coordinate.latitude * 1_000_000).rounded() / 1_000_000,
                        "lng": (loc.coordinate.longitude * 1_000_000).rounded() / 1_000_000,
                        "ele": (loc.altitude * 10).rounded() / 10,
                        "t": max(0, Int(loc.timestamp.timeIntervalSince(workout.startDate)))
                    ]
                    if hr > 0 { item["hr"] = hr }
                    gpsTrack.append(item)
                }
            }

            if splits.isEmpty && distanceKm >= 0.5 {
                let fullKms = max(1, min(50, Int(distanceKm)))
                let segSec = Double(durationSec) / Double(fullKms)
                for km in 1...fullKms {
                    let sT = workout.startDate.addingTimeInterval(Double(km - 1) * segSec)
                    let eT = workout.startDate.addingTimeInterval(Double(km) * segSec)
                    let hr = self.avgHrInRange(hrSamples, start: sT, end: eT, fallback: avgHr)
                    splits.append(["km": km, "paceSec": avgPaceSec, "hr": hr, "eleDiff": 0])
                }
            }

            let dfDate = DateFormatter()
            dfDate.dateFormat = "yyyy-MM-dd"
            let dfTime = DateFormatter()
            dfTime.dateFormat = "HH:mm"
            let hour = Calendar.current.component(.hour, from: workout.startDate)
            let period = hour < 11 ? "오전" : (hour < 17 ? "오후" : "야간")

            completion([
                "id": "hk_\(Int(workout.endDate.timeIntervalSince1970 * 1000))",
                "date": dfDate.string(from: workout.startDate),
                "startTime": dfTime.string(from: workout.startDate),
                "time": dfTime.string(from: workout.startDate),
                "title": "\(period) 야외 러닝",
                "location": gpsTrack.count >= 2 ? "GPS 야외 코스" : "Apple 건강",
                "source": platform,
                "sourceName": "애플건강",
                "distance": (distanceKm * 100).rounded() / 100,
                "distanceKm": (distanceKm * 100).rounded() / 100,
                "durationSec": durationSec,
                "avgPaceSec": avgPaceSec,
                "avgHr": avgHr,
                "maxHr": maxHr,
                "cadence": 0,
                "elevationGain": Int(eleGain.rounded()),
                "calories": calories,
                "splits": splits,
                "gpsTrack": gpsTrack
            ])
        }
    }

    private func fetchHeartRateSamplesAndRoute(
        for workout: HKWorkout,
        completion: @escaping ([(Date, Double)], [CLLocation]) -> Void
    ) {
        let group = DispatchGroup()
        var hrSamples: [(Date, Double)] = []
        var locationsList: [CLLocation] = []

        if let hrType = HKObjectType.quantityType(forIdentifier: .heartRate) {
            group.enter()
            let pred = HKQuery.predicateForSamples(withStart: workout.startDate, end: workout.endDate, options: .strictStartDate)
            let sort = NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: true)
            let hrQuery = HKSampleQuery(sampleType: hrType, predicate: pred, limit: HKObjectQueryNoLimit, sortDescriptors: [sort]) { _, samples, _ in
                let unit = HKUnit.count().unitDivided(by: .minute())
                if let qSamples = samples as? [HKQuantitySample] {
                    hrSamples = qSamples.map { ($0.startDate, $0.quantity.doubleValue(for: unit)) }
                }
                group.leave()
            }
            healthStore.execute(hrQuery)
        }

        group.enter()
        let routePred = HKQuery.predicateForObjects(from: workout)
        let routeSampleQuery = HKSampleQuery(
            sampleType: HKSeriesType.workoutRoute(),
            predicate: routePred,
            limit: 1,
            sortDescriptors: nil
        ) { [weak self] _, samples, _ in
            guard let self = self, let route = samples?.first as? HKWorkoutRoute else {
                group.leave()
                return
            }
            let routeQuery = HKWorkoutRouteQuery(route: route) { _, locs, done, _ in
                if let locs = locs { locationsList.append(contentsOf: locs) }
                if done { group.leave() }
            }
            self.healthStore.execute(routeQuery)
        }
        healthStore.execute(routeSampleQuery)

        group.notify(queue: .main) {
            completion(hrSamples, locationsList)
        }
    }

    private func avgHrInRange(_ samples: [(Date, Double)], start: Date, end: Date, fallback: Int) -> Int {
        let filtered = samples.filter { $0.0 >= start && $0.0 <= end }
        if !filtered.isEmpty {
            return Int((filtered.map { $0.1 }.reduce(0, +) / Double(filtered.count)).rounded())
        }
        let mid = Date(timeIntervalSince1970: (start.timeIntervalSince1970 + end.timeIntervalSince1970) / 2.0)
        return nearestHr(samples, target: mid, fallback: fallback)
    }

    private func nearestHr(_ samples: [(Date, Double)], target: Date, fallback: Int) -> Int {
        guard !samples.isEmpty else { return fallback }
        var best = samples[0]
        var bestDiff = abs(best.0.timeIntervalSince(target))
        for s in samples {
            let d = abs(s.0.timeIntervalSince(target))
            if d < bestDiff {
                best = s
                bestDiff = d
            }
        }
        return Int(best.1.rounded())
    }

    private func openPartnerApp(appId: String) {
        let schemes: [String: String] = [
            "apple": "x-apple-health://",
            "strava": "strava://",
            "nrc": "nikerunclub://",
            "garmin": "gcm://"
        ]
        guard let scheme = schemes[appId], let url = URL(string: scheme) else { return }
        DispatchQueue.main.async {
            UIApplication.shared.open(url, options: [:], completionHandler: nil)
        }
    }

    private func sendStatusToWeb(authorized: Bool, error: String?) {
        var payload: [String: Any] = [
            "platform": "ios",
            "healthKitAvailable": HKHealthStore.isHealthDataAvailable(),
            "authorized": authorized
        ]
        if let error = error {
            payload["error"] = error
        }
        dispatchJsonCallback("window.onRunnergizerNativeReady", object: payload)
    }

    private func dispatchSyncError(_ message: String) {
        let payload: [String: Any] = [
            "ok": false,
            "native": true,
            "error": message
        ]
        dispatchJsonCallback("window.onRunnergizerNativeSync", object: payload)
    }

    private func dispatchJsonCallback(_ fnName: String, object: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: object),
              let jsonStr = String(data: data, encoding: .utf8),
              let escapedData = try? JSONSerialization.data(withJSONObject: [jsonStr]),
              let escapedArr = String(data: escapedData, encoding: .utf8) else { return }
        let quoted = String(escapedArr.dropFirst().dropLast())
        DispatchQueue.main.async { [weak self] in
            self?.webView?.evaluateJavaScript("\(fnName) && \(fnName)(\(quoted));", completionHandler: nil)
        }
    }
}
