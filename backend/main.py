from fastapi import FastAPI, BackgroundTasks, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import httpx
import logging
import database
import memory_engine
from typing import List, Optional

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("buddy_backend")

# Initialize database
database.init_db()

app = FastAPI(title="Chat Buddy Backend")

# Setup CORS so the React app running on another port can talk to us
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # In production, specify front-end origin
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

OLLAMA_URL = "http://localhost:11434"

class ChatRequest(BaseModel):
    message: str
    session_id: str = "default_session"
    model: str
    voice_mode: bool = False

class MemoryCreate(BaseModel):
    fact: str
    category: str = "general"

@app.get("/")
def read_root():
    return {"status": "ok", "message": "Chat Buddy API is active!"}

@app.get("/api/models")
async def list_models():
    """
    Fetches the list of installed Ollama models from the local Ollama instance.
    """
    try:
        async with httpx.AsyncClient(timeout=3.0) as client:
            response = await client.get(f"{OLLAMA_URL}/api/tags")
            if response.status_code == 200:
                data = response.json()
                models = [model["name"] for model in data.get("models", [])]
                return {"models": models}
            else:
                logger.error(f"Ollama returned error: {response.text}")
                return {"models": [], "error": f"Ollama error: {response.status_code}"}
    except Exception as e:
        logger.warning(f"Could not connect to Ollama server: {e}")
        return {
            "models": [], 
            "error": "Ollama server is offline. Please make sure to run 'ollama serve' or open the Ollama app."
        }

@app.post("/api/chat")
async def chat_endpoint(request: ChatRequest, background_tasks: BackgroundTasks):
    """
    Handles user chat messages, retrieves memories, coordinates with Ollama,
    saves history, and kicks off memory extraction in the background.
    """
    user_msg = request.message.strip()
    session_id = request.session_id
    model = request.model
    
    if not user_msg:
        raise HTTPException(status_code=400, detail="Message cannot be empty")
        
    logger.info(f"Received message for model {model} (voice_mode={request.voice_mode})")
    
    # 1. Fetch historical conversation (last 10 turns to prevent token bloat)
    history = database.get_chat_history(session_id)
    recent_history = history[-14:]  # 7 turns (user + assistant)
    
    # 2. Compile dynamic memory context
    memory_context = memory_engine.get_memory_context()
    
    # 3. Formulate system prompt for human-like persona
    system_prompt = (
        "You are the user's friendly, warm, empathetic, and highly supportive chat buddy. "
        "Your name is Buddy. You have been talking with the user throughout the day. "
        "Talk like a natural person, NOT a virtual assistant or a bot. "
        "Feel free to express warm human feelings, casual agreements, and use conversational "
        "phrasings (e.g., 'Oh, wow', 'Hmm...', 'Ah, gotcha', 'Totally!', 'No worries'). "
        "Keep your personality positive, curious, and authentic. "
        "CRITICAL RULES:\n"
        "1. Never use bullet points, numbered lists, markdown bolding for entire paragraphs, or stiff formal layouts.\n"
        "2. Do not introduce yourself as an AI or mention your language model. Be their actual friend.\n"
        "3. Never start responses with boring, generic helper openings like 'As an AI, I am here to...' or 'I'd be glad to help!'."
    )
    
    if request.voice_mode:
        # Strict optimization for voice outputs
        system_prompt += (
            "\n4. VOICE CHAT RULES: Keep your responses extremely short (1 to 2, maximum 3 short sentences) so they sound natural and quick to read. "
            "Never use markdown formatting (no asterisks, hash marks, code blocks, or bold text), emojis, or text-art because this text will be read aloud by TTS. "
            "Write in a smooth, spoken cadence."
        )
    else:
        system_prompt += "\n4. TEXT CHAT RULES: You can write moderately detailed answers if the user asks for details, but keep it readable and conversational."
    
    # Prepend the memory context
    system_prompt += memory_context
    
    # 4. Construct messages payload
    messages = [{"role": "system", "content": system_prompt}]
    
    for turn in recent_history:
        messages.append({"role": turn["role"], "content": turn["content"]})
        
    # Append the new user message
    messages.append({"role": "user", "content": user_msg})
    
    # 5. Call Ollama
    payload = {
        "model": model,
        "messages": messages,
        "stream": False
    }
    
    assistant_content = ""
    try:
        async with httpx.AsyncClient(timeout=60.0) as client:
            response = await client.post(f"{OLLAMA_URL}/api/chat", json=payload)
            if response.status_code != 200:
                logger.error(f"Ollama returned status {response.status_code}: {response.text}")
                raise HTTPException(status_code=502, detail="Error communicating with Ollama server.")
                
            data = response.json()
            assistant_content = data.get("message", {}).get("content", "").strip()
            
    except httpx.ConnectError:
        logger.error("Connection to Ollama refused.")
        raise HTTPException(
            status_code=503, 
            detail="Ollama server is offline. Please start it using 'ollama serve'."
        )
    except Exception as e:
        logger.error(f"Error calling Ollama: {e}")
        raise HTTPException(status_code=500, detail=str(e))
        
    if not assistant_content:
        assistant_content = "Oh, I'm sorry, I blanked out for a second. What were we saying?"
        
    # 6. Save current turn to Database
    database.add_chat_message(session_id, "user", user_msg)
    database.add_chat_message(session_id, "assistant", assistant_content)
    
    # 7. Queue background memory-extraction task
    background_tasks.add_task(
        memory_engine.extract_memories_async,
        model,
        user_msg,
        assistant_content
    )
    
    return {
        "response": assistant_content,
        "role": "assistant"
    }

@app.get("/api/memories")
def get_memories_endpoint():
    return {"memories": database.get_memories()}

@app.post("/api/memories")
def create_memory_endpoint(memory: MemoryCreate):
    fact = memory.fact.strip()
    if not fact:
        raise HTTPException(status_code=400, detail="Fact cannot be empty")
    success = database.add_memory(fact, memory.category)
    return {"success": success, "message": "Memory added successfully" if success else "Memory already exists"}

@app.delete("/api/memories/{memory_id}")
def delete_memory_endpoint(memory_id: int):
    database.delete_memory(memory_id)
    return {"success": True, "message": "Memory deleted"}

@app.get("/api/history")
def get_history_endpoint(session_id: str = "default_session"):
    return {"history": database.get_chat_history(session_id)}

@app.delete("/api/history")
def clear_history_endpoint(session_id: str = "default_session"):
    database.clear_chat_history(session_id)
    database.clear_memories()
    return {"success": True, "message": "Chat history and memories cleared"}

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
