const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { exec } = require('child_process');
const loudness = require('loudness');
const fs = require('fs');
const os = require('os');
const path = require('path');

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

// Initialize Google Generative AI
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
// Note: We use the exact model string we used on the frontend
const model = genAI.getGenerativeModel({ model: "gemini-flash-lite-latest" });

app.use(cors());
app.use(express.json());

// Serve the frontend files from the "public" directory
app.use(express.static('public'));

function openTarget(target) {
  const openValue = String(target || '').trim();
  if (!openValue) return;

  const env = { ...process.env, JARVIS_OPEN_TARGET: openValue };
  const isUrl = /^(https?:\/\/|mailto:|ms-settings:|microsoft\.)/i.test(openValue);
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
      exec('rundll32.exe user32.dll,LockWorkStation');
      message = 'Locking Windows';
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

app.listen(PORT, () => {
  console.log(`Jarvis Backend is running at http://localhost:${PORT}`);
});
