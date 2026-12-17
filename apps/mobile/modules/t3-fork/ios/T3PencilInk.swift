import UIKit
import UIKit.UIGestureRecognizerSubclass

/// The unsent draft over the streamed page. Strokes and chips are kept in stream viewport
/// coordinates, so they follow the page when a fixed viewport is letterboxed differently.
final class T3PencilSheet: UIView, UIDropInteractionDelegate {
  private final class Stroke {
    let layer = CAShapeLayer()
    var points: [CGPoint] = []
    var force: CGFloat = 0
    var width: CGFloat = 0
  }

  private enum Item {
    case stroke(Stroke)
    case chip(T3PencilChipView)
  }

  /// The tab's fixed viewport, or zero while the page fills the web view.
  var viewport = CGSize.zero {
    didSet { if viewport != oldValue { setNeedsLayout() } }
  }
  var locked = false
  /// Counts the user's edits, so a sent draft can be told from one changed since.
  private(set) var revision = 0

  private var items: [Item] = []
  private var active: Stroke?

  override init(frame: CGRect) {
    super.init(frame: frame)
    clipsToBounds = true
    addInteraction(UIDropInteraction(delegate: self))
  }

  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  var isEmpty: Bool { items.isEmpty }

  var pageSize: CGSize { hasFixedViewport ? viewport : bounds.size }

  /// Each chip with the tip of its arrow: the last stroke that starts on the chip and ends off it.
  var references: [(snip: T3PencilSnip, arrow: CGPoint?)] {
    let strokes = strokes
    return chips.map { chip in
      let arrow = strokes.last { stroke in
        guard let start = stroke.points.first, let end = stroke.points.last else { return false }
        return chip.area.contains(start) && !chip.area.contains(end)
      }
      return (chip.snip, arrow?.points.last)
    }
  }

  private var hasFixedViewport: Bool { viewport.width > 0 && viewport.height > 0 }

  private var strokes: [Stroke] {
    items.compactMap { if case .stroke(let stroke) = $0 { stroke } else { nil } }
  }

  private var chips: [T3PencilChipView] {
    items.compactMap { if case .chip(let chip) = $0 { chip } else { nil } }
  }

  /// Viewport to sheet coordinates. The stream page fits a fixed viewport into the web view with
  /// `object-fit: contain`, which `pagePoint` in preview-stream.browser.ts inverts the same way.
  private var toSheet: CGAffineTransform {
    guard hasFixedViewport, bounds.width > 0, bounds.height > 0 else { return .identity }
    let scale = min(bounds.width / viewport.width, bounds.height / viewport.height)
    return CGAffineTransform(
      a: scale, b: 0, c: 0, d: scale,
      tx: (bounds.width - viewport.width * scale) / 2,
      ty: (bounds.height - viewport.height * scale) / 2)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let toSheet = toSheet
    for item in items {
      switch item {
      case .stroke(let stroke): draw(stroke)
      case .chip(let chip): chip.frame = chip.area.applying(toSheet)
      }
    }
    if let active { draw(active) }
  }

  override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
    let hit = super.hitTest(point, with: event)
    return hit === self ? nil : hit
  }

  @objc func inking(_ ink: T3PencilInkRecognizer) {
    switch ink.state {
    case .began:
      let stroke = Stroke()
      stroke.layer.fillColor = nil
      stroke.layer.strokeColor = UIColor.systemRed.cgColor
      stroke.layer.lineCap = .round
      stroke.layer.lineJoin = .round
      layer.addSublayer(stroke.layer)
      active = stroke
      revision += 1
      extend(with: ink)
    case .changed:
      extend(with: ink)
    case .ended:
      extend(with: ink)
      if let active { items.append(.stroke(active)) }
      active = nil
    default:
      cancelStroke()
    }
  }

  func cancelStroke() {
    active?.layer.removeFromSuperlayer()
    active = nil
  }

  func undo() {
    switch items.popLast() {
    case .stroke(let stroke): stroke.layer.removeFromSuperlayer()
    case .chip(let chip): chip.removeFromSuperview()
    case nil: return
    }
    revision += 1
  }

  func clearStrokes() {
    cancelStroke()
    for stroke in strokes { stroke.layer.removeFromSuperlayer() }
    items = chips.map(Item.chip)
  }

  func clear() {
    clearStrokes()
    for chip in chips { chip.removeFromSuperview() }
    items = []
  }

  private func extend(with ink: T3PencilInkRecognizer) {
    guard let active else { return }
    let toViewport = toSheet.inverted()
    for sample in ink.drain() {
      active.points.append(sample.point.applying(toViewport))
      active.force += sample.force
    }
    let force = active.force / CGFloat(max(active.points.count, 1))
    active.width = (1.5 + 4 * force) * toViewport.a
    draw(active, tail: ink.predicted.map { $0.point.applying(toViewport) })
  }

  private func draw(_ stroke: Stroke, tail: [CGPoint] = []) {
    let toSheet = toSheet
    let points = stroke.points + tail
    let path = CGMutablePath()
    if var previous = points.first {
      path.move(to: previous, transform: toSheet)
      for point in points.dropFirst() {
        let middle = CGPoint(x: (previous.x + point.x) / 2, y: (previous.y + point.y) / 2)
        path.addQuadCurve(to: middle, control: previous, transform: toSheet)
        previous = point
      }
      path.addLine(to: previous, transform: toSheet)
    }
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    stroke.layer.frame = bounds
    stroke.layer.path = path
    stroke.layer.lineWidth = stroke.width * toSheet.a
    CATransaction.commit()
  }

  func dropInteraction(_ interaction: UIDropInteraction, canHandle session: UIDropSession) -> Bool {
    !locked && T3PencilSnip.from(session) != nil
  }

  func dropInteraction(
    _ interaction: UIDropInteraction, sessionDidUpdate session: UIDropSession
  ) -> UIDropProposal {
    UIDropProposal(operation: locked ? .cancel : .copy)
  }

  func dropInteraction(_ interaction: UIDropInteraction, performDrop session: UIDropSession) {
    guard !locked, let snip = T3PencilSnip.from(session) else { return }
    let center = session.location(in: self)
    let size = snip.chipImageSize
    let frame = CGRect(
      x: center.x - size.width / 2, y: center.y - size.height / 2, width: size.width,
      height: size.height)
    let chip = T3PencilChipView(
      snip: snip, number: chips.count + 1, area: frame.applying(toSheet.inverted()))
    chip.frame = frame
    let drag = UIPanGestureRecognizer(target: self, action: #selector(dragging(_:)))
    drag.allowedTouchTypes = [UITouch.TouchType.direct, .indirectPointer].map {
      NSNumber(value: $0.rawValue)
    }
    chip.addGestureRecognizer(drag)
    addSubview(chip)
    items.append(.chip(chip))
    revision += 1
  }

  @objc private func dragging(_ drag: UIPanGestureRecognizer) {
    guard !locked, let chip = drag.view as? T3PencilChipView else { return }
    let moved = drag.translation(in: self)
    drag.setTranslation(.zero, in: self)
    chip.center = CGPoint(
      x: min(max(chip.center.x + moved.x, bounds.minX), bounds.maxX),
      y: min(max(chip.center.y + moved.y, bounds.minY), bounds.maxY))
    chip.area = chip.frame.applying(toSheet.inverted())
    revision += 1
  }
}

final class T3PencilChipView: UIView {
  let snip: T3PencilSnip
  /// The chip's frame in stream viewport coordinates.
  var area: CGRect

  private let image: UIImageView

  init(snip: T3PencilSnip, number: Int, area: CGRect) {
    self.snip = snip
    self.area = area
    image = UIImageView(image: snip.image)
    super.init(frame: .zero)
    clipsToBounds = true
    layer.cornerRadius = 16
    layer.cornerCurve = .continuous
    layer.borderWidth = 3
    layer.borderColor = UIColor.systemPurple.cgColor
    image.contentMode = .scaleAspectFill
    addSubview(image)

    let label = UILabel()
    label.text = "REF \(number)"
    label.font = .systemFont(ofSize: 12, weight: .heavy)
    label.textColor = .white
    label.textAlignment = .center
    label.backgroundColor = .systemPurple
    label.layer.cornerRadius = 8
    label.clipsToBounds = true
    label.sizeToFit()
    label.frame = CGRect(
      x: 8, y: 8, width: label.bounds.width + 14, height: label.bounds.height + 6)
    addSubview(label)
  }

  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  override func layoutSubviews() {
    super.layoutSubviews()
    image.frame = bounds
  }
}

/// Begins on touch down and keeps the touch from the view under it, so the page never sees the
/// Pencil. Hands over every coalesced sample in the canvas's coordinates.
final class T3PencilInkRecognizer: UIGestureRecognizer {
  struct Sample {
    let point: CGPoint
    let force: CGFloat
  }

  private let canvas: UIView
  private var touch: UITouch?
  private var samples: [Sample] = []
  private(set) var predicted: [Sample] = []

  init(canvas: UIView) {
    self.canvas = canvas
    super.init(target: nil, action: nil)
    allowedTouchTypes = [NSNumber(value: UITouch.TouchType.pencil.rawValue)]
    delaysTouchesBegan = true
  }

  var isDrawing: Bool { state == .began || state == .changed }

  func drain() -> [Sample] {
    let drained = samples
    samples = []
    return drained
  }

  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
    guard touch == nil, let first = touches.first else { return }
    touch = first
    samples = []
    record(first, event)
    state = .began
  }

  override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent) {
    guard let touch, touches.contains(touch) else { return }
    record(touch, event)
    state = .changed
  }

  override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
    guard let touch, touches.contains(touch) else { return }
    record(touch, event)
    predicted = []
    state = .ended
  }

  override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) {
    guard let touch, touches.contains(touch) else { return }
    state = .cancelled
  }

  override func reset() {
    super.reset()
    touch = nil
  }

  private func record(_ touch: UITouch, _ event: UIEvent) {
    samples += (event.coalescedTouches(for: touch) ?? [touch]).map(sample)
    predicted = (event.predictedTouches(for: touch) ?? []).map(sample)
  }

  private func sample(_ touch: UITouch) -> Sample {
    Sample(
      point: touch.preciseLocation(in: canvas),
      force: touch.maximumPossibleForce > 0 ? touch.force / touch.maximumPossibleForce : 0)
  }
}
