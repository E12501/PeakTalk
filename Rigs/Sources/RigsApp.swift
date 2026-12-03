import AppIntents
import SwiftUI

@main
struct RigsApp: App {
    @State private var model = AppModel.shared
    @Environment(\.scenePhase) private var scenePhase

    init() {
        PeakProShortcuts.updateAppShortcutParameters()
    }
    
    var body: some Scene {
        WindowGroup {
            DashboardView()
                .environment(model)
                .preferredColorScheme(.dark)
                .tint(Theme.ember)
                .onOpenURL { url in
                    let store = CustomProfileStore()
                    if let profile = store.importProfile(from: url) {
                        NotificationCenter.default.post(name: .peakTalkProfileImported, object: profile.name)
                        return
                    }
                    if let remoteCode = RemoteLink.pairingCodeFromScan(url.absoluteString) {
                        RemoteClient.shared.setCode(remoteCode)
                    }
                }
        }
        .onChange(of: scenePhase, initial: true) { _, newPhase in
            guard newPhase == .active else { return }
            Task { await model.bluetooth?.reconnectRemembered() }
        }
    }
}
