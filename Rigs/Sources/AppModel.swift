import Foundation
import Observation
import RigKit

/// Chooses between real Bluetooth and the in-package Peak Pro simulator.
@MainActor @Observable
final class AppModel {
    static let shared = AppModel()

    let bluetooth: BluetoothManager?
    let isMock: Bool

    private(set) var mockPeakPro: PeakProController?
    private(set) var isPreparingMocks = false
    // The simulators only hold weak references from their transports, so
    // the app must keep them alive.
    private var simulators: [AnyObject] = []

    init() {
        #if targetEnvironment(simulator)
        isMock = true
        bluetooth = nil
        #else
        let mock = ProcessInfo.processInfo.arguments.contains("-mock")
        isMock = mock
        bluetooth = mock ? nil : BluetoothManager()
        #endif
        if isMock { Task { await prepareMocks() } }
    }

    var peakPro: PeakProController? { isMock ? mockPeakPro : bluetooth?.peakPro }
    var hasAnyRig: Bool { peakPro != nil }

    func prepareMocks() async {
        guard mockPeakPro == nil else { return }
        guard !isPreparingMocks else { return }
        isPreparingMocks = true
        defer { isPreparingMocks = false }

        let p = PeakProSimulator()
        simulators.append(p)
        let pDev = PeakProDevice(transport: p.transport)
        let pCtl = PeakProController(device: pDev, name: "Peak Pro")
        pCtl.start()
        try? await pDev.connect()
        await pDev.startPolling()
        mockPeakPro = pCtl

        // `-demo`: start the fake rig so screenshots show a live session.
        if ProcessInfo.processInfo.arguments.contains("-demo") {
            try? await Task.sleep(for: .seconds(1))
            pCtl.startSession()
        }
    }

    func disconnect(_ kind: RigKind) async {
        if isMock {
            await mockPeakPro?.device.disconnect()
            mockPeakPro = nil
        } else {
            await bluetooth?.disconnect(kind)
        }
    }
}
