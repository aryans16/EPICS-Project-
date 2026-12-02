// ==================== UI ENGINE ====================
const UI = (() => {
  let particleCanvas, pCtx, particles = [];
  let waveBars = [];
  let serverSpecsLoaded = false;

  function init() {
    initParticles();
    initWaveBars();
    updateDateTime();
    setInterval(updateDateTime, 1000);
    updateSystemStats();
    setInterval(updateSystemStats, 3000);
    updateLaptopSpecs();
    setInterval(updateLaptopSpecs, 30000);
    updateWeather();
    setInterval(updateWeather, 15 * 60 * 1000);
    initNetworkMonitor();
  }

  function initNetworkMonitor() {
    // Measure the live Socket.IO round trip with an acknowledged ping.
    setInterval(() => {
      const pingEl = document.getElementById('netPing');
      if (typeof socket === 'undefined' || !socket || !socket.connected) {
        pingEl.innerText = 'ERR';
        return;
      }
      const start = Date.now();
      socket.timeout(5000).emit('system-ping', (err) => {
        pingEl.innerText = err ? 'ERR' : `${Date.now() - start} ms`;
      });
    }, 3000);

    // Online/Offline status
    window.addEventListener('online', () => updateNetStatus(true));
    window.addEventListener('offline', () => updateNetStatus(false));
    updateNetStatus(navigator.onLine);
    
    // Socket.IO live status and event feed.
    if (typeof socket !== 'undefined' && socket) {
      socket.on('connect', () => updateNetStatus(true));
      socket.on('disconnect', () => updateNetStatus(false));
      socket.on('connect_error', () => updateNetStatus(false));
      socket.on('system-event', (data) => {
        if (data?.event) addCommsMessage(`[SYSTEM] ${data.event}`, 'sys');
      });
      socket.on('whatsapp-msg', (data) => {
        const messageData = normalizeWhatsAppMessage(data);
        addWhatsAppMessage(messageData);
      });
      socket.on('whatsapp-qr', (data) => {
        const pairing = document.getElementById('whatsappPairing');
        const qrImage = document.getElementById('whatsappQr');
        if (pairing && qrImage && data?.image) {
          qrImage.src = data.image;
          pairing.hidden = false;
        }
        addCommsMessage('WhatsApp pairing code ready. Scan it from WhatsApp Linked devices.', 'sys');
      });
      socket.on('whatsapp-ready', () => {
        const pairing = document.getElementById('whatsappPairing');
        const qrImage = document.getElementById('whatsappQr');
        if (pairing) pairing.hidden = true;
        if (qrImage) qrImage.removeAttribute('src');
        addCommsMessage('WhatsApp Bridge: SECURE & ACTIVE', 'sys');
      });
      socket.on('whatsapp-status', (data) => {
        if (data?.message) addCommsMessage(data.message, 'sys');
      });
    }
  }

  function updateNetStatus(isOnline) {
    const el = document.getElementById('netStatus');
    el.innerText = isOnline ? 'ONLINE' : 'OFFLINE';
    el.className = isOnline ? 'panel-status online' : 'panel-status offline';
    const hostname = window.location.hostname;
    const linkLabel = hostname === 'localhost' || hostname === '127.0.0.1'
      ? 'LOCAL'
      : window.location.protocol === 'https:' ? 'SECURE TUNNEL' : 'REMOTE (UNSECURED)';
    document.getElementById('netLink').innerText = isOnline ? linkLabel : 'DISCONNECTED';
  }

  function addCommsMessage(text, type = '') {
    const log = document.getElementById('commsLog');
    const msg = document.createElement('div');
    msg.className = `comms-msg ${type}`;
    msg.innerText = text;
    log.appendChild(msg);
    log.scrollTop = log.scrollHeight;
  }

  function addWhatsAppMessage(data = {}) {
    const log = document.getElementById('commsLog');
    const card = document.createElement('div');
    card.className = 'whatsapp-card';

    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('viewBox', '0 0 40 40');
    icon.setAttribute('aria-hidden', 'true');
    icon.classList.add('whatsapp-card-icon');
    const bubble = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    bubble.setAttribute('d', 'M20 3a16 16 0 0 0-13.7 24.3L4 36l9-2.2A16 16 0 1 0 20 3Z');
    bubble.setAttribute('fill', '#25D366');
    const phone = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    phone.setAttribute('d', 'M14.2 11.2c-.5-.9-1-1-1.5-1-.4 0-.9 0-1.3.6-.5.5-1.7 1.7-1.7 4.1s1.8 4.8 2 5.1c.3.3 3.5 5.6 8.7 7.6 4.3 1.7 5.2 1.4 6.2 1.3 1-.1 3.2-1.3 3.7-2.5.4-1.2.4-2.2.3-2.5-.2-.2-.5-.4-1.1-.7l-3.7-1.8c-.5-.2-.9-.3-1.3.3-.4.6-1.5 1.8-1.8 2.2-.3.4-.6.4-1.1.1-.5-.2-2.1-.8-4-2.5-1.5-1.3-2.5-3-2.8-3.5-.3-.5 0-.8.2-1 .2-.2.5-.6.8-.9.2-.3.3-.5.5-.8.2-.3.1-.6 0-.9l-1.8-4.2Z');
    phone.setAttribute('fill', '#fff');
    icon.append(bubble, phone);

    const content = document.createElement('div');
    content.className = 'whatsapp-card-content';
    const heading = document.createElement('div');
    heading.className = 'whatsapp-card-heading';
    const name = document.createElement('strong');
    name.textContent = data.chat || data.sender || 'WhatsApp message';
    const time = document.createElement('time');
    time.textContent = new Date(data.time || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    heading.append(name, time);
    content.append(heading);
    if (data.group && data.sender) {
      const sender = document.createElement('div');
      sender.className = 'whatsapp-card-sender';
      sender.textContent = data.sender;
      content.append(sender);
    }
    card.append(icon, content);
    log.appendChild(card);
    log.scrollTop = log.scrollHeight;
  }

  function normalizeWhatsAppMessage(data = {}) {
    if (data.chat || data.body || data.sender) return data;
    const oldFrom = typeof data.from === 'string' ? data.from : '';
    const groupMatch = oldFrom.match(/^(.+?) in group (.+)$/i);
    if (groupMatch) {
      return { ...data, sender: groupMatch[1], chat: groupMatch[2], group: true };
    }
    return { ...data, chat: oldFrom || 'WhatsApp message' };
  }

  // --- PARTICLES ---
  function initParticles() {
    particleCanvas = document.getElementById('particleCanvas');
    pCtx = particleCanvas.getContext('2d');
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);
    const particleCount = window.innerWidth <= 768 ? 20 : 80;
    for (let i = 0; i < particleCount; i++) {
      particles.push({
        x: Math.random() * particleCanvas.width,
        y: Math.random() * particleCanvas.height,
        vx: (Math.random() - 0.5) * 0.5,
        vy: (Math.random() - 0.5) * 0.5,
        size: Math.random() * 2 + 0.5,
        alpha: Math.random() * 0.5 + 0.1
      });
    }
    animateParticles();
  }

  function resizeCanvas() {
    particleCanvas.width = window.innerWidth;
    particleCanvas.height = window.innerHeight;
  }

  function animateParticles() {
    pCtx.clearRect(0, 0, particleCanvas.width, particleCanvas.height);
    particles.forEach(p => {
      p.x += p.vx; p.y += p.vy;
      if (p.x < 0 || p.x > particleCanvas.width) p.vx *= -1;
      if (p.y < 0 || p.y > particleCanvas.height) p.vy *= -1;
      pCtx.beginPath();
      pCtx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      pCtx.fillStyle = `rgba(139, 233, 255, ${p.alpha})`;
      pCtx.fill();
    });
    // Draw neural network connections on all devices
    for (let i = 0; i < particles.length; i++) {
      for (let j = i + 1; j < particles.length; j++) {
        const dx = particles[i].x - particles[j].x;
        const dy = particles[i].y - particles[j].y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < 120) {
          pCtx.beginPath();
          pCtx.moveTo(particles[i].x, particles[i].y);
          pCtx.lineTo(particles[j].x, particles[j].y);
          pCtx.strokeStyle = `rgba(139, 233, 255, ${0.15 * (1 - dist / 120)})`; // More Iron Man blue
          pCtx.lineWidth = 0.8;
          pCtx.stroke();
        }
      }
    }
    requestAnimationFrame(animateParticles);
  }

  // --- WAVE BARS ---
  function initWaveBars() {
    const container = document.getElementById('waveform');
    for (let i = 0; i < 30; i++) {
      const bar = document.createElement('div');
      bar.className = 'wave-bar';
      bar.style.setProperty('--wave-h', Math.random() * 35 + 10 + 'px');
      bar.style.animationDelay = (Math.random() * 0.5) + 's';
      container.appendChild(bar);
      waveBars.push(bar);
    }
  }

  function setWaveActive(active) {
    waveBars.forEach(b => {
      if (active) b.classList.add('active');
      else b.classList.remove('active');
    });
  }

  // --- DATE/TIME ---
  function updateDateTime() {
    const now = new Date();
    const el = document.getElementById('datetime');
    const clock = document.getElementById('hudClock');
    const date = document.getElementById('hudDate');
    if (el) {
      el.textContent = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });
    }
    if (clock) {
      clock.textContent = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
    }
    if (date) {
      date.textContent = now.toLocaleDateString('en-IN', { weekday: 'long', day: '2-digit', month: 'short', year: 'numeric' });
    }
  }

  // --- SYSTEM STATS ---
  function updateSystemStats() {
    const el = (id, val) => { const e = document.getElementById(id); if (e) e.textContent = val; };
    if (!serverSpecsLoaded) {
      el('stat-uptime', formatUptime());
    }
    el('stat-browser', detectBrowser());
    el('stat-platform', navigator.platform || 'Unknown');
    if (!serverSpecsLoaded) {
      el('stat-cores', navigator.hardwareConcurrency || '?');
      el('stat-memory', navigator.deviceMemory ? navigator.deviceMemory + ' GB+' : 'N/A');
    }
    el('stat-online', navigator.onLine ? 'Connected' : 'Offline');
    el('stat-screen', window.screen.width + 'x' + window.screen.height);
  }

  async function updateLaptopSpecs() {
    const el = (id, val) => { const e = document.getElementById(id); if (e && val !== undefined && val !== null) e.textContent = val; };
    try {
      const res = await fetch('/api/system-stats');
      if (!res.ok) return;
      const data = await res.json();
      el('stat-host', data.hostname);
      el('stat-os', `${data.platform} ${data.release}`);
      el('stat-cpu', data.cpuModel);
      el('stat-cores', data.cpuCores);
      el('stat-memory', `${data.totalMemoryGb} GB`);
      el('stat-free-memory', `${data.freeMemoryGb} GB`);
      el('stat-uptime', `${Math.floor(data.uptimeMinutes / 60)}h ${data.uptimeMinutes % 60}m`);
      serverSpecsLoaded = true;
    } catch (err) {
      console.warn('Laptop specs unavailable:', err);
    }
  }

  async function fetchWeatherForLocation(locationQuery, fallbackCity) {
    const set = (id, value) => { const el = document.getElementById(id); if (el) el.textContent = value; };
    try {
      const res = await fetch(`https://wttr.in/${encodeURIComponent(locationQuery)}?format=j1`);
      const data = await res.json();
      const cur = data.current_condition?.[0];
      if (!cur) throw new Error('Missing weather data');
      
      let displayCity = fallbackCity;
      if (data.nearest_area && data.nearest_area[0] && data.nearest_area[0].areaName && data.nearest_area[0].areaName[0]) {
         displayCity = data.nearest_area[0].areaName[0].value;
      }
      
      set('weatherCity', displayCity);
      set('weatherTemp', `${cur.temp_C}°`);
      set('weatherDesc', cur.weatherDesc?.[0]?.value || 'Live conditions');
      set('weatherFeels', `${cur.FeelsLikeC}°`);
      set('weatherHumidity', `${cur.humidity}%`);
      set('weatherWind', `${cur.windspeedKmph} km/h`);
    } catch (err) {
      set('weatherCity', fallbackCity);
      set('weatherDesc', 'Weather unavailable');
      console.warn('Weather unavailable:', err);
    }
  }

  async function updateWeather() {
    const defaultCity = localStorage.getItem('jarvis_weather_city') || 'New Delhi';
    
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const lat = position.coords.latitude.toFixed(4);
          const lon = position.coords.longitude.toFixed(4);
          fetchWeatherForLocation(`${lat},${lon}`, 'Local');
        },
        (error) => {
          console.warn('Geolocation error or denied:', error.message);
          fetchWeatherForLocation(defaultCity, defaultCity);
        },
        { timeout: 5000 }
      );
    } else {
      fetchWeatherForLocation(defaultCity, defaultCity);
    }
  }

  function formatUptime() {
    const s = Math.floor(performance.now() / 1000);
    const m = Math.floor(s / 60);
    const h = Math.floor(m / 60);
    return `${h}h ${m % 60}m ${s % 60}s`;
  }

  function detectBrowser() {
    const ua = navigator.userAgent;
    if (ua.includes('Edg')) return 'Edge';
    if (ua.includes('Chrome')) return 'Chrome';
    if (ua.includes('Firefox')) return 'Firefox';
    if (ua.includes('Safari')) return 'Safari';
    return 'Unknown';
  }

  // --- STATUS TEXT ---
  function setStatus(status) {
    const el = document.getElementById('jarvisStatus');
    const statusMap = {
      'idle': '● STANDING BY',
      'listening': '◉ LISTENING...',
      'processing': '⟳ PROCESSING...',
      'speaking': '◈ SPEAKING...',
      'greeting': '★ ONLINE'
    };
    if (el) el.textContent = statusMap[status] || status;
    if (status === 'processing') setThinking(true);
    else if (status !== 'thinking') setThinking(false);
  }

  function setThinking(active) {
    const el = document.getElementById('thinking');
    if (el) el.style.display = active ? 'flex' : 'none';
  }

  // --- RESPONSE ---
  let typeTimer = null;
  function showResponse(text) {
    const el = document.getElementById('responseArea');
    if (el) {
      // Cancel any in-progress typing animation
      if (typeTimer) {
        clearTimeout(typeTimer);
        typeTimer = null;
      }
      el.textContent = '';
      let i = 0;
      const type = () => {
        if (i < text.length) {
          el.textContent += text[i++];
          typeTimer = setTimeout(type, 18);
        } else {
          typeTimer = null;
        }
      };
      type();
    }
  }

  // --- CHAT LOG ---
  function addChatMessage(text, type) {
    const log = document.getElementById('chatLog');
    if (!log) return;
    const msg = document.createElement('div');
    msg.className = `chat-msg ${type}`;
    msg.textContent = (type === 'user' ? '🗣 ' : '🤖 ') + text;
    log.appendChild(msg);
    log.scrollTop = log.scrollHeight;
    // Limit to 50 messages
    while (log.children.length > 50) log.removeChild(log.firstChild);
  }

  // --- TIMER ---
  function showTimer(seconds) {
    const el = document.getElementById('timerDisplay');
    const val = document.getElementById('timerValue');
    if (el && val) {
      el.classList.add('active');
      const m = Math.floor(seconds / 60);
      const s = seconds % 60;
      val.textContent = `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    }
  }

  function hideTimer() {
    const el = document.getElementById('timerDisplay');
    if (el) el.classList.remove('active');
  }

  // --- MODAL ---
  function showNotesModal() {
    const overlay = document.getElementById('notesModal');
    const textarea = document.getElementById('notesText');
    if (overlay && textarea) {
      let notes = [];
      try {
        const raw = localStorage.getItem('jarvis_notes');
        notes = raw && raw !== 'undefined' ? JSON.parse(raw) : [];
        if (!Array.isArray(notes)) notes = [];
      } catch {
        notes = [];
      }
      textarea.value = notes.map((n, i) => `${i + 1}. ${n.text}`).join('\n');
      overlay.classList.add('active');
    }
  }

  function hideNotesModal() {
    const overlay = document.getElementById('notesModal');
    if (overlay) overlay.classList.remove('active');
  }

  function showSettingsModal(name, key) {
    const overlay = document.getElementById('settingsModal');
    const nameInput = document.getElementById('userNameInput');
    const keyInput = document.getElementById('geminiKeyInput');
    if (overlay && nameInput) {
      nameInput.value = name;
      if (keyInput) keyInput.value = key;
      overlay.classList.add('active');
    }
  }

  function hideSettingsModal() {
    const overlay = document.getElementById('settingsModal');
    if (overlay) overlay.classList.remove('active');
  }

  document.getElementById('enablePushBtn')?.addEventListener('click', () => {
    if (typeof initPushNotifications === 'function') initPushNotifications();
  });

  document.getElementById('remoteAlarmBtn')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    const previousText = button.textContent;
    button.textContent = 'SENDING...';
    try {
      const response = await fetch('/api/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'alarm' })
      });
      if (!response.ok) throw new Error(`Request failed (${response.status})`);
      button.textContent = 'ALARM SENT';
      setTimeout(() => { button.textContent = previousText; button.disabled = false; }, 2500);
    } catch (error) {
      button.textContent = 'FAILED';
      setTimeout(() => { button.textContent = previousText; button.disabled = false; }, 2500);
      console.error('Remote alarm request failed:', error);
    }
  });

  document.getElementById('chatLogTitle')?.addEventListener('click', () => {
    document.getElementById('chatLogContainer')?.classList.toggle('expanded');
  });

  // Start clock immediately so time and date never display raw placeholders
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      updateDateTime();
      setInterval(updateDateTime, 1000);
    });
  } else {
    updateDateTime();
    setInterval(updateDateTime, 1000);
  }

  return { init, updateDateTime, setWaveActive, setStatus, setThinking, showResponse, addChatMessage, showTimer, hideTimer, showNotesModal, hideNotesModal, showSettingsModal, hideSettingsModal };
})();
