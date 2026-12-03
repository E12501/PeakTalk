import Foundation
import Testing
@testable import RigKit

@Suite struct PeakProDeviceTests {
    @Test func handshakeThenSession() async throws {
        let sim = PeakProSimulator()
        sim.speed = 50
        let dev = PeakProDevice(transport: sim.transport)
        try await dev.connect()
        var state = await dev.state
        #expect(state.authenticated)
        #expect(state.name == "Peak Pro" && state.model == "Peak Pro" && state.firmware == "AG")
        #expect(state.profiles[1].name == "Medium")
        #expect(abs((state.profiles[1].fahrenheit ?? 0) - 500) < 0.01)
        #expect(state.profiles[1].seconds == 60)
        #expect(state.activeProfile == 1 && state.batteryPercent == 64 && state.chamberType == .xl)
        #expect(state.totalDabs == 1342)

        try await dev.startSession()
        state = await dev.state
        #expect(state.isHeating)
        for _ in 0..<200 {
            try await dev.refreshFast()
            state = await dev.state
            if state.operatingState == .active { break }
            try await Task.sleep(for: .milliseconds(10))
        }
        #expect(state.operatingState == .active)
        #expect((state.temperatureFahrenheit ?? 0) > 490)
        #expect(state.totalSeconds == 60)

        try await dev.stopSession()
        state = await dev.state
        #expect(state.operatingState == .fade || state.operatingState == .idle)
        #expect(!state.isHeating || state.operatingState == .fade)

        try await dev.setProfileTemperature(slot: 0, fahrenheit: 460)
        #expect(sim.value(at: Lorax.Path.profileTemperature(0))?.leFloat32.map { abs($0 - 237.78) < 0.01 } == true)
        try await dev.setLantern(on: true, color: Lorax.Color(red: 255, green: 0, blue: 0))
        #expect(sim.value(at: Lorax.Path.lanternCommand)?.byteArray == [1])
        #expect(sim.value(at: Lorax.Path.lanternTime)?.leFloat32 == 7200)
        await dev.disconnect()
    }

    @Test func wrongKeyIsRefused() async throws {
        let sim = PeakProSimulator()
        let transport = MockTransport()
        let inner = sim.transport
        transport.onRead = { try await inner.read(from: $0) }
        transport.onWrite = { characteristic, data in
            var bytes = data.byteArray
            if bytes.count > 3, bytes[2] == Lorax.Opcode.unlockAccess.rawValue {
                bytes[3] ^= 0xFF
            }
            try await inner.write(Data(bytes), to: characteristic, withResponse: false)
        }
        let replies = try await inner.subscribe(to: Lorax.UUIDs.reply)
        let forward = Task {
            for await data in replies {
                transport.emit(data, on: Lorax.UUIDs.reply)
            }
        }
        defer { forward.cancel() }

        let dev = PeakProDevice(transport: transport)
        await #expect(throws: RigKitError.authenticationFailed(status: 1)) {
            try await dev.connect()
        }
    }
}
