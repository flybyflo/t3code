import ExpoModulesCore
import UIKit
import WebKit

/// A part of a reference site, snipped with the Pencil. It lives from its chip until the note
/// that carries it is sent, or until it is let go: its chip dropped anywhere but the page, its
/// sticker removed, its page left, or the pane closed with the chip still in it.
@MainActor
final class T3PencilSnip {
  static let dragBegan = Notification.Name("T3PencilSnipDragBegan")
  static let dragEnded = Notification.Name("T3PencilSnipDragEnded")
  static var live: [String: T3PencilSnip] = [:]

  let id = UUID().uuidString
  let png: Data
  let image: UIImage
  let styles: [[String: String]]
  let sourceUrl: String

  init(png: Data, image: UIImage, styles: [[String: String]], sourceUrl: String) {
    self.png = png
    self.image = image
    self.styles = styles
    self.sourceUrl = sourceUrl
  }

  /// The chip shows the snip at this size, and the page's sticker starts at the same size.
  var chipImageSize: CGSize {
    let width = min(220, max(120, image.size.width))
    return CGSize(width: width, height: width * image.size.height / max(image.size.width, 1))
  }

  static func from(_ session: UIDropSession) -> T3PencilSnip? {
    session.localDragSession?.items.first?.localObject as? T3PencilSnip
  }
}

/// The REF pane: another site in a plain webview with its own throwaway data store. Fingers
/// browse it; a Pencil marquee snips part of it into a chip that drags onto the preview.
final class T3PencilReferenceView: ExpoView, WKNavigationDelegate, UIDragInteractionDelegate {
  let onNavigationChange = EventDispatcher()

  private let web: WKWebView = {
    let configuration = WKWebViewConfiguration()
    configuration.websiteDataStore = .nonPersistent()
    configuration.applicationNameForUserAgent = "Version/26.0 Mobile/15E148 Safari/604.1"
    return WKWebView(frame: .zero, configuration: configuration)
  }()
  private let shield = PencilShield()
  private let marquee = CAShapeLayer()
  private let snipGesture = UIPanGestureRecognizer()
  private let hint = T3PencilReferenceView.makeHint()
  private var releaseShield: Task<Void, Never>?
  private var snipStart: CGPoint?
  private var hintShown = false
  private var observations: [NSKeyValueObservation] = []
  /// Snips whose chips still sit in the pane.
  private var chipSnips: Set<String> = []

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    backgroundColor = .systemBackground

    web.allowsBackForwardNavigationGestures = true
    web.allowsLinkPreview = false
    web.isInspectable = true
    web.navigationDelegate = self
    web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    addSubview(web)
    shield.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    addSubview(shield)
    addGestureRecognizer(UIHoverGestureRecognizer(target: self, action: #selector(hovering(_:))))

    snipGesture.addTarget(self, action: #selector(snipping(_:)))
    snipGesture.allowedTouchTypes = [NSNumber(value: UITouch.TouchType.pencil.rawValue)]
    shield.addGestureRecognizer(snipGesture)

    marquee.strokeColor = UIColor.systemPurple.cgColor
    marquee.fillColor = UIColor.systemPurple.withAlphaComponent(0.12).cgColor
    marquee.lineWidth = 2
    marquee.lineDashPattern = [8, 5]
    shield.layer.addSublayer(marquee)
    addSubview(hint)

    observations = [
      web.observe(\.url) { [weak self] _, _ in self?.reportNavigation() },
      web.observe(\.title) { [weak self] _, _ in self?.reportNavigation() },
      web.observe(\.isLoading) { [weak self] _, _ in self?.reportNavigation() },
      web.observe(\.canGoBack) { [weak self] _, _ in self?.reportNavigation() },
      web.observe(\.canGoForward) { [weak self] _, _ in self?.reportNavigation() },
    ]
    keepPencilForSnipping()
  }

  isolated deinit {
    releaseShield?.cancel()
    for id in chipSnips { T3PencilSnip.live[id] = nil }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    web.frame = bounds
    shield.frame = bounds
    hint.sizeToFit()
    hint.center = CGPoint(x: bounds.midX, y: safeAreaInsets.top + 16 + hint.bounds.height / 2)
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    guard window != nil, !hintShown else { return }
    hintShown = true
    UIView.animate(withDuration: 0.3) { self.hint.alpha = 1 }
    UIView.animate(withDuration: 0.4, delay: 3.5) { self.hint.alpha = 0 }
  }

  func load(_ input: String) {
    guard let url = Self.address(for: input), url != web.url else { return }
    web.load(URLRequest(url: url))
  }

  /// Opens `input`, even when it is the address already showing.
  func navigate(_ input: String) {
    guard let url = Self.address(for: input) else { return }
    web.load(URLRequest(url: url))
  }

  func goBack() { web.goBack() }
  func goForward() { web.goForward() }
  func reload() { web.reload() }

  /// An address as typed, or a web search for anything that doesn't look like one.
  private static func address(for input: String) -> URL? {
    let text = input.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !text.isEmpty else { return nil }
    if !text.contains(" "), text.contains(".") || text.contains(":") {
      return URL(string: text.contains("://") ? text : "https://\(text)")
    }
    return URL(string: "https://www.google.com/search")?
      .appending(queryItems: [URLQueryItem(name: "q", value: text)])
  }

  private func reportNavigation() {
    onNavigationChange([
      "url": web.url?.absoluteString ?? "",
      "title": web.title ?? "",
      "loading": web.isLoading,
      "canGoBack": web.canGoBack,
      "canGoForward": web.canGoForward,
    ])
  }

  /// WebKit adds gesture recognizers as pages load, so this runs again after each navigation.
  private func keepPencilForSnipping() {
    let fingers = [NSNumber(value: UITouch.TouchType.direct.rawValue)]
    func walk(_ view: UIView) {
      for recognizer in view.gestureRecognizers ?? [] where recognizer !== snipGesture {
        recognizer.allowedTouchTypes = fingers
      }
      view.subviews.forEach(walk)
    }
    walk(web)
  }

  func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
    keepPencilForSnipping()
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    keepPencilForSnipping()
  }

  // MARK: Snipping

  @objc private func hovering(_ gesture: UIHoverGestureRecognizer) {
    let hovering = gesture.state == .began || gesture.state == .changed
    if hovering, gesture.zOffset <= 0.5 {
      releaseShield?.cancel()
      shield.pencilNearby = true
    } else if shield.pencilNearby {
      scheduleShieldRelease()
    }
  }

  private func scheduleShieldRelease() {
    releaseShield?.cancel()
    releaseShield = Task { [weak self] in
      try? await Task.sleep(for: .milliseconds(800))
      guard let self, !Task.isCancelled else { return }
      if snipStart != nil {
        scheduleShieldRelease()
      } else {
        shield.pencilNearby = false
      }
    }
  }

  @objc private func snipping(_ gesture: UIPanGestureRecognizer) {
    let point = gesture.location(in: web)
    switch gesture.state {
    case .began:
      releaseShield?.cancel()
      let moved = gesture.translation(in: web)
      snipStart = CGPoint(x: point.x - moved.x, y: point.y - moved.y)
    case .changed:
      guard let start = snipStart else { return }
      marquee.path = UIBezierPath(roundedRect: rect(from: start, to: point), cornerRadius: 6).cgPath
    case .ended:
      guard let start = snipStart else { return }
      marquee.path = nil
      snipStart = nil
      scheduleShieldRelease()
      let area = rect(from: start, to: point).intersection(web.bounds)
      guard !area.isNull, area.width >= 24, area.height >= 24 else { return }
      Task { await capture(area) }
    default:
      marquee.path = nil
      snipStart = nil
      scheduleShieldRelease()
    }
  }

  private func rect(from a: CGPoint, to b: CGPoint) -> CGRect {
    CGRect(x: min(a.x, b.x), y: min(a.y, b.y), width: abs(a.x - b.x), height: abs(a.y - b.y))
  }

  private func capture(_ area: CGRect) async {
    let configuration = WKSnapshotConfiguration()
    configuration.rect = area
    configuration.snapshotWidth = NSNumber(value: Double(min(area.width, 900)))
    guard let image = try? await web.takeSnapshot(configuration: configuration),
      let png = image.pngData()
    else { return }
    let stylesJSON =
      (try? await web.callAsyncJavaScript(
        Self.stylesScript,
        arguments: ["x": area.minX, "y": area.minY, "w": area.width, "h": area.height],
        contentWorld: .defaultClient
      )) as? String ?? "[]"
    let styles =
      (try? JSONSerialization.jsonObject(with: Data(stylesJSON.utf8))) as? [[String: String]] ?? []
    let snip = T3PencilSnip(
      png: png, image: image, styles: styles, sourceUrl: web.url?.absoluteString ?? "")
    T3PencilSnip.live[snip.id] = snip
    showChip(for: snip, at: convert(area, from: web))
  }

  // MARK: Chips

  private func showChip(for snip: T3PencilSnip, at frame: CGRect) {
    let size = snip.chipImageSize
    let chip = ChipView(snip: snip)
    chip.frame = CGRect(x: 0, y: 0, width: size.width + 12, height: size.height + 12)
    chip.center = CGPoint(x: frame.midX, y: frame.midY)
    chip.addInteraction(UIDragInteraction(delegate: self))
    chip.transform = CGAffineTransform(scaleX: 0.6, y: 0.6)
    addSubview(chip)
    chipSnips.insert(snip.id)
    UIView.animate(
      withDuration: 0.35, delay: 0, usingSpringWithDamping: 0.6, initialSpringVelocity: 0
    ) {
      chip.transform = .identity
    }
  }

  func dragInteraction(
    _ interaction: UIDragInteraction, itemsForBeginning session: UIDragSession
  ) -> [UIDragItem] {
    guard let chip = interaction.view as? ChipView else { return [] }
    let item = UIDragItem(itemProvider: NSItemProvider(object: chip.snip.image))
    item.localObject = chip.snip
    return [item]
  }

  func dragInteraction(
    _ interaction: UIDragInteraction, sessionIsRestrictedToDraggingApplication session: UIDragSession
  ) -> Bool {
    true
  }

  func dragInteraction(_ interaction: UIDragInteraction, sessionWillBegin session: UIDragSession) {
    NotificationCenter.default.post(name: T3PencilSnip.dragBegan, object: nil)
  }

  /// A chip dropped on the page became its sticker; dropped anywhere else, it is thrown away.
  func dragInteraction(
    _ interaction: UIDragInteraction, session: UIDragSession,
    didEndWith operation: UIDropOperation
  ) {
    NotificationCenter.default.post(name: T3PencilSnip.dragEnded, object: nil)
    guard let chip = interaction.view as? ChipView else { return }
    chipSnips.remove(chip.snip.id)
    if operation != .copy { T3PencilSnip.live[chip.snip.id] = nil }
    UIView.animate(
      withDuration: 0.25,
      animations: {
        chip.alpha = 0
        chip.transform = CGAffineTransform(scaleX: 0.6, y: 0.6)
      }, completion: { _ in chip.removeFromSuperview() })
  }

  private static func makeHint() -> UILabel {
    let label = PaddedLabel()
    label.text = "Draw a box with the Pencil to snip"
    label.font = .preferredFont(forTextStyle: .subheadline)
    label.textColor = .label
    label.backgroundColor = .secondarySystemBackground.withAlphaComponent(0.92)
    label.layer.cornerRadius = 16
    label.layer.cornerCurve = .continuous
    label.clipsToBounds = true
    label.alpha = 0
    label.isUserInteractionEnabled = false
    return label
  }

  private static let stylesScript = """
    const vv = window.visualViewport;
    const s = vv ? vv.scale : 1;
    const ox = vv ? vv.offsetLeft : 0;
    const oy = vv ? vv.offsetTop : 0;
    const r = { left: ox + x / s, top: oy + y / s, right: ox + (x + w) / s, bottom: oy + (y + h) / s };
    const seen = new Set();
    for (let i = 0; i <= 6; i++) {
      for (let j = 0; j <= 6; j++) {
        const px = r.left + (r.right - r.left) * i / 6;
        const py = r.top + (r.bottom - r.top) * j / 6;
        for (const el of document.elementsFromPoint(px, py)) seen.add(el);
      }
    }
    const props = ["display", "font-family", "font-size", "font-weight", "line-height", "letter-spacing", "text-transform",
      "color", "background-color", "background-image", "border", "border-radius", "padding", "gap", "box-shadow"];
    const skip = new Set(["none", "normal", "0px", "auto", "rgba(0, 0, 0, 0)", "0px none rgb(0, 0, 0)"]);
    const out = [...seen]
      .filter((el) => el !== document.documentElement && el !== document.body)
      .map((el) => {
        const b = el.getBoundingClientRect();
        const ix = Math.max(0, Math.min(b.right, r.right) - Math.max(b.left, r.left));
        const iy = Math.max(0, Math.min(b.bottom, r.bottom) - Math.max(b.top, r.top));
        return { el, b, area: ix * iy };
      })
      .filter((e) => e.area > 0)
      .sort((a, b) => b.area - a.area)
      .slice(0, 12)
      .map(({ el, b }) => {
        const cs = getComputedStyle(el);
        const text = (el.textContent || "").trim().slice(0, 40);
        const o = {
          element: el.localName + (el.classList[0] ? "." + el.classList[0] : "") + (text ? ` "${text}"` : ""),
          size: `${Math.round(b.width)}x${Math.round(b.height)}`,
        };
        for (const p of props) {
          const v = cs.getPropertyValue(p);
          if (v && !skip.has(v)) o[p] = v.length > 200 ? v.slice(0, 200) : v;
        }
        return o;
      });
    return JSON.stringify(out);
    """
}

/// Takes touches over the page only while the Pencil hovers near or touches it, so fingers
/// still reach the webview and the Pencil draws a marquee instead of scrolling.
private final class PencilShield: UIView {
  var pencilNearby = false

  override func point(inside point: CGPoint, with event: UIEvent?) -> Bool {
    guard super.point(inside: point, with: event) else { return false }
    return pencilNearby || event?.allTouches?.contains { $0.type == .pencil } == true
  }
}

private final class ChipView: UIView {
  let snip: T3PencilSnip

  init(snip: T3PencilSnip) {
    self.snip = snip
    super.init(frame: .zero)
    backgroundColor = .secondarySystemBackground
    layer.cornerRadius = 20
    layer.cornerCurve = .continuous
    layer.shadowColor = UIColor.black.cgColor
    layer.shadowOpacity = 0.3
    layer.shadowRadius = 16
    layer.shadowOffset = CGSize(width: 0, height: 8)
    let image = UIImageView(image: snip.image)
    image.contentMode = .scaleAspectFill
    image.clipsToBounds = true
    image.layer.cornerRadius = 14
    image.layer.cornerCurve = .continuous
    addSubview(image)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    subviews.first?.frame = bounds.insetBy(dx: 6, dy: 6)
  }

  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }
}

private final class PaddedLabel: UILabel {
  private let padding = UIEdgeInsets(top: 10, left: 18, bottom: 10, right: 18)

  override func drawText(in rect: CGRect) {
    super.drawText(in: rect.inset(by: padding))
  }

  override func sizeThatFits(_ size: CGSize) -> CGSize {
    let fitted = super.sizeThatFits(size)
    return CGSize(
      width: fitted.width + padding.left + padding.right,
      height: fitted.height + padding.top + padding.bottom)
  }
}
