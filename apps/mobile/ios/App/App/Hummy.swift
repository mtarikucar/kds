import Capacitor
import Network
import Security
import SwiftUI

/// The colours behind the clock and the home bar. The page asks for them, App.swift paints them.
final class Bars: ObservableObject {
    static let shared = Bars()
    @Published var top = Color("LaunchBackground")
    @Published var bottom = Color("LaunchBackground")
    /// The page is dark up there, so the clock is white.
    @Published var darkTop = true
}

/// What the panel needs from the phone and no ready-made plugin gives.
/// The other half: frontend/src/lib/native/plugins.ts
@objc(HummyPlugin)
final class HummyPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "HummyPlugin"
    let jsName = "Hummy"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(#selector(secureGet(_:))),
        CAPPluginMethod(#selector(secureSet(_:))),
        CAPPluginMethod(#selector(secureRemove(_:))),
        CAPPluginMethod(#selector(setBars(_:))),
        CAPPluginMethod(#selector(print(_:))),
        CAPPluginMethod(#selector(listPrinters(_:))),
        CAPPluginMethod(#selector(keepAwake(_:)))
    ]

    override func load() {
        // The Keychain outlives the app. Someone who deletes the app and installs it
        // again expects to be signed out.
        let installed = "hummy.installed"
        if !UserDefaults.standard.bool(forKey: installed) {
            SecItemDelete([kSecClass: kSecClassGenericPassword, kSecAttrService: Self.service] as CFDictionary)
            UserDefaults.standard.set(true, forKey: installed)
        }
    }

    // MARK: - Keychain

    private static let service = "com.hummytummy.app.session"

    private func item(_ key: String) -> [CFString: Any] {
        [kSecClass: kSecClassGenericPassword, kSecAttrService: Self.service, kSecAttrAccount: key]
    }

    @objc func secureGet(_ call: CAPPluginCall) {
        guard let key = call.getString("key") else { return call.reject("key missing") }
        var query = item(key)
        query[kSecReturnData] = true
        var found: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &found)
        switch status {
        case errSecSuccess:
            let text = (found as? Data).flatMap { String(data: $0, encoding: .utf8) }
            call.resolve(["value": text ?? NSNull()])
        case errSecItemNotFound:
            call.resolve(["value": NSNull()])
        default:
            // Locked phone, not a missing session: the page must not sign out over this.
            call.reject("keychain \(status)")
        }
    }

    @objc func secureSet(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), let value = call.getString("value") else {
            return call.reject("key or value missing")
        }
        let data: [CFString: Any] = [
            kSecValueData: Data(value.utf8),
            kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        ]
        var status = SecItemUpdate(item(key) as CFDictionary, data as CFDictionary)
        if status == errSecItemNotFound {
            status = SecItemAdd(item(key).merging(data) { _, new in new } as CFDictionary, nil)
        }
        if status == errSecSuccess { call.resolve() } else { call.reject("keychain \(status)") }
    }

    @objc func secureRemove(_ call: CAPPluginCall) {
        guard let key = call.getString("key") else { return call.reject("key missing") }
        SecItemDelete(item(key) as CFDictionary)
        call.resolve()
    }

    // MARK: - Screen

    @objc func setBars(_ call: CAPPluginCall) {
        guard let top = UIColor.capacitor.color(fromHex: call.getString("top") ?? ""),
              let bottom = UIColor.capacitor.color(fromHex: call.getString("bottom") ?? "") else {
            return call.reject("not a colour")
        }
        let dark = call.getBool("darkTop", false)
        DispatchQueue.main.async {
            Bars.shared.top = Color(top)
            Bars.shared.bottom = Color(bottom)
            Bars.shared.darkTop = dark
            call.resolve()
        }
    }

    @objc func keepAwake(_ call: CAPPluginCall) {
        let on = call.getBool("on", false)
        DispatchQueue.main.async {
            UIApplication.shared.isIdleTimerDisabled = on
            call.resolve()
        }
    }

    // MARK: - Receipt printer

    /// Bluetooth printers need Apple's accessory program on iOS; network ones do not.
    @objc func listPrinters(_ call: CAPPluginCall) {
        call.resolve(["printers": []])
    }

    @objc func print(_ call: CAPPluginCall) {
        guard let data = call.getString("data").flatMap({ Data(base64Encoded: $0) }),
              let host = call.getString("host"),
              let port = NWEndpoint.Port(rawValue: UInt16(clamping: call.getInt("port", 9100))) else {
            return call.reject("no printer address")
        }
        let queue = DispatchQueue(label: "com.hummytummy.print")
        let connection = NWConnection(host: NWEndpoint.Host(host), port: port, using: .tcp)
        var answered = false
        // Runs on `queue` only, so that the call is answered once.
        func answer(_ problem: String?) {
            if answered { return }
            answered = true
            connection.cancel()
            if let problem { call.reject(problem) } else { call.resolve() }
        }
        connection.stateUpdateHandler = { state in
            switch state {
            case .ready:
                connection.send(content: data, contentContext: .finalMessage, isComplete: true, completion: .contentProcessed { error in
                    if let error { return answer(error.localizedDescription) }
                    // Hanging up at once makes some printers drop the end of the receipt.
                    queue.asyncAfter(deadline: .now() + 0.4) { answer(nil) }
                })
            case .failed(let error):
                answer(error.localizedDescription)
            default:
                // `.waiting` too: the first time, iOS is still asking for the local network.
                break
            }
        }
        connection.start(queue: queue)
        queue.asyncAfter(deadline: .now() + 12) { answer("printer did not answer") }
    }
}
