import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { Client, LocalAuth } from 'whatsapp-web.js';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const logsDir = path.join(projectRoot, 'logs');
const interceptsFile = path.join(logsDir, 'intercepts.json');

// Ensure logs directory exists
if (!fs.existsSync(logsDir)) {
  fs.mkdirSync(logsDir, { recursive: true });
}

// Initialize intercepts file if missing
if (!fs.existsSync(interceptsFile)) {
  fs.writeFileSync(interceptsFile, JSON.stringify({ intercepts: [], totalCount: 0 }, null, 2));
}

// WhatsApp client setup
const client = new Client({
  authStrategy: new LocalAuth({ clientId: 'iron-dome' }),
  puppeteer: {
    headless: true,
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  }
});

let wwebReady = false;
const interceptedMessages = [];

client.on('qr', (qr) => {
  console.log('[QR] Scan this in WhatsApp:');
  console.log(qr);
});

client.on('ready', () => {
  wwebReady = true;
  console.log('[READY] WhatsApp client authenticated and ready');
});

client.on('auth_failure', (msg) => {
  console.error('[AUTH FAIL]', msg);
  wwebReady = false;
});

client.on('disconnected', () => {
  console.warn('[DISCONNECTED] WhatsApp session lost');
  wwebReady = false;
});

client.on('message', async (msg) => {
  try {
    const contact = await msg.getContact();

    // Block if not in contacts
    if (!contact.isMyContact) {
      const chat = await msg.getChat();

      // Block contact
      try {
        await contact.block();
      } catch (e) {
        console.error('[BLOCK ERROR]', contact.number, e.message);
      }

      // Report spam
      try {
        await chat.reportSpam();
      } catch (e) {
        console.error('[REPORT ERROR]', contact.number, e.message);
      }

      // Log intercept
      const intercept = {
        timestamp: new Date().toISOString(),
        number: contact.number,
        displayName: contact.name || 'Unknown',
        messagePreview: (msg.body || '(no text)').substring(0, 100),
        blocked: true
      };

      interceptedMessages.push(intercept);
      appendToIntercepts(intercept);

      console.log(`[BLOCKED] ${contact.number} (${contact.name || 'Unknown'}): ${msg.body?.substring(0, 50) || '(no text)'}`);

      // Broadcast to dashboard via Socket.io
      io.emit('new_intercept', intercept);
    }
  } catch (error) {
    console.error('[MESSAGE HANDLER ERROR]', error.message);
  }
});

function appendToIntercepts(intercept) {
  try {
    const data = JSON.parse(fs.readFileSync(interceptsFile, 'utf-8'));
    data.intercepts.push(intercept);
    data.totalCount = data.intercepts.length;
    fs.writeFileSync(interceptsFile, JSON.stringify(data, null, 2));
  } catch (e) {
    console.error('[LOG ERROR]', e.message);
  }
}

// Express + Socket.io server
const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin: '*' }
});

app.use(express.static(path.join(projectRoot, 'dashboard')));
app.use(express.json());

app.get('/api/intercepts', (req, res) => {
  try {
    const data = JSON.parse(fs.readFileSync(interceptsFile, 'utf-8'));
    res.json(data);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/whitelist/:number', async (req, res) => {
  try {
    const { number } = req.params;

    if (!wwebReady) {
      return res.status(503).json({ error: 'WhatsApp client not ready' });
    }

    // Find and add contact to WhatsApp contacts (simple approach)
    const contact = await client.getContactById(number + '@c.us');
    if (contact) {
      // Note: whatsapp-web.js doesn't directly support adding contacts,
      // but we can mark it as safe in logs
      const data = JSON.parse(fs.readFileSync(interceptsFile, 'utf-8'));
      const entry = data.intercepts.find(i => i.number === number);
      if (entry) {
        entry.whitelisted = true;
        fs.writeFileSync(interceptsFile, JSON.stringify(data, null, 2));
        io.emit('whitelisted', { number });
        res.json({ success: true, message: 'Marked as whitelisted' });
      } else {
        res.status(404).json({ error: 'Entry not found' });
      }
    } else {
      res.status(404).json({ error: 'Contact not found' });
    }
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

io.on('connection', (socket) => {
  console.log('[SOCKET] Client connected:', socket.id);

  // Send current intercepts on connect
  try {
    const data = JSON.parse(fs.readFileSync(interceptsFile, 'utf-8'));
    socket.emit('init', data);
  } catch (e) {
    console.error('[INIT ERROR]', e.message);
  }

  socket.on('disconnect', () => {
    console.log('[SOCKET] Client disconnected:', socket.id);
  });
});

const PORT = process.env.PORT || 3000;
httpServer.listen(PORT, () => {
  console.log(`[SERVER] Dashboard running on http://localhost:${PORT}`);
});

client.initialize();

// Graceful shutdown
process.on('SIGINT', async () => {
  console.log('[SHUTDOWN] Closing WhatsApp client...');
  await client.destroy();
  httpServer.close(() => {
    console.log('[SHUTDOWN] Server stopped');
    process.exit(0);
  });
});
