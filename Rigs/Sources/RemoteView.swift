//
//  RemoteView.swift
//  The Remote screen: host mode (at home) and remote-control mode (friend).
//

import CoreImage.CIFilterBuiltins
import SwiftUI
import Vision
import VisionKit

struct RemoteView: View {
    @Environment(\.dismiss) private var dismiss
    @State private var mode = 0

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    Picker("Mode", selection: $mode) {
                        Text("Host").tag(0)
                        Text("Remote control").tag(1)
                    }
                    .pickerStyle(.segmented)

                    if mode == 0 {
                        RemoteHostPanel()
                    } else {
                        RemoteClientPanel()
                    }
                }
                .padding(16)
            }
            .background(Theme.background.ignoresSafeArea())
            .navigationTitle("Remote")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Done") { dismiss() }
                }
            }
        }
    }
}

struct PairingQRCode: View {
    let payload: String

    var body: some View {
        if let image = makeImage() {
            Image(uiImage: image).interpolation(.none).resizable().scaledToFit()
                .accessibilityLabel("PeakTalk pairing QR code")
        }
    }

    private func makeImage() -> UIImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(payload.utf8)
        filter.correctionLevel = "M"
        guard let output = filter.outputImage?.transformed(by: CGAffineTransform(scaleX: 10, y: 10)),
              let cgImage = CIContext().createCGImage(output, from: output.extent) else { return nil }
        return UIImage(cgImage: cgImage)
    }
}

struct RemoteQRScanner: View {
    let onCode: (String) -> Void

    var body: some View {
        NavigationStack {
            Group {
                if DataScannerViewController.isSupported && DataScannerViewController.isAvailable {
                    ScannerController(onCode: onCode)
                } else {
                    ContentUnavailableView("Scanner unavailable", systemImage: "qrcode.viewfinder",
                                           description: Text("Enter the pairing code instead."))
                }
            }
            .navigationTitle("Scan pairing code")
            .navigationBarTitleDisplayMode(.inline)
        }
    }
}

private struct ScannerController: UIViewControllerRepresentable {
    let onCode: (String) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(onCode: onCode) }

    func makeUIViewController(context: Context) -> DataScannerViewController {
        let controller = DataScannerViewController(
            recognizedDataTypes: [.barcode(symbologies: [.qr])], qualityLevel: .balanced,
            recognizesMultipleItems: false, isHighFrameRateTrackingEnabled: false,
            isPinchToZoomEnabled: true, isGuidanceEnabled: true, isHighlightingEnabled: true
        )
        controller.delegate = context.coordinator
        try? controller.startScanning()
        return controller
    }

    func updateUIViewController(_ uiViewController: DataScannerViewController, context: Context) {}

    final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        let onCode: (String) -> Void
        private var finished = false

        init(onCode: @escaping (String) -> Void) { self.onCode = onCode }

        func dataScanner(_ dataScanner: DataScannerViewController,
                         didAdd addedItems: [RecognizedItem], allItems: [RecognizedItem]) {
            guard !finished else { return }
            for item in addedItems {
                if case let .barcode(barcode) = item, let value = barcode.payloadStringValue,
                   RemoteLink.pairingCodeFromScan(value) != nil {
                    finished = true
                    dataScanner.stopScanning()
                    onCode(value)
                    return
                }
            }
        }
    }
}

// MARK: - At home (the phone that has the Peak Pro)

struct RemoteHostPanel: View {
    private var host: RemoteHost { RemoteHost.shared }
    @State private var webBaseURL = RemoteLink.webBaseURL
    @State private var showWebURLConfig = false

    var body: some View {
        VStack(spacing: 16) {
            VStack(alignment: .leading, spacing: 10) {
                Toggle(isOn: Binding(
                    get: { host.listening },
                    set: { on in
                        if on { host.start() } else { host.stop() }
                    }
                )) {
                    Label("Accept remote commands", systemImage: "dot.radiowaves.left.and.right")
                        .font(Theme.body)
                        .foregroundStyle(Theme.text)
                }
                .tint(Theme.ember)

                Text(host.listening
                     ? (host.streamOpen ? "Listening. Keep PeakTalk open on this phone." : "Connecting to the relay…")
                     : "Off. It turns itself off after 2 hours and every time the app restarts.")
                    .font(Theme.caption)
                    .foregroundStyle(Theme.dim)
                if host.listening, let expiresAt = host.expiresAt {
                    TimelineView(.periodic(from: .now, by: 1)) { context in
                        Text("Turns off in \(remainingText(until: expiresAt, now: context.date))")
                            .font(Theme.caption).foregroundStyle(Theme.ember)
                    }
                }
                HStack {
                    connectionBadge("Relay", ready: host.streamOpen)
                    connectionBadge("Peak Pro", ready: AppModel.shared.peakPro?.connected == true)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .deck()

            VStack(alignment: .leading, spacing: 10) {
                Text("Pairing code").font(Theme.caption).foregroundStyle(Theme.dim)
                Text(host.code)
                    .font(.system(.title3, design: .monospaced))
                    .foregroundStyle(Theme.text)
                    .textSelection(.enabled)
                PairingQRCode(payload: pairingURLString)
                    .frame(width: 170, height: 170)
                    .frame(maxWidth: .infinity)
                HStack {
                    if let url = URL(string: pairingURLString) {
                        ShareLink(item: url,
                                  subject: Text("PeakTalk Remote"),
                                  message: Text("Open this link to control my Peak Pro, or use pairing code: \(host.code)")) {
                            Label("Share link", systemImage: "square.and.arrow.up")
                        }
                    } else {
                        ShareLink(item: "PeakTalk pairing code: \(host.code)") {
                            Label("Share", systemImage: "square.and.arrow.up")
                        }
                    }
                    Spacer()
                    Button("New code") { host.newCode() }
                }
                .font(Theme.caption)
                Text("Friends without the app can scan this QR code with their camera to open PeakTalk in their browser and connect automatically. Friends with the app can scan it right inside PeakTalk.")
                    .font(Theme.caption)
                    .foregroundStyle(Theme.dim)

                DisclosureGroup("Web app URL", isExpanded: $showWebURLConfig) {
                    VStack(alignment: .leading, spacing: 8) {
                        TextField("https://your-site.example/", text: $webBaseURL)
                            .font(.system(.caption, design: .monospaced))
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .keyboardType(.URL)
                            .textFieldStyle(.roundedBorder)
                            .onChange(of: webBaseURL) { _, newValue in
                                RemoteLink.webBaseURL = newValue
                            }
                        Text("Set this to the URL where your PeakTalk web app is hosted.")
                            .font(.caption2)
                            .foregroundStyle(Theme.dim)
                    }
                    .padding(.top, 6)
                }
                .font(Theme.caption)
                .foregroundStyle(Theme.dim)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .deck()

            VStack(alignment: .leading, spacing: 6) {
                Text("Activity").font(Theme.caption).foregroundStyle(Theme.dim)
                if host.log.isEmpty {
                    Text("Nothing yet.").font(Theme.caption).foregroundStyle(Theme.dim)
                } else {
                    ForEach(Array(host.log.prefix(10).enumerated()), id: \.offset) { _, line in
                        Text(line).font(Theme.caption).foregroundStyle(Theme.text)
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .deck()
        }
    }

    private var pairingURLString: String {
        RemoteLink.pairingPayload(host.code, baseURL: webBaseURL)
    }

    private func remainingText(until date: Date, now: Date) -> String {
        let seconds = max(0, Int(date.timeIntervalSince(now)))
        return String(format: "%d:%02d:%02d", seconds / 3600, (seconds / 60) % 60, seconds % 60)
    }

    private func connectionBadge(_ title: String, ready: Bool) -> some View {
        Label(title, systemImage: ready ? "checkmark.circle.fill" : "circle.dashed")
            .font(Theme.caption).foregroundStyle(ready ? Color.green : Theme.dim)
    }
}

// MARK: - Friend (controls the rig from somewhere else)

struct RemoteClientPanel: View {
    private var client: RemoteClient { RemoteClient.shared }

    @State private var codeText = ""
    @State private var pendingCommand: String?
    @State private var pendingName = ""
    @State private var showConfirm = false
    @State private var paired = false

    var body: some View {
        VStack(spacing: 16) {
            if paired {
                controllerFace
            } else {
                pairingPanel
            }
        }
        .onAppear {
            codeText = client.code
            paired = !client.code.isEmpty
            client.open()
        }
        .onDisappear { client.close() }
        .confirmationDialog(
            "Start \(pendingName) on the host's rig?",
            isPresented: $showConfirm,
            titleVisibility: .visible
        ) {
            Button("Start \(pendingName)") {
                if let command = pendingCommand { client.send(command) }
            }
            Button("Cancel", role: .cancel) {}
        }
    }

    private var pairingPanel: some View {
        VStack(alignment: .leading, spacing: 16) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Pair a host").font(Theme.title).foregroundStyle(Theme.text)
                Text("Point the camera at the QR code shown on the host phone.")
                    .font(Theme.caption).foregroundStyle(Theme.dim)
            }

            ZStack {
                if DataScannerViewController.isSupported && DataScannerViewController.isAvailable {
                    ScannerController { connect(with: $0) }
                } else {
                    ContentUnavailableView("Scanner unavailable", systemImage: "qrcode.viewfinder",
                                           description: Text("Enter the pairing code below."))
                }

                RoundedRectangle(cornerRadius: 22, style: .continuous)
                    .stroke(Theme.ember.opacity(0.9), lineWidth: 3)
                    .padding(32)
                    .allowsHitTesting(false)
            }
            .frame(height: 310)
            .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
            .overlay(alignment: .bottom) {
                Label("Scanning for PeakTalk QR code", systemImage: "viewfinder")
                    .font(Theme.caption).foregroundStyle(.white)
                    .padding(.horizontal, 12).padding(.vertical, 8)
                    .background(.black.opacity(0.65), in: Capsule())
                    .padding(12)
            }

            HStack(spacing: 10) {
                TextField("xxxx-xxxx-xxxx-xxxx-xxxx", text: $codeText)
                    .font(.system(.body, design: .monospaced))
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .textFieldStyle(.roundedBorder)
                    .submitLabel(.go)
                    .onSubmit { connect(with: codeText) }
                Button("Connect") { connect(with: codeText) }
                    .buttonStyle(.borderedProminent)
                    .tint(Theme.ember)
                    .disabled(RemoteLink.code(from: codeText).isEmpty)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .deck()
    }

    private var controllerFace: some View {
        VStack(spacing: 18) {
            HStack {
                connectionDot("Relay", ready: client.streamOpen)
                connectionDot("Host", ready: client.hostReachable)
                connectionDot("Rig", ready: client.reply?.rigConnected == true)
                Spacer()
                Button { client.send("status") } label: { Image(systemName: "arrow.clockwise") }
                    .disabled(client.waiting)
                Button("Pair another") {
                    client.setCode("")
                    codeText = ""
                    paired = false
                }
                .font(Theme.caption)
            }

            remoteDisplay

            VStack(alignment: .leading, spacing: 10) {
                Text("HEAT PROFILES")
                    .font(.caption2.weight(.bold)).tracking(1.4).foregroundStyle(Theme.dim)
                LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 10) {
                    ForEach(client.reply?.profiles ?? []) { profile in
                        startButton(profile)
                    }
                }
            }

            HStack(spacing: 14) {
                Button { client.send("boost") } label: {
                    VStack(spacing: 6) {
                        Image(systemName: "bolt.fill").font(.title2)
                        Text("BOOST").font(.caption.weight(.bold))
                    }
                    .frame(maxWidth: .infinity).frame(height: 76)
                }
                .buttonStyle(RemoteControlButtonStyle(color: .orange))
                .disabled(!client.controlsEnabled || client.reply?.heating != true)

                Button(role: .destructive) { client.send("stop") } label: {
                    VStack(spacing: 6) {
                        Image(systemName: "stop.fill").font(.title2)
                        Text("STOP").font(.caption.weight(.bold))
                    }
                    .frame(maxWidth: .infinity).frame(height: 76)
                }
                .buttonStyle(RemoteControlButtonStyle(color: .red))
                .disabled(client.code.isEmpty)
            }

            Text(client.status)
                .font(Theme.caption).foregroundStyle(Theme.dim).multilineTextAlignment(.center)
        }
        .padding(18)
        .background(
            LinearGradient(colors: [Color(white: 0.15), Color(white: 0.055)],
                           startPoint: .topLeading, endPoint: .bottomTrailing),
            in: RoundedRectangle(cornerRadius: 34, style: .continuous)
        )
        .overlay(RoundedRectangle(cornerRadius: 34, style: .continuous)
            .stroke(.white.opacity(0.12), lineWidth: 1))
        .shadow(color: .black.opacity(0.45), radius: 20, y: 12)
    }

    private var remoteDisplay: some View {
        VStack(spacing: 8) {
            HStack {
                Label(client.reply?.state ?? "Connecting", systemImage: client.reply?.heating == true ? "flame.fill" : "antenna.radiowaves.left.and.right")
                Spacer()
                if let battery = client.reply?.battery {
                    Label("\(battery)%", systemImage: "battery.75percent")
                }
            }
            .font(.caption.weight(.semibold))

            Text(client.reply?.bowl.map { "\($0)°F" } ?? "—°F")
                .font(.system(size: 58, weight: .bold, design: .rounded))
                .monospacedDigit()
                .contentTransition(.numericText())

            HStack {
                Text(client.reply?.activeProfile.map { "PROFILE  \($0)" } ?? "WAITING FOR RIG")
                Spacer()
                if let remaining = client.reply?.remaining, client.reply?.heating == true {
                    Text("\(remaining)s").monospacedDigit()
                }
            }
            .font(.caption2.weight(.bold)).tracking(0.8)
        }
        .foregroundStyle(Color(red: 0.74, green: 1, blue: 0.72))
        .padding(16)
        .background(Color(red: 0.035, green: 0.10, blue: 0.055),
                    in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous)
            .stroke(Color.green.opacity(0.25), lineWidth: 1))
    }

    private func connect(with text: String) {
        let normalized = RemoteLink.code(from: text)
        guard !normalized.isEmpty else { return }
        codeText = normalized
        client.setCode(normalized)
        withAnimation(.easeInOut(duration: 0.25)) { paired = true }
    }

    private func startButton(_ profile: RemoteProfile) -> some View {
        Button {
            pendingCommand = "start:\(profile.id)"
            pendingName = profile.name
            showConfirm = true
        } label: {
            VStack(spacing: 5) {
                Image(systemName: profile.isCustom ? "slider.horizontal.3" : "flame.fill")
                Text(profile.name).font(.caption.weight(.semibold)).lineLimit(1)
                if let temperature = profile.fahrenheit {
                    Text("\(temperature)°F").font(.caption2.monospacedDigit()).foregroundStyle(Theme.dim)
                }
            }
            .frame(maxWidth: .infinity).frame(minHeight: 66)
        }
        .buttonStyle(RemoteControlButtonStyle(color: Theme.ember))
        .disabled(!client.controlsEnabled || client.reply?.heating == true)
    }

    private func connectionDot(_ title: LocalizedStringKey, ready: Bool) -> some View {
        HStack(spacing: 4) {
            Circle().fill(ready ? Color.green : Color.gray).frame(width: 7, height: 7)
            Text(title).font(.caption2).foregroundStyle(Theme.dim)
        }
    }
}

private struct RemoteControlButtonStyle: ButtonStyle {
    let color: Color

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .foregroundStyle(configuration.isPressed ? Color.white.opacity(0.65) : Color.white)
            .background(
                LinearGradient(colors: [color.opacity(0.72), color.opacity(0.30)],
                               startPoint: .top, endPoint: .bottom),
                in: RoundedRectangle(cornerRadius: 18, style: .continuous)
            )
            .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous)
                .stroke(.white.opacity(configuration.isPressed ? 0.08 : 0.18), lineWidth: 1))
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .opacity(configuration.isPressed ? 0.85 : 1)
    }
}
