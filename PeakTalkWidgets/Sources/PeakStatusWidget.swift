import SwiftUI
import WidgetKit

struct PeakEntry: TimelineEntry {
    let date: Date
    let snapshot: PeakSnapshot
}

struct PeakProvider: TimelineProvider {
    func placeholder(in context: Context) -> PeakEntry {
        PeakEntry(date: Date(), snapshot: .sample)
    }

    func getSnapshot(in context: Context, completion: @escaping (PeakEntry) -> Void) {
        completion(PeakEntry(date: Date(), snapshot: PeakStore.load() ?? .sample))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<PeakEntry>) -> Void) {
        let entry = PeakEntry(date: Date(), snapshot: PeakStore.load() ?? .sample)
        completion(Timeline(entries: [entry], policy: .after(Date().addingTimeInterval(60))))
    }
}

struct PeakWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: PeakEntry

    var body: some View {
        switch family {
        case .systemMedium:
            mediumView
        case .accessoryInline, .accessoryCircular, .accessoryRectangular:
            profileEmojiView
        default:
            smallView
        }
    }

    private var smallView: some View {
        VStack(spacing: 14) {
            metric(symbol: "thermometer.medium", value: temperatureText, suffix: "°F")
            Divider()
            metric(symbol: batterySymbol, value: batteryText, suffix: "")
        }
        .padding()
    }

    private var mediumView: some View {
        HStack(spacing: 20) {
            metric(symbol: "thermometer.medium", value: temperatureText, suffix: "°F")
            Divider()
            metric(symbol: batterySymbol, value: batteryText, suffix: "")
        }
        .padding()
    }

    private var profileEmojiView: some View {
        Text(profileEmoji)
            .font(.system(size: 30))
            .minimumScaleFactor(0.5)
            .accessibilityLabel("\(entry.snapshot.profileName) profile")
    }

    private func metric(symbol: String, value: String, suffix: String) -> some View {
        VStack(spacing: 5) {
            Image(systemName: symbol)
                .font(.title3)
                .foregroundStyle(.orange)
            Text(value + suffix)
                .font(.system(.title2, design: .rounded, weight: .bold))
                .minimumScaleFactor(0.7)
                .lineLimit(1)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private var temperatureText: String {
        guard let temperature = entry.snapshot.bowlFahrenheit else { return "--" }
        return String(Int(temperature.rounded()))
    }

    private var batteryText: String {
        entry.snapshot.batteryPercent.map { "\($0)%" } ?? "--%"
    }

    private var batterySymbol: String {
        entry.snapshot.isCharging ? "battery.100percent.bolt" : "battery.75percent"
    }

    private var profileEmoji: String {
        let name = entry.snapshot.profileName.lowercased()
        if name.contains("flavor") || name.contains("flavour") { return "😋" }
        if name.contains("balanced") { return "⚖️" }
        if name.contains("strong") { return "💨" }
        if name.contains("most") { return "☁️" }

        switch entry.snapshot.activeProfileSlot {
        case 0: return "😋"
        case 1: return "⚖️"
        case 2: return "💨"
        case 3: return "☁️"
        default: return "🔥"
        }
    }
}

struct PeakStatusWidget: Widget {
    let kind = "org.monklabs.rigs.status"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: PeakProvider()) { entry in
            PeakWidgetView(entry: entry)
                .containerBackground(for: .widget) {
                    LinearGradient(
                        colors: [Color.orange.opacity(0.18), Color.purple.opacity(0.12)],
                        startPoint: .topLeading,
                        endPoint: .bottomTrailing
                    )
                }
        }
        .configurationDisplayName("PeakTalk Status")
        .description("See your Peak Pro temperature and battery at a glance.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryInline, .accessoryCircular, .accessoryRectangular])
    }
}

#Preview(as: .systemSmall) {
    PeakStatusWidget()
} timeline: {
    PeakEntry(date: .now, snapshot: .sample)
}
