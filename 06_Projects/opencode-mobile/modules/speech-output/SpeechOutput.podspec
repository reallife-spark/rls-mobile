Pod::Spec.new do |s|
  s.name = 'SpeechOutput'
  s.version = '1.0.0'
  s.summary = 'Spoken output bridge for the shared cockpit voice contract'
  s.homepage = 'https://github.com/reallife-spark/rls-mobile'
  s.license = { :type => 'MIT' }
  s.author = 'Real-Life Spark'
  s.platform = :ios, '13.0'
  s.source = { :path => '.' }
  s.source_files = 'ios/**/*.{swift,h,m}'
  s.dependency 'ExpoModulesCore'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.swift_version = '5.0'
end
