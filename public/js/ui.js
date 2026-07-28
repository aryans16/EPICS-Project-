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
  }

  // --- PARTICLES ---
  function initParticles() {
    particleCanvas = document.getElementById('particleCanvas');
    pCtx = particleCanvas.getContext('2d');
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);
    for (let i = 0; i < 80; i++) {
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
    // Draw connections
    for (let i = 0; i < particles.length; i++) {
      for (let j = i + 1; j < particles.length; j++) {
        const dx = particles[i].x - particles[j].x;
        const dy = particles[i].y - particles[j].y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < 120) {
          pCtx.beginPath();
          pCtx.moveTo(particles[i].x, particles[i].y);
          pCtx.lineTo(particles[j].x, particles[j].y);
          pCtx.strokeStyle = `rgba(179, 136, 255, ${0.09 * (1 - dist / 120)})`;
          pCtx.lineWidth = 0.5;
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
          const lat = position.coords.latitude;
          const lon = position.coords.longitude;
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
      const notes = JSON.parse(localStorage.getItem('jarvis_notes') || '[]');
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

  return { init, setWaveActive, setStatus, setThinking, showResponse, addChatMessage, showTimer, hideTimer, showNotesModal, hideNotesModal, showSettingsModal, hideSettingsModal };
})();
