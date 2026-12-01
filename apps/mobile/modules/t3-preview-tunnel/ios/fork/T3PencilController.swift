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

/// Notes outlive pages and previews: a reload, a page back from the back-forward cache, or a
/// second preview of the same thread repaints them from here. The revision is global so the
/// overlay can drop any snapshot that a newer one overtook, whatever its scope.
@MainActor
private enum T3PencilNotes {
  struct Job {
    let id: String
    let geometry: Any
    var state = T3PencilJobState.waiting
    var text = "Sending…"
    /// React Native listed this note, so it owns the PNGs and its absence means the note is gone.
    var acknowledged = false
    var files: [URL]
    let owner: ObjectIdentifier
  }

  static var byScope: [String: [Job]] = [:]
  static var revision = 0
  static let controllers = NSHashTable<T3PencilController>.weakObjects()

  static func changed(_ scope: String) {
    revision += 1
    for controller in controllers.allObjects where controller.scope == scope { controller.push() }
  }
}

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
  private static let pageChanged = T3PencilError("The page changed while capturing. Send again.")

  private weak var host: T3TunnelWebView?
  private weak var webView: WKWebView?
  private var enabled = false
  private var installed: Installed?
  private var feedback: UICanvasFeedbackGenerator?
  private var dropTarget: UIView?
  private(set) var scope = ""
  /// Bumped when a new document commits. The overlay names its document in `hello`.
  private var documentGeneration = 0
  private var documentId: String?
  /// Bumped when a capture starts or is cancelled, which does not replace the document.
  private var captureToken = 0
  private var captured: Captured?
  private var snips: [String: [String: T3PencilSnip]] = [:]

  private struct Captured {
    let token: Int
    let documentGeneration: Int
    let scope: String
    let url: URL?
    let images: [String: UIImage]
  }

  private struct Installed {
    let pencil: UIPencilInteraction
    let panTouchTypes: [NSNumber]
    let pinchTouchTypes: [NSNumber]?
    let allowsLinkPreview: Bool
    let observers: [NSObjectProtocol]
  }

  init(host: T3TunnelWebView) {
    self.host = host
    super.init()
    T3PencilNotes.controllers.add(self)
  }

  isolated deinit {
    for observer in installed?.observers ?? [] { NotificationCenter.default.removeObserver(observer) }
    let me = ObjectIdentifier(self)
    for (scope, jobs) in T3PencilNotes.byScope {
      let orphans = jobs.filter { !$0.acknowledged && $0.owner == me }
      guard !orphans.isEmpty else { continue }
      for file in orphans.flatMap(\.files) { try? FileManager.default.removeItem(at: file) }
      T3PencilNotes.byScope[scope] = jobs.filter { $0.acknowledged || $0.owner != me }
      T3PencilNotes.changed(scope)
    }
  }

  func setEnabled(_ enabled: Bool) {
    self.enabled = enabled
    if enabled { install() } else { uninstall() }
  }

  func setScope(_ scope: String) {
    guard scope != self.scope else { return }
    self.scope = scope
    T3PencilNotes.revision += 1
    callOverlay("window.__pencil?.rehydrate()")
  }

  func attach(_ webView: WKWebView) {
    self.webView = webView
    install()
  }

  func didCommit() {
    documentGeneration += 1
    documentId = nil
    cancelCapture()
  }

  func setJobs(scope: String, _ views: [T3PencilJob]) {
    guard let stored = T3PencilNotes.byScope[scope] else { return }
    let viewsById = Dictionary(views.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
    var changed = false
    let next = stored.compactMap { job -> T3PencilNotes.Job? in
      guard let view = viewsById[job.id] else {
        if job.acknowledged { changed = true }
        return job.acknowledged ? nil : job
      }
      guard !job.acknowledged || job.state != view.state || job.text != view.text else { return job }
      changed = true
      var job = job
      job.acknowledged = true
      job.files = []
      job.state = view.state
      job.text = view.text
      return job
    }
    guard changed else { return }
    T3PencilNotes.byScope[scope] = next
    T3PencilNotes.changed(scope)
  }

  func push() {
    guard installed != nil else { return }
    callOverlay("window.__pencil?.apply(snapshot)", arguments: ["snapshot": snapshot()])
  }

  private func snapshot() -> [String: Any] {
    [
      "scope": scope,
      "revision": T3PencilNotes.revision,
      "enabled": enabled,
      "jobs": (T3PencilNotes.byScope[scope] ?? []).map { job -> [String: Any] in
        ["id": job.id, "state": job.state.rawValue, "text": job.text, "geometry": job.geometry]
      },
      "refIds": Array((snips[scope] ?? [:]).keys),
    ]
  }

  private func cancelCapture() {
    captureToken += 1
    captured = nil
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

  /// Only the current document hears this. A page waiting in the back-forward cache finds the
  /// handler gone when it comes back and unmounts itself.
  private func uninstall() {
    cancelCapture()
    snips = [:]
    T3PencilNotes.revision += 1
    if let feedback {
      host?.removeInteraction(feedback)
      self.feedback = nil
    }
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

  private func callOverlay(
    _ script: String, arguments: [String: Any] = [:],
    completion: (@MainActor @Sendable (Result<Any, Error>) -> Void)? = nil
  ) {
    webView?.callAsyncJavaScript(
      script, arguments: arguments, in: nil, in: Self.world, completionHandler: completion)
  }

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
    guard let snip = T3PencilSnip.from(session), installed != nil, let webView else { return }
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
    let scope = scope
    snips[scope, default: [:]][snip.id] = snip
    callOverlay(
      "return window.__pencil?.reference(detail) === true",
      arguments: [
        "detail": [
          "refId": snip.id,
          "image": "data:image/jpeg;base64,\(jpeg.base64EncodedString())",
          "x": page.minX,
          "y": page.minY,
          "width": page.width,
          "height": page.height,
        ] as [String: Any]
      ]
    ) { [weak self] result in
      if (try? result.get()) as? Bool != true { self?.snips[scope]?[snip.id] = nil }
    }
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
          case "hello": hello(json)
          case "capture": try await capture(json)
          case "send": try send(json)
          case "release": release(json)
          case "dismiss": dismiss(json)
          default: throw T3PencilError("Unknown message \(type)")
          }
        let data = try JSONSerialization.data(withJSONObject: reply, options: .fragmentsAllowed)
        replyHandler(String(decoding: data, as: UTF8.self), nil)
      } catch {
        replyHandler(nil, error.localizedDescription)
      }
    }
  }

  private func hello(_ json: [String: Any]) -> [String: Any] {
    documentId = json["document"] as? String
    return snapshot()
  }

  private func checkDocument(_ json: [String: Any]) throws {
    guard let documentId, json["document"] as? String == documentId,
      json["scope"] as? String == scope
    else { throw Self.pageChanged }
  }

  private func capture(_ json: [String: Any]) async throws -> [String: Any] {
    guard let host, let webView else { throw T3PencilError("The page is gone") }
    try checkDocument(json)
    cancelCapture()
    let token = captureToken
    let document = documentGeneration
    let scope = scope
    let url = webView.url
    func stillCapturing() throws {
      if documentGeneration != document { throw Self.pageChanged }
      if captureToken != token { throw T3PencilError("Capture cancelled.") }
    }
    var images: [String: UIImage] = [:]
    func shoot() async throws -> String {
      let image = try await webView.takeSnapshot(configuration: nil)
      try stillCapturing()
      let id = UUID().uuidString
      images[id] = image
      return id
    }

    if json["mode"] as? String == "visible" {
      let id = try await shoot()
      captured = Captured(
        token: token, documentGeneration: document, scope: scope, url: url, images: images)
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
    let scrollView = webView.scrollView
    let saved = (zoom: scrollView.zoomScale, offset: scrollView.contentOffset)
    let frozenPage = UIImageView(image: try await webView.takeSnapshot(configuration: nil))
    try stillCapturing()
    frozenPage.frame = webView.frame
    host.insertSubview(frozenPage, aboveSubview: webView)

    var ids: [String] = []
    var failure: Error?
    let base = scrollView.minimumZoomScale
    let zoomed = abs(scrollView.zoomScale - base) > 0.01
    scrollView.setZoomScale(base, animated: false)
    if zoomed { try? await Task.sleep(for: .milliseconds(350)) }
    for area in areas {
      do {
        try stillCapturing()
        let top = -scrollView.adjustedContentInset.top
        let maxY = max(
          top,
          scrollView.contentSize.height - scrollView.bounds.height
            + scrollView.adjustedContentInset.bottom)
        let y = min(max(area.minY * base + top, top), maxY)
        scrollView.setContentOffset(CGPoint(x: 0, y: y), animated: false)
        try? await Task.sleep(for: .milliseconds(300))
        ids.append(try await shoot())
      } catch {
        failure = error
        break
      }
    }

    // A cancelled capture on the same document still puts the reader back where they were.
    if documentGeneration == document {
      scrollView.setZoomScale(saved.zoom, animated: false)
      scrollView.setContentOffset(saved.offset, animated: false)
      try? await Task.sleep(for: .milliseconds(150))
    }
    if documentGeneration == document {
      if scrollView.zoomScale != saved.zoom { scrollView.setZoomScale(saved.zoom, animated: false) }
      if scrollView.contentOffset != saved.offset {
        scrollView.setContentOffset(saved.offset, animated: false)
      }
    }
    UIView.animate(
      withDuration: 0.2, animations: { frozenPage.alpha = 0 },
      completion: { _ in frozenPage.removeFromSuperview() })

    if let failure { throw failure }
    try stillCapturing()
    captured = Captured(
      token: token, documentGeneration: document, scope: scope, url: url, images: images)
    return ["captureIds": ids]
  }

  private func release(_ json: [String: Any]) -> Any {
    guard let scope = json["scope"] as? String, let refId = json["refId"] as? String,
      snips[scope]?.removeValue(forKey: refId) != nil
    else { return NSNull() }
    T3PencilNotes.revision += 1
    return NSNull()
  }

  private func dismiss(_ json: [String: Any]) -> [String: Any] {
    if json["scope"] as? String == scope, let id = json["id"] as? String,
      let jobs = T3PencilNotes.byScope[scope],
      jobs.contains(where: { $0.id == id && ($0.state == .done || $0.state == .failed) })
    {
      T3PencilNotes.byScope[scope] = jobs.filter { $0.id != id }
      T3PencilNotes.changed(scope)
    }
    return snapshot()
  }

  private func send(_ json: [String: Any]) throws -> [String: Any] {
    guard let host, let webView, let id = json["id"] as? String else {
      throw T3PencilError("The page is gone")
    }
    try checkDocument(json)
    let captured = self.captured
    self.captured = nil
    guard let captured, captured.token == captureToken,
      captured.documentGeneration == documentGeneration, captured.scope == scope,
      captured.url == webView.url
    else { throw Self.pageChanged }
    var written: [URL] = []
    func write(_ png: Data) throws -> String {
      let file = try Self.write(png)
      written.append(file)
      return file.absoluteString
    }
    let owned = snips[scope] ?? [:]
    let shots: [[String: Any]]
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
      references = try (json["references"] as? [[String: Any]] ?? []).map { placement in
        guard let refId = placement["refId"] as? String, let snip = owned[refId] else {
          throw T3PencilError("Reference image went missing")
        }
        return [
          "refId": snip.id,
          "uri": try write(snip.png),
          "sourceUrl": snip.sourceUrl,
          "styles": snip.styles,
          "target": Self.target(placement["target"]),
        ]
      }
    } catch {
      for file in written { try? FileManager.default.removeItem(at: file) }
      throw error
    }
    for reference in references {
      if let refId = reference["refId"] as? String { snips[scope]?[refId] = nil }
    }
    T3PencilNotes.byScope[scope, default: []].append(
      T3PencilNotes.Job(
        id: id, geometry: json["geometry"] ?? NSNull(), files: written,
        owner: ObjectIdentifier(self)))
    T3PencilNotes.changed(scope)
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
    return snapshot()
  }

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
