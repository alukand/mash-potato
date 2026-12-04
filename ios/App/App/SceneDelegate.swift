import UIKit
import Capacitor

// The app's one window. Apps built with the iOS 27 SDK must use the UIScene
// lifecycle or they are killed at launch; this is Capacitor's own delegate
// from the 8.5 migration guide (capacitorjs.com/docs/updating/8-5), unchanged.
// URL opens and universal links arrive HERE now, not in AppDelegate: the
// proxy hands them to Capacitor, which is how the email sign-in links reach
// src/lib/authLinks.ts (appUrlOpen and App.getLaunchUrl).
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = CAPBridgeViewController()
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
