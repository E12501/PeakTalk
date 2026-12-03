//
//  PeakTalkRunner.swift
//  App only. Does the real Bluetooth work for the control buttons.
//

import Foundation

@MainActor
enum PeakTalkRunner {
    static func start(slot: Int) async throws { try await PeakProSiri.start(slot: slot) }
    static func boost() async throws { try await PeakProSiri.boost() }
    static func stop() async throws { try await PeakProSiri.stop() }
    static func adjustTemperature(by delta: Int) async throws {
        guard let rig = AppModel.shared.peakPro else { throw PeakProSiri.Failure.notFound }
        guard !rig.isHeating else { throw PeakProSiri.Failure.alreadyHeating }
        let slot = rig.state.activeProfile
        let current = rig.state.activeProfileSettings.fahrenheit ?? 500
        let adjusted = min(max(current + Double(delta), 350), 630)
        try await rig.device.setProfileTemperature(slot: slot, fahrenheit: adjusted)
        await rig.device.refreshProfile(slot)
    }
}
