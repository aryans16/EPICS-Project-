// ==================== COMMAND HANDLERS ====================
const Commands = (() => {
  let notes = [];
  try {
    const raw = localStorage.getItem('jarvis_notes');
    notes = raw && raw !== 'undefined' ? JSON.parse(raw) : [];
    if (!Array.isArray(notes)) notes = [];
  } catch {
    notes = [];
  }
  let timerInterval = null;

  function saveNotes() { localStorage.setItem('jarvis_notes', JSON.stringify(notes)); }

  // --- GREETINGS ---
  function getGreeting() {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 17) return 'Good afternoon';
    return 'Good evening';
  }

  // --- TIME & DATE ---
  function getTime() {
    return new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  function getDate() {
    return new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  }

  // --- WEATHER ---
  async function getWeather(city) {
    let targetCity = city;
    if (!targetCity) {
      if (navigator.geolocation) {
        try {
          const position = await new Promise((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 5000 });
          });
          targetCity = `${position.coords.latitude},${position.coords.longitude}`;
        } catch (err) {
          targetCity = localStorage.getItem('jarvis_weather_city') || 'New Delhi';
        }
      } else {
        targetCity = localStorage.getItem('jarvis_weather_city') || 'New Delhi';
      }
    }
    
    try {
      const res = await fetch(`https://wttr.in/${encodeURIComponent(targetCity)}?format=j1`);
      const data = await res.json();
      const cur = data.current_condition[0];
      let displayCity = targetCity;
      if (data.nearest_area && data.nearest_area[0] && data.nearest_area[0].areaName) {
         displayCity = data.nearest_area[0].areaName[0].value;
      }
      return `Currently in ${displayCity}: ${cur.weatherDesc[0].value}, temperature ${cur.temp_C}°C, feels like ${cur.FeelsLikeC}°C, humidity ${cur.humidity}%, wind ${cur.windspeedKmph} km/h.`;
    } catch {
      return `I couldn't fetch the weather. Please check the city name.`;
    }
  }

  // --- JOKES ---
  async function getJoke() {
    try {
      const res = await fetch('https://v2.jokeapi.dev/joke/Any?safe-mode&type=single');
      const data = await res.json();
      return data.joke || "Why don't scientists trust atoms? Because they make up everything!";
    } catch {
      const jokes = [
        "Why don't scientists trust atoms? Because they make up everything!",
        "I told my wife she was drawing her eyebrows too high. She looked surprised.",
        "Why did the scarecrow win an award? He was outstanding in his field.",
        "I'm reading a book about anti-gravity. It's impossible to put down!",
        "Did you hear about the claustrophobic astronaut? He just needed a little space."
      ];
      return jokes[Math.floor(Math.random() * jokes.length)];
    }
  }

  // --- WIKIPEDIA ---
  async function searchWikipedia(query) {
    try {
      const res = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(query)}`);
      const data = await res.json();
      if (data.extract) {
        const sentences = data.extract.split('. ').slice(0, 3).join('. ');
        return sentences + '.';
      }
      return `I couldn't find information about "${query}" on Wikipedia.`;
    } catch {
      return `Sorry, I had trouble searching Wikipedia.`;
    }
  }

  // --- CALCULATOR ---
  function calculate(expr) {
    try {
      // Sanitize: only allow numbers, operators, parentheses, decimal
      const sanitized = expr.replace(/[^0-9+\-*/().%\s^]/g, '')
        .replace(/\^/g, '**');
      if (!sanitized.trim()) return "I couldn't understand that expression.";
      const result = Function('"use strict"; return (' + sanitized + ')')();
      return `The answer is ${result}`;
    } catch {
      return "I couldn't calculate that. Please try a simpler expression.";
    }
  }

  // --- TIMER ---
  function setTimer(minutes, onTick, onDone) {
    if (timerInterval) clearInterval(timerInterval);
    let remaining = Math.round(minutes * 60);
    onTick(remaining);
    timerInterval = setInterval(() => {
      remaining--;
      onTick(remaining);
      if (remaining <= 0) {
        clearInterval(timerInterval);
        timerInterval = null;
        onDone();
      }
    }, 1000);
    return `Timer set for ${minutes} minute${minutes !== 1 ? 's' : ''}.`;
  }

  function cancelTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
      return "Timer cancelled.";
    }
    return "No timer is running.";
  }

  // --- NOTES ---
  function addNote(text) {
    notes.push({ text, date: new Date().toISOString() });
    saveNotes();
    return `Note saved: "${text}"`;
  }

  function readNotes() {
    if (notes.length === 0) return "You don't have any notes yet.";
    return "Your notes: " + notes.map((n, i) => `${i + 1}. ${n.text}`).join('. ');
  }

  function clearNotes() {
    notes.length = 0;
    saveNotes();
    return "All notes have been cleared.";
  }

  // --- QUOTES ---
  async function getQuote() {
    try {
      const res = await fetch('https://api.quotable.io/random');
      const data = await res.json();
      return `"${data.content}" — ${data.author}`;
    } catch {
      const quotes = [
        '"The best way to predict the future is to invent it." — Alan Kay',
        '"Innovation distinguishes between a leader and a follower." — Steve Jobs',
        '"Any sufficiently advanced technology is indistinguishable from magic." — Arthur C. Clarke',
        '"The only way to do great work is to love what you do." — Steve Jobs'
      ];
      return quotes[Math.floor(Math.random() * quotes.length)];
    }
  }

  // --- RANDOM FACT ---
  async function getFact() {
    try {
      const res = await fetch('https://uselessfacts.jsph.pl/api/v2/facts/random?language=en');
      const data = await res.json();
      return data.text;
    } catch {
      return "Honey never spoils. Archaeologists have found 3000-year-old honey that was still edible!";
    }
  }

  // --- DICTIONARY ---
  async function defineWord(word) {
    try {
      const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`);
      const data = await res.json();
      if (Array.isArray(data) && data[0]?.meanings?.[0]) {
        const m = data[0].meanings[0];
        return `${word} (${m.partOfSpeech}): ${m.definitions[0].definition}`;
      }
      return `I couldn't find a definition for "${word}".`;
    } catch {
      return `Sorry, I couldn't look up that word.`;
    }
  }

  // --- UNIT CONVERSION ---
  function convertUnit(input) {
    const conversions = {
      'km to miles': v => (v * 0.621371).toFixed(4) + ' miles',
      'miles to km': v => (v * 1.60934).toFixed(4) + ' km',
      'kg to pounds': v => (v * 2.20462).toFixed(4) + ' pounds',
      'pounds to kg': v => (v * 0.453592).toFixed(4) + ' kg',
      'celsius to fahrenheit': v => ((v * 9/5) + 32).toFixed(2) + '°F',
      'fahrenheit to celsius': v => ((v - 32) * 5/9).toFixed(2) + '°C',
      'cm to inches': v => (v * 0.393701).toFixed(4) + ' inches',
      'inches to cm': v => (v * 2.54).toFixed(4) + ' cm',
      'liters to gallons': v => (v * 0.264172).toFixed(4) + ' gallons',
      'gallons to liters': v => (v * 3.78541).toFixed(4) + ' liters'
    };

    const lower = input.toLowerCase();
    for (const [key, fn] of Object.entries(conversions)) {
      const parts = key.split(' to ');
      const regex = new RegExp(`(\\d+\\.?\\d*)\\s*${parts[0]}\\s*(?:to|in)\\s*${parts[1]}`, 'i');
      const match = lower.match(regex);
      if (match) {
        return `${match[1]} ${parts[0]} = ${fn(parseFloat(match[1]))}`;
      }
    }
    return null;
  }

  return { getGreeting, getTime, getDate, getWeather, getJoke, searchWikipedia, calculate, setTimer, cancelTimer, addNote, readNotes, clearNotes, getQuote, getFact, defineWord, convertUnit };
})();
