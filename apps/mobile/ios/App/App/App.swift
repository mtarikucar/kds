import SwiftUI
import Capacitor

@main
struct CapacitorApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) var appDelegate
    @ObservedObject private var bars = Bars.shared

    var body: some Scene {
        WindowGroup {
            // The page stays between the clock and the home bar; these two colours
            // carry it on behind them.
            CapacitorView()
                .background {
                    VStack(spacing: 0) {
                        bars.top
                        bars.bottom
                    }
                    .ignoresSafeArea()
                }
                .preferredColorScheme(bars.darkTop ? .dark : .light)
                .onOpenURL { url in
                    SceneDelegateProxy.shared.handle(openURL: url)
                }
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                    SceneDelegateProxy.shared.handle(userActivity: activity)
                }
        }
    }
}
