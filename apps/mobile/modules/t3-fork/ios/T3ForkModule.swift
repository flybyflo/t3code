import ExpoModulesCore

public final class T3ForkModule: Module {
  public func definition() -> ModuleDefinition {
    Name("T3Fork")

    View(T3PencilStreamView.self) {
      Events("onPencilNote")

      Prop("enabled") { (view: T3PencilStreamView, enabled: Bool) in
        view.enabled = enabled
      }

      Prop("pageKey") { (view: T3PencilStreamView, pageKey: String) in
        view.pageKey = pageKey
      }

      Prop("viewportWidth") { (view: T3PencilStreamView, width: Double) in
        view.sheet.viewport.width = width
      }

      Prop("viewportHeight") { (view: T3PencilStreamView, height: Double) in
        view.sheet.viewport.height = height
      }

      AsyncFunction("finishNote") { (view: T3PencilStreamView, id: String, sent: Bool) in
        view.finishNote(id: id, sent: sent)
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
