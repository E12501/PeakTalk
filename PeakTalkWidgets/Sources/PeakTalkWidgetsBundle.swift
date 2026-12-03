//
//  PeakTalkWidgetsBundle.swift
//

import SwiftUI
import WidgetKit

@main
struct PeakTalkWidgetsBundle: WidgetBundle {
    var body: some Widget {
        PeakSessionLiveActivity()
        PeakStatusWidget()
        StartHighFlavorControl()
        StartBalancedFlavorControl()
        StartStrongVaporControl()
        StartMostVaporControl()
        BoostControl()
        StopControl()
    }
}
