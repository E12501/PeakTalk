//
//  PeakControls.swift
//  Control Center and Lock Screen buttons.
//

import AppIntents
import SwiftUI
import WidgetKit

struct StartHighFlavorControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "org.monklabs.rigs.control.high") {
            ControlWidgetButton(action: ControlStartIntent(slot: 0)) {
                Label("High Flavor", systemImage: "leaf.fill")
            }
        }
        .displayName("High Flavor")
        .description("Starts the High Flavor heat cycle on your Peak Pro.")
    }
}

struct StartBalancedFlavorControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "org.monklabs.rigs.control.balanced") {
            ControlWidgetButton(action: ControlStartIntent(slot: 1)) {
                Label("Balanced Flavor", systemImage: "circle.lefthalf.filled")
            }
        }
        .displayName("Balanced Flavor")
        .description("Starts the Balanced Flavor heat cycle on your Peak Pro.")
    }
}

struct StartStrongVaporControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "org.monklabs.rigs.control.strong") {
            ControlWidgetButton(action: ControlStartIntent(slot: 2)) {
                Label("Strong Vapor", systemImage: "cloud.fill")
            }
        }
        .displayName("Strong Vapor")
        .description("Starts the Strong Vapor heat cycle on your Peak Pro.")
    }
}

struct StartMostVaporControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "org.monklabs.rigs.control.most") {
            ControlWidgetButton(action: ControlStartIntent(slot: 3)) {
                Label("Most Vapor", systemImage: "smoke.fill")
            }
        }
        .displayName("Most Vapor")
        .description("Starts the Most Vapor heat cycle on your Peak Pro.")
    }
}

struct BoostControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "org.monklabs.rigs.control.boost") {
            ControlWidgetButton(action: ControlBoostIntent()) {
                Label("Boost", systemImage: "bolt.fill")
            }
        }
        .displayName("Boost")
        .description("Boosts the current heat cycle on your Peak Pro.")
    }
}

struct StopControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "org.monklabs.rigs.control.stop") {
            ControlWidgetButton(action: ControlStopIntent()) {
                Label("Stop Heating", systemImage: "stop.circle.fill")
            }
        }
        .displayName("Stop Heating")
        .description("Stops the current heat cycle on your Peak Pro.")
    }
}
