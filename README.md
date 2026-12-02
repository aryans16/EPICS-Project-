# Jarvis

Voice-first Windows PC assistant with Gemini AI chat, hardware controls, WhatsApp integration, Windows system monitoring, Web Push mobile alerts, and locality intelligence.

---

## Prerequisites

- **Windows 10 or 11** (required for the startup launcher, floating brain widget, Windows system monitor, and PC hardware/app control)
- **Node.js** (v18+ recommended)
- **Python 3** (standard library only; used by `social_intelligence.py` for locality intelligence)
- **Microsoft Edge or Google Chrome** (Edge is used for kiosk startup; Chrome/Edge for Web Speech wake mode)
- **Google Gemini API key** from [Google AI Studio](https://aistudio.google.com/apikey)

---

## Quick Start (After Cloning from GitHub)

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Generate your private `.env` configuration**

   ```bash
   npm run setup
   ```

   This creates a local, git-ignored `.env` file and automatically generates:
   - `JARVIS_ACCESS_PASSWORD` (your login password for username `jarvis`)
   - `JARVIS_MONITOR_TOKEN` (private token for the Windows event monitor)
   - `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (your own Web Push keys)

   It also asks for your `GEMINI_API_KEY` and lets you pick a remote access mode (`cloudflare`, `tailscale`, `localtunnel`, or `none`).

3. **Launch Jarvis**

   Run `jarvis-startup.vbs` once (double-click it or run `wscript jarvis-startup.vbs`). It registers a shortcut in your Windows Startup folder and starts:
   - The Node backend (`http://127.0.0.1:3000`, bound only to localhost)
   - Your configured remote HTTPS tunnel (if applicable)
   - The Windows event monitor (`jarvis-monitor.ps1`)
   - Microsoft Edge in kiosk mode (falls back to the default browser if Edge is not found)
   - The floating brain widget (`jarvis-widget.ps1`)

   To run just the backend manually in a terminal:

   ```bash
   npm start
   ```

---

## Remote Phone Access & Web Push Alerts (Choose One)

Jarvis binds only to `127.0.0.1`. To open Jarvis from your phone and receive Web Push alerts (**ENABLE ALERTS**), your phone needs an **HTTPS** address pointing to your PC on port `3000` (or whatever `PORT` you set in `.env`). Each user configures their own machine and URL — never share `.env`, tunnel tokens, or `subscriptions.json`.

> **Note:** Jarvis only answers remote commands and sends alerts while your laptop is awake and connected to the internet.

### Option 1: Cloudflare Tunnel (Recommended if you own a domain)
Gives you a permanent custom URL such as `https://jarvis.yourdomain.com`.

1. Add a domain to Cloudflare and go to **Networking → Tunnels → Create a tunnel**.
2. Choose **Windows**, install `cloudflared` as instructed by Cloudflare (or set `REMOTE_MODE=cloudflare` and `CLOUDFLARE_TUNNEL_TOKEN=...` in `.env` so Jarvis starts it for you).
3. Under **Published application routes**, point your chosen subdomain (e.g., `jarvis.yourdomain.com`) to `http://127.0.0.1:3000`.
4. Set `REMOTE_MODE=cloudflare` in `.env` (leave `CLOUDFLARE_TUNNEL_TOKEN` blank if `cloudflared` runs as a Windows service).

### Option 2: Tailscale Serve (Free, private HTTPS without buying a domain)
Gives you a private `https://<machine-name>.<tailnet>.ts.net` URL accessible only on your own Tailscale devices.

1. Install [Tailscale](https://tailscale.com/) on both your Windows PC and your phone, and sign in to the same account.
2. Set `REMOTE_MODE=tailscale` in `.env`, or run once in PowerShell:
   ```powershell
   tailscale serve --bg http://127.0.0.1:3000
   ```
3. Open your Tailscale HTTPS URL on your phone.

### Option 3: LocalTunnel (Quick temporary testing)
1. Set `REMOTE_MODE=localtunnel` in `.env`.
2. Optionally set `LOCALTUNNEL_SUBDOMAIN` to a unique name of your choice (leave blank for a random `*.loca.lt` URL).
3. Start with `jarvis-startup.vbs` or `npm run start:remote`.

### Option 4: Local PC only
Keep `REMOTE_MODE=none` in `.env` and use `http://127.0.0.1:3000`.

### Enabling Mobile Alerts
1. Open your HTTPS Jarvis URL on your phone.
2. Sign in with username `jarvis` and the `JARVIS_ACCESS_PASSWORD` stored in your `.env`. (Browser sessions last 30 days.)
3. Tap **ENABLE ALERTS** in the System Comms panel and allow notifications.
4. Optionally add Jarvis to your phone's home screen as a PWA. The service worker caches the app shell for offline loading; AI and PC control still require the laptop server and an internet connection.

---

## Using Jarvis

### Desktop Widget & Wake Word
The small always-on-top brain widget sits near the lower-right corner of the desktop. Click it to open Jarvis and attempt to start wake mode, drag it to reposition it, and right-click it to exit. On first use, allow microphone access; if the browser blocks automatic activation, click **WAKE** once.

Say **“Jarvis”** and wait for **“Yes?”**; then give a command. Jarvis responds and keeps listening for follow-up commands. Say **“dot”** by itself to end the conversation and return to wake-word-only listening.

Microphone permission is requested on the first manual **WAKE** or mic-button action, then remembered by the browser for Jarvis. Startup will not repeatedly trigger permission prompts. If permission is denied, allow it once in the browser's site settings and reload Jarvis.

While hands-free wake mode is active, Jarvis asks Windows to stay awake so idle sleep does not stop listening; the display may still turn off. If Windows or the browser suspends speech recognition on the lock screen, Jarvis restarts it when the page becomes active after unlock. A PC cannot process Jarvis voice commands while it is actually asleep; wake mode resumes after Windows wakes.

### System Monitor & Remote PC Actions
The first monitor run records currently reachable LAN device MAC addresses in the git-ignored `trusted-devices.json`. Newly seen MAC addresses trigger one alert; randomized device MACs can produce false alarms. Review that file before treating an alert as a confirmed intrusion. High CPU usage alerts trigger after three consecutive 30-second samples at 85% or higher, and reset after usage drops below 70%.

The **FIND MY PC** button plays a short sound on the laptop. Remote PC actions and Socket.IO connections require a valid Jarvis session.

### WhatsApp Integration
WhatsApp must be linked in the Jarvis PC notifications panel (by scanning the QR code) before sending. Say **“open WhatsApp”** to launch it, or **“send hello to [contact or chat name]”** to prepare a message. Jarvis reads back the recipient and message and sends only after you say **“confirm”**. Contact/chat names must match a saved WhatsApp name.

### Locality Intelligence
The locality-intelligence view is available by asking **“What is the biggest problem in my locality?”** Set the locality in Jarvis **Settings**. The Arc Reactor switches to a deep-blue 3D stats graph with issue records, named areas, a possible response, and source links; the graph fades back to the reactor when dismissed or when another command is entered. Jarvis speaks a brief two-sentence summary.

New Delhi entries in `data/civic_reports_demo.json` are synthetic examples. Bhopal has sourced entries from official environmental plans, but those plans are historical and do not represent live complaint counts. To add public records, edit `data/civic_reports_demo.json` with a locality, area(s), category, date, summary, source links, and `is_demo: false`. The Python analyzer ranks only records loaded for that locality and returns possible actions plus source links.
