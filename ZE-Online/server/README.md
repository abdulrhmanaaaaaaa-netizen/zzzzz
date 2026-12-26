# ZE Game Server

Node.js WebSocket server for authenticated player sessions, authoritative movement, starter-zone slime combat, level progression, stat allocation and inventory rewards.

Required environment variables are documented in `.env.example`. The private Supabase Service Role key belongs on this server only.

```bash
npm install
cp .env.example .env
# edit .env
npm start
```

Health check: `GET /health`  
WebSocket: `/game`
