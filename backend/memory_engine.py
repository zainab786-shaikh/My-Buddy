import httpx
import json
import logging
import asyncio
from typing import List
from database import add_memory, get_memories

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("memory_engine")

OLLAMA_URL = "http://localhost:11434"

async def extract_memories_async(model: str, user_msg: str, assistant_msg: str):
    """
    Background worker that runs a specialized LLM task via Ollama 
    to extract persistent facts about the user from the latest dialogue.
    """
    # Wait a tiny bit to let the HTTP response return first, running in background
    await asyncio.sleep(0.5)
    
    logger.info(f"Triggering background memory extraction using model {model}...")
    
    prompt = f"""Analyze the following dialogue turn between a User and their Chat Buddy:

User: "{user_msg}"
Chat Buddy: "{assistant_msg}"

Your job is to extract new persistent facts about the USER (e.g., name, preferences, likes/dislikes, relationships, plans, mood, work/project details) that the Chat Buddy should remember.
Rules:
1. ONLY extract facts about the User, not the Chat Buddy.
2. Only extract highly concrete and persistent facts. Avoid temporary statements unless they represent ongoing plans.
3. Keep facts brief, positive, and clear (e.g., "User's name is Zainab", "Loves iced matcha tea", "Working on a React & Python app today").
4. Output your findings strictly as a JSON list of strings, for example: ["Fact 1", "Fact 2"]
5. If there are no new facts to extract, output an empty JSON list: []
6. Do NOT include any intro, outro, explanations, or markdown code blocks (like ```json). Just the raw valid JSON list.
"""

    payload = {
        "model": model,
        "messages": [
            {"role": "user", "content": prompt}
        ],
        "stream": False,
        "options": {
            "temperature": 0.1  # Keep it highly deterministic
        }
    }
    
    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            response = await client.post(f"{OLLAMA_URL}/api/chat", json=payload)
            if response.status_code != 200:
                logger.error(f"Failed to call Ollama for memory extraction: {response.text}")
                return
            
            data = response.json()
            content = data.get("message", {}).get("content", "").strip()
            
            # Clean up potential markdown formatting
            if content.startswith("```"):
                # strip code block formatting
                lines = content.split("\n")
                if lines[0].startswith("```"):
                    lines = lines[1:]
                if lines and lines[-1].startswith("```"):
                    lines = lines[:-1]
                content = "\n".join(lines).strip()
            
            # Parse response
            try:
                facts = json.loads(content)
                if isinstance(facts, list):
                    added_count = 0
                    for fact in facts:
                        # Categorize basic facts
                        category = "general"
                        fact_lower = fact.lower()
                        if "like" in fact_lower or "prefer" in fact_lower or "favor" in fact_lower:
                            category = "preference"
                        elif "work" in fact_lower or "code" in fact_lower or "app" in fact_lower or "project" in fact_lower:
                            category = "work"
                        elif "name" in fact_lower:
                            category = "personal"
                        
                        success = add_memory(fact, category)
                        if success:
                            added_count += 1
                            logger.info(f"Extracted and saved memory: [{category}] {fact}")
                    
                    logger.info(f"Memory extraction completed. Extracted {added_count} new facts.")
                else:
                    logger.warning(f"Ollama returned non-list JSON for memory: {content}")
            except json.JSONDecodeError:
                logger.error(f"Failed to parse memory JSON from content: {content}")
                
    except Exception as e:
        logger.error(f"Exception during background memory extraction: {e}")

def get_memory_context() -> str:
    """
    Retrieves stored memories and compiles them into a helpful text block
    to be injected into the buddy's system prompt.
    """
    memories = get_memories()
    if not memories:
        return ""
    
    compiled = "\n".join([f"- {m['fact']}" for m in memories])
    return f"""\n[MEMORIES OF THE USER]:
Here are facts you remember about the User from past interactions today. Use this context naturally in your conversation to show you remember them. Never state "According to my memories..." or sound robotic. Just know these facts:
{compiled}
"""
