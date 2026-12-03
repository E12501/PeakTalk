import SwiftUI

struct DashboardView: View {
    @Environment(AppModel.self) private var model
    @State private var showRemote = false
    @State private var showSimulator = false
    @State private var titleTapCount = 0

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    if let p = model.peakPro { PeakProDeckView(rig: p) }
                    if !model.hasAnyRig {
                        ConnectView(inline: true).deck()
                    }
                }
                .padding(16)
            }
            .background(Theme.background.ignoresSafeArea())
            .sheet(isPresented: $showRemote) {
                RemoteView()
                    .presentationBackground(Theme.surface)
                    .environment(model)
            }
            .sheet(isPresented: $showSimulator) {
                SimulatorView()
                    .environment(model)
            }
            .toolbar {
                ToolbarItem(placement: .principal) {
                    Button {
                        titleTapCount += 1
                        if titleTapCount == 5 {
                            titleTapCount = 0
                            showSimulator = true
                        }
                    } label: {
                        Text("PeakTalk")
                            .font(Theme.title)
                            .foregroundStyle(Theme.text)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("PeakTalk")
                }
                ToolbarItem(placement: .topBarLeading) {
                    Button { showRemote = true } label: { Image(systemName: "dot.radiowaves.left.and.right") }
                        .accessibilityLabel("Remote")
                }
                ToolbarItem(placement: .topBarTrailing) {
                    NavigationLink {
                        SessionHistoryView()
                    } label: {
                        Image(systemName: "clock.arrow.circlepath")
                    }
                    .accessibilityLabel("Session history")
                }
            }
        }
        .overlay {
            SessionEdgeGlow(
                phase: model.peakPro?.isPreheating == true ? 1 : (model.peakPro?.isAtTemperature == true ? 2 : 0)
            )
        }
    }
}

private struct SessionEdgeGlow: View {
    let phase: Int
    @State private var intensity = 0.0

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 44, style: .continuous)
                .stroke(vibrantOrange.opacity(intensity * 0.28), lineWidth: 68)
                .blur(radius: 34)
                .padding(8)

            RoundedRectangle(cornerRadius: 43, style: .continuous)
                .stroke(vibrantOrange.opacity(intensity * 0.48), lineWidth: 34)
                .blur(radius: 17)
                .padding(5)

            RoundedRectangle(cornerRadius: 42, style: .continuous)
                .stroke(vibrantOrange.opacity(intensity), lineWidth: 9)
                .shadow(color: vibrantOrange.opacity(intensity), radius: 28)
                .padding(2)
        }
            .ignoresSafeArea()
            .allowsHitTesting(false)
            .accessibilityHidden(true)
            .task(id: phase) {
                switch phase {
                case 1:
                    withAnimation(.easeInOut(duration: 0.8)) { intensity = 0.72 }
                case 2:
                    for _ in 0..<2 {
                        withAnimation(.easeInOut(duration: 0.22)) { intensity = 1 }
                        try? await Task.sleep(for: .milliseconds(260))
                        guard !Task.isCancelled else { return }
                        withAnimation(.easeInOut(duration: 0.28)) { intensity = 0.55 }
                        try? await Task.sleep(for: .milliseconds(320))
                        guard !Task.isCancelled else { return }
                    }
                default:
                    withAnimation(.easeOut(duration: 0.35)) { intensity = 0 }
                }
            }
    }

    private var vibrantOrange: Color {
        Color(red: 1, green: 0.27, blue: 0.015)
    }
}
