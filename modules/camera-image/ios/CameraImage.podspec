Pod::Spec.new do |s|
  s.name = 'CameraImage'
  s.version = '0.1.0'
  s.summary = 'Private image preparation and iOS text recognition for TranslaCat'
  s.description = s.summary
  s.license = { :type => 'MIT' }
  s.author = 'TranslaCat'
  s.homepage = 'https://github.com/KrumiChan/CatPjt-TranslaCat-mobile'
  s.platform = :ios, '16.4'
  s.source = { :git => s.homepage }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.{h,m,swift}'
end
