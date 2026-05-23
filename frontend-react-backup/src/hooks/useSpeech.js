import { useState, useEffect, useRef, useCallback } from "react";

export function useSpeech(options = {}) {
  const {
    onFinalResult,
    onSpeechStart,
    onSpeechEnd,
    onError,
    continuous = false
  } = options;

  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [voices, setVoices] = useState([]);
  const [selectedVoiceName, setSelectedVoiceName] = useState("");
  const [rate, setRate] = useState(1.0); // 0.1 to 10
  const [pitch, setPitch] = useState(1.0); // 0 to 2

  const recognitionRef = useRef(null);
  const synthRef = useRef(window.speechSynthesis);
  const isContinuousRef = useRef(continuous);
  const shouldRestartRecognitionRef = useRef(false);
  
  // Callback refs to prevent stale closure and unnecessary recreation of SpeechRecognition
  const onFinalResultRef = useRef(onFinalResult);
  const onSpeechStartRef = useRef(onSpeechStart);
  const onSpeechEndRef = useRef(onSpeechEnd);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    onFinalResultRef.current = onFinalResult;
    onSpeechStartRef.current = onSpeechStart;
    onSpeechEndRef.current = onSpeechEnd;
    onErrorRef.current = onError;
  }, [onFinalResult, onSpeechStart, onSpeechEnd, onError]);

  // Track continuous option in ref to prevent stale closures
  useEffect(() => {
    isContinuousRef.current = continuous;
  }, [continuous]);

  // Load available system voices
  useEffect(() => {
    if (!synthRef.current) return;

    const loadVoices = () => {
      const availableVoices = synthRef.current.getVoices();
      setVoices(availableVoices);
      
      // Auto-select a high-quality local voice
      if (availableVoices.length > 0) {
        // Try to find a premium Siri or Samantha or Daniel voice on macOS
        const bestVoice = availableVoices.find(v => 
          v.name.includes("Siri") || 
          v.name.includes("Samantha") || 
          v.name.includes("Daniel") ||
          v.name.includes("Premium")
        ) || availableVoices.find(v => v.lang.startsWith("en-")) || availableVoices[0];
        
        setSelectedVoiceName(prev => prev || bestVoice.name);
      }
    };

    loadVoices();
    if (synthRef.current.onvoiceschanged !== undefined) {
      synthRef.current.onvoiceschanged = loadVoices;
    }
  }, []);

  // Initialize Speech Recognition
  useEffect(() => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      console.warn("Speech recognition is not supported in this browser.");
      return;
    }

    const rec = new SpeechRecognition();
    rec.continuous = false; // We manage continuous restart manually for snappier responses
    rec.interimResults = false;
    rec.lang = "en-US";

    rec.onstart = () => {
      setIsListening(true);
      if (onSpeechStartRef.current) onSpeechStartRef.current();
    };

    rec.onresult = (event) => {
      const transcript = event.results[event.results.length - 1][0].transcript;
      const cleaned = transcript.trim();
      if (onFinalResultRef.current && cleaned && /[a-zA-Z0-9]/.test(cleaned)) {
        onFinalResultRef.current(cleaned);
      }
    };

    rec.onerror = (event) => {
      // "no-speech" is normal when user stays quiet, we just ignore it
      if (event.error !== "no-speech") {
        console.warn("Speech recognition error:", event.error);
        if (onErrorRef.current) onErrorRef.current(event);
      }
    };

    rec.onend = () => {
      setIsListening(false);
      if (onSpeechEndRef.current) onSpeechEndRef.current();
      
      // If hands-free / continuous is active AND we should restart, turn it back on
      if (isContinuousRef.current && shouldRestartRecognitionRef.current) {
        try {
          rec.start();
        } catch (e) {
          // Already running or other error
        }
      }
    };

    recognitionRef.current = rec;

    return () => {
      shouldRestartRecognitionRef.current = false;
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch (e) {}
      }
    };
  }, []);

  // Speech Synthesis: Speak text out loud
  const speak = useCallback((text, onSpeakEndCallback) => {
    if (!synthRef.current) return;

    // 1. Cancel active speech synthesis immediately (interruption handling!)
    synthRef.current.cancel();
    setIsSpeaking(false);

    // 2. Temporarily pause recognition while speaking to prevent the assistant from hearing itself!
    const wasListening = isListening;
    if (wasListening) {
      shouldRestartRecognitionRef.current = false;
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch (e) {}
      }
    }

    if (!text || !text.trim()) {
      if (wasListening && isContinuousRef.current) {
        // If we were listening and nothing to say, resume listening
        setTimeout(() => {
          shouldRestartRecognitionRef.current = true;
          try { recognitionRef.current.start(); } catch (e) {}
        }, 100);
      }
      return;
    }

    // Clean up text of markdown, stage directions (*action* / (action)), emojis, and hashtags for natural Siri/Google Assistant-like speech
    const cleanText = text
      .replace(/\*[^*]+\*/g, "") // remove action/stage directions inside asterisks (e.g. *laughs softly*)
      .replace(/\([^)]+\)/g, "") // remove instructions inside parentheses (e.g. (chuckles))
      .replace(/[*#_`~>\[\]]/g, "") // remove standard markdown syntax characters
      .replace(/[\uE000-\uF8FF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|[\u2011-\u26FF]|\uD83E[\uDD10-\uDDFF]/g, "") // remove standard emojis
      .replace(/\s+/g, " ")
      .trim();

    const utterance = new SpeechSynthesisUtterance(cleanText);
    
    // Prevent garbage collection which bugs out onstart/onend in some browsers
    window.activeUtterances = window.activeUtterances || new Set();
    window.activeUtterances.add(utterance);
    
    // Configure voice
    if (selectedVoiceName) {
      const voice = voices.find(v => v.name === selectedVoiceName);
      if (voice) utterance.voice = voice;
    }
    
    utterance.rate = rate;
    utterance.pitch = pitch;

    utterance.onstart = () => {
      setIsSpeaking(true);
    };

    utterance.onend = () => {
      setIsSpeaking(false);
      if (onSpeakEndCallback) onSpeakEndCallback();
      if (window.activeUtterances) {
        window.activeUtterances.delete(utterance);
      }
      
      // Resume listening if continuous hands-free is enabled
      if (isContinuousRef.current) {
        setTimeout(() => {
          shouldRestartRecognitionRef.current = true;
          try {
            recognitionRef.current.start();
          } catch (e) {}
        }, 300); // 300ms breathing window
      }
    };

    utterance.onerror = (event) => {
      console.error("Utterance error:", event);
      setIsSpeaking(false);
      if (window.activeUtterances) {
        window.activeUtterances.delete(utterance);
      }
      
      // Resume listening on synthesis error too
      if (isContinuousRef.current) {
        shouldRestartRecognitionRef.current = true;
        try { recognitionRef.current.start(); } catch (e) {}
      }
    };

    synthRef.current.speak(utterance);
  }, [voices, selectedVoiceName, rate, pitch, isListening]);

  // Stop synthesis immediately
  const stopSpeaking = useCallback(() => {
    if (synthRef.current) {
      synthRef.current.cancel();
      setIsSpeaking(false);
    }
  }, []);

  // Trigger speech recognition start
  const startListening = useCallback(() => {
    if (!recognitionRef.current) return;
    
    // Stop any speech first to avoid listening to ourselves
    stopSpeaking();
    
    shouldRestartRecognitionRef.current = true;
    try {
      recognitionRef.current.start();
    } catch (e) {
      // Already running
    }
  }, [stopSpeaking]);

  // Stop speech recognition
  const stopListening = useCallback(() => {
    shouldRestartRecognitionRef.current = false;
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch (e) {
        // Not running
      }
    }
    setIsListening(false);
  }, []);

  return {
    isSupported: !!(window.SpeechRecognition || window.webkitSpeechRecognition),
    isListening,
    isSpeaking,
    voices,
    selectedVoiceName,
    setSelectedVoiceName,
    rate,
    setRate,
    pitch,
    setPitch,
    speak,
    stopSpeaking,
    startListening,
    stopListening
  };
}
