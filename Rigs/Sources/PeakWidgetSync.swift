//
//  PeakWidgetSync.swift
//  App only. Saves the latest readings for the widgets and refreshes them.
//

@preconcurrency import ActivityKit
import Foundation
import RigKit
import WidgetKit

@MainActor
enum PeakWidgetSync {
    private static var lastBattery: Int?
    private static var lastHeating: Bool?
    private static var lastSave = Date.distantPast
    private static var lastReload = Date.distantPast
    private static var liveActivity: Activity<PeakSessionAttributes>?
    private static var lastActivityUpdate = Date.distantPast

    static func push(_ s: PeakPro.State) {
        guard s.authenticated else { return }

        let now = Date()
        updateLiveActivity(with: s, now: now)

        let changed = lastBattery != s.batteryPercent || lastHeating != s.isHeating
        // Updates arrive often while heating; don't write on every one.
        guard changed || now.timeIntervalSince(lastSave) > 5 else { return }

        let p = s.activeProfileSettings
        PeakStore.save(PeakSnapshot(
            batteryPercent: s.batteryPercent,
            isCharging: s.isCharging,
            bowlFahrenheit: s.temperatureFahrenheit,
            targetFahrenheit: s.isHeating ? s.commandedFahrenheit : nil,
            stateName: s.operatingState.name,
            isHeating: s.isHeating,
            secondsRemaining: s.secondsRemaining.map { Int($0.rounded()) },
            profileName: p.name.isEmpty ? "Profile \(p.slot + 1)" : p.name,
            updatedAt: now,
            activeProfileSlot: s.activeProfile,
            profiles: s.profiles.map {
                PeakProfileSummary(
                    slot: $0.slot,
                    name: $0.name.isEmpty ? "Profile \($0.slot + 1)" : $0.name,
                    fahrenheit: $0.fahrenheit.map { Int($0.rounded()) }
                )
            }
        ))
        lastSave = now

        // Widgets have a daily refresh budget, so reload sparingly.
        if changed || now.timeIntervalSince(lastReload) > 300 {
            lastBattery = s.batteryPercent
            lastHeating = s.isHeating
            lastReload = now
            WidgetCenter.shared.reloadAllTimelines()
        }
    }

    private static func updateLiveActivity(with state: PeakPro.State, now: Date) {
        if liveActivity == nil {
            liveActivity = Activity<PeakSessionAttributes>.activities.first
        }

        guard state.isHeating else {
            guard let activity = liveActivity else { return }
            liveActivity = nil
            let finalState = contentState(from: state, finished: true)
            Task {
                await activity.end(
                    ActivityContent(state: finalState, staleDate: nil),
                    dismissalPolicy: .after(now.addingTimeInterval(30))
                )
            }
            return
        }

        let contentState = contentState(from: state, finished: false)
        let staleDate = now.addingTimeInterval(10)

        if let activity = liveActivity {
            guard now.timeIntervalSince(lastActivityUpdate) >= 1 else { return }
            lastActivityUpdate = now
            Task {
                await activity.update(ActivityContent(state: contentState, staleDate: staleDate))
            }
            return
        }

        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        let profile = state.activeProfileSettings
        let profileName = profile.name.isEmpty ? "Profile \(profile.slot + 1)" : profile.name
        do {
            liveActivity = try Activity.request(
                attributes: PeakSessionAttributes(profileName: profileName),
                content: ActivityContent(state: contentState, staleDate: staleDate),
                pushType: nil
            )
            lastActivityUpdate = now
        } catch {
            // Live Activities may be disabled in Settings or unavailable while
            // the app is transitioning to the background. Heating still works.
        }
    }

    private static func contentState(
        from state: PeakPro.State,
        finished: Bool
    ) -> PeakSessionAttributes.ContentState {
        let current = Int((state.temperatureFahrenheit ?? 0).rounded())
        let target = Int((state.commandedFahrenheit ?? state.activeProfileSettings.fahrenheit ?? 0).rounded())
        let remaining = finished ? 0 : Int((state.secondsRemaining ?? state.activeProfileSettings.seconds ?? 0).rounded(.up))
        let progress: Double
        if let elapsed = state.elapsedSeconds, let total = state.totalSeconds, total > 0 {
            progress = min(max(elapsed / total, 0), 1)
        } else if target > 0 {
            progress = min(max(Double(current) / Double(target), 0), 1)
        } else {
            progress = 0
        }

        return PeakSessionAttributes.ContentState(
            currentTemperature: current,
            targetTemperature: target,
            secondsRemaining: remaining,
            progress: progress,
            status: finished ? "Session complete" : state.operatingState.name
        )
    }
}
