//
//  RunnerStub.swift
//  Extension only. The real work happens in the app (it is opened by the
//  buttons), so these do nothing here.
//

import Foundation

enum PeakTalkRunner {
    static func start(slot: Int) async throws {}
    static func boost() async throws {}
    static func stop() async throws {}
    static func adjustTemperature(by delta: Int) async throws {}
}
