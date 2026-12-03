//
//  RemoteHost.swift
//  Runs on the phone that is at home with the Peak Pro.
//

import Foundation
import Observation
import RigKit
import UIKit

private enum HostError: Error, CustomLocalizedStringResourceConvertible {
    case tooSoon
    case rigUnavailable
    case profileMissing

    var localizedStringResource: LocalizedStringResource {
        switch self {
        case .tooSoon: "Please wait a few seconds between starts."
        case .rigUnavailable: "The Peak Pro is not connected and ready."
        case .profileMissing: "That custom profile no longer exists."
        }
    }
}

@MainActor @Observable
final class RemoteHost {
    static let shared = RemoteHost()

    private(set) var code: String
    private(set) var listening = false
    private(set) var streamOpen = false
    private(set) var log: [String] = []
    private(set) var expiresAt: Date?

    private var task: Task<Void, Never>?
    private var autoOff: Task<Void, Never>?
    private var seen: Set<String> = []
    private var lastStart = Date.distantPast
    private var queue: [RemoteCommand] = []
    private var processing = false
    private let codeKey = "remoteHostCode"

    private static let names: [String: String] = [
        "start0": "High Flavor",
        "start1": "Balanced Flavor",
        "start2": "Strong Vapor",
        "start3": "Most Vapor"
    ]

    private init() {
        let legacy = UserDefaults.standard.string(forKey: "remoteHostCode")
        if let saved = RemoteSecretStore.read("host") ?? legacy, !saved.isEmpty {
            code = saved
            RemoteSecretStore.write(saved, account: "host")
        } else {
            let fresh = RemoteLink.makeCode()
            RemoteSecretStore.write(fresh, account: "host")
            code = fresh
        }
        UserDefaults.standard.removeObject(forKey: "remoteHostCode")
    }

    // MARK: Turning it on and off (always off when the app launches)

    func start() {
        guard !listening else { return }
        listening = true
        expiresAt = Date().addingTimeInterval(2 * 60 * 60)
        UIApplication.shared.isIdleTimerDisabled = true   // keep the screen on
        note("Remote control is on")
        openStream()
        autoOff = Task {
            try? await Task.sleep(nanoseconds: 2 * 60 * 60 * 1_000_000_000)
            guard !Task.isCancelled else { return }
            self.stop(reason: "Turned itself off after 2 hours")
        }
    }

    func stop(reason: String = "Remote control is off") {
        guard listening else { return }
        listening = false
        expiresAt = nil
        streamOpen = false
        task?.cancel()
        task = nil
        autoOff?.cancel()
        autoOff = nil
        UIApplication.shared.isIdleTimerDisabled = false
        note(reason)
    }

    func newCode() {
        let fresh = RemoteLink.makeCode()
        RemoteSecretStore.write(fresh, account: "host")
        code = fresh
        seen.removeAll()
        note("Made a new pairing code")
        if listening { openStream() }
    }

    // MARK: Listening

    private func openStream() {
        task?.cancel()
        let topic = RemoteLink.commandTopic(code)
        task = Task {
            await RemoteLink.stream(
                topic: topic,
                onState: { open in self.streamOpen = open },
                onMessage: { text in self.receive(text) }
            )
        }
    }

    private func receive(_ raw: String) {
        guard let data = raw.data(using: .utf8),
              let cmd = try? JSONDecoder().decode(RemoteCommand.self, from: data) else { return }

        guard RemoteLink.verify(code, command: cmd) else {
            note("Ignored a command with a bad signature")
            return
        }
        guard abs(Int(Date().timeIntervalSince1970) - cmd.t) <= 30 else {
            note("Ignored an old command")
            return
        }
        guard seen.insert(cmd.n).inserted else { return }
        if seen.count > 200 { seen.removeAll() }
        queue.append(cmd)
        drainQueue()
    }

    private func drainQueue() {
        guard !processing else { return }
        processing = true
        Task {
            while !queue.isEmpty {
                let command = queue.removeFirst()
                await run(command)
            }
            processing = false
        }
    }

    private func run(_ request: RemoteCommand) async {
        let command = request.c
        var ok = true
        var message = ""
        do {
            if command.hasPrefix("start:") {
                guard AppModel.shared.peakPro?.connected == true else { throw HostError.rigUnavailable }
                guard Date().timeIntervalSince(lastStart) > 5 else { throw HostError.tooSoon }
                lastStart = Date()
                let profileID = String(command.dropFirst("start:".count))
                if profileID.hasPrefix("device:") {
                    let slot = Int(profileID.dropFirst("device:".count)) ?? 0
                    let name = deviceProfiles().first { $0.id == profileID }?.name ?? "Profile \(slot + 1)"
                    note("Remote start: \(name)")
                    try await PeakProSiri.start(slot: slot)
                    message = "Starting \(name)."
                } else if profileID.hasPrefix("custom:") {
                    let id = String(profileID.dropFirst("custom:".count))
                    guard let profile = CustomProfileCatalog.profile(id: id) else { throw HostError.profileMissing }
                    note("Remote start: \(profile.name)")
                    try await PeakProSiri.start(customProfileID: id)
                    message = "Starting \(profile.name)."
                } else {
                    ok = false
                    message = "That profile is no longer available."
                }
            } else if command.hasPrefix("startTemp:") {
                guard AppModel.shared.peakPro?.connected == true else { throw HostError.rigUnavailable }
                guard Date().timeIntervalSince(lastStart) > 5 else { throw HostError.tooSoon }
                lastStart = Date()
                let parts = command.dropFirst("startTemp:".count).split(separator: ":")
                let rawF = parts.first.flatMap { Double($0) } ?? 500
                let rawS = parts.count > 1 ? (Double(parts[1]) ?? 45) : 45
                let safeF = min(max(rawF, 350), PeakProDevice.maximumSafeFahrenheit)
                let safeS = min(max(rawS, 15), 180)
                let profile = CustomProfile(name: "Voice \(Int(safeF.rounded()))°", fahrenheit: safeF, seconds: safeS)
                note("Remote start: \(Int(safeF.rounded()))°F for \(Int(safeS.rounded()))s")
                try await PeakProSiri.start(customProfile: profile)
                message = "Starting \(Int(safeF.rounded()))°F for \(Int(safeS.rounded())) seconds."
            } else { switch command {
            case "start0", "start1", "start2", "start3":
                guard Date().timeIntervalSince(lastStart) > 5 else { throw HostError.tooSoon }
                lastStart = Date()
                let slot = Int(command.dropFirst(5)) ?? 0
                let name = Self.names[command] ?? "profile"
                note("Remote start: \(name)")
                try await PeakProSiri.start(slot: slot)
                message = "Starting \(name)."
            case "boost":
                note("Remote boost")
                try await PeakProSiri.boost()
                message = "Boosting."
            case "stop":
                note("Remote stop")
                try await PeakProSiri.stop()
                message = "Stopped."
            case "stealth:on":
                note("Remote stealth on")
                try await PeakProSiri.stealth(true)
                message = "Stealth mode is on."
            case "stealth:off":
                note("Remote stealth off")
                try await PeakProSiri.stealth(false)
                message = "Stealth mode is off."
            case "lantern:on":
                note("Remote lantern on")
                try await PeakProSiri.lantern(true)
                message = "Lantern is on."
            case "lantern:off":
                note("Remote lantern off")
                try await PeakProSiri.lantern(false)
                message = "Lantern is off."
            case "status":
                message = "Ready."
            default:
                ok = false
                message = "Unknown command."
            } }
        } catch {
            ok = false
            message = Self.describe(error)
            note("Failed: \(message)")
        }
        await reply(request, ok: ok, message: message)
    }

    private func reply(_ request: RemoteCommand, ok: Bool, message: String) async {
        let s = AppModel.shared.peakPro?.state
        var r = RemoteReply(
            cmd: request.c,
            n: request.n,
            ok: ok,
            msg: message,
            battery: s?.batteryPercent,
            bowl: s?.temperatureFahrenheit.map { Int($0.rounded()) },
            heating: s?.isHeating ?? false,
            state: s?.operatingState.name ?? "Not connected",
            rigConnected: AppModel.shared.peakPro?.connected == true,
            activeProfile: AppModel.shared.peakPro?.activeCustomProfile?.name ?? s?.activeProfileSettings.name,
            target: (s?.commandedFahrenheit ?? s?.activeProfileSettings.fahrenheit).map { Int($0.rounded()) },
            remaining: s?.secondsRemaining.map { Int($0.rounded()) },
            profiles: deviceProfiles() + customProfiles(),
            t: Int(Date().timeIntervalSince1970),
            s: ""
        )
        r.s = RemoteLink.signReply(code, reply: r)
        guard let data = try? JSONEncoder().encode(r) else { return }
        try? await RemoteLink.publish(topic: RemoteLink.replyTopic(code), body: data)
    }

    private func deviceProfiles() -> [RemoteProfile] {
        let names = AppModel.shared.peakPro?.state.profiles.map(\.name) ??
            ["High Flavor", "Balanced Flavor", "Strong Vapor", "Most Vapor"]
        return names.enumerated().map { index, name in
            RemoteProfile(id: "device:\(index)", name: name, fahrenheit: nil, seconds: nil, isCustom: false)
        }
    }

    private func customProfiles() -> [RemoteProfile] {
        CustomProfileCatalog.profiles().map {
            RemoteProfile(id: "custom:\($0.id.uuidString)", name: $0.name,
                          fahrenheit: Int($0.fahrenheit.rounded()), seconds: Int($0.seconds.rounded()), isCustom: true)
        }
    }

    private static func describe(_ error: Error) -> String {
        if let e = error as? any CustomLocalizedStringResourceConvertible {
            return String(localized: e.localizedStringResource)
        }
        return error.localizedDescription
    }

    private func note(_ text: String) {
        let formatter = DateFormatter()
        formatter.dateStyle = .none
        formatter.timeStyle = .short
        log.insert("\(formatter.string(from: Date()))  \(text)", at: 0)
        if log.count > 30 { log.removeLast(log.count - 30) }
    }
}
