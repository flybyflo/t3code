import ExpoModulesCore
import UIKit

final class T3InspectorResizeView: ExpoView, UIGestureRecognizerDelegate,
  UIPointerInteractionDelegate
{
  private struct Drag {
    let startX: CGFloat
    let startWidth: Double
    var reportedWidth: Double
  }

  private static let reach: CGFloat = 24
  private static let accessibilityStep = 24.0
  private static let gripSize = CGSize(width: 4, height: 40)
  private static let pressedGripWidth: CGFloat = 6

  let onResize = EventDispatcher()
  var currentWidth = 0.0

  private let grip = UIView()
  private let recognizer = InspectorDragRecognizer()
  private lazy var pointer = UIPointerInteraction(delegate: self)
  private weak var host: UIView?
  private var drag: Drag?
  private var resizeValue: String?

  /// React Native's view rebuilds the value from its own props, so keep ours here.
  override var accessibilityValue: String? {
    get { resizeValue }
    set { resizeValue = newValue }
  }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isAccessibilityElement = true
    accessibilityTraits = .adjustable
    grip.isUserInteractionEnabled = false
    grip.layer.cornerCurve = .continuous
    grip.backgroundColor = .secondaryLabel
    addSubview(grip)

    recognizer.delaysTouchesBegan = true
    recognizer.allowedTouchTypes = [UITouch.TouchType.direct, .pencil, .indirectPointer].map {
      NSNumber(value: $0.rawValue)
    }
    recognizer.delegate = self
    recognizer.addTarget(self, action: #selector(dragging(_:)))
  }

  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  override func layoutSubviews() {
    super.layoutSubviews()
    updateGestureHost()
    let width = drag == nil ? Self.gripSize.width : Self.pressedGripWidth
    grip.frame = CGRect(
      x: 0, y: (bounds.height - Self.gripSize.height) / 2, width: width,
      height: Self.gripSize.height)
    grip.layer.cornerRadius = width / 2
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    updateGestureHost()
  }

  private func updateGestureHost() {
    let splitView = window.flatMap { window in
      sequence(first: self as UIResponder, next: \.next)
        .lazy.compactMap { ($0 as? UISplitViewController)?.viewIfLoaded }
        .first { $0.window === window }
    }
    guard host !== splitView else { return }
    detach()
    guard let splitView else { return }
    splitView.addGestureRecognizer(recognizer)
    splitView.addInteraction(pointer)
    host = splitView
  }

  override func accessibilityIncrement() {
    onResize(["width": currentWidth + Self.accessibilityStep])
  }

  override func accessibilityDecrement() {
    onResize(["width": currentWidth - Self.accessibilityStep])
  }

  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch)
    -> Bool
  {
    drag == nil && touchZone(at: touch.location(in: host)) != nil
  }

  func pointerInteraction(
    _ interaction: UIPointerInteraction, regionFor request: UIPointerRegionRequest,
    defaultRegion: UIPointerRegion
  ) -> UIPointerRegion? {
    guard let zone = touchZone(at: request.location) else { return nil }
    return UIPointerRegion(rect: zone)
  }

  func pointerInteraction(_ interaction: UIPointerInteraction, styleFor region: UIPointerRegion)
    -> UIPointerStyle?
  {
    let style = UIPointerStyle(effect: .highlight(UITargetedPreview(view: grip)))
    style.accessories = [.arrow(.left), .arrow(.right)]
    return style
  }

  @objc private func dragging(_ recognizer: InspectorDragRecognizer) {
    switch recognizer.state {
    case .began:
      drag = Drag(
        startX: recognizer.positionX, startWidth: currentWidth, reportedWidth: currentWidth)
      animateGrip(pressed: true)
    case .changed:
      resize(at: recognizer.positionX)
    case .ended:
      resize(at: recognizer.positionX)
      endDrag()
    case .cancelled, .failed:
      endDrag()
    default:
      break
    }
  }

  private func resize(at positionX: CGFloat) {
    guard var drag else { return }
    let width = (drag.startWidth + Double(drag.startX - positionX)).rounded()
    guard width != drag.reportedWidth else { return }
    drag.reportedWidth = width
    self.drag = drag
    onResize(["width": width])
  }

  private func touchZone(at point: CGPoint) -> CGRect? {
    guard let host, window != nil, window === host.window else { return nil }
    let anchor = convert(bounds, to: host)
    let zone = CGRect(
      x: anchor.minX - Self.reach, y: anchor.minY, width: Self.reach * 2, height: anchor.height)
    guard zone.contains(point) else { return nil }
    let center = CGPoint(x: anchor.midX, y: anchor.midY)
    guard host.hitTest(center, with: nil)?.isDescendant(of: self) == true else { return nil }
    return zone
  }

  private func detach() {
    host?.removeGestureRecognizer(recognizer)
    host?.removeInteraction(pointer)
    host = nil
    endDrag()
  }

  private func endDrag() {
    guard drag != nil else { return }
    drag = nil
    animateGrip(pressed: false)
  }

  private func animateGrip(pressed: Bool) {
    setNeedsLayout()
    UIView.animate(withDuration: 0.12, delay: 0, options: [.beginFromCurrentState]) {
      self.grip.backgroundColor = pressed ? .label : .secondaryLabel
      self.layoutIfNeeded()
    }
  }
}

private final class InspectorDragRecognizer: UIGestureRecognizer {
  private var trackedTouch: UITouch?
  private(set) var positionX: CGFloat = 0

  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
    guard trackedTouch == nil, let touch = touches.first, let view else { return }
    trackedTouch = touch
    positionX = touch.location(in: view).x
    state = .began
  }

  override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent) {
    guard let touch = trackedTouch, touches.contains(touch), let view else { return }
    positionX = touch.location(in: view).x
    state = .changed
  }

  override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
    guard let touch = trackedTouch, touches.contains(touch), let view else { return }
    positionX = touch.location(in: view).x
    state = .ended
  }

  override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) {
    guard let touch = trackedTouch, touches.contains(touch) else { return }
    state = .cancelled
  }

  override func reset() {
    super.reset()
    trackedTouch = nil
  }
}
