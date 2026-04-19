# Iron Dome

macOS WhatsApp auto-block daemon. Intercepts messages from unknown senders, blocks them, reports spam, logs to JSON, and serves a live dashboard on localhost:3000.

## Quick Start

### Install

```bash
npm install
```

### Run Locally (dev)

```bash
npm start
```

Opens dashboard at http://localhost:3000. Will prompt QR scan on first run. Session persists in `.wwebjs_auth/` — QR is one-time only.

### Run as macOS Daemon (production)

```bash
npm run pm2-startup
npm run pm2-start
```

Auto-starts on reboot. Check logs:

```bash
npm run pm2-logs
```

Control:

```bash
npm run pm2-stop
npm run pm2-restart
```

## How It Works

- **Intercept:** Monitors all incoming WhatsApp messages
- **Block:** If `contact.isMyContact === false`, immediately calls `contact.block()` + `chat.reportSpam()`
- **Log:** Appends to `logs/intercepts.json` with timestamp, number, name, message preview
- **Dashboard:** Socket.io live feed at http://localhost:3000
  - Shows blocked messages in real-time
  - Displays total count (session + all-time)
  - Manual whitelist button per entry (marks safe in log)

## Tech Stack

- **Bot:** whatsapp-web.js (QR auth, LocalAuth session)
- **Server:** Express + Socket.io
- **Process:** pm2
- **Browser:** Chrome via executablePath (no separate Chromium download)

## File Structure

```
iron-dome/
├── src/index.js              # Bot + Express server
├── dashboard/index.html       # Socket.io frontend
├── ecosystem.config.js        # pm2 config
├── logs/
│   └── intercepts.json        # JSON log of all blocks
├── .wwebjs_auth/             # WhatsApp session (persisted)
├── package.json
├── .env
└── .gitignore
```

## Environment

Edit `.env` if needed:

```
NODE_ENV=production
PORT=3000
```

## Logs

- `logs/intercepts.json` — all blocked messages (JSON)
- `logs/out.log` — pm2 stdout
- `logs/error.log` — pm2 stderr

## Chrome Path

Uses system Chrome at `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`. If different, edit `src/index.js` line ~48.

## Notes

- First run: scan QR code in terminal/browser
- No external webhooks — local log + dashboard only
- Blocks happen instantly; no reply sent
- Whitelist button marks entry safe in logs (manual review)
