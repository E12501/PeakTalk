//
//  PeakProIntents.swift
//  PeakTalk
//
//  Siri and Shortcuts actions for the Peak Pro.
//

import AppIntents
import Foundation
import RigKit

// MARK: - Shared logic

protocol PeakProIntent: AppIntent {}

extension PeakProIntent {
    // iOS 18–25 compatibility. On iOS 26 and later, supportedModes is used.
    static var openAppWhenRun: Bool { true }

    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { [.foreground(.immediate)] }
}

@MainActor
enum PeakProSiri {
    enum Failure: Error, CustomLocalizedStringResourceConvertible {
        case notReady, notSetUp, notFound, customProfileMissing, alreadyHeating, commandFailed

        var localizedStringResource: LocalizedStringResource {
            switch self {
            case .notReady: "Bluetooth isn't ready. Check that Bluetooth is on."
            case .notSetUp: "Open PeakTalk and connect your Peak Pro once first, then try again."
            case .notFound: "I couldn't find your Peak Pro. Wake it up, close the official Puffco app, and try again."
            case .customProfileMissing: "That custom profile is no longer available. Open PeakTalk and choose another one."
            case .alreadyHeating: "Your Peak Pro is already heating."
            case .commandFailed: "The Peak Pro connected, but the command didn't finish. Please try again."
            }
        }
    }

    /// Returns a connected, authenticated Peak Pro, reconnecting if needed.
    static func device() async throws -> PeakProDevice {
        guard let bt = AppModel.shared.bluetooth else { throw Failure.notReady }

        // Wait for Core Bluetooth to power on (up to 5 s).
        var waited = 0
        while !bt.isReady && waited < 50 {
            try await Task.sleep(for: .milliseconds(100))
            waited += 1
        }
        guard bt.isReady else { throw Failure.notReady }

        // Still connected from an earlier command? Use it straight away.
        if let rig = bt.peakPro, rig.connected, rig.state.authenticated { return rig.device }

        // Needs a Peak Pro that was connected once from inside the app.
        guard bt.hasRememberedPeakPro else { throw Failure.notSetUp }

        // Reconnect to the saved Peak Pro. If the app is already doing this
        // by itself, this returns right away and we wait for it below.
        await bt.reconnectRemembered()

        // Wait for the handshake: up to 25 s while a connection attempt is
        // running, but only a short grace period once nothing is connecting.
        waited = 0
        while true {
            if let rig = bt.peakPro, rig.connected, rig.state.authenticated { return rig.device }
            let limit = bt.connecting == nil ? 40 : 250
            if waited >= limit { break }
            try await Task.sleep(for: .milliseconds(100))
            waited += 1
        }
        throw Failure.notFound
    }

    static func start(slot: Int) async throws {
        let peak = try await device()
        let state = await peak.state
        if state.isHeating {
            if state.activeProfile == slot { return }
            throw Failure.alreadyHeating
        }
        do {
            try await peak.setActiveProfile(slot)
            // Give the real rig a moment to apply the profile before sending
            // the heat command. Some Peak Pro firmware needs this pause.
            try await Task.sleep(for: .milliseconds(300))
            try await peak.startSession()

            // Confirm the physical rig actually started. A freshly reconnected
            // Bluetooth link can occasionally miss the first mode command.
            try await Task.sleep(for: .milliseconds(500))
            try await peak.refreshFast()
            if !(await peak.state.isHeating) {
                try await peak.startSession()
                try await Task.sleep(for: .milliseconds(500))
                try await peak.refreshFast()
            }
            guard await peak.state.isHeating else { throw Failure.commandFailed }
        } catch {
            if let failure = error as? Failure { throw failure }
            throw Failure.commandFailed
        }
    }

    static func start(customProfileID: String) async throws {
        guard let profile = CustomProfileCatalog.profile(id: customProfileID) else {
            throw Failure.customProfileMissing
        }
        try await start(customProfile: profile)
    }

    static func start(customProfile: CustomProfile) async throws {
        _ = try await device()
        guard let controller = AppModel.shared.bluetooth?.peakPro else { throw Failure.notFound }
        do {
            try await controller.startCustomForSiri(customProfile)
        } catch {
            if let failure = error as? Failure { throw failure }
            throw Failure.commandFailed
        }
    }

    static func stealth(_ on: Bool) async throws {
        let peak = try await device()
        do {
            try await peak.setStealthMode(on)
        } catch {
            throw Failure.commandFailed
        }
    }
}

// MARK: - Dynamic profile names

struct PeakProProfileEntity: AppEntity {
    static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Peak Pro Profile")
    static let defaultQuery = PeakProProfileQuery()

    let id: Int

    @Property(title: "Name")
    var name: String

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: "\(name)")
    }

    init(id: Int, name: String) {
        self.id = id
        self.name = name
    }
}

struct PeakProProfileQuery: EntityStringQuery {
    func entities(for identifiers: [PeakProProfileEntity.ID]) async throws -> [PeakProProfileEntity] {
        let profiles = PeakProProfileCatalog.entities()
        return identifiers.compactMap { id in profiles.first { $0.id == id } }
    }

    func suggestedEntities() async throws -> [PeakProProfileEntity] {
        PeakProProfileCatalog.entities()
    }

    func entities(matching string: String) async throws -> [PeakProProfileEntity] {
        PeakProProfileCatalog.entities().filter {
            $0.name.localizedCaseInsensitiveContains(string)
        }
    }
}

enum PeakProProfileCatalog {
    private static let defaultsKey = "peakPro.siriProfileNames"
    private static let fallbackNames = [
        "High Flavor",
        "Balanced Flavor",
        "Strong Vapor",
        "Most Vapor"
    ]

    static func save(_ profiles: [PeakPro.Profile]) {
        let names = (0..<4).map { slot in
            guard profiles.indices.contains(slot) else { return fallbackNames[slot] }
            let name = profiles[slot].name.trimmingCharacters(in: .whitespacesAndNewlines)
            return name.isEmpty ? fallbackNames[slot] : name
        }
        guard names != UserDefaults.standard.stringArray(forKey: defaultsKey) else { return }
        UserDefaults.standard.set(names, forKey: defaultsKey)
        PeakProShortcuts.updateAppShortcutParameters()
    }

    static func entities() -> [PeakProProfileEntity] {
        let saved = UserDefaults.standard.stringArray(forKey: defaultsKey)
        let names: [String]
        if let saved, saved.count == 4 {
            names = saved
        } else {
            names = fallbackNames
        }
        return names.enumerated().map { PeakProProfileEntity(id: $0.offset, name: $0.element) }
    }
}

struct StartPeakProProfileIntent: PeakProIntent {
    static let title: LocalizedStringResource = "Start Peak Pro Profile"
    static let description = IntentDescription("Starts one of your four Peak Pro heat profiles.")

    @Parameter(
        title: "Profile",
        requestValueDialog: "Which Peak Pro profile should I start?",
        requestDisambiguationDialog: "Which profile did you mean?"
    )
    var profile: PeakProProfileEntity

    static var parameterSummary: some ParameterSummary {
        Summary("Start \(\.$profile)")
    }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        try await PeakProSiri.start(slot: profile.id)
        return .result(dialog: "Starting \(profile.name).")
    }
}

// MARK: - Phone-stored custom profiles

struct CustomProfileEntity: AppEntity {
    static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Custom Heat Profile")
    static let defaultQuery = CustomProfileQuery()

    let id: String

    @Property(title: "Name")
    var name: String

    init(id: String, name: String) {
        self.id = id
        self.name = name
    }

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: "\(name)")
    }
}

struct CustomProfileQuery: EntityStringQuery {
    func entities(for identifiers: [CustomProfileEntity.ID]) async throws -> [CustomProfileEntity] {
        let profiles = CustomProfileCatalog.entities()
        return identifiers.compactMap { id in profiles.first { $0.id == id } }
    }

    func suggestedEntities() async throws -> [CustomProfileEntity] {
        CustomProfileCatalog.entities()
    }

    func entities(matching string: String) async throws -> [CustomProfileEntity] {
        CustomProfileCatalog.entities().filter {
            $0.name.localizedCaseInsensitiveContains(string)
        }
    }
}

enum CustomProfileCatalog {
    private static let defaultsKey = "customProfiles.v1"

    static func profiles() -> [CustomProfile] {
        guard let data = UserDefaults.standard.data(forKey: defaultsKey),
              let profiles = try? JSONDecoder().decode([CustomProfile].self, from: data) else { return [] }
        return profiles.filter { ($0.curve?.count ?? 0) < 2 }
    }

    static func entities() -> [CustomProfileEntity] {
        profiles().map { CustomProfileEntity(id: $0.id.uuidString, name: $0.name) }
    }

    static func profile(id: String) -> CustomProfile? {
        profiles().first { $0.id.uuidString == id }
    }
}

struct StartCustomProfileIntent: PeakProIntent {
    static let title: LocalizedStringResource = "Start Custom Heat Profile"
    static let description = IntentDescription("Starts a custom heat profile saved in PeakTalk.")

    @Parameter(
        title: "Custom Profile",
        requestValueDialog: "Which custom profile should I start?",
        requestDisambiguationDialog: "Which custom profile did you mean?"
    )
    var profile: CustomProfileEntity

    static var parameterSummary: some ParameterSummary {
        Summary("Start \(\.$profile)")
    }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        try await PeakProSiri.start(customProfileID: profile.id)
        return .result(dialog: "Starting \(profile.name).")
    }
}

// MARK: - Profile intents (slots match your Peak Pro: 0 to 3)

struct StartHighFlavorIntent: PeakProIntent {
    static let title: LocalizedStringResource = "Start High Flavor"
    static let description = IntentDescription("Heats your Peak Pro with the High Flavor profile.")
    func perform() async throws -> some IntentResult & ProvidesDialog {
        try await PeakProSiri.start(slot: 0)
        return .result(dialog: "Starting High Flavor.")
    }
}

struct StartBalancedFlavorIntent: PeakProIntent {
    static let title: LocalizedStringResource = "Start Balanced Flavor"
    static let description = IntentDescription("Heats your Peak Pro with the Balanced Flavor profile.")
    func perform() async throws -> some IntentResult & ProvidesDialog {
        try await PeakProSiri.start(slot: 1)
        return .result(dialog: "Starting Balanced Flavor.")
    }
}

struct StartStrongVaporIntent: PeakProIntent {
    static let title: LocalizedStringResource = "Start Strong Vapor"
    static let description = IntentDescription("Heats your Peak Pro with the Strong Vapor profile.")
    func perform() async throws -> some IntentResult & ProvidesDialog {
        try await PeakProSiri.start(slot: 2)
        return .result(dialog: "Starting Strong Vapor.")
    }
}

struct StartMostVaporIntent: PeakProIntent {
    static let title: LocalizedStringResource = "Start Most Vapor"
    static let description = IntentDescription("Heats your Peak Pro with the Most Vapor profile.")
    func perform() async throws -> some IntentResult & ProvidesDialog {
        try await PeakProSiri.start(slot: 3)
        return .result(dialog: "Starting Most Vapor.")
    }
}

// MARK: - Stealth mode

struct StealthOnIntent: PeakProIntent {
    static let title: LocalizedStringResource = "Turn Stealth Mode On"
    static let description = IntentDescription("Turns on stealth mode on your Peak Pro.")
    func perform() async throws -> some IntentResult & ProvidesDialog {
        try await PeakProSiri.stealth(true)
        return .result(dialog: "Stealth mode is on.")
    }
}

struct StealthOffIntent: PeakProIntent {
    static let title: LocalizedStringResource = "Turn Stealth Mode Off"
    static let description = IntentDescription("Turns off stealth mode on your Peak Pro.")
    func perform() async throws -> some IntentResult & ProvidesDialog {
        try await PeakProSiri.stealth(false)
        return .result(dialog: "Stealth mode is off.")
    }
}

// MARK: - Siri phrases

/// Every phrase must contain the app name. \(.applicationName) is filled in
/// from the display name (PeakTalk), so renaming the app updates these too.
struct PeakProShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: StartHighFlavorIntent(),
            phrases: [
                "Start my high flavor profile in \(.applicationName)",
                "Start high flavor in \(.applicationName)"
            ],
            shortTitle: "Start High Flavor",
            systemImageName: "flame.fill"
        )
        AppShortcut(
            intent: StartBalancedFlavorIntent(),
            phrases: [
                "Start my balanced flavor profile in \(.applicationName)",
                "Start balanced flavor in \(.applicationName)"
            ],
            shortTitle: "Start Balanced Flavor",
            systemImageName: "flame.fill"
        )
        AppShortcut(
            intent: StartStrongVaporIntent(),
            phrases: [
                "Start my strong vapor profile in \(.applicationName)",
                "Start strong vapor in \(.applicationName)"
            ],
            shortTitle: "Start Strong Vapor",
            systemImageName: "flame.fill"
        )
        AppShortcut(
            intent: StartMostVaporIntent(),
            phrases: [
                "Start my most vapor profile in \(.applicationName)",
                "Start most vapor in \(.applicationName)"
            ],
            shortTitle: "Start Most Vapor",
            systemImageName: "flame.fill"
        )
        AppShortcut(
            intent: StealthOnIntent(),
            phrases: [
                "Turn stealth mode on in \(.applicationName)",
                "Turn on stealth mode in \(.applicationName)",
                "Stealth mode on in \(.applicationName)"
            ],
            shortTitle: "Stealth On",
            systemImageName: "eye.slash.fill"
        )
        AppShortcut(
            intent: StealthOffIntent(),
            phrases: [
                "Turn stealth mode off in \(.applicationName)",
                "Turn off stealth mode in \(.applicationName)",
                "Stealth mode off in \(.applicationName)"
            ],
            shortTitle: "Stealth Off",
            systemImageName: "eye.fill"
        )
        AppShortcut(
            intent: StartCustomProfileIntent(),
            phrases: [
                "Start a custom profile in \(.applicationName)",
                "Start my custom heat setting in \(.applicationName)"
            ],
            shortTitle: "Start Custom Profile",
            systemImageName: "flame.circle.fill"
        )
        AppShortcut(
            intent: BatteryIntent(),
            phrases: [
                "What's my battery in \(.applicationName)",
                "Check battery in \(.applicationName)"
            ],
            shortTitle: "Battery",
            systemImageName: "battery.75percent"
        )
        AppShortcut(
            intent: BoostIntent(),
            phrases: [
                "Boost in \(.applicationName)",
                "Boost my Peak Pro in \(.applicationName)"
            ],
            shortTitle: "Boost",
            systemImageName: "bolt.fill"
        )
        AppShortcut(
            intent: StopHeatingIntent(),
            phrases: [
                "Stop heating in \(.applicationName)",
                "Stop my Peak Pro in \(.applicationName)"
            ],
            shortTitle: "Stop Heating",
            systemImageName: "stop.circle.fill"
        )
    }
}
