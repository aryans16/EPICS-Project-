const express = require('express');
const dotenv = require('dotenv');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { exec, execFile, spawn } = require('child_process');
const loudness = require('loudness');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const { Server } = require('socket.io');
const webpush = require('web-push');

dotenv.config();

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
let waClient = null;
let whatsappReady = false;
let wakeModePowerRequest = null;
const wakeModePowerClients = new Set();
const ACCESS_PASSWORD = process.env.JARVIS_ACCESS_PASSWORD;
const MONITOR_TOKEN = process.env.JARVIS_MONITOR_TOKEN;
if (!ACCESS_PASSWORD) throw new Error('JARVIS_ACCESS_PASSWORD must be set in .env before starting Jarvis. Run "npm run setup" to generate .env.');
if (!MONITOR_TOKEN) throw new Error('JARVIS_MONITOR_TOKEN must be set in .env before starting Jarvis. Run "npm run setup" to generate .env.');

function constantTimeEquals(expectedValue, suppliedValue) {
  if (!expectedValue || !suppliedValue) return false;
  const expected = Buffer.from(expectedValue);
  const supplied = Buffer.from(suppliedValue);
  return expected.length === supplied.length && crypto.timingSafeEqual(expected, supplied);
}

function createSessionValue() {
  const expires = Date.now() + 30 * 24 * 60 * 60 * 1000;
  const signature = crypto.createHmac('sha256', ACCESS_PASSWORD).update(String(expires)).digest('hex');
  return `${expires}.${signature}`;
}

function hasValidSession(cookieHeader = '') {
  const match = cookieHeader.match(/(?:^|;\s*)jarvis_session=([^;]+)/);
  if (!match) return false;
  const [expiresText, signature] = match[1].split('.');
  const expires = Number(expiresText);
  if (!Number.isFinite(expires) || expires <= Date.now() || !signature) return false;
  const expected = crypto.createHmac('sha256', ACCESS_PASSWORD).update(expiresText).digest('hex');
  return constantTimeEquals(expected, signature);
}

function isSecureRequest(req) {
  const hostname = String(req.hostname || '').toLowerCase();
  return req.secure || req.get('x-forwarded-proto') === 'https' || !['localhost', '127.0.0.1', '::1'].includes(hostname);
}

const LOGIN_PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#09090b"><title>Sign in to Jarvis</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#09090b;color:#f4f4f5;font:16px system-ui,sans-serif}.card{width:min(360px,calc(100% - 40px));padding:28px;border:1px solid #27272a;border-radius:16px;background:#111113;box-sizing:border-box}h1{margin:0 0 8px;font-size:24px}p{color:#a1a1aa;margin:0 0 24px}label{display:block;margin:16px 0 6px;color:#d4d4d8;font-size:14px}input{width:100%;box-sizing:border-box;padding:12px;border:1px solid #3f3f46;border-radius:8px;background:#09090b;color:#fff;font:inherit}button{width:100%;margin-top:20px;padding:12px;border:0;border-radius:8px;background:#00d084;color:#07130e;font:600 15px system-ui,sans-serif}</style></head>
<body><main class="card"><h1>Jarvis</h1><p>Sign in to your private assistant.</p><form method="post" action="/login"><label for="username">Username</label><input id="username" name="username" value="jarvis" autocomplete="username" required><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required autofocus><button type="submit">Sign in</button></form></main></body></html>`;

app.get('/login', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.type('html').send(LOGIN_PAGE);
});

app.post('/login', express.urlencoded({ extended: false }), (req, res) => {
  const validUsername = constantTimeEquals('jarvis', req.body?.username);
  const validPassword = constantTimeEquals(ACCESS_PASSWORD, req.body?.password);
  if (!validUsername || !validPassword) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(401).type('html').send(LOGIN_PAGE.replace('<p>Sign in to your private assistant.</p>', '<p>Incorrect username or password. Please try again.</p>'));
  }
  const secure = isSecureRequest(req) ? '; Secure' : '';
  res.setHeader('Set-Cookie', `jarvis_session=${createSessionValue()}; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000${secure}`);
  res.setHeader('Cache-Control', 'no-store');
  return res.redirect(303, '/');
});

app.post('/logout', (req, res) => {
  const secure = isSecureRequest(req) ? '; Secure' : '';
  res.setHeader('Set-Cookie', `jarvis_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`);
  return res.redirect(303, '/login');
});

function requireAuthentication(req, res, next) {
  if (hasValidSession(req.headers.cookie)) return next();
  if (req.path === '/api/system-event' && constantTimeEquals(MONITOR_TOKEN, req.get('x-jarvis-monitor-token'))) return next();
  if (req.method === 'GET' && req.accepts('html')) return res.redirect(302, '/login');
  return res.status(401).json({ error: 'Authentication required' });
}

// Setup Web Push
const VAPID_PUBLIC_KEY = (process.env.VAPID_PUBLIC_KEY || '').trim();
const VAPID_PRIVATE_KEY = (process.env.VAPID_PRIVATE_KEY || '').trim();
const VAPID_SUBJECT = (process.env.VAPID_SUBJECT || 'mailto:jarvis@localhost').trim();
let pushEnabled = false;
if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
  try {
    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    pushEnabled = true;
  } catch (err) {
    console.warn('[Push] Invalid VAPID configuration; Web Push alerts disabled:', err.message);
  }
} else {
  console.warn('[Push] VAPID keys are not set in .env. Run "npm run setup" to enable Web Push alerts.');
}

// Push subscriptions storage
const SUBSCRIPTION_FILE = path.join(__dirname, 'subscriptions.json');
function getSubscriptions() {
  if (fs.existsSync(SUBSCRIPTION_FILE)) {
    return JSON.parse(fs.readFileSync(SUBSCRIPTION_FILE, 'utf8'));
  }
  return [];
}
function saveSubscription(sub) {
  const subs = getSubscriptions();
  if (!subs.find(s => s.endpoint === sub.endpoint)) {
    subs.push(sub);
    fs.writeFileSync(SUBSCRIPTION_FILE, JSON.stringify(subs, null, 2));
  }
}
function removeSubscription(endpoint) {
  const subs = getSubscriptions().filter(s => s.endpoint !== endpoint);
  fs.writeFileSync(SUBSCRIPTION_FILE, JSON.stringify(subs, null, 2));
}
function notifyAll(payload) {
  if (!pushEnabled) return;
  const subs = getSubscriptions();
  const message = JSON.stringify(payload);
  subs.forEach(sub => {
    webpush.sendNotification(sub, message).catch(err => {
      if (err && (err.statusCode === 404 || err.statusCode === 410)) {
        removeSubscription(sub.endpoint);
      } else {
        console.error('Push error:', err);
      }
    });
  });
}

// Send boot notification immediately
setTimeout(() => {
  notifyAll({
    title: 'System Online',
    body: `Laptop accessed at ${new Date().toLocaleTimeString()}\nIP: ${Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address).join(', ') || 'Unknown'}`,
    icon: '/jarvis_icon.jpg'
  });
}, 5000); // 5 sec delay to ensure network is up

// Initialize Google Generative AI
const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || '').trim();
const genAI = GEMINI_API_KEY ? new GoogleGenerativeAI(GEMINI_API_KEY) : null;
// Note: We use the exact model string we used on the frontend
const model = genAI ? genAI.getGenerativeModel({ model: "gemini-flash-lite-latest" }) : null;
if (!model) {
  console.warn('[Gemini] GEMINI_API_KEY is not set in .env. AI chat will stay unavailable until configured.');
}

app.use(requireAuthentication);
app.use(express.json());

// Serve the frontend files from the "public" directory
app.use(express.static('public'));

function openTarget(target) {
  const openValue = String(target || '').trim();
  if (!openValue) return;

  const env = { ...process.env, JARVIS_OPEN_TARGET: openValue };
  const isUrl = /^(https?:\/\/|mailto:|ms-settings:|whatsapp:|microsoft\.)/i.test(openValue);
  const command = isUrl
    ? 'rundll32.exe url.dll,FileProtocolHandler "%JARVIS_OPEN_TARGET%"'
    : 'cmd /c start "" "%JARVIS_OPEN_TARGET%"';

  exec(command, { env }, (err) => {
    if (err) console.error('Open target error:', err);
  });
}

function normalizeTarget(target) {
  return String(target || '')
    .toLowerCase()
    .replace(/\b(in|on|as)\s+(a\s+)?new\s+tab\b/g, '')
    .replace(/\bnew\s+tab\b/g, '')
    .replace(/\bin\s+(browser|chrome|edge)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function startWakeModePowerRequest() {
  if (process.platform !== 'win32') return false;
  if (wakeModePowerRequest && !wakeModePowerRequest.killed) return true;

  const script = `$source = @'
using System;
using System.Runtime.InteropServices;
public static class JarvisPowerRequest {
  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern uint SetThreadExecutionState(uint flags);
}
'@
Add-Type -TypeDefinition $source
while ($true) {
  if ([JarvisPowerRequest]::SetThreadExecutionState(0x80000001) -eq 0) { exit 1 }
  Start-Sleep -Seconds 30
}`;
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    windowsHide: true,
    stdio: 'ignore'
  });
  wakeModePowerRequest = child;
  child.once('error', error => {
    console.error('[Wake mode] Could not keep Windows awake:', error.message);
    if (wakeModePowerRequest === child) wakeModePowerRequest = null;
  });
  child.once('exit', code => {
    if (wakeModePowerRequest === child) wakeModePowerRequest = null;
    if (code && code !== 0) console.error(`[Wake mode] Windows power request exited with code ${code}.`);
  });
  return true;
}

function stopWakeModePowerRequest() {
  if (!wakeModePowerRequest) return;
  const child = wakeModePowerRequest;
  wakeModePowerRequest = null;
  child.kill();
}

function setClipboardText(text) {
  return new Promise((resolve, reject) => {
    exec(
      'powershell -NoProfile -Command "$env:JARVIS_CLIPBOARD_TEXT | Set-Clipboard"',
      { env: { ...process.env, JARVIS_CLIPBOARD_TEXT: String(text || '') } },
      (err) => (err ? reject(err) : resolve())
    );
  });
}

function takeScreenshot() {
  return new Promise((resolve, reject) => {
    const screenshotsDir = path.join(os.homedir(), 'Pictures', 'JarvisScreenshots');
    fs.mkdirSync(screenshotsDir, { recursive: true });
    const filePath = path.join(screenshotsDir, `jarvis-${Date.now()}.png`);
    const psCommand = [
      'Add-Type -AssemblyName System.Windows.Forms',
      'Add-Type -AssemblyName System.Drawing',
      '$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds',
      '$bitmap = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height',
      '$graphics = [System.Drawing.Graphics]::FromImage($bitmap)',
      '$graphics.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)',
      `$bitmap.Save("${filePath.replace(/\\/g, '\\\\')}", [System.Drawing.Imaging.ImageFormat]::Png)`,
      '$graphics.Dispose()',
      '$bitmap.Dispose()'
    ].join('; ');
    const encodedCommand = Buffer.from(psCommand, 'utf16le').toString('base64');

    exec(`powershell -NoProfile -EncodedCommand ${encodedCommand}`, (err) => {
      if (err) return reject(err);
      resolve(filePath);
    });
  });
}

app.post('/api/chat', async (req, res) => {
  try {
    if (!model) {
      return res.status(503).json({ error: 'GEMINI_API_KEY is not configured in .env. Add your key and restart Jarvis.' });
    }
    const { history, message, systemInstruction } = req.body;

    // Convert history format to match Google Generative AI SDK format
    // Frontend sends: { role: 'user'/'model', parts: [{ text: '...' }] }
    // GenAI SDK expects exactly this format anyway!
    
    const chat = model.startChat({
      history: history || [],
      systemInstruction: systemInstruction ? { parts: [{ text: systemInstruction }] } : undefined,
      generationConfig: {
        maxOutputTokens: 500,
        temperature: 0.8,
      }
    });

    const result = await chat.sendMessage(message);
    const responseText = result.response.text();

    res.json({ reply: responseText });
  } catch (error) {
    console.error('Backend Gemini API Error:', error);
    res.status(500).json({ error: error.message || 'Internal Server Error' });
  }
});

app.get('/api/system-stats', (req, res) => {
  const cpu = os.cpus()[0] || {};
  res.json({
    platform: os.platform(),
    release: os.release(),
    arch: os.arch(),
    hostname: os.hostname(),
    cpuModel: cpu.model || 'Unknown CPU',
    cpuCores: os.cpus().length,
    totalMemoryGb: Math.round(os.totalmem() / 1024 / 1024 / 1024),
    freeMemoryGb: Math.round(os.freemem() / 1024 / 1024 / 1024),
    uptimeMinutes: Math.round(os.uptime() / 60)
  });
});

app.post('/api/locality-report', (req, res) => {
  const locality = String(req.body?.locality || '').trim().slice(0, 120);
  if (!locality) return res.status(400).json({ error: 'Set a locality in Jarvis Settings first.' });
  const analyzer = path.join(__dirname, 'social_intelligence.py');
  const dataFile = path.join(__dirname, 'data', 'civic_reports_demo.json');
  execFile('python', [analyzer, '--locality', locality, '--data-file', dataFile], {
    windowsHide: true,
    timeout: 15000,
    maxBuffer: 1024 * 1024,
    encoding: 'utf8'
  }, (error, stdout, stderr) => {
    if (error) {
      console.error('[Social Intelligence] Python analyzer failed:', stderr || error.message);
      return res.status(503).json({ error: 'The Python locality analyzer could not run. Install Python 3 and restart Jarvis.' });
    }
    try {
      return res.json(JSON.parse(stdout));
    } catch (parseError) {
      console.error('[Social Intelligence] Invalid analyzer output:', parseError.message);
      return res.status(500).json({ error: 'The locality analyzer returned an invalid report.' });
    }
  });
});

app.get('/api/aqi/madhya-pradesh', async (req, res) => {
  const sourceUrl = 'https://oaq.pages.dev/index.json';
  const cities = ['Bhopal', 'Indore', 'Ujjain'];
  try {
    const response = await fetch(sourceUrl, { signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error(`AQI source returned HTTP ${response.status}`);
    const snapshot = await response.json();
    const stations = Array.isArray(snapshot.stations) ? snapshot.stations : [];
    const readings = cities.map(city => {
      const cityStations = stations.filter(station =>
        String(station.provider || '').toLowerCase() === 'cpcb' &&
        String(station.state || '').toLowerCase().replaceAll('_', ' ') === 'madhya pradesh' &&
        String(station.city || '').toLowerCase() === city.toLowerCase() &&
        station.aqi !== null && station.aqi !== '' &&
        Number.isFinite(Number(station.aqi)) && Number(station.aqi) >= 0
      );
      const values = cityStations.map(station => Number(station.aqi));
      return {
        city,
        aqi: values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null,
        stations: values.length,
        band: cityStations[0]?.band || null,
        stationNames: cityStations.slice(0, 8).map(station => station.name),
        observedAt: cityStations.map(station => station.ts).filter(Boolean).sort().at(-1) || null
      };
    });
    const available = readings.filter(reading => reading.aqi !== null);
    return res.json({
      status: available.length ? 'ok' : 'no_data',
      view: 'aqi',
      locality: 'Madhya Pradesh',
      cities: readings,
      generatedAt: snapshot.generated_at || null,
      source: { title: 'OAQ CPCB station snapshot', url: 'https://oaq.pages.dev/docs/data-sources/' },
      sourceUrl,
      note: 'Unofficial hourly mirror of CPCB station data. City values are averages of reporting CPCB stations; station coverage varies. Not a health advisory.'
    });
  } catch (error) {
    console.error('[AQI] Could not load Madhya Pradesh readings:', error.message);
    return res.status(502).json({
      error: 'Live AQI readings are temporarily unavailable. Check the CPCB dashboard and try again.',
      sourceUrl: 'https://airquality.cpcb.gov.in/AQI_India/'
    });
  }
});

// Hardware Control Endpoint
app.post('/api/execute', async (req, res) => {
  try {
    const { action, target, confirmed } = req.body;
    let message = '';

    if (action === 'open') {
      if (!target) return res.status(400).json({ error: 'Open target is required' });
      const normalizedTarget = normalizeTarget(target);
      const appMap = {
        'vs code': 'code',
        'vscode': 'code',
        'visual studio code': 'code',
        'visual studio': 'code',
        'spotify': 'spotify:',
        'chrome': 'chrome',
        'google chrome': 'chrome',
        'google': 'chrome',
        'notepad': 'notepad',
        'calculator': 'calc',
        'calc': 'calc',
        'youtube': 'https://youtube.com',
        'file explorer': 'explorer',
        'explorer': 'explorer',
        'command prompt': 'cmd',
        'cmd': 'cmd',
        'powershell': 'powershell',
        'settings': 'ms-settings:',
        'camera': 'microsoft.windows.camera:',
        'mail': 'mailto:',
        'gmail': 'https://mail.google.com',
        'edge': 'msedge',
        'microsoft edge': 'msedge',
        'google news': 'https://news.google.com',
        'whatsapp': 'whatsapp:',
        'telegram': 'telegram:',
        'discord': 'Update.exe --processStart Discord.exe', // Standard for discord
        'word': 'winword',
        'microsoft word': 'winword',
        'excel': 'excel',
        'microsoft excel': 'excel',
        'powerpoint': 'powerpnt',
        'microsoft powerpoint': 'powerpnt',
        'paint': 'mspaint',
        'task manager': 'taskmgr',
        'control panel': 'control',
        'instagram': 'https://instagram.com',
        'github': 'https://github.com'
      };
      
      const appToOpen = appMap[normalizedTarget] || normalizedTarget || target;
      openTarget(appToOpen);
      message = `Opening ${normalizedTarget || target}`;
    } 
    else if (action === 'search') {
      const query = String(target || '').trim();
      if (!query) return res.status(400).json({ error: 'Search query is required' });
      openTarget(`https://www.google.com/search?q=${encodeURIComponent(query)}`);
      message = `Searching Google for ${query}`;
    }
    else if (action === 'clipboard') {
      await setClipboardText(target);
      message = 'Copied text to clipboard';
    }
    else if (action === 'screenshot') {
      const filePath = await takeScreenshot();
      message = `Screenshot saved to ${filePath}`;
    }
    else if (action === 'lock') {
      if (process.platform !== 'win32') {
        return res.status(501).json({ error: 'Locking the computer is supported only on Windows.' });
      }
      await new Promise((resolve, reject) => {
        execFile('rundll32.exe', ['user32.dll,LockWorkStation'], { windowsHide: true }, (error) => {
          if (error) return reject(error);
          resolve();
        });
      });
      message = 'Locking Windows';
    }
    else if (action === 'whatsappSend') {
      const recipient = String(target?.recipient || '').trim();
      const text = String(target?.message || '').trim();
      if (!recipient || !text) return res.status(400).json({ error: 'A WhatsApp recipient and message are required.' });
      if (!whatsappReady || !waClient) return res.status(503).json({ error: 'WhatsApp is not connected. Link WhatsApp on the Jarvis PC, then try again.' });
      if (!confirmed) {
        return res.json({
          success: false,
          requiresConfirmation: true,
          message: `Sending "${text}" to ${recipient} on WhatsApp requires confirmation`
        });
      }

      const chats = await waClient.getChats();
      const normalizedRecipient = recipient.toLocaleLowerCase().replace(/\s+/g, ' ').trim();
      const exactMatches = chats.filter(chat => String(chat.name || chat.formattedTitle || '').toLocaleLowerCase().replace(/\s+/g, ' ').trim() === normalizedRecipient);
      if (exactMatches.length > 1) {
        return res.status(409).json({ error: `More than one WhatsApp chat is named ${recipient}. Use a more specific chat name.` });
      }
      let exactContact = null;
      if (!exactMatches.length) {
        const contacts = await waClient.getContacts();
        const contactName = contact => String(contact.name || contact.pushname || contact.shortName || '').trim();
        const contactMatches = contacts.filter(contact => contactName(contact).toLocaleLowerCase().replace(/\s+/g, ' ') === normalizedRecipient);
        if (contactMatches.length > 1) {
          return res.status(409).json({ error: `More than one WhatsApp contact is named ${recipient}. Use a more specific name.` });
        }
        exactContact = contactMatches[0] || null;
        if (!exactContact) {
          const suggestions = [...chats.map(chat => chat.name || chat.formattedTitle), ...contacts.map(contactName)]
            .map(name => String(name || '').trim())
            .filter(name => name && name.toLocaleLowerCase().includes(normalizedRecipient))
            .slice(0, 4);
          const suffix = suggestions.length ? ` Possible matches: ${[...new Set(suggestions)].join(', ')}.` : '';
          return res.status(404).json({ error: `I couldn't find an exact WhatsApp contact or chat named ${recipient}.${suffix}` });
        }
      }

      openTarget('whatsapp:');
      if (exactMatches[0]) await exactMatches[0].sendMessage(text);
      else await waClient.sendMessage(exactContact.id._serialized, text);
      message = `Sent "${text}" to ${recipient} on WhatsApp`;
    }
    else if (action === 'shutdown' || action === 'restart') {
      if (!confirmed) {
        return res.json({
          success: false,
          requiresConfirmation: true,
          message: `${action === 'shutdown' ? 'Shutdown' : 'Restart'} requires confirmation`
        });
      }
      exec(action === 'shutdown' ? 'shutdown /s /t 5' : 'shutdown /r /t 5');
      message = action === 'shutdown' ? 'Shutting down in 5 seconds' : 'Restarting in 5 seconds';
    }
    else if (action === 'systemInfo') {
      message = {
        platform: os.platform(),
        release: os.release(),
        arch: os.arch(),
        hostname: os.hostname(),
        cpuCores: os.cpus().length,
        memoryGb: Math.round(os.totalmem() / 1024 / 1024 / 1024),
        uptimeMinutes: Math.round(os.uptime() / 60)
      };
    }
    else if (action === 'volume') {
      try {
        const normalized = String(target || '').toLowerCase().trim();
        if (normalized === 'mute') {
          await loudness.setMuted(true);
          message = 'Muted';
        } else if (normalized === 'unmute') {
          await loudness.setMuted(false);
          message = 'Unmuted';
        } else if (normalized === 'up' || normalized === 'down') {
          const currentVolume = await loudness.getVolume();
          const delta = normalized === 'up' ? 10 : -10;
          const newVolume = Math.min(100, Math.max(0, currentVolume + delta));
          await loudness.setVolume(newVolume);
          await loudness.setMuted(false);
          message = `Volume ${normalized} to ${newVolume}%`;
        } else {
          const percentMatch = normalized.match(/(\d{1,3})/);
          const volumeValue = percentMatch ? Math.min(100, Math.max(0, Number(percentMatch[1]))) : null;
          if (volumeValue !== null) {
            await loudness.setVolume(volumeValue);
            await loudness.setMuted(false);
            message = `Volume set to ${volumeValue}%`;
          } else {
            const currentVolume = await loudness.getVolume();
            const newVolume = Math.min(100, Math.max(0, currentVolume + 10));
            await loudness.setVolume(newVolume);
            await loudness.setMuted(false);
            message = `Volume adjusted to ${newVolume}%`;
          }
        }
      } catch (err) {
        console.error('Volume control error:', err);
        return res.status(500).json({ success: false, error: 'Failed to adjust volume' });
      }
    } 
    else if (action === 'brightness') {
      const parsedLevel = Number.parseInt(target, 10);
      const level = Number.isFinite(parsedLevel) ? Math.min(100, Math.max(0, parsedLevel)) : 50;
      const psCommand = `(Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightnessMethods).WmiSetBrightness(1, ${level})`;
      exec(`powershell -Command "${psCommand}"`);
      message = `Brightness set to ${level}%`;
    }
    else if (action === 'alarm') {
      const siren = '[console]::beep(1200,700); Start-Sleep -Milliseconds 150; [console]::beep(1500,700); Start-Sleep -Milliseconds 150; [console]::beep(1200,900)';
      await new Promise((resolve, reject) => {
        exec(`powershell.exe -NoProfile -NonInteractive -Command "${siren}"`, { windowsHide: true }, (err) => {
          if (err) return reject(err);
          resolve();
        });
      });
      message = 'Playing the laptop alarm';
    }
    else if (action === 'sleep') {
      if (!confirmed) {
        return res.json({ success: false, requiresConfirmation: true, message: 'Sleep requires confirmation' });
      }
      exec('rundll32.exe powrprof.dll,SetSuspendState 0,1,0');
      message = 'Going to sleep';
    } 
    else {
      return res.status(400).json({ error: 'Unknown action' });
    }

    res.json({ success: true, message });
  } catch (error) {
    console.error('Hardware Control Error:', error);
    res.status(500).json({ error: error.message || 'Execution Failed' });
  }
});

// --- Push Notification Routes ---
app.get('/api/system', (req, res) => {
  res.json({ status: 'ok', time: Date.now() });
});

app.get('/api/vapidPublicKey', (req, res) => {
  if (!pushEnabled) return res.status(503).send('Push notifications are not configured on the server.');
  res.send(VAPID_PUBLIC_KEY);
});

app.post('/api/subscribe', (req, res) => {
  if (!pushEnabled) return res.status(503).json({ error: 'Push notifications are not configured on the server.' });
  const subscription = req.body;
  if (!subscription || typeof subscription.endpoint !== 'string' || !subscription.endpoint) {
    return res.status(400).json({ error: 'Invalid push subscription.' });
  }
  saveSubscription(subscription);
  res.status(201).json({});
});

app.post('/api/system-event', (req, res) => {
  const { event } = req.body;
  if (typeof event === 'string' && event.trim()) {
    const eventName = event.trim().slice(0, 180);
    io.emit('system-event', { event: eventName, time: Date.now() });
    notifyAll({
      title: 'System Alert',
      body: `${eventName} at ${new Date().toLocaleTimeString()}\nIP: ${Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address).join(', ') || 'Unknown'}`,
      icon: '/jarvis_icon.jpg'
    });
    console.log(`[Event Triggered] ${eventName}`);
  }
  res.json({ success: true });
});

// --- Socket.IO Realtime Bridge ---
io.use((socket, next) => {
  if (hasValidSession(socket.handshake.headers.cookie)) return next();
  return next(new Error('Authentication required'));
});

io.on('connection', (socket) => {
  console.log('Client connected to Socket.IO');
  if (currentWhatsappQr) socket.emit('whatsapp-qr', { image: currentWhatsappQr });
  socket.on('wake-mode-power', (enabled, acknowledge) => {
    if (typeof enabled !== 'boolean') {
      if (typeof acknowledge === 'function') acknowledge({ error: 'enabled must be true or false.' });
      return;
    }
    if (enabled) {
      if (process.platform !== 'win32' || !startWakeModePowerRequest()) {
        if (typeof acknowledge === 'function') acknowledge({ error: 'Windows could not keep the PC awake for wake mode.' });
        return;
      }
      wakeModePowerClients.add(socket.id);
    } else {
      wakeModePowerClients.delete(socket.id);
      if (!wakeModePowerClients.size) stopWakeModePowerRequest();
    }
    if (typeof acknowledge === 'function') acknowledge({ success: true, keepAwake: enabled });
  });
  socket.on('system-ping', (reply) => {
    if (typeof reply === 'function') reply({ serverTime: Date.now() });
  });
  socket.on('disconnect', () => {
    wakeModePowerClients.delete(socket.id);
    if (!wakeModePowerClients.size) stopWakeModePowerRequest();
    console.log('Client disconnected');
  });
});

// --- WhatsApp Bridge ---
const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const QRCode = require('qrcode-terminal/vendor/QRCode');
const QRErrorCorrectLevel = require('qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel');

function makeQrSvg(value) {
  const code = new QRCode(-1, QRErrorCorrectLevel.H);
  code.addData(value);
  code.make();
  const count = code.getModuleCount();
  const quiet = 4;
  let squares = '';
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (code.isDark(row, col)) squares += `<rect x="${col + quiet}" y="${row + quiet}" width="1" height="1"/>`;
    }
  }
  const size = count + quiet * 2;
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}"><rect width="100%" height="100%" fill="white"/><g fill="black">${squares}</g></svg>`)}`;
}

waClient = new Client({
  authStrategy: new LocalAuth(),
  puppeteer: { args: ['--no-sandbox', '--disable-setuid-sandbox'] }
});

let qrPrintCount = 0;
let currentWhatsappQr = null;
waClient.on('qr', (qr) => {
  currentWhatsappQr = makeQrSvg(qr);
  io.emit('whatsapp-qr', { image: currentWhatsappQr });
  qrPrintCount++;
  if (qrPrintCount <= 2) {
    console.log('\n[!] SCAN THIS QR CODE WITH YOUR PHONE TO LINK WHATSAPP:');
    qrcode.generate(qr, { small: true });
  } else {
    console.log(`[WhatsApp] Pairing QR Code refreshed (${qrPrintCount}).`);
  }
});

waClient.on('ready', () => {
  whatsappReady = true;
  currentWhatsappQr = null;
  console.log('[+] WhatsApp Bridge is READY and SECURE!');
  io.emit('whatsapp-ready', {});
});

waClient.on('auth_failure', (message) => {
  whatsappReady = false;
  console.error('[WhatsApp] Authentication failed:', message);
  io.emit('whatsapp-status', { message: 'WhatsApp authentication expired. Restart Jarvis and scan the newly displayed code.' });
});

waClient.on('disconnected', () => {
  whatsappReady = false;
  console.warn('[WhatsApp] Bridge disconnected.');
});

waClient.on('message', async msg => {
  try {
    let contact = null;
    let chat = null;
    try { contact = await msg.getContact(); } catch (e) { /* ignore contact error */ }
    try { chat = await msg.getChat(); } catch (e) { /* ignore chat error */ }

    let senderName = contact ? (contact.name || contact.pushname || contact.shortName) : null;
    senderName = senderName || msg._data?.notifyName || msg._data?.pushName || msg.author?.split('@')[0] || contact?.number;
    if (!senderName) {
      senderName = 'an unknown number';
    }

    const isGroup = Boolean((chat && chat.isGroup) || /@g\.us$/.test(msg.from || msg.id?.remote || ''));
    const chatName = isGroup ? (chat?.name || 'WhatsApp group') : senderName;
    console.log(`[WhatsApp] Message received from ${senderName}${isGroup ? ` in ${chatName}` : ''}`);
    io.emit('whatsapp-msg', {
      chat: chatName,
      sender: isGroup ? senderName : '',
      from: isGroup ? `${senderName} in group ${chatName}` : senderName,
      group: isGroup,
      time: Date.now()
    });

    // Also push a native notification
    notifyAll({
      title: 'WhatsApp',
      body: senderName,
      icon: '/jarvis_icon.jpg'
    });
  } catch (err) {
    console.error('[WhatsApp Message Error]:', err.message || err);
  }
});

waClient.initialize().catch(err => console.error('WhatsApp Init Error:', err));

process.on('uncaughtException', (err) => {
  console.error('[Uncaught Exception]:', err.message || err);
});

process.on('unhandledRejection', (reason) => {
  console.error('[Unhandled Rejection]:', reason?.message || reason);
});

process.on('exit', stopWakeModePowerRequest);

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Jarvis Backend is running at http://localhost:${PORT}`);
});
