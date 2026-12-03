import RigKit
import SwiftUI

struct PeakProDeckView: View {
    @Bindable var rig: PeakProController
    @Environment(AppModel.self) private var model
    var showsDisconnectMenu = true

    @State private var store = CustomProfileStore()
    @State private var selectedCustom: CustomProfile?
    @State private var editor: CustomProfileEditorTarget?
    @State private var sharingProfile: CustomProfile?
    @State private var cleaningBaseline: Int?

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            header

            HStack(alignment: .top, spacing: 16) {
                HeroTemperature(fahrenheit: rig.temperatureF, label: stateLabel)
                Spacer(minLength: 0)
            }

            HeatCurveView(samples: rig.history, target: rig.targetF, maximum: 630)

            if rig.isHeating {
                SessionCoachCard(title: "Live Coach", message: rig.liveCoachInsight)
            }

            HStack(spacing: 10) {
                SessionButton(
                    heating: rig.isHeating,
                    idleTitle: heatTitle,
                    secondsRemaining: rig.isAtTemperature
                        ? rig.state.secondsRemaining.map { Int($0.rounded()) }
                        : nil,
                    action: { rig.isHeating ? rig.stopSession() : startHeating() }
                )
                .disabled(!rig.state.authenticated || !rig.connected)

                if rig.isHeating {
                    Button { rig.boost() } label: {
                        Image(systemName: "bolt.fill")
                            .font(.system(size: 18, weight: .semibold))
                            .padding(16)
                            .foregroundStyle(Theme.ember)
                            .background(Theme.raised, in: Circle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Boost")
                }
            }

            profiles

            stats
            stealthRow
            cleaningReminder

            if let err = rig.lastError {
                Text(err).font(Theme.caption).foregroundStyle(.red)
            }
        }
        .deck()
        .sheet(item: $editor) { target in
            CustomProfileEditor(
                profile: target.profile,
                onSave: { saveCustom($0) },
                onDelete: { deleteCustom(target.profile) }
            )
            .presentationDetents([.medium, .large])
            .presentationBackground(Theme.surface)
        }
        .sheet(item: $sharingProfile) { profile in
            ProfileShareSheet(profile: profile)
                .presentationDetents([.medium])
                .presentationBackground(Theme.surface)
        }
        .task(id: "\(rig.state.serial ?? rig.name)-\(rig.state.totalDabs ?? -1)") {
            loadCleaningBaseline()
        }
        .task {
            for await _ in NotificationCenter.default.notifications(named: .peakTalkProfileImported) {
                store.reload()
            }
        }
    }

    private func saveCustom(_ p: CustomProfile) {
        store.save(p)
        if selectedCustom?.id == p.id { selectedCustom = p }
    }

    private func deleteCustom(_ p: CustomProfile?) {
        guard let p else { return }
        store.delete(p)
        if selectedCustom?.id == p.id { selectedCustom = nil }
    }

    private var header: some View {
        HStack(spacing: 10) {
            Text(rig.displayName).font(Theme.title).foregroundStyle(Theme.text)
            if !rig.connected {
                Text("Disconnected").font(Theme.caption).foregroundStyle(Theme.dim)
            }
            Spacer()
            BatteryBadge(percent: rig.state.batteryPercent, charging: rig.state.isCharging)
            if showsDisconnectMenu {
                Menu {
                    Button {
                        Task { await model.bluetooth?.refreshPeakProConnection() }
                    } label: {
                        Label("Refresh Connection", systemImage: "arrow.clockwise")
                    }
                    Button("Disconnect", role: .destructive) { Task { await model.disconnect(.peakPro) } }
                } label: {
                    Image(systemName: "ellipsis.circle").foregroundStyle(Theme.dim)
                }
            }
        }
    }

    private var stateLabel: String {
        guard rig.state.authenticated else { return "Pairing" }
        return rig.state.operatingState.name
    }

    private var heatTitle: String {
        if let c = selectedCustom ?? rig.activeCustomProfile {
            return "Heat to \(Int(c.fahrenheit.rounded()))°"
        }
        return rig.targetF.map { "Heat to \(Int($0))°" } ?? "Heat"
    }

    private func startHeating() {
        if let c = selectedCustom {
            rig.startCustom(c)
        } else {
            rig.startSession()
        }
    }

    private var profiles: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(rig.profiles) { p in
                    PresetChip(
                        title: p.fahrenheit.map { "\(Int($0.rounded()))°" } ?? "—",
                        detail: [p.name.isEmpty ? nil : p.name, p.seconds.map { "\(Int($0)) s" }].compactMap { $0 }.joined(separator: " · "),
                        active: selectedCustom == nil && rig.activeCustomProfile == nil && p.slot == rig.state.activeProfile,
                        action: {
                            selectedCustom = nil
                            rig.selectDeviceProfile(p.slot)
                        }
                    )
                    .contextMenu {
                        if let fahrenheit = p.fahrenheit, let seconds = p.seconds {
                            Button("Share Profile", systemImage: "square.and.arrow.up") {
                                sharingProfile = CustomProfile(
                                    name: p.name.isEmpty ? "Profile \(p.slot + 1)" : p.name,
                                    fahrenheit: fahrenheit,
                                    seconds: seconds
                                )
                            }
                        }
                    }
                }

                ForEach(store.profiles) { c in
                    PresetChip(
                        title: "\(Int(c.fahrenheit.rounded()))°",
                        detail: "\(c.name) · \(Int(c.seconds)) s",
                        active: (selectedCustom ?? rig.activeCustomProfile)?.id == c.id,
                        action: {
                            selectedCustom = c
                            rig.selectCustom(c)
                        }
                    )
                    .contextMenu {
                        Button("Edit") { editor = CustomProfileEditorTarget(profile: c) }
                        Button("Share Profile", systemImage: "square.and.arrow.up") { sharingProfile = c }
                        Button("Delete", role: .destructive) { deleteCustom(c) }
                    }
                }

                Button { editor = CustomProfileEditorTarget(profile: nil) } label: {
                    Image(systemName: "plus")
                        .font(.system(size: 17, weight: .bold))
                        .frame(minWidth: 44, minHeight: 44)
                        .foregroundStyle(Theme.dim)
                        .background(Theme.raised, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Add custom profile")
            }
        }
        .disabled(rig.isHeating)
    }
    private var stats: some View {
        HStack(spacing: 0) {
            statItem("Total dabs", rig.state.totalDabs)
        }
    }

    private func statItem(_ title: String, _ value: Int?) -> some View {
        VStack(spacing: 2) {
            Text(value.map { String($0) } ?? "—")
                .font(Theme.title)
                .foregroundStyle(Theme.text)
            Text(title)
                .font(Theme.caption)
                .foregroundStyle(Theme.dim)
        }
        .frame(maxWidth: .infinity)
    }

    private var stealthRow: some View {
        Toggle(isOn: Binding(
            get: { rig.state.stealthMode },
            set: { rig.setStealth($0) }
        )) {
            Label("Stealth mode", systemImage: "eye.slash")
                .font(Theme.body)
                .foregroundStyle(Theme.text)
        }
        .tint(Theme.ember)
        .disabled(!rig.state.authenticated || !rig.connected)
    }

    private var cleaningReminder: some View {
        let count = cleaningSessionCount
        return VStack(alignment: .leading, spacing: 8) {
            HStack {
                Label("Cleaning reminder", systemImage: count >= 100 ? "exclamationmark.bubble.fill" : "sparkles")
                    .font(Theme.body)
                    .foregroundStyle(Theme.text)
                Spacer()
                Text("\(min(count, 100))/100")
                    .font(.headline.monospacedDigit())
                    .foregroundStyle(count >= 100 ? Theme.ember : Theme.text)
            }
            ProgressView(value: Double(min(count, 100)), total: 100)
                .tint(count >= 100 ? Theme.ember : .orange)
            HStack {
                if count >= 100 {
                    Text("Time to clean your chamber.")
                        .font(Theme.caption).foregroundStyle(Theme.dim)
                }
                Spacer()
                Button("Reset counter") { markCleaned() }
                    .font(Theme.caption)
            }
        }
        .accessibilityLabel("Cleaning reminder, \(min(count, 100)) of 100 sessions")
    }

    private var cleaningSessionCount: Int {
        guard let total = rig.state.totalDabs, let cleaningBaseline else { return 0 }
        return max(0, total - cleaningBaseline)
    }

    private var cleaningKey: String {
        "peakPro.cleaningBaseline.\(rig.state.serial ?? rig.name)"
    }

    private func loadCleaningBaseline() {
        guard let total = rig.state.totalDabs else { return }
        if UserDefaults.standard.object(forKey: cleaningKey) != nil {
            cleaningBaseline = UserDefaults.standard.integer(forKey: cleaningKey)
        } else {
            let baseline = total - (total % 100)
            cleaningBaseline = baseline
            UserDefaults.standard.set(baseline, forKey: cleaningKey)
        }
    }

    private func markCleaned() {
        guard let total = rig.state.totalDabs else { return }
        cleaningBaseline = total
        UserDefaults.standard.set(total, forKey: cleaningKey)
    }
}

private struct ProfileShareSheet: View {
    @Environment(\.dismiss) private var dismiss
    let profile: CustomProfile

    var body: some View {
        NavigationStack {
            VStack(spacing: 16) {
                if let url = ProfileSharing.url(for: profile) {
                    PairingQRCode(payload: url.absoluteString)
                        .frame(width: 190, height: 190)
                        .padding(12)
                        .background(.white, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                        .accessibilityLabel("QR code for \(profile.name)")

                    Text("\(Int(profile.fahrenheit.rounded()))°F · \(Int(profile.seconds.rounded())) seconds")
                        .font(Theme.body).foregroundStyle(Theme.text)

                    ShareLink(item: url, subject: Text("PeakTalk profile: \(profile.name)"),
                              message: Text("Open this link in PeakTalk to import my heat profile.")) {
                        Label("Share Profile Link", systemImage: "square.and.arrow.up")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(Theme.ember)
                }
            }
            .padding(20)
            .navigationTitle(profile.name)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) { Button("Done") { dismiss() } }
            }
        }
    }
}
