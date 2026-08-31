# Legal Assistant Setup Guide

## Overview

MOWAKIL now includes an AI-powered **Legal Assistant** that guides users through platform features. It's context-aware, lightweight, and runs on a local LLM (Ollama) for privacy and VPS efficiency.

**Route:** `/legal-assistant`  
**Type:** Conversational AI with platform context  
**Model:** Groq API (Llama 3.1 8B Instant)  
**Language:** Arabic & English support

---

## Architecture

```
Web App (React)
    ↓
[/legal-assistant route]
    ↓
HTTP API
    ↓
[POST /api/assistant/chat]
    ↓
NestJS Backend (assistant.service.ts)
    ↓
Groq API (https://api.groq.com)
    ↓
Llama 3.1 8B Instant
```

### Components

1. **Frontend:** `/apps/web/src/routes/legal-assistant.tsx`
   - Chat UI with message history
   - Context awareness (current page/feature)
   - Quick prompts for common questions

2. **API:** `/apps/api/src/assistant/`
   - `assistant.controller.ts` - HTTP endpoints
   - `assistant.service.ts` - Ollama integration & logic
   - `assistant.module.ts` - NestJS module

3. **Hook:** `/apps/web/src/hooks/use-legal-assistant.ts`
   - State management
   - API communication
   - Context extraction

---

## Installation & Setup

### 1. Get Groq API Key

1. Sign up at https://console.groq.com
2. Create API key in dashboard
3. Copy key

### 2. Environment Configuration

Create `.env` in project root:

```bash
GROQ_API_KEY=your_groq_api_key_here
```

### 3. Verify Setup

Test API key works:

```bash
curl https://api.groq.com/openai/v1/chat/completions \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "llama-3.1-8b-instant",
    "messages": [{"role": "user", "content": "Hello"}]
  }'
```

Should return chat completion response.

---

## How It Works

### Context Awareness

The assistant automatically detects the current feature:

```typescript
// From route pathname:
/dossiers        → guides on case management
/clients         → guides on client relationships
/deadlines       → guides on deadline tracking
/hearings        → guides on court scheduling
/documents       → guides on file management
/equipe          → guides on team collaboration
/finances        → guides on invoicing
```

### System Prompt

The assistant receives a tailored system prompt based on context:

```
"You are a helpful legal practice management assistant for MOWAKIL..."
[Platform features explained]
[Current feature context]
"Provide guidance in user's language (Arabic or English)..."
```

### Conversation History

- Stored in-memory per conversation
- Persists during session
- Each user gets isolated conversations
- History auto-cleaned after session ends

---

## Usage

### For Users

1. Navigate to **`/legal-assistant`** in the app
2. Ask questions about:
   - How to use any feature
   - Best practices for case management
   - Platform workflows
   - General legal guidance (context-dependent)

3. Quick prompts available:
   - "How do I create a new case?"
   - "How do I add a client?"
   - "How do I track deadlines?"

### Example Flows

**Scenario 1: User on Dossiers page**
```
User: "How do I organize multiple cases?"
Assistant: [Guided response about dossier features, linked to their current context]
```

**Scenario 2: User on Deadlines page**
```
User: "What's an appeal deadline?"
Assistant: [Explains appeal deadlines + how to use deadline feature in MOWAKIL]
```

**Scenario 3: General question**
```
User: "What are the new changes in civil procedure?"
Assistant: [General legal guidance]
```

---

## Performance Tuning

**Groq is managed** — no local resource concerns. Response speed depends on API load, typically 1-3 seconds.

To adjust response length:
```typescript
// assistant.service.ts
max_tokens: 128  // Shorter responses (default 256)
```

**Cost:** Free tier includes generous limits. Check https://console.groq.com/docs/rate-limits for details.

---

## Monitoring & Troubleshooting

### Common Issues

| Problem | Solution |
|---------|----------|
| "401 Unauthorized" | Check GROQ_API_KEY in .env is correct |
| "Invalid API key" | Regenerate key at https://console.groq.com |
| "Rate limit exceeded" | Wait or upgrade plan at https://console.groq.com |
| "Model not found" | Ensure model is "llama-3.1-8b-instant" in code |
| "No response" | Check internet connection, Groq API status |

---

## API Reference

### POST `/api/assistant/chat`

**Request:**
```json
{
  "message": "How do I create a new case?",
  "context": {
    "currentPage": "/dossiers",
    "currentFeature": "dossiers",
    "conversationId": "conv_xyz"
  }
}
```

**Response:**
```json
{
  "reply": "To create a new dossier...",
  "conversationId": "conv_xyz",
  "context": {
    "feature": "dossiers",
    "page": "/dossiers"
  }
}
```

### Response Time

- Phi-2: 2-5 seconds
- Mistral 7B: 3-8 seconds
- TinyLlama: 1-3 seconds

---

## Security & Privacy

✓ **API key protected** — keep `GROQ_API_KEY` in `.env`, never commit  
✓ **Per-user isolation** — separate conversation histories  
✓ **No persistence** — conversations cleared after session  
✓ **Requires auth** — authentication via middleware  
✓ **No PII training** — Groq model unaware of specific case details  
✓ **HTTPS only** — Groq API uses encrypted transport  

---

## Future Enhancements

1. **RAG (Retrieval-Augmented Generation)**
   - Index legal documents
   - Reference official sources
   - Ground answers in platform data

2. **Vector Store**
   - Embed platform documentation
   - Semantic search over features
   - Context-rich responses

3. **Fine-tuning**
   - Train model on MOWAKIL workflows
   - Legal terminology optimization
   - Arabic-specific improvements

4. **Persistent Conversation**
   - Store conversations in database
   - Multi-session history
   - Conversation export

---

## Development

### Testing Locally

```bash
# Terminal 1: Start backend API
pnpm dev:api

# Terminal 2: Start web app
pnpm dev:web

# Open http://localhost:8083/legal-assistant
```

Ensure `.env` has valid `GROQ_API_KEY`.

### Testing Integration

```bash
curl -X POST http://localhost:3000/api/assistant/chat \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_AUTH_TOKEN" \
  -d '{
    "message": "How do I use MOWAKIL?",
    "context": { "currentPage": "/" }
  }'
```

---

## Deployment Checklist

- [ ] Groq API key obtained from https://console.groq.com
- [ ] `.env` configured with `GROQ_API_KEY`
- [ ] API `/api/assistant/chat` endpoint tested
- [ ] Web route `/legal-assistant` loads without errors
- [ ] Quick prompts show and work
- [ ] Message history displays correctly
- [ ] Error handling works (graceful fallback if API unavailable)
- [ ] Documentation reviewed

---

## i18n Translations

Add to your i18n files (e.g., `en.json`, `ar.json`):

```json
{
  "legalAssistant": {
    "title": "Legal Assistant",
    "subtitle": "Get help using MOWAKIL and managing your cases",
    "empty": "Ask me anything about using MOWAKIL or managing your legal practice",
    "placeholder": "Ask a question...",
    "thinking": "Thinking...",
    "quickPrompt1": "How do I create a new case?",
    "quickPrompt2": "How do I add a client?",
    "quickPrompt3": "How do I track deadlines?"
  }
}
```

---

## Support & Resources

- **Groq Documentation:** https://console.groq.com/docs
- **Groq API:** https://api.groq.com
- **Rate Limits:** https://console.groq.com/docs/rate-limits
- **Issues:** Check Groq GitHub or console dashboard

---

## Summary

Legal Assistant ready. Uses Groq API (Llama 3.1 8B) — no local LLM setup needed, works on any VPS.

**Next step:** 
1. Get API key from https://console.groq.com
2. Set `GROQ_API_KEY` in `.env`
3. Test at `/legal-assistant`

Done! 🚀
