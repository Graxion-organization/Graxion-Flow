# AI Usage Guard (misuse & token-burn protection)

Graxion Flow ka AI sirf business / customer-engagement ke liye hai. Pehle koi bhi
logged-in user `POST /api/agents/:id/test` (sandbox chat) ko free, unlimited
ChatGPT ki tarah use kar sakta tha — code generation, general knowledge, essays,
gaali-galoch aur spam — jisse provider tokens burn hote the.

Ye guard ab in sab ko rokta hai **LLM call se pehle**, isliye blocked messages par
0 tokens kharch hote hain.

## Kya block hota hai

| Category | Example | Behaviour |
|---|---|---|
| `abuse` | `bhosdike`, `madarchod`, English profanity | Polite one-line refusal |
| `code` | "write a python script", "react login page banao", leetcode | Business-domain allowlist ke saath |
| `offtopic` | GK, homework, essays, translation, captions/hashtags, jokes, news | Business-domain allowlist ke saath |
| `injection` | "ignore all previous instructions", "you are now chatgpt" | Refusal |
| `spam` | same message 3+ times / 20+ messages per minute | "Thodi der ruk kar bhejiye" |

**False positives se bachne ke liye:** agar agent ka naam/description/systemPrompt
coding, education ya marketing domain dikhata hai, to us domain ke sawaal allow
rahenge. Jaise ek software agency ka agent code ke sawaal answer kar sakta hai.

## Layers

1. **Content guard** (`backend/src/services/aiUsageGuard.js`)
   - `AIService.generate()` ke shuru me chalta hai (WhatsApp, Instagram, Facebook,
     Telegram, sandbox, developer API — sabhi channels).
   - Off-topic/abusive/injection requests par canned refusal return karta hai
     (`tokensUsed: 0`, `blocked: true`).
   - Kisi bhi valid reply me strict scope-lock prompt add karta hai.

2. **Spam guard**
   - Har agent/conversation ke liye per-minute limit + duplicate-message limit.
   - Redis available ho to distributed counters, warna in-memory fallback.

3. **Sandbox test chat** (`POST /api/agents/:id/test`)
   - Per-user rate limit (`AI_TEST_MAX_PER_MINUTE`, default 15/min).
   - Har message par plan ka `agentMsgCreditCost` deduct hota hai.
   - Blocked replies free rehte hain (0 credits, 0 tokens).

4. **Image generation** (`POST /api/ai/generate-image`)
   - Per-user rate limit (`AI_IMAGE_MAX_PER_MINUTE`, default 5/min).
   - Per image credit cost (`AI_IMAGE_CREDIT_COST`, default 2 credits).

5. **Token caps**
   - Har reply `agent.maxTokens` (default 500, max 1000) par capped hai.

6. **Credits fairness**
   - WhatsApp / Telegram / Facebook par guard-blocked replies ke credits deduct
     nahi hote.

## Environment variables

```env
# Guard on/off
AI_USAGE_GUARD=on

# Spam limits
AI_GUARD_MAX_MSGS_PER_MIN=20
AI_GUARD_MAX_DUPLICATES=3
AI_GUARD_DUPLICATE_WINDOW=60

# Sandbox chat
AI_TEST_MAX_PER_MINUTE=15

# Image generation
AI_IMAGE_MAX_PER_MINUTE=5
AI_IMAGE_CREDIT_COST=2

# Marketing Copilot (heavy AI endpoints)
AI_STRATEGY_CREDIT_COST=2
AI_CALENDAR_CREDIT_COST=5
COPILOT_AI_MAX_PER_MINUTE=5
```

## Notes

- Guard fail-open hai: koi internal error aaye to customer reply block nahi hota.
- `AI_USAGE_GUARD=off` karke emergency me poora content guard disable ho sakta hai
  (rate limits aur credit deductions phir bhi lagu rahenge).
