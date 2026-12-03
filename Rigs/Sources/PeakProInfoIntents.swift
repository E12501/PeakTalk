import AppIntents
import RigKit

// MARK: - Helpers

enum PeakProExtraError: Error, CustomLocalizedStringResourceConvertible {
    case notHeating

    var localizedStringResource: LocalizedStringResource {
        switch self {
        case .notHeating: "Your Peak Pro isn't heating, so there's nothing to boost."
        }
    }
}

extension PeakProSiri {
    static func state() async throws -> PeakPro.State {
        let peak = try await device()
        return await peak.state
    }

    static func stop() async throws {
        let peak = try await device()
        guard await peak.state.isHeating else { return }
        do {
            try await peak.stopSession()
        } catch {
            throw Failure.commandFailed
        }
    }

    static func boost() async throws {
        let peak = try await device()
        if await !peak.state.isHeating { throw PeakProExtraError.notHeating }
        do {
            try await peak.boost()
        } catch {
            throw Failure.commandFailed
        }
    }

    static func lantern(_ on: Bool) async throws {
        let peak = try await device()
        if await peak.state.lanternOn == on { return }
        do {
            try await peak.setLantern(on: on)
        } catch {
            throw Failure.commandFailed
        }
    }

    fileprivate static func batteryText(_ s: PeakPro.State) -> String {
        guard let p = s.batteryPercent else { return "I couldn't read the battery." }
        var text = "Battery is at \(p) percent."
        if s.isCharging { text += " It's charging." }
        return text
    }

    fileprivate static func heatingText(_ s: PeakPro.State) -> String {
        var text = "Your Peak Pro is \(s.operatingState.name.lowercased())."
        if s.isHeating, let left = s.secondsRemaining {
            text += " \(Int(left.rounded())) seconds left."
        }
        return text
    }

    fileprivate static func temperatureText(_ s: PeakPro.State) -> String {
        guard let t = s.temperatureFahrenheit else { return "I couldn't read the temperature." }
        var text = "The chamber is at \(Int(t.rounded())) degrees."
        if s.isHeating, let target = s.commandedFahrenheit {
            text += " Target is \(Int(target.rounded())) degrees."
        }
        return text
    }

    fileprivate static func dabsText(_ s: PeakPro.State) -> String {
        var parts: [String] = []
        if let total = s.totalDabs { parts.append("\(total) dabs in total") }
        if let trip = s.tripDabs { parts.append("\(trip) this trip") }
        if let left = s.dabsRemaining { parts.append("\(left) remaining") }
        return parts.isEmpty ? "I couldn't read the dab count." : parts.joined(separator: ", ") + "."
    }

    fileprivate static func profileText(_ s: PeakPro.State) -> String {
        let p = s.activeProfileSettings
        let name = p.name.isEmpty ? "Profile \(p.slot + 1)" : p.name
        var text = "Active profile is \(name)."
        if let f = p.fahrenheit { text += " \(Int(f.rounded())) degrees" }
        if let sec = p.seconds { text += " for \(Int(sec.rounded())) seconds" }
        return text
    }

    fileprivate static func firmwareText(_ s: PeakPro.State) -> String {
        var parts: [String] = []
        if let m = s.model { parts.append("Model \(m)") }
        if let f = s.firmware { parts.append("firmware \(f)") }
        if let c = s.chamberType { parts.append("\(c.name) chamber") }
        return parts.isEmpty ? "I couldn't read the device info." : parts.joined(separator: ", ") + "."
    }

    fileprivate static func describe(_ info: PeakProInfo, _ s: PeakPro.State) -> String {
        switch info {
        case .overview:
            return [batteryText(s), heatingText(s), temperatureText(s), profileText(s)].joined(separator: " ")
        case .battery: return batteryText(s)
        case .temperature: return temperatureText(s)
        case .heating: return heatingText(s)
        case .dabs: return dabsText(s)
        case .profile: return profileText(s)
        case .stealth: return s.stealthMode ? "Stealth mode is on." : "Stealth mode is off."
        case .lantern: return s.lanternOn ? "The lantern is on." : "The lantern is off."
        case .firmware: return firmwareText(s)
        }
    }

    static func answer(_ info: PeakProInfo) async throws -> String {
        let s = try await state()
        return describe(info, s)
    }
}


// MARK: - Things you can ask about

enum PeakProInfo: String, AppEnum {
    case overview, battery, temperature, heating, dabs, profile, stealth, lantern, firmware

    static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Peak Pro Info")
    static let caseDisplayRepresentations: [PeakProInfo: DisplayRepresentation] = [
        .overview: DisplayRepresentation(title: "overview"),
        .battery: DisplayRepresentation(title: "battery"),
        .temperature: DisplayRepresentation(title: "temperature"),
        .heating: DisplayRepresentation(title: "heating status"),
        .dabs: DisplayRepresentation(title: "dab count"),
        .profile: DisplayRepresentation(title: "heat profile"),
        .stealth: DisplayRepresentation(title: "stealth mode"),
        .lantern: DisplayRepresentation(title: "lantern"),
        .firmware: DisplayRepresentation(title: "firmware")
    ]
}

enum LanternMode: String, AppEnum {
    case on, off

    static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Lantern")
    static let caseDisplayRepresentations: [LanternMode: DisplayRepresentation] = [
        .on: DisplayRepresentation(title: "on"),
        .off: DisplayRepresentation(title: "off")
    ]
}


// MARK: - Intents

struct CheckPeakProIntent: PeakProIntent {
    static let title: LocalizedStringResource = "Check Peak Pro"
    static let description = IntentDescription("Reads battery, temperature, heating status, dab counts and more from your Peak Pro.")
    @Parameter(title: "What to check")
    var info: PeakProInfo

    static var parameterSummary: some ParameterSummary {
        Summary("Check \(\.$info)")
    }

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let text = try await PeakProSiri.answer(info)
        return .result(value: text, dialog: IntentDialog(stringLiteral: text))
    }
}

struct StopHeatingIntent: PeakProIntent {
    static let title: LocalizedStringResource = "Stop Heating"
    static let description = IntentDescription("Stops the current heat cycle on your Peak Pro.")
    func perform() async throws -> some IntentResult & ProvidesDialog {
        try await PeakProSiri.stop()
        return .result(dialog: "Stopped.")
    }
}

struct BoostIntent: PeakProIntent {
    static let title: LocalizedStringResource = "Boost"
    static let description = IntentDescription("Boosts the current heat cycle on your Peak Pro.")
    func perform() async throws -> some IntentResult & ProvidesDialog {
        try await PeakProSiri.boost()
        return .result(dialog: "Boosting.")
    }
}


struct SetLanternIntent: PeakProIntent {
    static let title: LocalizedStringResource = "Set Lantern"
    static let description = IntentDescription("Turns the lantern on or off on your Peak Pro.")
    @Parameter(title: "Lantern")
    var mode: LanternMode

    static var parameterSummary: some ParameterSummary {
        Summary("Set lantern \(\.$mode)")
    }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        try await PeakProSiri.lantern(mode == .on)
        return .result(dialog: mode == .on ? "Lantern on." : "Lantern off.")
    }
}

struct BatteryIntent: PeakProIntent {
    static let title: LocalizedStringResource = "Battery Level"
    static let description = IntentDescription("Tells you your Peak Pro's battery level.")
    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let text = try await PeakProSiri.answer(.battery)
        return .result(value: text, dialog: IntentDialog(stringLiteral: text))
    }
}

struct BowlTemperatureIntent: PeakProIntent {
    static let title: LocalizedStringResource = "Bowl Temperature"
    static let description = IntentDescription("Tells you the current bowl temperature on your Peak Pro.")
    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let text = try await PeakProSiri.answer(.temperature)
        return .result(value: text, dialog: IntentDialog(stringLiteral: text))
    }
}
