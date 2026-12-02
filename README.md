# Jarvis

## Phase 1 and 2 setup

Run `jarvis-startup.vbs` once. It installs or refreshes a shortcut in the current Windows user's Startup folder; at sign-in it starts the Node server, the LocalTunnel retry loop, the Windows event monitor, the floating Jarvis widget, and Edge in kiosk mode. The launcher searches standard Edge locations and falls back to the default browser if Edge cannot be located.

The small always-on-top brain widget sits near the lower-right corner of the desktop. Click it to open Jarvis and attempt to start wake mode, drag it to reposition it, and right-click it to exit. On first use, allow microphone access; if the browser blocks automatic activation, click **WAKE** once. Say “Jarvis” and wait for “Yes?”; then give a command. Jarvis responds and keeps listening for follow-up commands. Say “dot” by itself to end the conversation and return to wake-word-only listening.

Microphone permission is requested on the first manual **WAKE** or mic-button action, then remembered by the browser for Jarvis. Startup will not repeatedly trigger permission prompts. If permission is denied, allow it once in the browser's site settings and reload Jarvis.

While hands-free wake mode is active, Jarvis asks Windows to stay awake so idle sleep does not stop listening; the display may still turn off. If Windows or the browser suspends speech recognition on the lock screen, Jarvis restarts it when the page becomes active after unlock. A PC cannot process Jarvis voice commands while it is actually asleep; wake mode resumes after Windows wakes.

Jarvis shows a sign-in page. Use username `jarvis` and the generated password stored as `JARVIS_ACCESS_PASSWORD` in the ignored `.env` file. The browser session lasts 30 days. The backend binds only to `127.0.0.1`; mobile traffic arrives through the HTTPS LocalTunnel connection. The Windows monitor uses a separate private token from `.env`.

The mobile URL is `https://jarvis-system.loca.lt` while the configured LocalTunnel subdomain is available. Sign in, then press **ENABLE ALERTS** in the System Comms panel to opt in to Web Push. The service worker caches the app shell for offline loading; AI and PC control still require the laptop server and an internet connection.

The first monitor run records currently reachable LAN device MAC addresses in the ignored `trusted-devices.json`. Newly seen MAC addresses trigger one alert; randomized device MACs can produce false alarms. Review that file before treating an alert as a confirmed intrusion. High CPU usage alerts trigger after three consecutive 30-second samples at 85% or higher, and reset after usage drops below 70%.

The **FIND MY PC** button plays a short sound on the laptop. Remote PC actions and Socket.IO connections require a valid Jarvis session.

WhatsApp must be linked in the Jarvis PC notifications panel before sending. Say **“open WhatsApp”** to launch it, or **“send hello to [contact or chat name]”** to prepare a message. Jarvis reads back the recipient and message and sends only after you say **“confirm”**. Contact/chat names must match a saved WhatsApp name.

The locality-intelligence view is available by asking **“What is the biggest problem in my locality?”** Set the locality in Jarvis **Settings**. The Arc Reactor switches to a deep-blue 3D stats graph with issue records, named areas, a possible response, and source links; the graph fades back to the reactor when dismissed or when another command is entered. Jarvis speaks a brief two-sentence summary. New Delhi entries are synthetic examples. Bhopal has sourced entries from official environmental plans, but those plans are historical and do not represent live complaint counts. To add public records, edit `data/civic_reports_demo.json` with a locality, area(s), category, date, summary, source links, and `is_demo: false`. The Python analyzer ranks only records loaded for that locality and returns possible actions plus source links.
