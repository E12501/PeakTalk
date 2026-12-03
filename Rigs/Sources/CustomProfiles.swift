import Foundation
import Observation
import RigKit

extension Notification.Name {
    static let peakTalkProfileImported = Notification.Name("PeakTalkProfileImported")
}

struct HeatCurvePoint: Identifiable, Codable, Equatable, Sendable {
    var id = UUID()
    var seconds: Double
    var fahrenheit: Double
}

struct CustomProfile: Identifiable, Codable, Equatable, Sendable {
    var id = UUID()
    var name: String
    var fahrenheit: Double
    var seconds: Double
    /// Legacy migration data. Curve profiles are removed when the store loads.
    var curve: [HeatCurvePoint]? = nil
}

extension CustomProfile {
    var clampedForPeakPro: CustomProfile {
        var safe = self
        safe.fahrenheit = min(max(safe.fahrenheit, 350), PeakProDevice.maximumSafeFahrenheit)
        safe.curve = safe.curve?.map { point in
            var safePoint = point
            safePoint.fahrenheit = min(
                max(point.fahrenheit, 350),
                PeakProDevice.maximumSafeFahrenheit
            )
            return safePoint
        }
        return safe
    }
}

/// Custom profiles live on the phone, so there is no limit on how many.
@MainActor @Observable
final class CustomProfileStore {
    private(set) var profiles: [CustomProfile] = []
    private let key = "customProfiles.v1"

    init() { load() }

    func reload() { load() }

    func save(_ p: CustomProfile) {
        var p = p.clampedForPeakPro
        p.curve = nil
        if let i = profiles.firstIndex(where: { $0.id == p.id }) {
            profiles[i] = p
        } else {
            profiles.append(p)
        }
        persist()
    }

    func delete(_ p: CustomProfile) {
        profiles.removeAll { $0.id == p.id }
        persist()
    }

    @discardableResult
    func importProfile(from url: URL) -> CustomProfile? {
        guard var profile = ProfileSharing.profile(from: url) else { return nil }
        profile.id = UUID()
        profile.name = uniqueName(for: profile.name)
        save(profile)
        return profile
    }

    private func load() {
        guard let data = UserDefaults.standard.data(forKey: key),
              let list = try? JSONDecoder().decode([CustomProfile].self, from: data) else { return }
        profiles = list
            .filter { ($0.curve?.count ?? 0) < 2 }
            .map(\.clampedForPeakPro)
        persist()
    }

    private func persist() {
        if let data = try? JSONEncoder().encode(profiles) {
            UserDefaults.standard.set(data, forKey: key)
            PeakProShortcuts.updateAppShortcutParameters()
        }
    }

    private func uniqueName(for proposedName: String) -> String {
        guard profiles.contains(where: { $0.name.caseInsensitiveCompare(proposedName) == .orderedSame }) else {
            return proposedName
        }
        var number = 2
        while profiles.contains(where: { $0.name.caseInsensitiveCompare("\(proposedName) \(number)") == .orderedSame }) {
            number += 1
        }
        return "\(proposedName) \(number)"
    }
}

enum ProfileSharing {
    static func url(for profile: CustomProfile) -> URL? {
        guard let data = try? JSONEncoder().encode(profile.clampedForPeakPro) else { return nil }
        let encoded = data.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
        var components = URLComponents()
        components.scheme = "peaktalk"
        components.host = "profile"
        components.queryItems = [URLQueryItem(name: "data", value: encoded)]
        return components.url
    }

    static func profile(from url: URL) -> CustomProfile? {
        guard url.scheme?.lowercased() == "peaktalk", url.host?.lowercased() == "profile",
              let encoded = URLComponents(url: url, resolvingAgainstBaseURL: false)?
                .queryItems?.first(where: { $0.name == "data" })?.value else { return nil }
        var base64 = encoded.replacingOccurrences(of: "-", with: "+")
            .replacingOccurrences(of: "_", with: "/")
        base64 += String(repeating: "=", count: (4 - base64.count % 4) % 4)
        guard let data = Data(base64Encoded: base64),
              var profile = try? JSONDecoder().decode(CustomProfile.self, from: data),
              !profile.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              profile.fahrenheit.isFinite, profile.seconds.isFinite else { return nil }
        profile.curve = nil
        profile.seconds = min(max(profile.seconds, 10), 180)
        return profile.clampedForPeakPro
    }
}

struct CustomScratchSnapshot {
    let profile: PeakPro.Profile?
    let activeSlot: Int
}

extension PeakProController {
    /// The device slot custom profiles borrow. Its normal values are put back afterwards.
    static let customScratchSlot = 3

    func startCustom(_ p: CustomProfile) {
        Task {
            do {
                try await startCustomForSiri(p)
            } catch {
                lastError = "Custom profile: \(error)"
            }
        }
    }

    /// Loads a custom profile's temperature and duration into the borrowed Peak Pro slot.
    func selectCustom(_ p: CustomProfile) {
        guard !isHeating else { return }
        Task {
            do {
                let snapshot = try await customSnapshot()
                customScratchSnapshot = snapshot
                activeCustomProfile = p
                try await applyCustomProfile(p)
                preparedCustomProfileID = p.id
            } catch {
                activeCustomProfile = nil
                lastError = "Custom profile: \(error)"
            }
        }
    }

    func selectDeviceProfile(_ slot: Int) {
        guard !isHeating else { return }
        Task {
            if let snapshot = customScratchSnapshot {
                await restoreScratchSlot(snapshot)
                customScratchSnapshot = nil
                preparedCustomProfileID = nil
                activeCustomProfile = nil
            }
            do {
                try await device.selectProfileWithLightPreview(slot)
            } catch {
                lastError = "Profile: \(error)"
            }
        }
    }

    /// Starts a phone-stored profile and returns after the physical rig confirms heating.
    func startCustomForSiri(_ p: CustomProfile) async throws {
        guard !isHeating else { throw PeakProSiri.Failure.alreadyHeating }
        let snapshot: CustomScratchSnapshot
        if preparedCustomProfileID == p.id, let prepared = customScratchSnapshot {
            snapshot = prepared
        } else {
            snapshot = try await customSnapshot()
            customScratchSnapshot = snapshot
        }

        do {
            activeCustomProfile = p
            try await applyCustomProfile(p)
            try await Task.sleep(for: .milliseconds(300))
            try await device.startSession()
            try await Task.sleep(for: .milliseconds(500))
            try await device.refreshFast()
            guard await device.state.isHeating else { throw PeakProSiri.Failure.commandFailed }
        } catch {
            await restoreScratchSlot(snapshot)
            customScratchSnapshot = nil
            preparedCustomProfileID = nil
            activeCustomProfile = nil
            throw error
        }

        Task {
            // Wait for heating to begin (up to 10 s), then for it to finish.
            var started = false
            for _ in 0..<40 {
                if await device.state.isHeating { started = true; break }
                try? await Task.sleep(for: .milliseconds(250))
            }
            if started {
                while await device.state.isHeating {
                    try? await Task.sleep(for: .seconds(1))
                }
            }
            await restoreScratchSlot(snapshot)
            customScratchSnapshot = nil
            preparedCustomProfileID = nil
            activeCustomProfile = nil
        }
    }

    private func customSnapshot() async throws -> CustomScratchSnapshot {
        if let snapshot = customScratchSnapshot { return snapshot }
        let slot = Self.customScratchSlot
        return CustomScratchSnapshot(
            profile: profiles.first { $0.slot == slot },
            activeSlot: state.activeProfile
        )
    }

    private func applyCustomProfile(_ p: CustomProfile) async throws {
        let slot = Self.customScratchSlot
        try await device.setProfileTemperature(slot: slot, fahrenheit: p.fahrenheit)
        try await device.setProfileDuration(slot: slot, seconds: p.seconds)
        try await device.setActiveProfile(slot)
    }

    private func restoreScratchSlot(_ snapshot: CustomScratchSnapshot) async {
        let slot = Self.customScratchSlot
        if let f = snapshot.profile?.fahrenheit {
            try? await device.setProfileTemperature(slot: slot, fahrenheit: f)
        }
        if let s = snapshot.profile?.seconds {
            try? await device.setProfileDuration(slot: slot, seconds: s)
        }
        try? await device.setActiveProfile(snapshot.activeSlot)
    }
}
