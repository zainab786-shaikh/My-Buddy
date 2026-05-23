import { Component, OnInit, OnDestroy, signal, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { SpeechService } from './services/speech.service';
import { ChatBubblesComponent } from './components/chat-bubbles/chat-bubbles.component';
import { VoiceVisualizerComponent } from './components/voice-visualizer/voice-visualizer.component';

const BACKEND_URL = "http://localhost:8000";

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, FormsModule, ChatBubblesComponent, VoiceVisualizerComponent],
  templateUrl: './app.html',
  styleUrl: './app.css'
})
export class App implements OnInit, OnDestroy {
  messages = signal<any[]>([]);
  models = signal<string[]>([]);
  selectedModel = signal<string>('');
  isThinking = signal<boolean>(false);
  isCallActive = signal<boolean>(false);
  handsFree = signal<boolean>(true);
  textInput = signal<string>('');
  isBackendOnline = signal<boolean>(false);
  backendError = signal<string>('');
  activeSpeechText = signal<string | null>(null);

  constructor(public speechService: SpeechService) {
    // Sync continuous setting whenever handsFree or isCallActive changes
    effect(() => {
      this.speechService.setContinuous(this.handsFree() && this.isCallActive());
    });

    // Handle speech transcripts in real-time
    this.speechService.onFinalResult = (transcript) => {
      if (this.speechService.isSpeaking() || this.isThinking()) {
        return;
      }
      const cleaned = transcript.trim();
      if (cleaned && /[a-zA-Z0-9]/.test(cleaned)) {
        this.handleSendMessage(cleaned);
      }
    };
  }

  ngOnInit() {
    this.checkBackend();
  }

  ngOnDestroy() {
    this.speechService.stopSpeaking();
    this.speechService.stopListening();
  }

  async checkBackend() {
    try {
      const response = await fetch(`${BACKEND_URL}/`);
      if (response.ok) {
        this.isBackendOnline.set(true);
        this.backendError.set('');
        this.fetchModels();
        this.fetchHistory();
      } else {
        this.isBackendOnline.set(false);
        this.backendError.set("Server returned a bad status code.");
      }
    } catch (err) {
      this.isBackendOnline.set(false);
      this.backendError.set("FastAPI backend is offline. Please launch the server on port 8000.");
    }
  }

  async fetchModels() {
    try {
      const res = await fetch(`${BACKEND_URL}/api/models`);
      const data = await res.json();
      if (data.models && data.models.length > 0) {
        this.models.set(data.models);
        this.selectedModel.set(data.models[0]);
      } else if (data.error) {
        this.backendError.set(data.error);
      }
    } catch (e) {
      console.error("Error fetching models:", e);
    }
  }

  async fetchHistory() {
    try {
      const res = await fetch(`${BACKEND_URL}/api/history`);
      const data = await res.json();
      if (data.history) {
        this.messages.set(data.history);
      }
    } catch (e) {
      console.error("Error fetching history:", e);
    }
  }

  async handleSendMessage(textToSend?: string) {
    const text = textToSend || this.textInput().trim();
    if (!text) return;

    if (this.isCallActive()) {
      this.speechService.stopListening();
    }

    if (!textToSend) {
      this.textInput.set('');
    }

    const newUserMsg = { role: "user", content: text, timestamp: new Date().toISOString() };
    this.messages.update(prev => [...prev, newUserMsg]);
    this.isThinking.set(true);

    try {
      const response = await fetch(`${BACKEND_URL}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          session_id: "default_session",
          model: this.selectedModel() || "llama3",
          voice_mode: this.isCallActive()
        })
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.detail || "Server communication failed");
      }

      const data = await response.json();

      const newAssistantMsg = {
        role: "assistant",
        content: data.response,
        timestamp: new Date().toISOString()
      };

      this.messages.update(prev => [...prev, newAssistantMsg]);
      this.isThinking.set(false);

      if (this.isCallActive()) {
        this.speechService.speak(data.response);
      }
    } catch (err: any) {
      console.error("Error sending message:", err);
      const errorBubble = {
        role: "assistant",
        content: `⚠️ Oh no, I hit an issue: ${err.message}. Please verify Ollama is active with the selected model.`,
        timestamp: new Date().toISOString()
      };
      this.messages.update(prev => [...prev, errorBubble]);
      this.isThinking.set(false);

      if (this.isCallActive()) {
        this.speechService.speak("I hit a small error. Please check your model settings.");
      }
    }
  }

  onKeyDown(event: Event) {
    const kEvent = event as KeyboardEvent;
    if (kEvent.key === "Enter" && !kEvent.shiftKey) {
      kEvent.preventDefault();
      this.handleSendMessage();
    }
  }

  handleToggleSpeech(text: string) {
    if (this.speechService.isSpeaking() && this.activeSpeechText() === text) {
      this.speechService.stopSpeaking();
      this.activeSpeechText.set(null);
    } else {
      this.activeSpeechText.set(text);
      this.speechService.speak(text, () => {
        this.activeSpeechText.set(null);
      });
    }
  }

  async handleClearHistory() {
    try {
      const res = await fetch(`${BACKEND_URL}/api/history`, {
        method: "DELETE"
      });
      if (res.ok) {
        this.messages.set([]);
      }
    } catch (e) {
      console.error("Error clearing history:", e);
    }
  }

  startCall() {
    this.isCallActive.set(true);
    this.speechService.stopSpeaking();

    const greetingText = "Hey there! I am Buddy. What's on your mind today?";
    
    if (this.messages().length === 0) {
      this.messages.set([{
        role: "assistant",
        content: greetingText,
        timestamp: new Date().toISOString()
      }]);
    }

    this.speechService.speak(greetingText, () => {
      this.speechService.startListening();
    });
  }

  endCall() {
    this.isCallActive.set(false);
    this.speechService.stopSpeaking();
    this.speechService.stopListening();
  }

  getVisualizerState(): string {
    if (this.isThinking()) return "thinking";
    if (this.speechService.isSpeaking()) return "speaking";
    if (this.speechService.isListening()) return "listening";
    return "idle";
  }

  onVoiceSelect(event: Event) {
    const val = (event.target as HTMLSelectElement).value;
    this.speechService.selectedVoiceName.set(val);
  }

  onSpeedChange(event: Event) {
    const val = parseFloat((event.target as HTMLInputElement).value);
    this.speechService.rate.set(val);
  }

  onPitchChange(event: Event) {
    const val = parseFloat((event.target as HTMLInputElement).value);
    this.speechService.pitch.set(val);
  }

  onHandsFreeChange(event: Event) {
    const val = (event.target as HTMLInputElement).checked;
    this.handsFree.set(val);
    if (val) {
      this.speechService.startListening();
    } else {
      this.speechService.stopListening();
    }
  }
}
