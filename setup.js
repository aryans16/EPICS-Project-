const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const dotenv = require('dotenv');
const webpush = require('web-push');

const ENV_PATH = path.join(__dirname, '.env');
const VALID_REMOTE_MODES = new Set(['none', 'cloudflare', 'tailscale', 'localtunnel']);

function generatePassword(length = 16) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(length);
  let result = '';
  for (let i = 0; i < length; i++) {
    result += alphabet[bytes[i] % alphabet.length];
  }
  return result;
}

function generateMonitorToken() {
  return crypto.randomBytes(32).toString('hex');
}

function formatEnvValue(value) {
  const str = String(value ?? '');
  if (!str) return '';
  if (/[\s#"']/.test(str)) {
    return `"${str.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  }
  return str;
}

function serializeEnv(values) {
  return [
    '# Jarvis local configuration (keep this file private — never commit to git)',
    `PORT=${formatEnvValue(values.PORT || '3000')}`,
    '',
    '# Google Gemini API key for AI responses',
    `GEMINI_API_KEY=${formatEnvValue(values.GEMINI_API_KEY)}`,
    '',
    '# Login password (username: jarvis) and local monitor token',
    `JARVIS_ACCESS_PASSWORD=${formatEnvValue(values.JARVIS_ACCESS_PASSWORD)}`,
    `JARVIS_MONITOR_TOKEN=${formatEnvValue(values.JARVIS_MONITOR_TOKEN)}`,
    '',
    '# Web Push VAPID keys',
    `VAPID_PUBLIC_KEY=${formatEnvValue(values.VAPID_PUBLIC_KEY)}`,
    `VAPID_PRIVATE_KEY=${formatEnvValue(values.VAPID_PRIVATE_KEY)}`,
    `VAPID_SUBJECT=${formatEnvValue(values.VAPID_SUBJECT || 'mailto:jarvis@localhost')}`,
    '',
    '# Remote HTTPS access mode: none | cloudflare | tailscale | localtunnel',
    `REMOTE_MODE=${formatEnvValue(values.REMOTE_MODE || 'none')}`,
    `CLOUDFLARE_TUNNEL_TOKEN=${formatEnvValue(values.CLOUDFLARE_TUNNEL_TOKEN)}`,
    `LOCALTUNNEL_SUBDOMAIN=${formatEnvValue(values.LOCALTUNNEL_SUBDOMAIN)}`,
    ''
  ].join('\n');
}

function createPrompter() {
  if (!process.stdin.isTTY) {
    return {
      ask: async (_question, fallback = '') => fallback,
      close: () => {}
    };
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return {
    ask: (question, fallback = '') => new Promise(resolve => {
      rl.question(question, answer => {
        const trimmed = answer.trim();
        resolve(trimmed || fallback);
      });
    }),
    close: () => rl.close()
  };
}

function normalizeRemoteMode(input, fallback = 'none') {
  const value = String(input || '').trim().toLowerCase();
  const map = {
    '1': 'cloudflare',
    '2': 'tailscale',
    '3': 'localtunnel',
    '4': 'none'
  };
  const resolved = map[value] || value;
  return VALID_REMOTE_MODES.has(resolved) ? resolved : fallback;
}

async function main() {
  const forceRegenerate = process.argv.includes('--force');
  const existing = fs.existsSync(ENV_PATH)
    ? dotenv.parse(fs.readFileSync(ENV_PATH, 'utf8'))
    : {};

  const values = {
    PORT: existing.PORT || '3000',
    GEMINI_API_KEY: existing.GEMINI_API_KEY || '',
    JARVIS_ACCESS_PASSWORD: (!forceRegenerate && existing.JARVIS_ACCESS_PASSWORD) || '',
    JARVIS_MONITOR_TOKEN: (!forceRegenerate && existing.JARVIS_MONITOR_TOKEN) || '',
    VAPID_PUBLIC_KEY: (!forceRegenerate && existing.VAPID_PUBLIC_KEY) || '',
    VAPID_PRIVATE_KEY: (!forceRegenerate && existing.VAPID_PRIVATE_KEY) || '',
    VAPID_SUBJECT: existing.VAPID_SUBJECT || 'mailto:jarvis@localhost',
    REMOTE_MODE: VALID_REMOTE_MODES.has((existing.REMOTE_MODE || '').toLowerCase())
      ? existing.REMOTE_MODE.toLowerCase()
      : 'none',
    CLOUDFLARE_TUNNEL_TOKEN: existing.CLOUDFLARE_TUNNEL_TOKEN || '',
    LOCALTUNNEL_SUBDOMAIN: existing.LOCALTUNNEL_SUBDOMAIN || ''
  };

  let generatedPassword = false;
  if (!values.JARVIS_ACCESS_PASSWORD) {
    values.JARVIS_ACCESS_PASSWORD = generatePassword();
    generatedPassword = true;
  }
  if (!values.JARVIS_MONITOR_TOKEN) {
    values.JARVIS_MONITOR_TOKEN = generateMonitorToken();
  }
  if (!values.VAPID_PUBLIC_KEY || !values.VAPID_PRIVATE_KEY) {
    const vapidKeys = webpush.generateVAPIDKeys();
    values.VAPID_PUBLIC_KEY = vapidKeys.publicKey;
    values.VAPID_PRIVATE_KEY = vapidKeys.privateKey;
  }

  const prompter = createPrompter();
  try {
    console.log('\n=== Jarvis Setup ===');
    if (fs.existsSync(ENV_PATH)) {
      console.log('Found existing .env — missing keys were filled in without overwriting existing secrets.');
    }

    if (!values.GEMINI_API_KEY) {
      console.log('\nGet a free Gemini API key at: https://aistudio.google.com/apikey');
      values.GEMINI_API_KEY = await prompter.ask('Paste your GEMINI_API_KEY (or press Enter to add it later): ', '');
    }

    if (process.stdin.isTTY) {
      console.log('\nChoose how you want to reach Jarvis from your phone (HTTPS is required for Web Push alerts):');
      console.log('  1) cloudflare  - Cloudflare Tunnel (custom domain, stable public URL)');
      console.log('  2) tailscale   - Tailscale Serve (private HTTPS on your own devices, no domain needed)');
      console.log('  3) localtunnel - Quick temporary public URL');
      console.log('  4) none        - Local PC only');
      const choice = await prompter.ask(`Remote mode [1-4 or name] (current: ${values.REMOTE_MODE}): `, values.REMOTE_MODE);
      values.REMOTE_MODE = normalizeRemoteMode(choice, values.REMOTE_MODE);

      if (values.REMOTE_MODE === 'localtunnel') {
        const sub = await prompter.ask(
          `Optional LocalTunnel subdomain (leave blank for random URL${values.LOCALTUNNEL_SUBDOMAIN ? `, current: ${values.LOCALTUNNEL_SUBDOMAIN}` : ''}): `,
          values.LOCALTUNNEL_SUBDOMAIN
        );
        values.LOCALTUNNEL_SUBDOMAIN = sub;
      } else if (values.REMOTE_MODE === 'cloudflare') {
        const hasToken = values.CLOUDFLARE_TUNNEL_TOKEN ? 'configured' : 'blank';
        const token = await prompter.ask(
          `Optional CLOUDFLARE_TUNNEL_TOKEN if not using the cloudflared Windows service (currently ${hasToken}, press Enter to keep): `,
          values.CLOUDFLARE_TUNNEL_TOKEN
        );
        values.CLOUDFLARE_TUNNEL_TOKEN = token;
      }
    }
  } finally {
    prompter.close();
  }

  fs.writeFileSync(ENV_PATH, serializeEnv(values), 'utf8');

  console.log('\nSaved configuration to .env');
  if (generatedPassword) {
    console.log(`Login username: jarvis`);
    console.log(`Generated password (saved in .env as JARVIS_ACCESS_PASSWORD): ${values.JARVIS_ACCESS_PASSWORD}`);
  }
  if (!values.GEMINI_API_KEY) {
    console.log('Reminder: Add GEMINI_API_KEY to .env before using AI chat.');
  }
  console.log(`Remote mode: ${values.REMOTE_MODE}`);
  console.log('Next: run "npm start" or double-click jarvis-startup.vbs to launch Jarvis.\n');
}

main().catch((error) => {
  console.error('Setup failed:', error.message || error);
  process.exit(1);
});
