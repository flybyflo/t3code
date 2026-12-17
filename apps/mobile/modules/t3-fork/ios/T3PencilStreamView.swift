import ExpoModulesCore
import UIKit
import WebKit

/// Wraps the streamed browser. The Pencil draws on a native sheet over the page's web view
/// instead of reaching the page, and a squeeze sends the page with the ink on top.
final class T3PencilStreamView: ExpoView, UIGestureRecognizerDelegate, UIPencilInteractionDelegate,
  UIScribbleInteractionDelegate
{
  let onPencilNote = EventDispatcher()
  let sheet = T3PencilSheet()

  var enabled = false {
    didSet {
      guard enabled != oldValue else { return }
      sheet.isHidden = !enabled
      if enabled {
        refreshWebView()
      } else {
        sheet.cancelStroke()
        releaseWebView()
      }
    }
  }

  var pageKey: String? {
    didSet { if let oldValue, oldValue != pageKey { sheet.clearStrokes() } }
  }

  private lazy var ink = T3PencilInkRecognizer(canvas: sheet)
  private lazy var feedback = UICanvasFeedbackGenerator(view: self)
  private weak var webView: WKWebView?
  private var boundsObservation: NSKeyValueObservation?
  private let touchTypes = NSMapTable<UIGestureRecognizer, NSArray>.weakToStrongObjects()
  private var pencilNear = false
  private var farewell: Task<Void, Never>?
  private var snipDragging = false
  private var sending: String? {
    didSet { sheet.locked = sending != nil }
  }
  private var expiry: Task<Void, Never>?
  private var captured: (id: String, revision: Int)?

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    sheet.isHidden = true
    addSubview(sheet)

    ink.delegate = self
    ink.addTarget(sheet, action: #selector(T3PencilSheet.inking(_:)))
    ink.addTarget(self, action: #selector(inking(_:)))
    addGestureRecognizer(ink)

    let hover = UIHoverGestureRecognizer(target: self, action: #selector(hovering(_:)))
    hover.delegate = self
    addGestureRecognizer(hover)

    addInteraction(UIPencilInteraction(delegate: self))
    addInteraction(UIScribbleInteraction(delegate: self))
    sheet.addInteraction(UIScribbleInteraction(delegate: self))

    let notifications = NotificationCenter.default
    notifications.addObserver(
      self, selector: #selector(snipDragBegan), name: T3PencilSnip.dragBegan, object: nil)
    notifications.addObserver(
      self, selector: #selector(snipDragEnded), name: T3PencilSnip.dragEnded, object: nil)
  }

  isolated deinit {
    farewell?.cancel()
    expiry?.cancel()
    releaseWebView()
  }

  /// Fabric asserts each React child's index when it unmounts, so the sheet stays last.
  override func didAddSubview(_ subview: UIView) {
    super.didAddSubview(subview)
    if subview !== sheet { bringSubviewToFront(sheet) }
  }

  override func willRemoveSubview(_ subview: UIView) {
    super.willRemoveSubview(subview)
    if webView?.isDescendant(of: subview) == true { releaseWebView() }
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    guard window == nil else { return refreshWebView() }
    releaseWebView()
    farewell?.cancel()
    farewell = nil
    pencilNear = false
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    refreshWebView()
  }

  /// A finger must not reach the page while the Pencil is on or near it, or a resting palm
  /// would click and scroll. A snip in flight must land on the sheet, not in WebKit's own drop.
  override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
    refreshWebView()
    let hit = super.hitTest(point, with: event)
    guard enabled, ink.isDrawing || pencilNear || snipDragging, isPage(hit) else { return hit }
    return sheet
  }

  private func isPage(_ view: UIView?) -> Bool {
    guard let view else { return false }
    return view.isDescendant(of: sheet) || webView.map(view.isDescendant(of:)) == true
  }

  private static let pencil = NSNumber(value: UITouch.TouchType.pencil.rawValue)

  /// The stream remounts its web view on every reconnect, WebKit adds recognizers as it goes
  /// and UIScrollView gives its own the Pencil back, so this runs again before each touch.
  private func refreshWebView() {
    guard enabled, window != nil else { return }
    let current =
      webView.flatMap { $0.isDescendant(of: self) ? $0 : nil } ?? Self.firstWebView(in: self)
    if current !== webView {
      releaseWebView()
      webView = current
      boundsObservation = current?.layer.observe(\.bounds) { [weak self] _, _ in
        MainActor.assumeIsolated { self?.setNeedsLayout() }
      }
    }
    guard let current else { return }
    let frame = current.convert(current.bounds, to: self)
    if sheet.frame != frame { sheet.frame = frame }

    Self.eachRecognizer(under: current) { recognizer in
      let allowed = recognizer.allowedTouchTypes
      guard allowed.contains(Self.pencil) else { return }
      if touchTypes.object(forKey: recognizer) == nil {
        touchTypes.setObject(allowed as NSArray, forKey: recognizer)
      }
      recognizer.allowedTouchTypes = allowed.filter { $0 != Self.pencil }
    }
  }

  private func releaseWebView() {
    for case let recognizer as UIGestureRecognizer in touchTypes.keyEnumerator() {
      if let allowed = touchTypes.object(forKey: recognizer) as? [NSNumber] {
        recognizer.allowedTouchTypes = allowed
      }
    }
    touchTypes.removeAllObjects()
    boundsObservation = nil
    webView = nil
  }

  private static func firstWebView(in view: UIView) -> WKWebView? {
    for subview in view.subviews {
      if let webView = subview as? WKWebView ?? firstWebView(in: subview) { return webView }
    }
    return nil
  }

  private static func eachRecognizer(under view: UIView, _ body: (UIGestureRecognizer) -> Void) {
    view.gestureRecognizers?.forEach(body)
    for subview in view.subviews { eachRecognizer(under: subview, body) }
  }

  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch)
    -> Bool
  {
    gestureRecognizer !== ink || (enabled && sending == nil && isPage(touch.view))
  }

  /// The hover recognizer only watches, so it must not stop WebKit's own pointer hover.
  func gestureRecognizer(
    _ gestureRecognizer: UIGestureRecognizer,
    shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
  ) -> Bool {
    gestureRecognizer !== ink
  }

  @objc private func inking(_ ink: T3PencilInkRecognizer) {
    holdPalmGuard()
    if !ink.isDrawing { releasePalmGuard() }
  }

  @objc private func hovering(_ hover: UIHoverGestureRecognizer) {
    let hovering = hover.state == .began || hover.state == .changed
    // Only the Pencil has a zOffset above zero, so this also tells it from a trackpad pointer.
    if hovering, hover.zOffset > 0, hover.zOffset <= 0.5 {
      holdPalmGuard()
    } else {
      releasePalmGuard()
    }
  }

  private func holdPalmGuard() {
    farewell?.cancel()
    farewell = nil
    pencilNear = true
  }

  private func releasePalmGuard() {
    guard pencilNear, farewell == nil else { return }
    farewell = Task { [weak self] in
      try? await Task.sleep(for: .milliseconds(300))
      guard let self, !Task.isCancelled else { return }
      pencilNear = false
      farewell = nil
    }
  }

  @objc private func snipDragBegan() { snipDragging = true }

  @objc private func snipDragEnded() { snipDragging = false }

  /// The page has a hidden text field, and Scribble must not start writing into it.
  func scribbleInteraction(_ interaction: UIScribbleInteraction, shouldBeginAt location: CGPoint)
    -> Bool
  {
    guard enabled, let view = interaction.view else { return true }
    return !isPage(hitTest(convert(location, from: view), with: nil))
  }

  private var idle: Bool { enabled && window != nil && sending == nil && !ink.isDrawing }

  func pencilInteraction(
    _ interaction: UIPencilInteraction, didReceiveTap tap: UIPencilInteraction.Tap
  ) {
    guard idle else { return }
    sheet.undo()
  }

  func pencilInteraction(
    _ interaction: UIPencilInteraction, didReceiveSqueeze squeeze: UIPencilInteraction.Squeeze
  ) {
    guard squeeze.phase == .ended, idle, !sheet.isEmpty else { return }
    refreshWebView()
    guard webView != nil else { return }
    feedback.pathCompleted(at: squeeze.hoverPose?.location ?? sheet.center)
    let id = UUID().uuidString
    sending = id
    // JavaScript may never answer, so the lock ends by itself.
    expiry = Task { [weak self] in
      try? await Task.sleep(for: .seconds(10))
      guard let self, !Task.isCancelled else { return }
      unlock(id)
    }
    Task { await capture(id) }
  }

  func finishNote(id: String, sent: Bool) {
    // The lock may have ended before a slow send was accepted. The draft is still the sent one
    // unless the user has edited it since, and it must go, or the next squeeze sends it again.
    if sent, sending == nil, captured?.id == id, captured?.revision == sheet.revision {
      sending = id
    }
    guard sending == id else { return }
    captured = nil
    guard sent else { return unlock(id) }
    UIView.animate(
      withDuration: 0.2, animations: { self.sheet.alpha = 0 },
      completion: { _ in
        self.sheet.clear()
        self.sheet.alpha = 1
        self.unlock(id)
      })
  }

  private func unlock(_ id: String) {
    guard sending == id else { return }
    sending = nil
    expiry?.cancel()
    expiry = nil
  }

  private func capture(_ id: String) async {
    let page = pageKey
    // The server sends a sharp still 200 ms after the page last moved.
    try? await Task.sleep(for: .milliseconds(250))
    refreshWebView()
    guard let webView, !webView.bounds.isEmpty,
      let snapshot = try? await webView.takeSnapshot(configuration: nil),
      sending == id, enabled, pageKey == page, webView === self.webView, !sheet.isEmpty
    else { return unlock(id) }

    let bounds = webView.bounds
    let format = UIGraphicsImageRendererFormat(for: traitCollection)
    format.opaque = true
    format.preferredRange = .standard
    // Attachments over 2000 px are resampled, and the renderer rounds its pixel size up.
    format.scale = min(format.scale, 1999.5 / max(bounds.width, bounds.height))
    let shot = UIGraphicsImageRenderer(bounds: bounds, format: format).image { context in
      snapshot.draw(in: bounds)
      sheet.layer.render(in: context.cgContext)
    }
    guard let note = note(id, shot: shot) else { return unlock(id) }
    captured = (id, sheet.revision)
    onPencilNote(note)
  }

  /// JavaScript deletes the files once it has read them.
  private func note(_ id: String, shot: UIImage) -> [String: Any]? {
    var written: [URL] = []
    do {
      guard let jpeg = shot.jpegData(compressionQuality: 0.9) else { return nil }
      let directory = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        .appending(path: "t3-pencil", directoryHint: .isDirectory)
      try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
      func save(_ data: Data, as type: String) throws -> String {
        let file = directory.appending(path: "\(UUID().uuidString).\(type)")
        try data.write(to: file)
        written.append(file)
        return file.absoluteString
      }
      let shotUri = try save(jpeg, as: "jpg")
      let references = try sheet.references.map { reference -> [String: Any] in
        [
          "uri": try save(reference.snip.png, as: "png"),
          "sourceUrl": reference.snip.sourceUrl,
          "styles": reference.snip.styles,
          "arrow": reference.arrow.map { ["x": Double($0.x), "y": Double($0.y)] } ?? NSNull(),
        ]
      }
      let page = sheet.pageSize
      return [
        "id": id,
        "viewport": ["width": Double(page.width), "height": Double(page.height)],
        "shotUri": shotUri,
        "references": references,
      ]
    } catch {
      for file in written { try? FileManager.default.removeItem(at: file) }
      return nil
    }
  }
}
