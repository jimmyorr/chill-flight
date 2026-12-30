import UIKit
import Capacitor
import WebKit

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = BridgeViewController()
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}

/// Keeps the launch screen up until the page has drawn its loading screen
class BridgeViewController: CAPBridgeViewController, WKScriptMessageHandler {
    private var launchCover: UIView?

    override func webView(with frame: CGRect, configuration: WKWebViewConfiguration) -> WKWebView {
        return GameWebView(frame: frame, configuration: configuration)
    }

    override func capacitorDidLoad() {
        guard let webView = webView,
              let cover = UIStoryboard(name: "LaunchScreen", bundle: nil).instantiateInitialViewController()?.view
        else { return }
        cover.frame = webView.bounds
        cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.addSubview(cover)
        launchCover = cover

        // index.html posts this once its loading screen is drawn
        webView.configuration.userContentController.add(self, name: "launchScreen")
        // Never hold the page back if it doesn't
        DispatchQueue.main.asyncAfter(deadline: .now() + 4) { [weak self] in
            self?.hideLaunchCover()
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        hideLaunchCover()
    }

    private func hideLaunchCover() {
        guard let cover = launchCover else { return }
        launchCover = nil
        UIView.animate(withDuration: 0.25, animations: {
            cover.alpha = 0
        }, completion: { _ in
            cover.removeFromSuperview()
        })
    }
}

/// Drops the bar of arrows and "Done" that web forms get above the keyboard
class GameWebView: WKWebView {
    override var inputAccessoryView: UIView? {
        return nil
    }
}
