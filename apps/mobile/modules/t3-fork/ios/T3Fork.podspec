Pod::Spec.new do |s|
  s.name = 'T3Fork'
  s.version = '1.0.0'
  s.summary = 'Native iOS code that belongs to this fork.'
  s.description = 'Apple Pencil annotations on the streamed browser, the reference site pane and the inspector resize grip. They live here so that no upstream module is patched.'
  s.author = 'T3 Tools'
  s.homepage = 'https://t3tools.com'
  s.platform = :ios, '18.0'
  s.source = { :path => '.' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '*.swift'
end
