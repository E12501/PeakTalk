import SwiftUI

struct SessionHistoryView: View {
    @State private var store = SessionHistoryStore.shared

    var body: some View {
        Group {
            if store.sessions.isEmpty {
                ContentUnavailableView(
                    "No Sessions Yet",
                    systemImage: "clock.arrow.circlepath",
                    description: Text("Completed sessions will appear here with their temperature curves.")
                )
            } else {
                List {
                    Section {
                        PersonalInsightsCard(sessions: store.sessions)
                    }
                    .listRowBackground(Theme.surface)

                    ForEach(store.sessions) { session in
                        NavigationLink {
                            SessionDetailView(session: session, onDelete: { store.delete(session) })
                        } label: {
                            SessionHistoryRow(session: session)
                        }
                        .listRowBackground(Theme.surface)
                    }
                    .onDelete(perform: store.delete)
                }
                .scrollContentBackground(.hidden)
            }
        }
        .background(Theme.background.ignoresSafeArea())
        .navigationTitle("Session History")
    }
}

private struct PersonalInsightsCard: View {
    let sessions: [SessionRecord]

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Label("Personal Records & Insights", systemImage: "chart.bar.xaxis")
                .font(Theme.title).foregroundStyle(Theme.text)

            HStack(spacing: 0) {
                metric("Most used", mostUsedProfile)
                metric("Average temp", averageTemperature)
            }
            HStack(spacing: 0) {
                metric("Longest", longestSession)
                metric("This week", "\(weeklyTotal) sessions")
            }

            VStack(alignment: .leading, spacing: 8) {
                Text("Weekly activity").font(.headline).foregroundStyle(Theme.text)
                HStack(alignment: .bottom, spacing: 8) {
                    ForEach(weeklyActivity, id: \.date) { day in
                        VStack(spacing: 5) {
                            RoundedRectangle(cornerRadius: 4)
                                .fill(day.count == 0 ? Theme.raised : Theme.ember)
                                .frame(height: max(5, CGFloat(day.count) / CGFloat(maxWeeklyCount) * 52))
                            Text(day.label).font(.caption2).foregroundStyle(Theme.dim)
                        }
                        .frame(maxWidth: .infinity)
                        .accessibilityLabel("\(day.label), \(day.count) sessions")
                    }
                }
                .frame(height: 72, alignment: .bottom)
            }

            Label(batteryInsight, systemImage: "battery.75percent")
                .font(Theme.caption).foregroundStyle(Theme.dim)
        }
        .padding(.vertical, 8)
    }

    private func metric(_ title: LocalizedStringKey, _ value: String) -> some View {
        VStack(spacing: 4) {
            Text(value).font(.headline.monospacedDigit()).foregroundStyle(Theme.text)
                .lineLimit(1).minimumScaleFactor(0.75)
            Text(title).font(Theme.caption).foregroundStyle(Theme.dim)
        }
        .frame(maxWidth: .infinity)
    }

    private var mostUsedProfile: String {
        let names = sessions.compactMap(\.profileName)
        return Dictionary(grouping: names, by: { $0 }).max { $0.value.count < $1.value.count }?.key ?? "—"
    }

    private var averageTemperature: String {
        let values = sessions.compactMap(\.averageFahrenheit)
        guard !values.isEmpty else { return "—" }
        return "\(Int((values.reduce(0, +) / Double(values.count)).rounded()))°F"
    }

    private var longestSession: String {
        guard let longest = sessions.map(\.duration).max() else { return "—" }
        return Duration.seconds(longest).formatted(.units(allowed: [.minutes, .seconds], width: .abbreviated))
    }

    private var weeklyActivity: [(date: Date, label: String, count: Int)] {
        let calendar = Calendar.current
        let today = calendar.startOfDay(for: Date())
        return (0..<7).reversed().compactMap { offset in
            guard let date = calendar.date(byAdding: .day, value: -offset, to: today),
                  let next = calendar.date(byAdding: .day, value: 1, to: date) else { return nil }
            let count = sessions.count { $0.startedAt >= date && $0.startedAt < next }
            return (date, date.formatted(.dateTime.weekday(.narrow)), count)
        }
    }

    private var weeklyTotal: Int { weeklyActivity.reduce(0) { $0 + $1.count } }
    private var maxWeeklyCount: Int { max(weeklyActivity.map(\.count).max() ?? 0, 1) }

    private var batteryInsight: String {
        let usage = sessions.compactMap(\.batteryUsed).filter { $0 > 0 }
        guard !usage.isEmpty else { return "Battery patterns will appear after a few new sessions." }
        let average = Double(usage.reduce(0, +)) / Double(usage.count)
        let projected = Int((100 / max(average, 1)).rounded())
        return "Average battery use is \(Int(average.rounded()))% per session—about \(projected) sessions per charge."
    }
}

private struct SessionHistoryRow: View {
    let session: SessionRecord

    var body: some View {
        HStack(spacing: 14) {
            Image(systemName: session.device == .peakPro ? "flame.fill" : "waveform.path.ecg")
                .font(.title3)
                .foregroundStyle(Theme.heat(session.targetFahrenheit ?? 450))
                .frame(width: 36, height: 36)
                .background(Theme.raised, in: Circle())

            VStack(alignment: .leading, spacing: 4) {
                Text(session.profileName ?? session.deviceName)
                    .font(.headline)
                    .foregroundStyle(Theme.text)
                Text(session.startedAt, format: .dateTime.month(.abbreviated).day().hour().minute())
                    .font(Theme.caption)
                    .foregroundStyle(Theme.dim)
            }

            Spacer()

            VStack(alignment: .trailing, spacing: 4) {
                Text(session.targetFahrenheit.map { "\(Int($0.rounded()))°F" } ?? "—")
                    .font(.headline.monospacedDigit())
                    .foregroundStyle(Theme.text)
                Text(Duration.seconds(session.duration), format: .units(allowed: [.minutes, .seconds], width: .abbreviated))
                    .font(Theme.caption.monospacedDigit())
                    .foregroundStyle(Theme.dim)
            }
        }
        .padding(.vertical, 6)
    }
}

private struct SessionDetailView: View {
    @Environment(\.dismiss) private var dismiss
    let session: SessionRecord
    let onDelete: () -> Void

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(session.profileName ?? session.deviceName)
                        .font(Theme.title)
                        .foregroundStyle(Theme.text)
                    Text(session.startedAt, format: .dateTime.weekday(.wide).month(.wide).day().hour().minute())
                        .font(Theme.caption)
                        .foregroundStyle(Theme.dim)
                }

                HeatCurveView(samples: session.samples, target: session.targetFahrenheit, maximum: 750)

                SessionCoachCard(title: "Session Insight", message: session.coachInsight)

                HStack(spacing: 0) {
                    metric("Target", session.targetFahrenheit.map { "\(Int($0.rounded()))°" } ?? "—")
                    metric("Peak", session.peakFahrenheit.map { "\(Int($0.rounded()))°" } ?? "—")
                    metric("Average", session.averageFahrenheit.map { "\(Int($0.rounded()))°" } ?? "—")
                }

                HStack(spacing: 0) {
                    metric("Actual", Duration.seconds(session.duration).formatted(.units(allowed: [.minutes, .seconds], width: .abbreviated)))
                    metric("Planned", session.plannedSeconds.map { Duration.seconds($0).formatted(.units(allowed: [.minutes, .seconds], width: .abbreviated)) } ?? "—")
                    metric(session.device == .peakPro ? "Boosts" : "Extensions", (session.adjustmentCount ?? 0).formatted())
                }
            }
            .deck()
            .padding(16)
        }
        .background(Theme.background.ignoresSafeArea())
        .navigationTitle(session.device.rawValue)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button("Delete", role: .destructive) {
                    onDelete()
                    dismiss()
                }
            }
        }
    }

    private func metric(_ title: LocalizedStringKey, _ value: String) -> some View {
        VStack(spacing: 4) {
            Text(value)
                .font(.headline.monospacedDigit())
                .foregroundStyle(Theme.text)
            Text(title)
                .font(Theme.caption)
                .foregroundStyle(Theme.dim)
        }
        .frame(maxWidth: .infinity)
    }
}
