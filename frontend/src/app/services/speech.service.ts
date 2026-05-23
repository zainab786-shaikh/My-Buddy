import { Injectable, signal } from '@angular/core';

@Injectable({
  providedIn: 'root'
})
export class SpeechService {
  isListening = signal<boolean>(false);
  isSpeaking = signal<boolean>(false);
  voices = signal<SpeechSynthesisVoice[]>([]);
  selectedVoiceName = signal<string>('');
  rate = signal<number>(1.0);
  pitch = signal<number>(1.0);

  private recognition: any = null;
  private synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
  private shouldRestartRecognition = false;
  private continuous = false;

  // Event callbacks
  onFinalResult: (transcript: string) => void = () => {};
  onSpeechStart: () => void = () => {};
  onSpeechEnd: () => void = () => {};
  onError: (error: any) => void = () => {};

  constructor() {
    this.initVoices();
    this.initRecognition();
  }

  setContinuous(val: boolean) {
    this.continuous = val;
  }

  private initVoices() {
    if (!this.synth) return;

    const loadVoices = () => {
      const availableVoices = this.synth!.getVoices();
      this.voices.set(availableVoices);

      if (availableVoices.length > 0) {
        // Find best macOS local Siri / Samantha / Daniel / Premium voice
        const bestVoice = availableVoices.find(v => 
          v.name.includes("Siri") || 
          v.name.includes("Samantha") || 
          v.name.includes("Daniel") ||
          v.name.includes("Premium")
        ) || availableVoices.find(v => v.lang.startsWith("en-")) || availableVoices[0];

        this.selectedVoiceName.update(prev => prev || bestVoice.name);
      }
    };

    loadVoices();
    if (this.synth.onvoiceschanged !== undefined) {
      this.synth.onvoiceschanged = loadVoices;
    }
  }

  private initRecognition() {
    if (typeof window === 'undefined') return;
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      console.warn("Speech recognition is not supported in this browser.");
      return;
    }

    const rec = new SpeechRecognition();
    rec.continuous = false; // snappier responses by manually restarting
    rec.interimResults = false;
    rec.lang = "en-US";

    rec.onstart = () => {
      this.isListening.set(true);
      if (this.onSpeechStart) this.onSpeechStart();
    };

    rec.onresult = (event: any) => {
      const transcript = event.results[event.results.length - 1][0].transcript;
      const cleaned = transcript.trim();
      if (this.onFinalResult && cleaned && /[a-zA-Z0-9]/.test(cleaned)) {
        this.onFinalResult(cleaned);
      }
    };

    rec.onerror = (event: any) => {
      if (event.error !== "no-speech") {
        console.warn("Speech recognition error:", event.error);
        if (this.onError) this.onError(event);
      }
    };

    rec.onend = () => {
      this.isListening.set(false);
      if (this.onSpeechEnd) this.onSpeechEnd();

      // Restart if hands-free is enabled and we are allowed
      if (this.continuous && this.shouldRestartRecognition) {
        try {
          rec.start();
        } catch (e) {}
      }
    };

    this.recognition = rec;
  }

  speak(text: string, onSpeakEndCallback?: () => void) {
    if (!this.synth) return;

    // 1. Cancel active speech synthesis immediately
    this.synth.cancel();
    this.isSpeaking.set(false);

    // 2. Temporarily pause recognition to avoid audio loop
    const wasListening = this.isListening();
    if (wasListening) {
      this.shouldRestartRecognition = false;
      if (this.recognition) {
        try {
          this.recognition.abort();
        } catch (e) {}
      }
    }

    if (!text || !text.trim()) {
      if (wasListening && this.continuous) {
        setTimeout(() => {
          this.shouldRestartRecognition = true;
          try {
            this.recognition.start();
          } catch (e) {}
        }, 100);
      }
      return;
    }

    // Natural Speech Filter (stage directions, markdown, emojis)
    const cleanText = text
      .replace(/\*[^*]+\*/g, "") // remove *laughs softly* style cues
      .replace(/\([^)]+\)/g, "") // remove (chuckles) style cues
      .replace(/[*#_`~>\[\]]/g, "") // remove markdown syntax
      .replace(/[\uE000-\uF8FF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|[\u2011-\u26FF]|\uD83E[\uDD10-\uDDFF]/g, "") // remove emojis
      .replace(/\s+/g, " ")
      .trim();

    const utterance = new SpeechSynthesisUtterance(cleanText);

    // Garbage Collection protection
    (window as any).activeUtterances = (window as any).activeUtterances || new Set();
    (window as any).activeUtterances.add(utterance);

    // Configure voice selection
    if (this.selectedVoiceName()) {
      const voice = this.voices().find(v => v.name === this.selectedVoiceName());
      if (voice) utterance.voice = voice;
    }

    utterance.rate = this.rate();
    utterance.pitch = this.pitch();

    utterance.onstart = () => {
      this.isSpeaking.set(true);
    };

    utterance.onend = () => {
      this.isSpeaking.set(false);
      if (onSpeakEndCallback) onSpeakEndCallback();
      if ((window as any).activeUtterances) {
        (window as any).activeUtterances.delete(utterance);
      }

      if (this.continuous) {
        setTimeout(() => {
          this.shouldRestartRecognition = true;
          try {
            this.recognition.start();
          } catch (e) {}
        }, 300);
      }
    };

    utterance.onerror = (event) => {
      console.error("Utterance error:", event);
      this.isSpeaking.set(false);
      if ((window as any).activeUtterances) {
        (window as any).activeUtterances.delete(utterance);
      }

      if (this.continuous) {
        this.shouldRestartRecognition = true;
        try {
          this.recognition.start();
        } catch (e) {}
      }
    };

    this.synth.speak(utterance);
  }

  stopSpeaking() {
    if (this.synth) {
      this.synth.cancel();
      this.isSpeaking.set(false);
    }
  }

  startListening() {
    if (!this.recognition) return;
    this.stopSpeaking();
    this.shouldRestartRecognition = true;
    try {
      this.recognition.start();
    } catch (e) {}
  }

  stopListening() {
    this.shouldRestartRecognition = false;
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch (e) {}
    }
    this.isListening.set(false);
  }
}
