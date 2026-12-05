import ExpoModulesCore
import Foundation

public final class T3PreviewTunnelModule: Module {
  public func definition() -> ModuleDefinition {
    Name("T3PreviewTunnel")

    Function("resolveAccess") { (requestId: String, url: String?) in
      T3TunnelAccess.shared.resolve(requestId: requestId, url: url)
    }

    View(T3TunnelWebView.self) {
      Events("onAccessRequest", "onNavigationChange", "onLoadError", "onPageScroll", "onPencilNote")

      Prop("environmentId") { (view: T3TunnelWebView, environmentId: String) in
        view.setEnvironment(environmentId)
      }

      Prop("topInset") { (view: T3TunnelWebView, inset: Double) in
        view.setTopInset(CGFloat(inset))
      }

      Prop("url") { (view: T3TunnelWebView, url: String) in
        view.load(url)
      }

      AsyncFunction("loadUrl") { (view: T3TunnelWebView, url: String) in
        view.navigate(url)
      }.runOnQueue(.main)

      AsyncFunction("goBack") { (view: T3TunnelWebView) in
        view.goBack()
      }.runOnQueue(.main)

      AsyncFunction("goForward") { (view: T3TunnelWebView) in
        view.goForward()
      }.runOnQueue(.main)

      AsyncFunction("reload") { (view: T3TunnelWebView) in
        view.reload()
      }.runOnQueue(.main)

      Prop("pencilEnabled") { (view: T3TunnelWebView, enabled: Bool?) in
        view.pencil.setEnabled(enabled ?? false)
      }

      Prop("pencilScope") { (view: T3TunnelWebView, scope: String?) in
        view.pencil.setScope(scope ?? "")
      }

      AsyncFunction("setPencilJobs") {
        (view: T3TunnelWebView, scope: String, jobs: [T3PencilJob]) in
        MainActor.assumeIsolated { view.pencil.setJobs(scope: scope, jobs) }
      }.runOnQueue(.main)
    }

    View(T3PencilReferenceView.self) {
      Events("onNavigationChange")

      Prop("url") { (view: T3PencilReferenceView, url: String) in
        view.load(url)
      }

      AsyncFunction("loadUrl") { (view: T3PencilReferenceView, url: String) in
        view.navigate(url)
      }.runOnQueue(.main)

      AsyncFunction("goBack") { (view: T3PencilReferenceView) in
        view.goBack()
      }.runOnQueue(.main)
    }

    View(T3InspectorResizeView.self) {
      Events("onResize")

      Prop("currentWidth") { (view: T3InspectorResizeView, width: Double) in
        view.currentWidth = width
      }

      Prop("resizeLabel") { (view: T3InspectorResizeView, label: String) in
        view.accessibilityLabel = label
      }

      Prop("resizeValue") { (view: T3InspectorResizeView, value: String) in
        view.accessibilityValue = value
      }
    }
  }
}

/// Pending asks for a tunnel URL. JavaScript owns the environment's credentials and the route in
/// use, so every connection asks it for a freshly ticketed URL.
final class T3TunnelAccess {
  static let shared = T3TunnelAccess()

  private let lock = NSLock()
  private var pending: [String: (String?) -> Void] = [:]
  private var nextId = 0

  func request(ask: (String) -> Void, completion: @escaping (String?) -> Void) {
    let requestId: String = lock.withLock {
      nextId += 1
      let requestId = "preview-tunnel-\(nextId)"
      pending[requestId] = completion
      return requestId
    }
    DispatchQueue.global().asyncAfter(deadline: .now() + 15) { [weak self] in
      self?.resolve(requestId: requestId, url: nil)
    }
    ask(requestId)
  }

  func resolve(requestId: String, url: String?) {
    let completion = lock.withLock { pending.removeValue(forKey: requestId) }
    completion?(url)
  }
}
