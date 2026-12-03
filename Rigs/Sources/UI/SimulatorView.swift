import SwiftUI

struct SimulatorView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            simulatedPeak
            .background(Theme.background.ignoresSafeArea())
            .navigationTitle("Device Simulator")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
        .task {
            await model.prepareMocks()
        }
    }

    private var simulatedPeak: some View {
        ScrollView {
            if let rig = model.mockPeakPro {
                PeakProDeckView(rig: rig, showsDisconnectMenu: false)
                    .padding(16)
            } else {
                loadingView
            }
        }
        .background(Theme.background.ignoresSafeArea())
    }

    private var loadingView: some View {
        VStack(spacing: 12) {
            ProgressView()
            Text("Starting simulated device…")
                .font(Theme.caption)
                .foregroundStyle(Theme.dim)
        }
        .frame(maxWidth: .infinity)
        .padding(.top, 80)
    }
}
