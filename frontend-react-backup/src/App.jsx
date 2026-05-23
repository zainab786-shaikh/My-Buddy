import React, { useState, useEffect, useCallback, useRef } from "react";
import { useSpeech } from "./hooks/useSpeech";
import { VoiceVisualizer } from "./components/VoiceVisualizer";
import { ChatBubbles } from "./components/ChatBubbles";

const BACKEND_URL = "http://localhost:8000";

export default function App() {
  const [messages, setMessages] = useState([]);
  const [memories, setMemories] = useState([]);
  const [models, setModels] = useState([]);
  const [selectedModel, setSelectedModel] = useState("");
  const [isThinking, setIsThinking] = useState(false);
  const [isCallActive, setIsCallActive] = useState(false);
  const [handsFree, setHandsFree] = useState(true); // Default to hands-free continuous mode
  const [textInput, setTextInput] = useState("");
  const [isBackendOnline, setIsBackendOnline] = useState(false);
  const [backendError, setBackendError] = useState("");
  const [activeSpeechText, setActiveSpeechText] = useState(null);

  // Stable reference callback to break circular dependency
  const handleSpeechInputRef = useRef(null);
  const handleSpeechInput = useCallback((transcript) => {
    if (handleSpeechInputRef.current) {
      handleSpeechInputRef.current(transcript);
    }
  }, []);

  // Configure Web Speech API hook
  const {
    isSupported: isSpeechSupported,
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
  } = useSpeech({
    continuous: handsFree && isCallActive,
    onFinalResult: handleSpeechInput,
    onSpeechStart: () => console.log("User speech started"),
    onSpeechEnd: () => console.log("User speech ended"),
    onError: (err) => console.warn("Speech recognition error:", err)
  });

  // Assign the actual logic containing current state closures
  useEffect(() => {
    handleSpeechInputRef.current = (transcript) => {
      // Ignore incoming voice transcripts if Buddy is currently talking or calculating a response
      if (isSpeaking || isThinking) {
        return;
      }
      
      const cleaned = transcript.trim();
      // Verify the transcript contains actual word characters (not just ambient static, clicks, or periods)
      if (cleaned && /[a-zA-Z0-9]/.test(cleaned)) {
        handleSendMessage(cleaned);
      }
    };
  }, [isSpeaking, isThinking, selectedModel, isCallActive]);

  // Toggle on-demand speech synthesis play/stop
  const handleToggleSpeech = useCallback((text) => {
    if (isSpeaking && activeSpeechText === text) {
      stopSpeaking();
      setActiveSpeechText(null);
    } else {
      setActiveSpeechText(text);
      speak(text, () => {
        setActiveSpeechText(null);
      });
    }
  }, [isSpeaking, activeSpeechText, speak, stopSpeaking]);

  // Verify backend connection and fetch initial parameters
  useEffect(() => {
    async function checkBackend() {
      try {
        const response = await fetch(`${BACKEND_URL}/`);
        if (response.ok) {
          setIsBackendOnline(true);
          setBackendError("");
          fetchModels();
          fetchHistory();
          fetchMemories();
        } else {
          setIsBackendOnline(false);
          setBackendError("Server returned a bad status code.");
        }
      } catch (err) {
        setIsBackendOnline(false);
        setBackendError("FastAPI backend is offline. Please launch the server on port 8000.");
      }
    }
    
    checkBackend();
  }, []);

  const fetchModels = async () => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/models`);
      const data = await res.json();
      if (data.models && data.models.length > 0) {
        setModels(data.models);
        setSelectedModel(data.models[0]);
      } else if (data.error) {
        setBackendError(data.error);
      }
    } catch (e) {
      console.error("Error fetching models:", e);
    }
  };

  const fetchHistory = async () => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/history`);
      const data = await res.json();
      if (data.history) {
        setMessages(data.history);
      }
    } catch (e) {
      console.error("Error fetching history:", e);
    }
  };

  const fetchMemories = async () => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/memories`);
      const data = await res.json();
      if (data.memories) {
        setMemories(data.memories);
      }
    } catch (e) {
      console.error("Error fetching memories:", e);
    }
  };

  // Main message routing coordinator
  const handleSendMessage = async (textToSend) => {
    const text = textToSend || textInput.trim();
    if (!text) return;

    // Immediately mute/stop the microphone to prevent picking up background noise while processing
    if (isCallActive) {
      stopListening();
    }

    if (!textToSend) {
      setTextInput(""); // Clear typing input bar
    }

    // 1. Add user bubble immediately to the log locally
    const newUserMsg = { role: "user", content: text, timestamp: new Date().toISOString() };
    setMessages(prev => [...prev, newUserMsg]);
    setIsThinking(true);

    try {
      // 2. Query FastAPI Chat Endpoint
      const response = await fetch(`${BACKEND_URL}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          session_id: "default_session",
          model: selectedModel || "llama3",
          voice_mode: isCallActive
        })
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.detail || "Server communication failed");
      }

      const data = await response.json();
      
      // 3. Add Assistant response bubble
      const newAssistantMsg = { 
        role: "assistant", 
        content: data.response, 
        timestamp: new Date().toISOString() 
      };
      
      setMessages(prev => [...prev, newAssistantMsg]);
      setIsThinking(false);

      // 4. If voice mode is active, read the text out loud automatically
      if (isCallActive) {
        speak(data.response);
      }

      // 5. Update memories in the background
      setTimeout(fetchMemories, 1200);

    } catch (err) {
      console.error("Error sending message:", err);
      const errorBubble = {
        role: "assistant",
        content: `⚠️ Oh no, I hit an issue: ${err.message}. Please verify Ollama is active with the selected model.`,
        timestamp: new Date().toISOString()
      };
      setMessages(prev => [...prev, errorBubble]);
      setIsThinking(false);
      
      if (isCallActive) {
        speak("I hit a small error. Please check your model settings.");
      }
    }
  };

  const handleDeleteMemory = async (id) => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/memories/${id}`, {
        method: "DELETE"
      });
      if (res.ok) {
        fetchMemories();
      }
    } catch (e) {
      console.error("Error deleting memory:", e);
    }
  };



  const handleClearHistory = async () => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/history`, {
        method: "DELETE"
      });
      if (res.ok) {
        setMessages([]);
        setMemories([]);
      }
    } catch (e) {
      console.error("Error clearing history:", e);
    }
  };

  // Launching Voice Mode
  const startCall = () => {
    setIsCallActive(true);
    stopSpeaking();
    
    const greetingText = memories.length > 0 
      ? "Hey! Welcome back. Ready to chat?"
      : "Hey there! I am Buddy. What's on your mind today?";
      
    if (messages.length === 0) {
      setMessages([{
        role: "assistant",
        content: greetingText,
        timestamp: new Date().toISOString()
      }]);
    }
    
    speak(greetingText, () => {
      startListening();
    });
  };

  const endCall = () => {
    setIsCallActive(false);
    stopSpeaking();
    stopListening();
  };

  // Calculate dynamic state for visualizer
  const getVisualizerState = () => {
    if (isThinking) return "thinking";
    if (isSpeaking) return "speaking";
    if (isListening) return "listening";
    return "idle";
  };

  return (
    <div className="app-container">
      {/* Top Application Header Banner */}
      <header className="app-header">
        <div className="brand-section">
          <span className="brand-icon">🤖</span>
          <div>
            <h1 className="app-title">Buddy</h1>
          </div>
        </div>
        
        <div className="header-controls">
          <div className={`status-badge ${isBackendOnline ? "" : "offline"}`}>
            <span className="status-dot"></span>
            <span>{isBackendOnline ? "Buddy Online" : "Ollama Offline"}</span>
          </div>
          
          <button 
            className="call-btn" 
            onClick={startCall}
            disabled={!isBackendOnline}
            style={{ opacity: isBackendOnline ? 1 : 0.6 }}
          >
            📞 Start Voice Call
          </button>
        </div>
      </header>

      {/* Backend Alert Warning */}
      {backendError && (
        <div style={{
          background: "rgba(239, 68, 68, 0.1)",
          border: "1px solid rgba(239, 68, 68, 0.2)",
          padding: "0.85rem 1.25rem",
          borderRadius: "12px",
          color: "#f87171",
          fontSize: "0.85rem",
          marginBottom: "1rem",
          lineHeight: "1.4"
        }}>
          <strong>⚠️ Notice:</strong> {backendError}
        </div>
      )}

      {/* Main Core Dashboard */}
      <div className="dashboard-grid">
        {/* Left Side: Standard Text Chat Dashboard */}
        <div className="chat-container-card">
          <div className="chat-card-header">
            <div className="model-selector-wrap">
              <span style={{ fontSize: "0.85rem", color: "var(--text-secondary)" }}>Ollama Model:</span>
              <select
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                className="model-select-dropdown"
                disabled={models.length === 0}
              >
                {models.length > 0 ? (
                  models.map((m) => <option key={m} value={m}>{m}</option>)
                ) : (
                  <option value="llama3">Llama 3 (Offline Demo)</option>
                )}
              </select>
            </div>
            
            {messages.length > 0 && (
              <button className="clear-chat-btn" onClick={handleClearHistory}>
                Clear Session
              </button>
            )}
          </div>

          <ChatBubbles 
            messages={messages} 
            isThinking={isThinking} 
            onSpeak={handleToggleSpeech} 
            activeSpeechText={activeSpeechText} 
          />

          <div className="chat-input-bar">
            <textarea
              className="chat-textarea"
              placeholder={isBackendOnline ? "Type a message to Buddy..." : "Buddy is offline. Launch your server..."}
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSendMessage();
                }
              }}
              disabled={!isBackendOnline}
            />
            
            {isSpeechSupported && (
              <button
                className={`mic-toggle-btn ${isListening ? "listening-active" : ""}`}
                onClick={isListening ? stopListening : startListening}
                title={isListening ? "Stop listening" : "Talk via Speech-to-Text"}
                disabled={!isBackendOnline}
              >
                🎙️
              </button>
            )}

            <button
              className="send-message-btn"
              onClick={() => handleSendMessage()}
              disabled={!textInput.trim() || !isBackendOnline}
            >
              ➔
            </button>
          </div>
        </div>
      </div>

      {/* FULLSCREEN VOICE CALL PAGE OVERLAY */}
      {isCallActive && (
        <div className="call-fullscreen-overlay">
          <div className="call-header">
            <h2>Buddy</h2>
            <div className={`call-status ${getVisualizerState()}`}>
              {isThinking && "Thinking..."}
              {isSpeaking && "Speaking..."}
              {isListening && "Listening..."}
              {!isThinking && !isSpeaking && !isListening && "Idle"}
            </div>
          </div>

          {/* Large audio reactive orb visualizer */}
          <div className="call-visualizer-wrap">
            <VoiceVisualizer state={getVisualizerState()} />
          </div>

          <div className="call-controls-panel">
            {/* Compatibility Warning if Web Speech fails */}
            {!isSpeechSupported && (
              <div className="compatibility-warning">
                ⚠️ Speech Recognition API is not supported in this browser. Please use Google Chrome or Safari for full hands-free call capabilities.
              </div>
            )}

            {/* Continuous Voice hands-free toggle */}
            <div className="hands-free-toggle-banner">
              <div className="hands-free-text">
                Hands-Free Mode: <strong>{handsFree ? "Enabled" : "Disabled"}</strong>
              </div>
              <label className="switch">
                <input
                  type="checkbox"
                  checked={handsFree}
                  onChange={(e) => {
                    setHandsFree(e.target.checked);
                    if (e.target.checked) {
                      startListening();
                    } else {
                      stopListening();
                    }
                  }}
                />
                <span className="slider"></span>
              </label>
            </div>

            {/* Call settings slider bars */}
            <div className="voice-settings-bar">
              <div className="v-setting-col">
                <label>System Voice</label>
                <select
                  value={selectedVoiceName}
                  onChange={(e) => setSelectedVoiceName(e.target.value)}
                  className="voice-select"
                >
                  {voices.map(v => (
                    <option key={v.name} value={v.name}>{v.name} ({v.lang})</option>
                  ))}
                </select>
              </div>

              <div className="v-setting-col">
                <label>Talking Speed ({rate.toFixed(1)}x)</label>
                <input
                  type="range"
                  min="0.5"
                  max="2.0"
                  step="0.1"
                  value={rate}
                  onChange={(e) => setRate(parseFloat(e.target.value))}
                  className="range-slider"
                />
              </div>

              <div className="v-setting-col">
                <label>Pitch ({pitch.toFixed(1)})</label>
                <input
                  type="range"
                  min="0.5"
                  max="1.5"
                  step="0.1"
                  value={pitch}
                  onChange={(e) => setPitch(parseFloat(e.target.value))}
                  className="range-slider"
                />
              </div>
            </div>

            {/* Bottom Call Control Buttons */}
            <div className="call-buttons-row">
              {/* Interruption Button / Mute */}
              <button 
                className="circle-control-btn"
                onClick={stopSpeaking}
                title="Interrupt Buddy Speaking"
              >
                🔇
              </button>

              {/* Central Manual Push-to-Talk Recording Trigger */}
              {!handsFree ? (
                <button
                  className={`voice-input-trigger-btn ${isListening ? "recording-active" : ""}`}
                  onMouseDown={startListening}
                  onMouseUp={stopListening}
                  onTouchStart={startListening}
                  onTouchEnd={stopListening}
                  title="Hold to Speak (Push-to-Talk)"
                >
                  🎤
                </button>
              ) : (
                <button
                  className={`voice-input-trigger-btn ${isListening ? "recording-active" : ""}`}
                  onClick={isListening ? stopListening : startListening}
                  title={isListening ? "Pause Listening" : "Resume Listening"}
                >
                  🎤
                </button>
              )}

              {/* End Call Button */}
              <button 
                className="circle-control-btn active-red" 
                onClick={endCall}
                title="End Voice Call"
              >
                🔴
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
