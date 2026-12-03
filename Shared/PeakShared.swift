//
//  PeakShared.swift
//  Compiled into BOTH the PeakTalk app and the widgets extension.
//

import AppIntents
import ActivityKit
import Foundation

enum PeakShared {
    /// Must match the App Group in project.yml (both targets).
    static let groupID = "group.org.monklabs.rigs"
    static let snapshotKey = "peakSnapshot"
}

/// Data shared by the app and widget extension for the Peak Pro Live Activity.
struct PeakSessionAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var currentTemperature: Int
        var targetTemperature: Int
        var secondsRemaining: Int
        var progress: Double
        var status: String
    }

    var profileName: String
}

/// The latest Peak Pro readings, saved by the app for the widgets to show.
struct PeakSnapshot: Codable, Equatable {
    var batteryPercent: Int?
    var isCharging: Bool
    var bowlFahrenheit: Double?
    var targetFahrenheit: Double?
    var stateName: String
    var isHeating: Bool
    var secondsRemaining: Int?
    var profileName: String
    var updatedAt: Date
    var activeProfileSlot: Int?
    var profiles: [PeakProfileSummary]?

    static let sample = PeakSnapshot(
        batteryPercent: 82, isCharging: false, bowlFahrenheit: 74, targetFahrenheit: nil,
        stateName: "Ready", isHeating: false, secondsRemaining: nil,
        profileName: "High Flavor", updatedAt: Date(), activeProfileSlot: 0,
        profiles: [
            PeakProfileSummary(slot: 0, name: "High Flavor", fahrenheit: 490),
            PeakProfileSummary(slot: 1, name: "Balanced", fahrenheit: 510),
            PeakProfileSummary(slot: 2, name: "Strong Vapor", fahrenheit: 530),
            PeakProfileSummary(slot: 3, name: "Most Vapor", fahrenheit: 550)
        ]
    )
}

struct PeakProfileSummary: Codable, Equatable, Identifiable {
    var slot: Int
    var name: String
    var fahrenheit: Int?
    var id: Int { slot }
}

enum PeakStore {
    static func save(_ snapshot: PeakSnapshot) {
        guard let defaults = UserDefaults(suiteName: PeakShared.groupID),
              let data = try? JSONEncoder().encode(snapshot) else { return }
        defaults.set(data, forKey: PeakShared.snapshotKey)
    }

    static func load() -> PeakSnapshot? {
        guard let defaults = UserDefaults(suiteName: PeakShared.groupID),
              let data = defaults.data(forKey: PeakShared.snapshotKey) else { return nil }
        return try? JSONDecoder().decode(PeakSnapshot.self, from: data)
    }
}

// MARK: - Intents used by the Control Center / Lock Screen buttons
// They open the app, and the app does the Bluetooth work (PeakTalkRunner).

struct ControlStartIntent: AppIntent {
    static let title: LocalizedStringResource = "Start Heat Cycle"
    static let isDiscoverable: Bool = false
    static let openAppWhenRun: Bool = true

    @Parameter(title: "Profile", default: 0)
    var slot: Int

    init() {}
    init(slot: Int) { self.slot = slot }

    func perform() async throws -> some IntentResult {
        try await PeakTalkRunner.start(slot: slot)
        return .result()
    }
}

struct ControlBoostIntent: AppIntent {
    static let title: LocalizedStringResource = "Boost"
    static let isDiscoverable: Bool = false
    static let openAppWhenRun: Bool = true

    func perform() async throws -> some IntentResult {
        try await PeakTalkRunner.boost()
        return .result()
    }
}

struct ControlStopIntent: AppIntent {
    static let title: LocalizedStringResource = "Stop Heating"
    static let isDiscoverable: Bool = false
    static let openAppWhenRun: Bool = true

    func perform() async throws -> some IntentResult {
        try await PeakTalkRunner.stop()
        return .result()
    }
}

struct ControlTemperatureIntent: AppIntent {
    static let title: LocalizedStringResource = "Adjust Profile Temperature"
    static let isDiscoverable: Bool = false
    static let openAppWhenRun: Bool = true

    @Parameter(title: "Change", default: 5)
    var delta: Int

    init() {}
    init(delta: Int) { self.delta = delta }

    func perform() async throws -> some IntentResult {
        try await PeakTalkRunner.adjustTemperature(by: delta)
        return .result()
    }
}
