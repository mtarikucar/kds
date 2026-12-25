import Capacitor
import SwiftUI

final class HummyViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(HummyPlugin())
        // The panel has no dark version, so its menus and keyboard stay light with it.
        overrideUserInterfaceStyle = .light
    }
}

struct CapacitorView: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> CAPBridgeViewController {
        HummyViewController()
    }

    func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}
