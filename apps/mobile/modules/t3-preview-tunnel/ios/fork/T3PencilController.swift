import ExpoModulesCore
import UIKit
import WebKit

struct T3PencilJob: Record {
  @Field var id: String = ""
  @Field var state: T3PencilJobState = .waiting
  @Field var text: String = ""
}

enum T3PencilJobState: String, Enumerable {
  case waiting, working, done, failed
}

private struct T3PencilError: LocalizedError {
  let errorDescription: String?
  init(_ description: String) { errorDescription = description }
}

/// Pencil annotations on a tunnel webview: the overlay in its own content world, squeeze to send
/// and double-tap to undo, finger-only scrolling, screenshots, and REF chips dropped on the page.
@MainActor
final class T3PencilController: NSObject, WKScriptMessageHandlerWithReply,
  UIPencilInteractionDelegate, UIDropInteractionDelegate
{
  private static let world = WKContentWorld.world(name: "pencil")
  private static let overlayScript: String = {
    let bundle = [Bundle.main, Bundle(for: T3PencilController.self)].lazy
      .compactMap { $0.url(forResource: "T3PencilOverlay", withExtension: "bundle") }
      .compactMap(Bundle.init(url:)).first
    guard let url = bundle?.url(forResource: "pencil-overlay", withExtension: "js"),
      let source = try? String(contentsOf: url, encoding: .utf8)
    else { fatalError("pencil-overlay.js is missing from the T3PencilOverlay resource bundle") }
    return source
  }()

  /// How long a note may go unmentioned in the app's job list before its pill is dropped.
  private static let acknowledgeTimeout: Duration = .seconds(10)

  private weak var host: T3TunnelWebView?
  private weak var webView: WKWebView?
  private var enabled = false
  private var installed: Installed?
  private var feedback: UICanvasFeedbackGenerator?
  private var dropTarget: UIView?
  /// Names the page storage the overlay keeps its notes' geometry in, one per thread.
  private var scope = ""
  /// Bumped when a document commits or Pencil turns off, which ends any capture in flight.
  private var generation = 0
  private var captured: Captured?
  /// REF snips dropped on the page and not sent yet.
  private var placedSnips: Set<String> = []
  /// The app's job states, nil until it pushes the first list.
  private var jobs: [T3PencilJob]?
  /// Notes sent to JavaScript that its job list doesn't include yet.
  private var unacknowledged: [String] = []

  /// Screenshots belong to the document and address they were taken of.
  private struct Captured {
    let generation: Int
    let url: URL?
    let images: [String: UIImage]
  }

  /// What enabling changed, so disabling can put it back.
  private struct Installed {
    let pencil: UIPencilInteraction
    let panTouchTypes: [NSNumber]
    let pinchTouchTypes: [NSNumber]?
    let allowsLinkPreview: Bool
    let observers: [NSObjectProtocol]
  }

  init(host: T3TunnelWebView) {
    self.host = host
  }

  isolated deinit {
    for observer in installed?.observers ?? [] { NotificationCenter.default.removeObserver(observer) }
    releasePlacedSnips()
  }

  func setEnabled(_ enabled: Bool) {
    self.enabled = enabled
    if enabled { install() } else { uninstall() }
  }

  func setScope(_ scope: String) {
    guard scope != self.scope else { return }
    self.scope = scope
    callOverlay("window.__pencil?.rescope(scope)", arguments: ["scope": scope])
  }

  func attach(_ webView: WKWebView) {
    self.webView = webView
    install()
  }

  /// A new document replaced the page, and with it the overlay's draft.
  func didCommit() {
    invalidateCapture()
    releasePlacedSnips()
  }

  func setJobs(_ jobs: [T3PencilJob]) {
    let known = Set(jobs.map(\.id))
    unacknowledged.removeAll { known.contains($0) }
    self.jobs = jobs
    pushJobs()
  }

  private func pushJobs() {
    guard let views = jobViews() else { return }
    callOverlay("window.__pencil?.jobs(views)", arguments: ["views": views])
  }

  private func invalidateCapture() {
    generation += 1
    captured = nil
  }

  private func releasePlacedSnips() {
    for id in placedSnips { T3PencilSnip.live[id] = nil }
    placedSnips = []
  }

  private func install() {
    guard enabled, installed == nil, let host, let webView else { return }
    let content = webView.configuration.userContentController
    content.addScriptMessageHandler(self, contentWorld: Self.world, name: "pencil")
    content.addUserScript(
      WKUserScript(
        source: Self.overlayScript, injectionTime: .atDocumentEnd, forMainFrameOnly: true,
        in: Self.world))
    if webView.url != nil {
      webView.evaluateJavaScript(Self.overlayScript, in: nil, in: Self.world, completionHandler: nil)
    }

    let scrollView = webView.scrollView
    let pencil = UIPencilInteraction(delegate: self)
    host.addInteraction(pencil)
    installed = Installed(
      pencil: pencil,
      panTouchTypes: scrollView.panGestureRecognizer.allowedTouchTypes,
      pinchTouchTypes: scrollView.pinchGestureRecognizer?.allowedTouchTypes,
      allowsLinkPreview: webView.allowsLinkPreview,
      observers: [
        NotificationCenter.default.addObserver(
          forName: T3PencilSnip.dragBegan, object: nil, queue: .main
        ) { [weak self] _ in MainActor.assumeIsolated { self?.showDropTarget() } },
        NotificationCenter.default.addObserver(
          forName: T3PencilSnip.dragEnded, object: nil, queue: .main
        ) { [weak self] _ in MainActor.assumeIsolated { self?.hideDropTarget() } },
      ]
    )
    let fingers = [NSNumber(value: UITouch.TouchType.direct.rawValue)]
    scrollView.panGestureRecognizer.allowedTouchTypes = fingers
    scrollView.pinchGestureRecognizer?.allowedTouchTypes = fingers
    webView.allowsLinkPreview = false
  }

  private func uninstall() {
    invalidateCapture()
    releasePlacedSnips()
    guard let installed else { return }
    self.installed = nil
    for observer in installed.observers { NotificationCenter.default.removeObserver(observer) }
    host?.removeInteraction(installed.pencil)
    hideDropTarget()
    guard let webView else { return }
    let content = webView.configuration.userContentController
    content.removeScriptMessageHandler(forName: "pencil", contentWorld: Self.world)
    let others = content.userScripts.filter { $0.source != Self.overlayScript }
    content.removeAllUserScripts()
    others.forEach(content.addUserScript)
    callOverlay("window.__pencil?.unmount()")
    webView.scrollView.panGestureRecognizer.allowedTouchTypes = installed.panTouchTypes
    if let pinch = installed.pinchTouchTypes {
      webView.scrollView.pinchGestureRecognizer?.allowedTouchTypes = pinch
    }
    webView.allowsLinkPreview = installed.allowsLinkPreview
  }

  private func callOverlay(_ script: String, arguments: [String: Any] = [:]) {
    webView?.callAsyncJavaScript(
      script, arguments: arguments, in: nil, in: Self.world, completionHandler: nil)
  }

  private func jobViews() -> [[String: String]]? {
    guard let jobs else { return nil }
    let pending = unacknowledged.map { ["id": $0, "state": "waiting", "text": "Sending…"] }
    return jobs.map { ["id": $0.id, "state": $0.state.rawValue, "text": $0.text] } + pending
  }

  // MARK: Pencil gestures

  func pencilInteraction(
    _ interaction: UIPencilInteraction, didReceiveSqueeze squeeze: UIPencilInteraction.Squeeze
  ) {
    guard squeeze.phase == .ended, let host, host.window != nil else { return }
    callOverlay("window.__pencil?.send()")
    if let location = squeeze.hoverPose?.location {
      if feedback == nil { feedback = UICanvasFeedbackGenerator(view: host) }
      feedback?.pathCompleted(at: location)
    }
  }

  func pencilInteraction(
    _ interaction: UIPencilInteraction, didReceiveTap tap: UIPencilInteraction.Tap
  ) {
    guard host?.window != nil else { return }
    callOverlay("window.__pencil?.undo()")
  }

  // MARK: REF drop

  /// WKWebView's own drop handling would take the chip, so a clear view covers it during the drag.
  private func showDropTarget() {
    guard dropTarget == nil, let host, let webView else { return }
    let target = UIView(frame: webView.frame)
    target.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    target.addInteraction(UIDropInteraction(delegate: self))
    host.insertSubview(target, aboveSubview: webView)
    dropTarget = target
  }

  private func hideDropTarget() {
    dropTarget?.removeFromSuperview()
    dropTarget = nil
  }

  func dropInteraction(_ interaction: UIDropInteraction, canHandle session: UIDropSession) -> Bool {
    T3PencilSnip.from(session) != nil
  }

  func dropInteraction(
    _ interaction: UIDropInteraction, sessionDidUpdate session: UIDropSession
  ) -> UIDropProposal {
    UIDropProposal(operation: .copy)
  }

  func dropInteraction(_ interaction: UIDropInteraction, performDrop session: UIDropSession) {
    guard let snip = T3PencilSnip.from(session), let webView else { return }
    let center = session.location(in: webView)
    let size = snip.chipImageSize
    let frame = CGRect(
      x: center.x - size.width / 2, y: center.y - size.height / 2, width: size.width,
      height: size.height)
    let page = pageRect(frame, in: webView)
    let image = snip.image
    let width = min(image.size.width, 1000)
    let scaled =
      image.preparingThumbnail(
        of: CGSize(width: width, height: width * image.size.height / max(image.size.width, 1)))
      ?? image
    let jpeg = scaled.jpegData(compressionQuality: 0.85) ?? Data()
    placedSnips.insert(snip.id)
    callOverlay(
      "window.__pencil?.reference(detail)",
      arguments: [
        "detail": [
          "refId": snip.id,
          "image": "data:image/jpeg;base64,\(jpeg.base64EncodedString())",
          "x": page.minX,
          "y": page.minY,
          "width": page.width,
          "height": page.height,
        ] as [String: Any]
      ])
  }

  /// Document coordinates: WKWebView zooms its content view, whose bounds are CSS pixels.
  private func pageRect(_ rect: CGRect, in webView: WKWebView) -> CGRect {
    let scrollView = webView.scrollView
    if let content = scrollView.delegate?.viewForZooming?(in: scrollView) {
      return webView.convert(rect, to: content)
    }
    let zoom = scrollView.zoomScale
    let origin = scrollView.contentOffset
    return CGRect(
      x: (rect.minX + origin.x) / zoom, y: (rect.minY + origin.y) / zoom,
      width: rect.width / zoom, height: rect.height / zoom)
  }

  // MARK: Bridge from the overlay

  func userContentController(
    _ userContentController: WKUserContentController,
    didReceive message: WKScriptMessage,
    replyHandler: @escaping @MainActor @Sendable (Any?, String?) -> Void
  ) {
    guard message.frameInfo.isMainFrame, let body = message.body as? String,
      let json = try? JSONSerialization.jsonObject(with: Data(body.utf8)) as? [String: Any],
      let type = json["type"] as? String
    else { return replyHandler(nil, "Malformed message") }
    Task {
      do {
        let reply: Any =
          switch type {
          case "capture": try await capture(json)
          case "send": try send(json)
          case "hello": ["scope": scope, "jobs": (jobViews() as Any?) ?? NSNull()] as [String: Any]
          case "release": release(json["refId"] as? String)
          default: throw T3PencilError("Unknown message \(type)")
          }
        let data = try JSONSerialization.data(withJSONObject: reply, options: .fragmentsAllowed)
        replyHandler(String(decoding: data, as: UTF8.self), nil)
      } catch {
        replyHandler(nil, error.localizedDescription)
      }
    }
  }

  private func capture(_ json: [String: Any]) async throws -> [String: Any] {
    guard let host, let webView else { throw T3PencilError("The page is gone") }
    invalidateCapture()
    let owner = generation
    let url = webView.url
    let pageChanged = T3PencilError("The page changed while capturing. Send again.")
    var images: [String: UIImage] = [:]
    func snapshot() async throws -> String {
      let image = try await webView.takeSnapshot(configuration: nil)
      guard generation == owner else { throw pageChanged }
      let id = UUID().uuidString
      images[id] = image
      return id
    }

    if json["mode"] as? String == "visible" {
      let id = try await snapshot()
      captured = Captured(generation: owner, url: url, images: images)
      return ["captureIds": [id]]
    }
    let areas = (json["areas"] as? [[String: Any]] ?? []).map { area in
      CGRect(
        x: (area["x"] as? NSNumber)?.doubleValue ?? 0,
        y: (area["y"] as? NSNumber)?.doubleValue ?? 0,
        width: (area["width"] as? NSNumber)?.doubleValue ?? 0,
        height: (area["height"] as? NSNumber)?.doubleValue ?? 0
      )
    }
    // Scrolling to each area happens under a frozen picture of the page, so the user sees nothing move.
    let scrollView = webView.scrollView
    let saved = (zoom: scrollView.zoomScale, offset: scrollView.contentOffset)
    let cover = UIImageView(image: try await webView.takeSnapshot(configuration: nil))
    guard generation == owner else { throw pageChanged }
    cover.frame = webView.frame
    host.insertSubview(cover, aboveSubview: webView)

    var ids: [String] = []
    var failure: Error?
    let base = scrollView.minimumZoomScale
    let zoomed = abs(scrollView.zoomScale - base) > 0.01
    scrollView.setZoomScale(base, animated: false)
    if zoomed { try? await Task.sleep(for: .milliseconds(350)) }
    for area in areas {
      guard generation == owner else {
        failure = pageChanged
        break
      }
      let top = -scrollView.adjustedContentInset.top
      let maxY = max(
        top,
        scrollView.contentSize.height - scrollView.bounds.height
          + scrollView.adjustedContentInset.bottom)
      let y = min(max(area.minY * base + top, top), maxY)
      scrollView.setContentOffset(CGPoint(x: 0, y: y), animated: false)
      try? await Task.sleep(for: .milliseconds(300))
      do {
        ids.append(try await snapshot())
      } catch {
        failure = error
        break
      }
    }

    // A document that replaced this one keeps its own scroll position.
    if generation == owner {
      scrollView.setZoomScale(saved.zoom, animated: false)
      scrollView.setContentOffset(saved.offset, animated: false)
      try? await Task.sleep(for: .milliseconds(150))
    }
    if generation == owner {
      if scrollView.zoomScale != saved.zoom { scrollView.setZoomScale(saved.zoom, animated: false) }
      if scrollView.contentOffset != saved.offset {
        scrollView.setContentOffset(saved.offset, animated: false)
      }
    }
    UIView.animate(
      withDuration: 0.2, animations: { cover.alpha = 0 },
      completion: { _ in cover.removeFromSuperview() })

    if let failure { throw failure }
    guard generation == owner else { throw pageChanged }
    captured = Captured(generation: owner, url: url, images: images)
    return ["captureIds": ids]
  }

  private func release(_ refId: String?) -> Any {
    guard let refId, placedSnips.remove(refId) != nil else { return NSNull() }
    T3PencilSnip.live[refId] = nil
    return NSNull()
  }

  private func send(_ json: [String: Any]) throws -> [String: Any] {
    guard let host, let webView, let id = json["id"] as? String else {
      throw T3PencilError("The page is gone")
    }
    let captured = self.captured
    self.captured = nil
    // A note describes one document at one address; a page that moved on mid-capture sends nothing.
    guard let captured, captured.generation == generation, captured.url == webView.url else {
      throw T3PencilError("The page changed while capturing. Send again.")
    }
    var written: [URL] = []
    func write(_ png: Data) throws -> String {
      let file = try Self.write(png)
      written.append(file)
      return file.absoluteString
    }
    let shots: [[String: Any]]
    let snips: [(snip: T3PencilSnip, target: Any?)]
    let references: [[String: Any]]
    do {
      shots = try (json["shots"] as? [[String: Any]] ?? []).map { shot -> [String: Any] in
        guard let captureId = shot["captureId"] as? String,
          let image = captured.images[captureId]
        else { throw T3PencilError("Screenshot went missing") }
        guard let png = image.pngData() else {
          throw T3PencilError("Could not encode the screenshot")
        }
        return [
          "uri": try write(png),
          "width": image.size.width * image.scale,
          "height": image.size.height * image.scale,
          "scrollY": shot["scrollY"] as? NSNumber ?? 0,
          "target": Self.target(shot["target"]),
        ]
      }
      let placements = json["references"] as? [[String: Any]] ?? []
      snips = try placements.map { placement in
        guard let refId = placement["refId"] as? String, let snip = T3PencilSnip.live[refId] else {
          throw T3PencilError("Reference image went missing")
        }
        return (snip: snip, target: placement["target"])
      }
      references = try snips.map { snip, target in
        [
          "refId": snip.id,
          "uri": try write(snip.png),
          "sourceUrl": snip.sourceUrl,
          "styles": snip.styles,
          "target": Self.target(target),
        ]
      }
    } catch {
      for file in written { try? FileManager.default.removeItem(at: file) }
      throw error
    }
    let viewport = json["viewport"] as? [String: Any]
    host.onPencilNote([
      "id": id,
      "url": webView.url.map(T3Loopback.shown)?.absoluteString ?? "",
      "title": webView.title ?? "",
      "viewport": [
        "width": viewport?["width"] as? NSNumber ?? 0,
        "height": viewport?["height"] as? NSNumber ?? 0,
      ],
      "shots": shots,
      "references": references,
    ])
    for (snip, _) in snips {
      T3PencilSnip.live[snip.id] = nil
      placedSnips.remove(snip.id)
    }
    unacknowledged.append(id)
    // A note whose event never reached JavaScript would otherwise say "Sending…" forever.
    Task { [weak self] in
      try? await Task.sleep(for: Self.acknowledgeTimeout)
      guard let self, let index = unacknowledged.firstIndex(of: id) else { return }
      unacknowledged.remove(at: index)
      pushJobs()
    }
    return ["id": id, "state": "waiting", "text": "Sending…"]
  }

  /// The overlay keeps each target's geometry for itself; the app only needs where to look.
  private static func target(_ value: Any?) -> Any {
    guard let target = value as? [String: Any], let selector = target["selector"] as? String,
      let label = target["label"] as? String
    else { return NSNull() }
    return ["selector": selector, "label": label]
  }

  private static func write(_ png: Data) throws -> URL {
    let directory = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
      .appending(path: "t3-pencil", directoryHint: .isDirectory)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let file = directory.appending(path: "\(UUID().uuidString).png")
    try png.write(to: file)
    return file
  }
}
