//
//  RemoteClient.swift
//  Runs on the friend's phone. Sends signed commands to the host.
//

import Foundation
import Observation

@MainActor @Observable
final class RemoteClient {
    static let shared = RemoteClient()

    private(set) var code: String
    private(set) var streamOpen = false
    private(set) var reply: RemoteReply?
    private(set) var status = "Enter the pairing code to connect."
    private(set) var waiting = false
    private(set) var lastReplyAt: Date?

    private var task: Task<Void, Never>?
    private var timeout: Task<Void, Never>?
    private var wantStatus = false
    private var pendingNonce: String?
    private var pollTask: Task<Void, Never>?

    private init() {
        let legacy = UserDefaults.standard.string(forKey: "remoteClientCode") ?? ""
        code = RemoteSecretStore.read("client") ?? legacy
        if !code.isEmpty { RemoteSecretStore.write(code, account: "client") }
        UserDefaults.standard.removeObject(forKey: "remoteClientCode")
    }

    func setCode(_ text: String) {
        close()
        code = RemoteLink.code(from: text)
        RemoteSecretStore.write(code, account: "client")
        reply = nil
        status = code.isEmpty ? "Enter the pairing code to connect." : "Connecting…"
        open()
    }

    func open() {
        guard !code.isEmpty, task == nil else { return }
        wantStatus = true
        let topic = RemoteLink.replyTopic(code)
        task = Task {
            await RemoteLink.stream(
                topic: topic,
                since: "30s",
                onState: { open in self.streamChanged(open) },
                onMessage: { text in self.receive(text) }
            )
        }
        pollTask = Task {
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(self.reply?.heating == true ? 5 : 15))
                guard !Task.isCancelled else { return }
                if self.streamOpen, !self.waiting { self.send("status", quiet: true) }
            }
        }
    }

    func close() {
        task?.cancel()
        task = nil
        timeout?.cancel()
        timeout = nil
        pollTask?.cancel()
        pollTask = nil
        pendingNonce = nil
        streamOpen = false
        waiting = false
    }

    private func streamChanged(_ open: Bool) {
        streamOpen = open
        if open, wantStatus {
            wantStatus = false
            send("status")
        }
    }

    func send(_ command: String, quiet: Bool = false) {
        guard !code.isEmpty else { return }
        guard !waiting || command == "stop" else { return }
        let now = Int(Date().timeIntervalSince1970)
        let nonce = UUID().uuidString
        let message = RemoteCommand(
            c: command,
            t: now,
            n: nonce,
            s: RemoteLink.sign(code, command: command, time: now, nonce: nonce)
        )
        guard let data = try? JSONEncoder().encode(message) else { return }

        pendingNonce = nonce
        waiting = true
        if !quiet { status = "Sent. Waiting for the host…" }
        timeout?.cancel()
        timeout = Task {
            try? await Task.sleep(nanoseconds: 15 * 1_000_000_000)
            guard !Task.isCancelled else { return }
            self.waiting = false
            self.pendingNonce = nil
            self.status = "No answer. The host's app may be closed, or remote control is off."
        }

        let topic = RemoteLink.commandTopic(code)
        Task {
            do {
                try await RemoteLink.publish(topic: topic, body: data)
            } catch {
                self.timeout?.cancel()
                self.waiting = false
                self.pendingNonce = nil
                self.status = "Couldn't send. Check your internet connection."
            }
        }
    }

    private func receive(_ raw: String) {
        guard let data = raw.data(using: .utf8),
              let r = try? JSONDecoder().decode(RemoteReply.self, from: data) else { return }
        guard abs(Int(Date().timeIntervalSince1970) - r.t) <= 60,
              RemoteLink.verifyReply(code, reply: r),
              r.n == pendingNonce else { return }
        reply = r
        lastReplyAt = Date()
        timeout?.cancel()
        waiting = false
        pendingNonce = nil
        status = r.msg
    }

    var hostReachable: Bool {
        guard let lastReplyAt else { return false }
        return Date().timeIntervalSince(lastReplyAt) < 35
    }

    var controlsEnabled: Bool {
        streamOpen && hostReachable && reply?.rigConnected == true && !waiting
    }
}
