import Foundation
import Observation

enum SessionDevice: String, Codable, Sendable {
    case peakPro = "Peak Pro"
}

struct SessionRecord: Identifiable, Codable, Equatable, Hashable, Sendable {
    let id: UUID
    let device: SessionDevice
    let deviceName: String
    let profileName: String?
    let startedAt: Date
    var endedAt: Date
    let targetFahrenheit: Double?
    let plannedSeconds: Double?
    var samples: [TemperatureSample]
    var adjustmentCount: Int?
    var startingBatteryPercent: Int?
    var endingBatteryPercent: Int?

    var duration: TimeInterval { max(0, endedAt.timeIntervalSince(startedAt)) }
    var peakFahrenheit: Double? { samples.map(\.fahrenheit).max() }
    var averageFahrenheit: Double? {
        guard !samples.isEmpty else { return nil }
        return samples.reduce(0) { $0 + $1.fahrenheit } / Double(samples.count)
    }
    var batteryUsed: Int? {
        guard let start = startingBatteryPercent, let end = endingBatteryPercent else { return nil }
        return max(0, start - end)
    }

    var coachInsight: String {
        SessionCoach.completedInsight(for: self)
    }
}

enum SessionCoach {
    static func liveInsight(
        currentFahrenheit: Double?,
        targetFahrenheit: Double?,
        adjustmentCount: Int,
        isCoolingDown: Bool
    ) -> String {
        if isCoolingDown {
            return "Cooling down. Let the device return to a safe temperature."
        }
        guard let currentFahrenheit, let targetFahrenheit else {
            return "Watching your temperature and session behavior."
        }
        if currentFahrenheit > targetFahrenheit + 20 {
            return "Running hot. Consider a lower temperature next time."
        }
        if adjustmentCount >= 2 {
            return "Multiple adjustments detected. A different starting profile may feel smoother."
        }
        if currentFahrenheit < targetFahrenheit - 10 {
            return "Heating toward your target."
        }
        return "At target. Your temperature is looking steady."
    }

    static func completedInsight(for session: SessionRecord) -> String {
        let adjustments = session.adjustmentCount ?? 0
        if adjustments >= 2 {
            return "You used Boost \(adjustments) times. Try a slightly stronger starting profile."
        }

        if let target = session.targetFahrenheit {
            let holdingSamples = session.samples.filter { $0.fahrenheit >= target - 10 }
            if !holdingSamples.isEmpty {
                let holdingAverage = holdingSamples.reduce(0) { $0 + $1.fahrenheit } / Double(holdingSamples.count)
                if holdingAverage >= target + 15 {
                    return "This session ran hot. Try 5°C (10°F) lower for smoother flavor."
                }
            }
        }

        if let planned = session.plannedSeconds, session.duration > planned + 10 {
            return "This session ran longer than planned. Try shortening it by about 10 seconds."
        }
        if let planned = session.plannedSeconds, session.duration < planned * 0.75 {
            return "You stopped early. Try the full planned time if you want a more complete session."
        }
        return "Your temperature stayed close to the target. Nice, consistent session."
    }
}

@MainActor @Observable
final class SessionHistoryStore {
    static let shared = SessionHistoryStore()

    private(set) var sessions: [SessionRecord] = []
    @ObservationIgnored private var active: [UUID: SessionRecord] = [:]
    @ObservationIgnored private let defaultsKey = "sessionHistory.v1"
    @ObservationIgnored private let maximumSavedSessions = 250

    private init() {
        load()
    }

    func begin(
        device: SessionDevice,
        deviceName: String,
        profileName: String?,
        targetFahrenheit: Double?,
        plannedSeconds: Double?,
        batteryPercent: Int? = nil
    ) -> UUID {
        let id = UUID()
        let now = Date()
        active[id] = SessionRecord(
            id: id,
            device: device,
            deviceName: deviceName,
            profileName: profileName?.isEmpty == false ? profileName : nil,
            startedAt: now,
            endedAt: now,
            targetFahrenheit: targetFahrenheit,
            plannedSeconds: plannedSeconds,
            samples: [],
            adjustmentCount: 0,
            startingBatteryPercent: batteryPercent,
            endingBatteryPercent: batteryPercent
        )
        return id
    }

    func append(_ sample: TemperatureSample, to id: UUID?) {
        guard let id else { return }
        active[id]?.samples.append(sample)
        active[id]?.endedAt = sample.time
    }

    func recordAdjustment(for id: UUID?) {
        guard let id, var session = active[id] else { return }
        session.adjustmentCount = (session.adjustmentCount ?? 0) + 1
        active[id] = session
    }

    func finish(_ id: UUID?, batteryPercent: Int? = nil) {
        guard let id, var session = active.removeValue(forKey: id) else { return }
        session.endedAt = max(session.endedAt, Date())
        session.endingBatteryPercent = batteryPercent ?? session.endingBatteryPercent
        guard session.duration >= 1 || !session.samples.isEmpty else { return }
        guard let target = session.targetFahrenheit,
              let peak = session.peakFahrenheit,
              peak >= target else { return }
        sessions.insert(session, at: 0)
        if sessions.count > maximumSavedSessions {
            sessions.removeLast(sessions.count - maximumSavedSessions)
        }
        persist()
    }

    func delete(at offsets: IndexSet) {
        sessions.remove(atOffsets: offsets)
        persist()
    }

    func delete(_ session: SessionRecord) {
        sessions.removeAll { $0.id == session.id }
        persist()
    }

    private func load() {
        guard let data = UserDefaults.standard.data(forKey: defaultsKey),
              let saved = try? JSONDecoder().decode([SessionRecord].self, from: data) else { return }
        sessions = saved.sorted { $0.startedAt > $1.startedAt }
    }

    private func persist() {
        guard let data = try? JSONEncoder().encode(sessions) else { return }
        UserDefaults.standard.set(data, forKey: defaultsKey)
    }
}
