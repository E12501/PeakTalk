//
//  RemoteLink.swift
//  Shared plumbing for PeakTalk Remote: pairing code, signing, and the relay.
//
//  Messages travel through a free public relay (ntfy.sh). Topic names are derived
//  from your secret pairing code, and every command is signed with it, so only
//  someone who knows the code can send a command the host will accept.
//

import CryptoKit
import Foundation
import Security

struct RemoteCommand: Codable, Sendable {
    var c: String      // start0...start3, boost, stop, status
    var t: Int         // unix time
    var n: String      // one-time id
    var s: String      // signature
}

struct RemoteProfile: Codable, Sendable, Identifiable, Hashable {
    let id: String
    let name: String
    let fahrenheit: Int?
    let seconds: Int?
    let isCustom: Bool
}

struct RemoteReply: Codable, Sendable {
    var cmd: String
    var n: String
    var ok: Bool
    var msg: String
    var battery: Int?
    var bowl: Int?
    var heating: Bool
    var state: String
    var rigConnected: Bool
    var activeProfile: String?
    var target: Int?
    var remaining: Int?
    var profiles: [RemoteProfile]
    var t: Int
    var s: String
}

private struct NtfyEvent: Decodable {
    let event: String
    let message: String?
}

enum RemoteLink {
    static let server = "https://ntfy.sh"
    static let defaultWebBaseURL = "https://peaktalkweb.netlify.app"
    private static let webBaseURLKey = "remoteWebBaseURL"

    static var webBaseURL: String {
        get {
            let saved = UserDefaults.standard.string(forKey: webBaseURLKey)?
                .trimmingCharacters(in: .whitespacesAndNewlines)
            return (saved?.isEmpty == false ? saved! : defaultWebBaseURL)
        }
        set {
            let trimmed = newValue.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.isEmpty {
                UserDefaults.standard.removeObject(forKey: webBaseURLKey)
            } else {
                UserDefaults.standard.set(trimmed, forKey: webBaseURLKey)
            }
        }
    }

    /// A fresh random pairing code, like "k3j9-x2m4-p7qn-w5rt-h8dz".
    static func makeCode() -> String {
        let alphabet = Array("abcdefghjkmnpqrstuvwxyz23456789")
        var generator = SystemRandomNumberGenerator()
        var groups: [String] = []
        for _ in 0..<5 {
            groups.append(String((0..<4).map { _ in alphabet.randomElement(using: &generator) ?? "x" }))
        }
        return groups.joined(separator: "-")
    }

    static func normalize(_ code: String) -> String {
        String(code.lowercased().filter { $0.isLetter || $0.isNumber })
    }

    static func code(from pairingText: String) -> String {
        let trimmed = pairingText.trimmingCharacters(in: .whitespacesAndNewlines)
        let lower = trimmed.lowercased()
        if lower.hasPrefix("peaktalk:") {
            if let components = URLComponents(string: trimmed),
               let queryCode = components.queryItems?.first(where: { $0.name == "code" || $0.name == "remote" })?.value {
                return normalize(queryCode)
            }
            return normalize(String(trimmed.dropFirst("peaktalk:".count)))
        }
        if lower.hasPrefix("http://") || lower.hasPrefix("https://"),
           let components = URLComponents(string: trimmed) {
            if let queryCode = components.queryItems?.first(where: { $0.name == "code" || $0.name == "remote" })?.value {
                return normalize(queryCode)
            }
            if let fragment = components.fragment,
               let qIndex = fragment.firstIndex(of: "?"),
               let fragItems = URLComponents(string: "http://local" + String(fragment[qIndex...]))?.queryItems,
               let fragCode = fragItems.first(where: { $0.name == "code" || $0.name == "remote" })?.value {
                return normalize(fragCode)
            }
            return ""
        }
        return normalize(trimmed)
    }

    /// Accepts either legacy `peaktalk:<code>` QR codes or `https://.../?code=<code>` links.
    static func pairingCodeFromScan(_ value: String) -> String? {
        let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
        let lower = trimmed.lowercased()
        guard lower.hasPrefix("peaktalk:") || lower.hasPrefix("http://") || lower.hasPrefix("https://") else {
            return nil
        }
        let parsed = code(from: trimmed)
        return parsed.isEmpty ? nil : parsed
    }

    static func pairingPayload(_ code: String, baseURL: String? = nil) -> String {
        let clean = normalize(code)
        guard !clean.isEmpty else { return "" }
        let targetBase = (baseURL ?? webBaseURL).trimmingCharacters(in: .whitespacesAndNewlines)
        if var components = URLComponents(string: targetBase),
           let scheme = components.scheme?.lowercased(),
           scheme == "http" || scheme == "https" {
            var items = components.queryItems ?? []
            items.removeAll { $0.name == "code" || $0.name == "remote" }
            items.append(URLQueryItem(name: "code", value: clean))
            components.queryItems = items
            if let url = components.url {
                return url.absoluteString
            }
        }
        return "peaktalk:\(clean)"
    }

    private static func hash(_ text: String) -> String {
        SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    /// Topic names on ntfy.sh are public, so they are derived from the code, not the code itself.
    static func commandTopic(_ code: String) -> String {
        "peaktalk-c-" + String(hash("cmd:" + normalize(code)).prefix(32))
    }

    static func replyTopic(_ code: String) -> String {
        "peaktalk-r-" + String(hash("rep:" + normalize(code)).prefix(32))
    }

    static func sign(_ code: String, command: String, time: Int, nonce: String) -> String {
        let key = SymmetricKey(data: Data(normalize(code).utf8))
        let message = Data("\(command)|\(time)|\(nonce)".utf8)
        return HMAC<SHA256>.authenticationCode(for: message, using: key)
            .map { String(format: "%02x", $0) }
            .joined()
    }

    static func verify(_ code: String, command: RemoteCommand) -> Bool {
        verifyHex(command.s, code: code, message: "\(command.c)|\(command.t)|\(command.n)")
    }

    static func signReply(_ code: String, reply: RemoteReply) -> String {
        mac(code: code, message: replyMessage(reply))
    }

    static func verifyReply(_ code: String, reply: RemoteReply) -> Bool {
        verifyHex(reply.s, code: code, message: replyMessage(reply))
    }

    private static func replyMessage(_ reply: RemoteReply) -> String {
        let profileText = reply.profiles.map {
            [$0.id, $0.name, String($0.fahrenheit ?? -1), String($0.seconds ?? -1), String($0.isCustom)].joined(separator: "|")
        }.joined(separator: "~")
        return [reply.cmd, reply.n, String(reply.ok), reply.msg,
                String(reply.battery ?? -1), String(reply.bowl ?? -1), String(reply.heating),
                reply.state, String(reply.rigConnected), reply.activeProfile ?? "",
                String(reply.target ?? -1), String(reply.remaining ?? -1), profileText, String(reply.t)]
            .map { "\($0.utf8.count):\($0)" }.joined()
    }

    private static func mac(code: String, message: String) -> String {
        let key = SymmetricKey(data: Data(normalize(code).utf8))
        return HMAC<SHA256>.authenticationCode(for: Data(message.utf8), using: key)
            .map { String(format: "%02x", $0) }.joined()
    }

    private static func verifyHex(_ signature: String, code: String, message: String) -> Bool {
        guard let data = Data(hex: signature) else { return false }
        let key = SymmetricKey(data: Data(normalize(code).utf8))
        return HMAC<SHA256>.isValidAuthenticationCode(data, authenticating: Data(message.utf8), using: key)
    }

    static func publish(topic: String, body: Data) async throws {
        guard let url = URL(string: "\(server)/\(topic)") else { throw URLError(.badURL) }
        var request = URLRequest(url: url)
        request.httpMethod = "PUT"
        request.httpBody = body
        request.timeoutInterval = 10
        let (_, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw URLError(.badServerResponse)
        }
    }

    /// Streams messages from a topic until the task is cancelled, reconnecting if the link drops.
    static func stream(
        topic: String,
        since: String? = nil,
        onState: @escaping @MainActor @Sendable (Bool) -> Void,
        onMessage: @escaping @MainActor @Sendable (String) -> Void
    ) async {
        var delay: UInt64 = 1
        while !Task.isCancelled {
            do {
                var link = "\(server)/\(topic)/json"
                if let since { link += "?since=\(since)" }
                guard let url = URL(string: link) else { return }
                var request = URLRequest(url: url)
                request.timeoutInterval = 90
                let (bytes, response) = try await URLSession.shared.bytes(for: request)
                guard let http = response as? HTTPURLResponse, http.statusCode == 200 else {
                    throw URLError(.badServerResponse)
                }
                await onState(true)
                delay = 1
                for try await line in bytes.lines {
                    guard let data = line.data(using: .utf8),
                          let event = try? JSONDecoder().decode(NtfyEvent.self, from: data),
                          event.event == "message",
                          let text = event.message else { continue }
                    await onMessage(text)
                }
            } catch {
                // Dropped or timed out. Fall through and reconnect.
            }
            await onState(false)
            if Task.isCancelled { break }
            try? await Task.sleep(nanoseconds: delay * 1_000_000_000)
            delay = min(delay * 2, 15)
        }
    }
}

enum RemoteSecretStore {
    private static let service = "PeakTalk.Remote"

    static func read(_ account: String) -> String? {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                    kSecAttrService as String: service,
                                    kSecAttrAccount as String: account,
                                    kSecReturnData as String: true]
        var result: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
              let data = result as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func write(_ value: String, account: String) {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                    kSecAttrService as String: service,
                                    kSecAttrAccount as String: account]
        SecItemDelete(query as CFDictionary)
        var item = query
        item[kSecValueData as String] = Data(value.utf8)
        SecItemAdd(item as CFDictionary, nil)
    }
}

private extension Data {
    init?(hex: String) {
        guard hex.count.isMultiple(of: 2) else { return nil }
        var data = Data()
        var index = hex.startIndex
        while index < hex.endIndex {
            let end = hex.index(index, offsetBy: 2)
            guard let byte = UInt8(hex[index..<end], radix: 16) else { return nil }
            data.append(byte)
            index = end
        }
        self = data
    }
}
