import React from "react";

export function MemoryPanel({ memories, onDeleteMemory }) {
  const getCategoryBadge = (cat) => {
    const c = cat ? cat.toLowerCase() : "general";
    switch (c) {
      case "personal":
        return <span className="cat-badge cat-personal">👤 Personal</span>;
      case "preference":
        return <span className="cat-badge cat-preference">⭐ Preference</span>;
      case "work":
        return <span className="cat-badge cat-work">💼 Work</span>;
      default:
        return <span className="cat-badge cat-general">📌 General</span>;
    }
  };

  return (
    <div className="memory-panel-card">
      <div className="memory-panel-header">
        <h3>🧠 Buddy's Memory Bank</h3>
        <p className="memory-panel-subtitle">Facts Buddy learned from your conversation today</p>
      </div>

      <div className="memory-list-container">
        {memories.length === 0 ? (
          <div className="memory-empty-state">
            <div className="memory-empty-icon">💭</div>
            <p>Buddy hasn't learned any facts about you yet. Type something personal like "My favorite food is sushi" or "I am Zainab" and watch Buddy memorize it in the background!</p>
          </div>
        ) : (
          <div className="memory-list">
            {memories.map((m) => (
              <div key={m.id} className="memory-item animate-in">
                <div className="memory-item-body">
                  <p className="memory-fact">"{m.fact}"</p>
                  <div className="memory-meta">
                    {getCategoryBadge(m.category)}
                    <span className="memory-date">
                      {new Date(m.created_at).toLocaleDateString([], { month: "short", day: "numeric" })}
                    </span>
                  </div>
                </div>
                <button
                  className="memory-delete-btn"
                  onClick={() => onDeleteMemory(m.id)}
                  title="Forget this memory"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
