import React, { useEffect, useRef } from "react";

export function ChatBubbles({ messages, isThinking, onSpeak, activeSpeechText }) {
  const bottomRef = useRef(null);

  // Auto-scroll to the bottom of the list when new messages or typing states change
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isThinking]);

  const formatTime = (isoString) => {
    try {
      const date = new Date(isoString);
      return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch (e) {
      return "";
    }
  };

  return (
    <div className="chat-messages-scroll">
      {messages.length === 0 ? (
        <div className="chat-empty-state">
          <div className="empty-avatar">👋</div>
          <h3>Meet Buddy</h3>
          <p>Your local companion. Start talking by typing below or launch a call!</p>
          <div className="suggested-prompts">
            <span className="prompt-chip">"My name is Zainab."</span>
            <span className="prompt-chip">"I prefer working in Dark Mode."</span>
            <span className="prompt-chip">"Tell me a short bedtime story."</span>
          </div>
        </div>
      ) : (
        messages.map((msg, index) => {
          const isUser = msg.role === "user";
          const isCurrentSpeaking = activeSpeechText === msg.content;
          return (
            <div key={index} className={`message-row ${isUser ? "user-row" : "buddy-row"}`}>
              {!isUser && <div className="message-avatar">🤖</div>}
              
              <div className={`message-bubble ${isUser ? "user-bubble" : "buddy-bubble"}`}>
                <div className="message-content" style={{ display: "flex", alignItems: "flex-start", gap: "0.75rem" }}>
                  <div style={{ flex: 1 }}>{msg.content}</div>
                  {!isUser && onSpeak && (
                    <button
                      onClick={() => onSpeak(msg.content)}
                      className={`speech-play-btn ${isCurrentSpeaking ? "speaking-active" : ""}`}
                      title={isCurrentSpeaking ? "Stop speaking" : "Speak response"}
                      style={{
                        background: "transparent",
                        border: "none",
                        cursor: "pointer",
                        fontSize: "0.95rem",
                        opacity: isCurrentSpeaking ? 1 : 0.5,
                        transition: "opacity 0.2s, transform 0.2s",
                        padding: "2px 0 0 0",
                        color: isCurrentSpeaking ? "#f43f5e" : "var(--text-secondary)",
                      }}
                      onMouseEnter={(e) => { e.currentTarget.style.opacity = 1; e.currentTarget.style.transform = "scale(1.15)"; }}
                      onMouseLeave={(e) => { e.currentTarget.style.opacity = isCurrentSpeaking ? 1 : 0.5; e.currentTarget.style.transform = "scale(1)"; }}
                    >
                      {isCurrentSpeaking ? "⏹️" : "🔊"}
                    </button>
                  )}
                </div>
                
                {msg.timestamp && (
                  <div className="message-timestamp">
                    {formatTime(msg.timestamp)}
                  </div>
                )}
              </div>
              
              {isUser && <div className="message-avatar user-avatar">👤</div>}
            </div>
          );
        })
      )}

      {isThinking && (
        <div className="message-row buddy-row">
          <div className="message-avatar">🤖</div>
          <div className="message-bubble buddy-bubble thinking-bubble">
            <div className="typing-indicator">
              <span></span>
              <span></span>
              <span></span>
            </div>
          </div>
        </div>
      )}
      
      <div ref={bottomRef} />
    </div>
  );
}
