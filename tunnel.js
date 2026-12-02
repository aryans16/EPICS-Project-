const { spawn } = require('child_process');
const dotenv = require('dotenv');

dotenv.config();

const port = String(process.env.PORT || '3000').trim() || '3000';
const remoteMode = String(process.env.REMOTE_MODE || 'none').trim().toLowerCase();
const cloudflareToken = String(process.env.CLOUDFLARE_TUNNEL_TOKEN || '').trim();
const localtunnelSubdomain = String(process.env.LOCALTUNNEL_SUBDOMAIN || '').trim();

function runProcess(command, args, extraEnv = {}) {
  const child = spawn(command, args, {
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: { ...process.env, ...extraEnv }
  });

  child.on('error', (err) => {
    console.error(`[Tunnel] Failed to start "${command}":`, err.message);
    process.exit(1);
  });

  child.on('exit', (code) => {
    process.exit(code ?? 0);
  });
}

if (!remoteMode || remoteMode === 'none') {
  console.log('[Tunnel] REMOTE_MODE is set to "none". Remote tunnel is disabled.');
  process.exit(0);
}

if (remoteMode === 'cloudflare') {
  if (!cloudflareToken) {
    console.log('[Tunnel] REMOTE_MODE=cloudflare with no CLOUDFLARE_TUNNEL_TOKEN in .env.');
    console.log('[Tunnel] Assuming cloudflared is already running as a Windows service.');
    process.exit(0);
  }
  console.log(`[Tunnel] Starting Cloudflare Tunnel -> http://127.0.0.1:${port}`);
  runProcess('cloudflared', ['tunnel', '--no-autoupdate', 'run'], { TUNNEL_TOKEN: cloudflareToken });
} else if (remoteMode === 'tailscale') {
  console.log(`[Tunnel] Starting Tailscale Serve -> http://127.0.0.1:${port}`);
  runProcess('tailscale', ['serve', `http://127.0.0.1:${port}`]);
} else if (remoteMode === 'localtunnel') {
  const args = ['localtunnel', '--port', port, '--local-host', '127.0.0.1'];
  if (localtunnelSubdomain) {
    args.push('--subdomain', localtunnelSubdomain);
  }
  console.log(`[Tunnel] Starting LocalTunnel -> http://127.0.0.1:${port}`);
  runProcess('npx', args);
} else {
  console.error(`[Tunnel] Unknown REMOTE_MODE="${remoteMode}". Use: none, cloudflare, tailscale, or localtunnel.`);
  process.exit(1);
}
