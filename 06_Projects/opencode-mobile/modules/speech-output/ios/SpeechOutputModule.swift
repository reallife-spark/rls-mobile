import AVFoundation
import ExpoModulesCore

/// Spoken output for the shared Voice Contract. Piper PCM arrives as a
/// WAV-wrapped base64 buffer; the fallback uses AVSpeechSynthesizer.
public class SpeechOutputModule: Module {
  private let synthesizer = AVSpeechSynthesizer()
  private var player: AVAudioPlayer?

  public func definition() -> ModuleDefinition {
    Name("SpeechOutput")

    AsyncFunction("playPcmAsync") { (encoded: String) -> Bool in
      guard let data = Data(base64Encoded: encoded), data.count > 44 else { return false }
      do {
        let url = FileManager.default.temporaryDirectory
          .appendingPathComponent("cockpit-\(UUID().uuidString).wav")
        try data.write(to: url)
        let player = try AVAudioPlayer(contentsOf: url)
        self.player = player
        return player.prepareToPlay() && player.play()
      } catch {
        return false
      }
    }

    AsyncFunction("speakAsync") { (text: String, language: String, voiceId: String?, rate: Double?, pitch: Double?) -> Bool in
      guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return false }
      let utterance = AVSpeechUtterance(string: text)
      if let voiceId, let voice = AVSpeechSynthesisVoice(identifier: voiceId) {
        utterance.voice = voice
      } else if let voice = AVSpeechSynthesisVoice(language: language) {
        utterance.voice = voice
      }
      // Settings expose a multiplier: 1.0 maps to the platform default rate.
      let speed = Float(rate ?? 1.0)
      utterance.rate = min(1.0, max(0.0, AVSpeechUtteranceDefaultSpeechRate * speed))
      utterance.pitchMultiplier = min(2.0, max(0.5, Float(pitch ?? 1.0)))
      self.synthesizer.speak(utterance)
      return true
    }

    AsyncFunction("listVoicesAsync") { () -> [[String: String]] in
      AVSpeechSynthesisVoice.speechVoices().map { voice in
        [
          "id": voice.identifier,
          "name": voice.name,
          "language": voice.language,
          "gender": self.genderName(voice.gender),
        ]
      }
    }

    Function("stop") {
      self.synthesizer.stopSpeaking(at: .immediate)
      self.player?.stop()
      self.player = nil
    }

    OnDestroy {
      self.synthesizer.stopSpeaking(at: .immediate)
      self.player = nil
    }
  }

  private func genderName(_ gender: AVSpeechSynthesisVoiceGender) -> String {
    switch gender {
    case .male: return "male"
    case .female: return "female"
    default: return "unspecified"
    }
  }
}
