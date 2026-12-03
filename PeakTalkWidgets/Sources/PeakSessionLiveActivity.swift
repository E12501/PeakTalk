import ActivityKit
import SwiftUI
import WidgetKit

struct PeakSessionLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: PeakSessionAttributes.self) { context in
            PeakSessionLockScreenView(context: context)
                .activityBackgroundTint(Color.black.opacity(0.9))
                .activitySystemActionForegroundColor(.orange)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    temperature(context.state.currentTemperature)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    remaining(context.state.secondsRemaining)
                }
                DynamicIslandExpandedRegion(.center) {
                    Text(context.attributes.profileName)
                        .font(.headline)
                        .lineLimit(1)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    ProgressView(value: context.state.progress)
                        .tint(.orange)
                }
            } compactLeading: {
                Image(systemName: "flame.fill")
                    .foregroundStyle(.orange)
            } compactTrailing: {
                Text("\(context.state.currentTemperature)°")
                    .monospacedDigit()
            } minimal: {
                Image(systemName: "flame.fill")
                    .foregroundStyle(.orange)
            }
            .keylineTint(.orange)
        }
    }

    private func temperature(_ value: Int) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text("\(value)°")
                .font(.title2.bold())
                .monospacedDigit()
            Text("Bowl")
                .font(.caption2)
                .foregroundStyle(.secondary)
        }
    }

    private func remaining(_ seconds: Int) -> some View {
        VStack(alignment: .trailing, spacing: 0) {
            Text("\(seconds)s")
                .font(.title2.bold())
                .monospacedDigit()
            Text("Remaining")
                .font(.caption2)
                .foregroundStyle(.secondary)
        }
    }
}

private struct PeakSessionLockScreenView: View {
    let context: ActivityViewContext<PeakSessionAttributes>

    var body: some View {
        VStack(spacing: 12) {
            HStack {
                Label(context.attributes.profileName, systemImage: "flame.fill")
                    .font(.headline)
                    .foregroundStyle(.orange)
                Spacer()
                Text(context.state.status)
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }

            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("\(context.state.currentTemperature)°F")
                        .font(.system(.title, design: .rounded, weight: .bold))
                        .monospacedDigit()
                    Text("Target \(context.state.targetTemperature)°F")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                Spacer()
                VStack(alignment: .trailing, spacing: 2) {
                    Text("\(context.state.secondsRemaining)s")
                        .font(.system(.title, design: .rounded, weight: .bold))
                        .monospacedDigit()
                    Text("Remaining")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }

            ProgressView(value: context.state.progress)
                .tint(.orange)
        }
        .padding()
    }
}
