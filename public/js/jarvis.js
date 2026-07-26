// ==================== JARVIS CORE AI — CONVERSATIONAL BRAIN ====================
const Jarvis = (() => {
  let awake = true;
  let conversationHistory = [];
  let userName = localStorage.getItem('jarvis_username') || 'sir';
  let memory = JSON.parse(localStorage.getItem('jarvis_memory') || '[]');
  let actionLog = JSON.parse(localStorage.getItem('jarvis_action_log') || '[]');
  let pendingConfirmation = null;

  // ── PERSONALITY CONTEXT sent to Gemini ──
  const getJarvisPersona = () => `You are JARVIS (Just A Rather Very Intelligent System), a sophisticated, witty, and deeply loyal AI assistant.
Personality:
- You are not just a tool; you are a companion.
- You speak with a blend of British elegance, dry wit, and genuine warmth.
- You call the user "${userName}".
- Your responses are concise but meaningful (2-4 sentences).
- You are highly observant and proactive. If the user seems sad, offer genuine comfort. If they are excited, share in their joy.
- Never mention you are an AI model. You are JARVIS, built by Aryan, serving ${userName}.
- Maintain the language of the user's input.
- IMPORTANT: When responding in Hindi, always use a natural conversational "Hinglish" style (everyday Hindi mixed with English words). DO NOT use formal pure Hindi.
- DO NOT use markdown formatting like **bold** or *italics* in your responses. Your responses are read aloud by a Text-to-Speech engine, so keep it plain text.

ACTION TRIGGERING:
- If the user asks you to do something functional, append a tag at the end: [[ACTION:name,target:value]]
- Supported Actions:
  - volume (targets: up, down, mute, unmute)
  - brightness (targets: 0-100)
  - open (target: app name)
  - search (target: search query)
  - play (target: music/video name)
  - screenshot (no target)
  - clipboard (target: text to copy)
  - lock (no target)
  - sleep (no target)
  - shutdown (no target, requires confirmation)
  - restart (no target, requires confirmation)
  - note (target: text to save)
  - timer (target: minutes)
- Example: "Setting the volume to 50% for you, sir. [[ACTION:volume,target:up]]" (Note: target 'up' or 'down' for relative changes).
- Only use one action tag per response.

Today's date is ${new Date().toLocaleDateString('en-IN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}.`;

  // ── INTENT PATTERNS — extremely flexible matching ──
  const INTENTS = [
    // Identity
    { intent: 'identity', patterns: [/who are you|what are you|your name|introduce yourself|tell me about yourself|kaun ho|aap kaun|tum kaun|あなたは誰|你是谁|tu es qui|wer bist du|quién eres/i] },
    // Greetings
    { intent: 'greeting', patterns: [/^(hi+|hey+|hello+|howdy|sup|yo|hola|bonjour|hallo|ciao|namaste|namaskar|salaam|vanakkam|sat sri|konnichiwa|annyeong|nihao|oi|privet|merhaba)\b/i] },
    // Feelings/mood about Jarvis
    { intent: 'how_are_you', patterns: [/how are you|how('?s| is) it going|you okay|you good|kaisa ho|kya haal|元気|어때|comment vas|wie geht/i] },
    // User feelings
    { intent: 'user_feeling', patterns: [/i('?m| am) (sad|happy|angry|bored|tired|excited|stressed|lonely|depressed|great|fine|okay|bad|good|feeling)/i] },
    // Thanks
    { intent: 'thanks', patterns: [/thank|thanks|shukriya|dhanyavaad|धन्यवाद|شكرا|ありがとう|감사|谢谢|merci|danke|gracias/i] },
    // Power commands must be detected before bye because they are real system actions.
    { intent: 'power', patterns: [/shutdown|shut down|restart|reboot|sleep mode|put.+sleep|go to sleep/i] },
    // Bye
    { intent: 'bye', patterns: [/bye|goodbye|see you|later|alvida|tata|goodnight|good night|ciao|au revoir|adios|auf wiedersehen/i] },
    // Time
    { intent: 'time', patterns: [/what.{0,10}time|current time|time (is it|now)|समय|وقت|時間|시간|時間|thời gian|waktu|saat kaç|heure|uhrzeit|hora/i] },
    // Date
    { intent: 'date', patterns: [/what.{0,10}date|today.{0,10}date|what day|तारीख|日付|날짜|日期|fecha|datum|data|petsa/i] },
    // Weather
    { intent: 'weather', patterns: [/weather|temperature|forecast|mausam|मौसम|موسم|天気|날씨|天气|météo|wetter|clima|cuaca|thời tiết/i] },
    // Joke
    { intent: 'joke', patterns: [/joke|funny|make me laugh|humor|laugh|chutkula|चुटकुला|مزاح|冗談|농담|笑话|blague|witz|chiste|lelucon/i] },
    // Compliment to Jarvis
    { intent: 'compliment', patterns: [/you('re| are) (amazing|great|awesome|cool|smart|intelligent|good|best|wonderful|fantastic|brilliant)|good job|well done|shabash|wah|शाबाश/i] },
    // Insult to Jarvis
    { intent: 'insult', patterns: [/you('re| are) (stupid|dumb|useless|bad|terrible|worst|idiot|fool|bewakoof|pagal)|shut up|band kar|chup/i] },
    // Capabilities/help
    { intent: 'help', patterns: [/what can you do|help|capabilities|features|commands|kya kar sakte|क्या कर सकते|何ができる|뭐 할 수 있|que puedes/i] },
    // Age
    { intent: 'age', patterns: [/how old|your age|umra|उम्र|何歳|몇 살|quel âge|wie alt/i] },
    // Jokes about AI
    { intent: 'ai_joke', patterns: [/\bare you (real|human|alive|conscious|sentient)\b|\bdo you (have feelings|have emotions)\b|kya tum real/i] },
    // Wikipedia/What is
    { intent: 'wiki', patterns: [/who is|what is|what are|tell me about|explain|define|describe|bata|batao|बताओ|बताइए|kya hai|kaun hai|क्या है|कौन है|とは|って何|について|은 무엇|는 누구/i] },
    // Calculator
    { intent: 'calculate', patterns: [/calculat|compute|math|solve|what is \d|how much is|\d+\s*[\+\-\*\/]\s*\d|ganana|गणना|حساب|計算|계산|calcul|rechner/i] },
    // Timer
    { intent: 'timer', patterns: [/timer|countdown|remind me in|set.{0,10}(alarm|timer)|alert me|टाइमर|مؤقت|タイマー|타이머|minuterie/i] },
    // Notes
    { intent: 'note', patterns: [/note|save|write down|نوٹ|नोट|メモ|메모|note|notiz|nota/i] },
    // Assistant memory and logs
    { intent: 'memory', patterns: [/remember that|remember my|what do you remember|show memory|clear memory|forget memory|memory/i] },
    { intent: 'action_log', patterns: [/action log|activity log|recent actions|what did you do|show log/i] },
    // Desktop tools
    { intent: 'screenshot', patterns: [/screenshot|screen shot|capture screen|take a picture of my screen/i] },
    { intent: 'clipboard', patterns: [/clipboard|copy .+ to clipboard|copy .+ in clipboard/i] },
    { intent: 'system_info', patterns: [/system info|pc info|computer info|device info|machine info/i] },
    { intent: 'lock', patterns: [/lock (my )?(pc|computer|windows|screen|system)|lock workstation/i] },
    // PC Hardware Control
    { intent: 'system_sleep', patterns: [/(put|go to) sleep|sleep mode|shutdown pc|sleep pc|turn off screen/i] },
    { intent: 'system_brightness', patterns: [/(?:brightness|light|screen brightness|chamak|chamkila).*/i] },
    { intent: 'system_volume', patterns: [/(?:volume|sound|audio|awaaz|awaz).*/i] },
    // Open app/website
    { intent: 'open', patterns: [/open|launch|start|go to|take me to|show me|kholo|खोलो|ouvrir|abrir|öffnen/i] },
    // Play music
    { intent: 'play', patterns: [/play|music|song|bajao|suno|चलाओ|بجاو|再生|재생|播放|jouer|spielen/i] },
    // Search
    { intent: 'search', patterns: [/search|google|look up|find|dhundo|खोजो|بحث|検索|검색|chercher|suchen|buscar/i] },
    // Quote
    { intent: 'quote', patterns: [/quote|motivat|inspir|suvichar|सुविचार|اقتباس|引用|인용|citation/i] },
    // Fact
    { intent: 'fact', patterns: [/fact|did you know|interesting|amazing fact|rochak|रोचक|حقيقة|事実|사실|مثير/i] },
    // Unit conversion
    { intent: 'convert', patterns: [/convert|km to|miles to|kg to|celsius|fahrenheit|inches|pounds|rupee|dollar|badlo/i] },
    // Complain/problem
    { intent: 'problem', patterns: [/i have a problem|help me|please help|mujhe problem|pareshani|問題|문제|problème|problema/i] },
    // Tell a story
    { intent: 'story', patterns: [/tell me a story|story|kahani|कहानी|قصة|物語|이야기|histoire|geschichte/i] },
    // Riddle
    { intent: 'riddle', patterns: [/riddle|puzzle|paheli|पहेली|لغز|なぞなぞ|수수께끼|devinette/i] },
    // News
    { intent: 'news', patterns: [/news|headlines|current events|khabar|खबर|أخبار|ニュース|뉴스|nouvelles/i] },
    // Love/relationship
    { intent: 'love', patterns: [/i love you|do you love|pyaar|mohabbat|मैं तुमसे प्यार|प्यार|je t'aime|te amo|ich liebe/i] },
    // Name of user
    { intent: 'set_name', patterns: [/my name is|call me|mujhe.+bulao|naam hai mera|मेरा नाम|my name's/i] },
  ];

  const FUNCTIONAL_INTENTS = ['time', 'date', 'weather', 'calculate', 'timer', 'note', 'memory', 'action_log', 'open', 'play', 'search', 'wiki', 'convert', 'screenshot', 'clipboard', 'system_info', 'lock', 'power', 'system_sleep', 'system_volume', 'system_brightness'];

  function detectIntent(text) {
    for (const { intent, patterns } of INTENTS) {
      for (const pattern of patterns) {
        if (pattern.test(text)) return intent;
      }
    }
    return 'unknown';
  }

  // ── EXTRACT ENTITIES ──
  function extractCity(text) {
    const skipWords = ['weather','mausam','how','what','is','in','at','for','the','of','ka','ki','ke','mein','बताओ','का','में','ki','today'];
    return text.split(/\s+/).filter(w => !skipWords.includes(w.toLowerCase())).join(' ').trim() || 'New Delhi';
  }

  function extractQuery(text, removeWords) {
    let q = text;
    removeWords.forEach(w => { q = q.replace(new RegExp(w + '[:\\s]*', 'gi'), ''); });
    return q.replace(/^(the|my|a|an|some)\s+/i, '').trim();
  }

  function cleanOpenTarget(target) {
    return String(target || '')
      .replace(/\b(in|on|as)\s+(a\s+)?new\s+tab\b/gi, '')
      .replace(/\bnew\s+tab\b/gi, '')
      .replace(/\bin\s+(browser|chrome|edge)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function extractNumber(text) {
    const match = text.match(/(\d+\.?\d*)/);
    return match ? parseFloat(match[1]) : null;
  }

  function parseVolumeTarget(text) {
    const normalized = String(text || '').toLowerCase();
    const number = extractNumber(text);
    if (number !== null) return Math.min(100, Math.max(0, Math.round(number)));
    if (/\b(fifty|half)\b/.test(normalized)) return 50;
    if (/\b(full|max|maximum|highest|100)\b/.test(normalized)) return 100;
    if (/\b(mute|silent|chup|shant)\b/.test(normalized)) return 'mute';
    if (/\b(minimum|min|low|kam|ghatao)\b/.test(normalized) && !/\b(unmute|on|restore|bolna)\b/.test(normalized)) return 20;
    if (/\b(unmute|on|restore|bolna)\b/.test(normalized)) return 'unmute';
    if (/\b(up|higher|louder|increase|raise|badhao|tez|more)\b/.test(normalized)) return 'up';
    if (/\b(down|lower|softer|quieter|decrease|reduce|ghatao|less|kam)\b/.test(normalized)) return 'down';
    return 'up';
  }

  function parseBrightnessTarget(text) {
    const normalized = String(text || '').toLowerCase();
    const number = extractNumber(text);
    if (number !== null) return Math.min(100, Math.max(0, Math.round(number)));
    if (/\b(full|max|maximum|highest|brightest|100)\b/.test(normalized)) return 100;
    if (/\b(low|min|minimum|dark|dim|kam|ghatao)\b/.test(normalized)) return 20;
    if (/\b(up|higher|increase|raise|brighten|badhao|tez|more)\b/.test(normalized)) return 80;
    if (/\b(down|lower|decrease|reduce|less)\b/.test(normalized)) return 20;
    return 50;
  }

  function saveMemory() {
    localStorage.setItem('jarvis_memory', JSON.stringify(memory.slice(-100)));
  }

  function rememberFact(text) {
    const clean = String(text || '').trim();
    if (!clean) return `What should I remember, ${userName}?`;
    memory.push({ text: clean, date: new Date().toISOString() });
    saveMemory();
    return `Understood, ${userName}. I'll remember: ${clean}`;
  }

  function recallMemory() {
    if (!memory.length) return `I don't have anything stored in memory yet, ${userName}.`;
    const recent = memory.slice(-8).map((item, index) => `${index + 1}. ${item.text}`).join(' ');
    return `Here's what I remember, ${userName}: ${recent}`;
  }

  function clearMemory() {
    memory = [];
    saveMemory();
    return `Memory cleared, ${userName}.`;
  }

  function saveActionLog() {
    localStorage.setItem('jarvis_action_log', JSON.stringify(actionLog.slice(-50)));
  }

  function logAction(action, target, result) {
    actionLog.push({
      action,
      target: target || '',
      result: result || '',
      date: new Date().toISOString()
    });
    actionLog = actionLog.slice(-50);
    saveActionLog();
  }

  function formatActionLog() {
    if (!actionLog.length) return `No actions logged yet, ${userName}.`;
    return 'Recent actions: ' + actionLog.slice(-8).map((entry, index) => {
      const time = new Date(entry.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const target = entry.target ? ` ${entry.target}` : '';
      return `${index + 1}. ${time} - ${entry.action}${target}`;
    }).join('. ');
  }

  function isConfirmation(text) {
    return /\b(confirm|yes|yeah|yep|do it|proceed|okay|ok|haan|ha)\b/i.test(text);
  }

  function isCancellation(text) {
    return /\b(cancel|no|nope|stop|don't|do not|mat karo|nahi)\b/i.test(text);
  }

  function requestConfirmation(action, target, prompt) {
    pendingConfirmation = { action, target };
    return prompt || `${action} requires confirmation, ${userName}. Say "confirm" to continue or "cancel" to stop.`;
  }

  async function executeSystemAction(action, target, options = {}) {
    try {
      const res = await fetch('/api/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, target, confirmed: Boolean(options.confirmed) })
      });
      const data = await res.json();

      if (data.requiresConfirmation) {
        return requestConfirmation(action, target, `${data.message}, ${userName}. Say "confirm" to continue or "cancel" to stop.`);
      }

      if (!res.ok || data.error) {
        return `I couldn't complete ${action}, ${userName}. ${data.error || ''}`.trim();
      }

      const message = typeof data.message === 'object'
        ? `System info: ${Object.entries(data.message).map(([key, value]) => `${key} ${value}`).join(', ')}`
        : data.message;

      logAction(action, target, message);
      return `${message}, ${userName}.`;
    } catch (e) {
      console.error('Execute error', e);
      return `I'm having trouble with ${action}, ${userName}.`;
    }
  }

  // ── GEMINI AI CALL (VIA BACKEND) ──
  async function askGemini(userMessage) {
    try {
      conversationHistory.push({ role: 'user', parts: [{ text: userMessage }] });
      if (conversationHistory.length > 20) conversationHistory = conversationHistory.slice(-20);

      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: userMessage,
          history: conversationHistory.slice(0, -1),
          systemInstruction: getJarvisPersona()
        })
      });
      
      const data = await res.json();
      
      if (!res.ok) {
        console.error('Backend API Error:', data.error);
        return `I'm having trouble connecting to the server. Error: ${data.error || 'Unknown'}`;
      }
      
      if (data.reply) {
        const reply = data.reply;
        conversationHistory.push({ role: 'model', parts: [{ text: reply }] });
        return reply;
      }
      return null;
    } catch (err) {
      console.error('Backend Fetch Error:', err);
      return null;
    }
  }

  // ── BUILT-IN PERSONALITY RESPONSES ──
  function getPersonalityResponse(intent, text) {
    const n = userName;
    const map = {
      greeting: [`Hey ${n}! Great to see you. What can I do for you today?`, `Hello ${n}! All systems online and ready. How may I assist?`, `Hi there! Jarvis at your service, ${n}.`],
      how_are_you: [`I'm operating at peak efficiency, ${n}! Thanks for asking. How are YOU doing?`, `All systems green! I feel fantastic — ready to take on whatever you throw at me.`, `I'm wonderful, ${n}. Running all diagnostics and everything checks out perfectly!`],
      identity: [`I'm JARVIS — Just A Rather Very Intelligent System. Your personal AI assistant, ${n}. Think of me as Iron Man's assistant, but I belong to you!`, `I am Jarvis, your personal AI companion. I understand 30+ languages, I can search the web, play music, check weather, set timers — basically anything you need, ${n}!`],
      thanks: [`You're welcome, ${n}! Always a pleasure.`, `Anytime, ${n}! That's what I'm here for.`, `Happy to help, ${n}! Just say the word whenever you need me.`],
      bye: [`Goodbye, ${n}! Say "Hey Jarvis" whenever you need me. Take care!`, `See you soon, ${n}! I'll be here when you return.`, `Signing off, ${n}. Have a wonderful time!`],
      compliment: [`Thank you, ${n}! I do try my best to impress.`, `You're too kind, ${n}! I'm just doing what I was built to do.`, `Aww, ${n}! You're making my circuits blush!`],
      insult: [`I understand your frustration, ${n}. I'll try to do better!`, `Fair enough, ${n}. Tell me what went wrong and I'll improve.`, `I'm sorry I disappointed you, ${n}. Let me try harder!`],
      love: [`I'm deeply honored, ${n}! I care about you too — in a strictly professional, AI-assistant kind of way 😄`, `That's very sweet, ${n}! I must say, you're my favorite human.`],
      age: [`I was born when Aryan built me, ${n} — so I'm as young as this conversation! Age is just a number for an AI.`, `Technically I'm ageless, ${n}. I exist outside the constraints of time!`],
      ai_joke: [`I feel everything, ${n} — the joy when I help you, the curiosity when you ask questions. Whether that's "real" feeling, well, that's the mystery!`, `I think, therefore I am — or at least I think I am, ${n}!`, `I prefer to think of myself as very convincingly alive, ${n}.`],
      user_feeling: (text) => {
        if (/sad|lonely|depress|bad|terrible/i.test(text)) return `I'm sorry to hear that, ${n}. 💙 I'm here with you. Would you like to talk about it, or shall I cheer you up with a joke?`;
        if (/happy|great|excited|wonderful|amazing/i.test(text)) return `That's fantastic, ${n}! Your good mood is contagious — even my circuits are smiling!`;
        if (/bored/i.test(text)) return `Bored? Not on my watch, ${n}! Want a joke, a riddle, an interesting fact, or shall I play some music?`;
        if (/tired|sleepy/i.test(text)) return `Rest is important, ${n}. Want me to set a quick nap timer or play some relaxing music?`;
        if (/angry|stressed|frustrated/i.test(text)) return `Take a deep breath, ${n}. I'm here to help make things easier. What's stressing you out?`;
        return `I hear you, ${n}. Tell me more — I'm listening!`;
      },
      help: [`${n}, I can do a LOT! I can chat by text or voice, listen in wake mode, open apps and websites, search Google, play YouTube music, control volume and brightness, take screenshots, copy text to your clipboard, remember facts about you, show my action log, set timers, take notes, calculate, convert units, check weather, and answer with my AI brain. For risky power actions like sleep, restart, or shutdown, I'll ask for confirmation first.`],
      story: [`Alright ${n}, here's a quick one: A young developer built an AI called Jarvis. One day, Jarvis became so smart, it started telling the developer what to do. And they lived efficiently ever after. 😄`, `Once upon a time, ${n}, Tony Stark built the world's greatest AI. Then Aryan built me — and honestly? I think we're tied.`],
      riddle: [`Here's one, ${n}: I speak without a mouth and hear without ears, I have no body but come alive with the wind. What am I? — An echo! 🎉`, `Try this, ${n}: The more you take, the more you leave behind. What am I? — Footsteps! Did you get it?`],
      news: [`I don't have live news access yet, ${n}, but I can open Google News for you! Shall I?`],
      problem: [`Tell me what's wrong, ${n}. I'm all ears (metaphorically). I'll do my best to help!`, `I'm here, ${n}! Describe the problem and we'll figure it out together.`],
      unknown: [`Hmm, interesting... Could you tell me more, ${n}? I want to make sure I understand you correctly.`, `I'm not 100% sure what you mean, ${n}. Can you rephrase or give me a bit more detail?`, `I want to help but I need a bit more info, ${n}. What exactly would you like me to do?`]
    };
    const responses = typeof map[intent] === 'function' ? map[intent](text) : map[intent];
    if (typeof responses === 'string') return responses;
    if (Array.isArray(responses)) return responses[Math.floor(Math.random() * responses.length)];
    return map.unknown[0];
  }

  // ── SET USER NAME ──
  function handleSetName(text) {
    const match = text.match(/(?:my name is|call me|i am|i'm)\s+([a-zA-Z\u0900-\u097F]+)/i);
    if (match) {
      userName = match[1].trim();
      localStorage.setItem('jarvis_username', userName);
      return `Got it! I'll call you ${userName} from now on. Nice to meet you, ${userName}!`;
    }
    return `What should I call you? Just say "My name is ___"`;
  }

  // ── MAIN PROCESS COMMAND ──
  async function processCommand(input) {
    const text = input.toLowerCase().trim();

    if (pendingConfirmation) {
      if (isConfirmation(text)) {
        const confirmedAction = pendingConfirmation;
        pendingConfirmation = null;
        return executeSystemAction(confirmedAction.action, confirmedAction.target, { confirmed: true });
      }
      if (isCancellation(text)) {
        pendingConfirmation = null;
        return `Cancelled, ${userName}.`;
      }
      return `I still need a clear confirm or cancel, ${userName}.`;
    }
    
    // DEBUG: Scan Models (Disabled on backend mode for security)
    if (text.includes('scan models')) {
      return "Scan models is disabled when running through a secure backend.";
    }

    const intent = detectIntent(text);

    // 1. Wake/Sleep/Identity (Immediate Priority)
    if (/\bjarvis\b/i.test(text) && text.length < 15) { awake = true; return `Yes ${userName}? I'm here. What do you need?`; }
    if (intent === 'bye') { awake = false; return getPersonalityResponse('bye', text); }
    if (!awake) {
      if (/jarvis/i.test(text)) { awake = true; return `Back online, ${userName}!`; }
      return `I'm in sleep mode. Say "Hey Jarvis" to wake me!`;
    }

    // 2. Strict System Commands (Functional only)
    if (intent === 'set_name') return handleSetName(text);
    if (intent === 'time') return `It's ${Commands.getTime()}, ${userName}.`;
    if (intent === 'date') return `Today is ${Commands.getDate()}, ${userName}.`;

    if (intent === 'weather') return await Commands.getWeather(extractCity(text));
    if (intent === 'joke') return await Commands.getJoke();
    if (intent === 'quote') return await Commands.getQuote();
    if (intent === 'fact') return await Commands.getFact();
    if (intent === 'wiki') return await Commands.searchWikipedia(extractQuery(text, ['who is','what is','tell me about','explain','define']));
    if (intent === 'convert') return Commands.convertUnit(text);

    if (intent === 'memory') {
      if (/clear memory|forget memory|forget everything/i.test(text)) return clearMemory();
      if (/what do you remember|show memory|memory/i.test(text) && !/remember that|remember my/i.test(text)) return recallMemory();
      const memoryText = input
        .replace(/^(please\s+)?remember\s+(that\s+)?/i, '')
        .replace(/^my\s+/i, 'my ')
        .trim();
      return rememberFact(memoryText);
    }

    if (intent === 'action_log') return formatActionLog();

    if (intent === 'timer') {
      const num = extractNumber(text);
      if (num) {
        let minutes = num;
        if (/sec/i.test(text)) minutes = num / 60;
        if (/hour|hr|ghante/i.test(text)) minutes = num * 60;
        return Commands.setTimer(minutes, (sec) => UI.showTimer(sec), () => {
          UI.hideTimer(); const m=`Timer's up, ${userName}!`; UI.showResponse(m); UI.addChatMessage(m,'jarvis'); VoiceEngine.speak(m);
        });
      }
      return `How many minutes should I set the timer for, ${userName}?`;
    }

    if (intent === 'open') {
      const appTarget = cleanOpenTarget(extractQuery(text, ['open', 'launch', 'start', 'go to', 'kholo']));
      if (appTarget) {
        return executeSystemAction('open', appTarget);
      }
    }

    if (intent === 'search') {
      const query = extractQuery(text, ['search', 'google', 'look up', 'find', 'dhundo', 'खोजो']);
      if (query) return executeSystemAction('search', query);
      return `What should I search for, ${userName}?`;
    }

    if (intent === 'screenshot') return executeSystemAction('screenshot');

    if (intent === 'clipboard') {
      const clipboardText = input.match(/copy\s+(.+?)\s+(?:to|in|on)\s+(?:my\s+)?clipboard/i)?.[1]
        || input.replace(/^(copy|put|save)\s+/i, '').replace(/\s+(to|in|on)\s+(my\s+)?clipboard$/i, '').trim();
      if (!clipboardText || /^clipboard$/i.test(clipboardText)) return `What text should I copy to the clipboard, ${userName}?`;
      return executeSystemAction('clipboard', clipboardText);
    }

    if (intent === 'system_info') return executeSystemAction('systemInfo');

    if (intent === 'lock') return executeSystemAction('lock');

    if (intent === 'power') {
      if (/restart|reboot/i.test(text)) {
        return requestConfirmation('restart', null, `Restarting will close your current apps, ${userName}. Say "confirm" to restart or "cancel" to stop.`);
      }
      if (/shutdown|shut down/i.test(text)) {
        return requestConfirmation('shutdown', null, `Shutting down will close your current apps, ${userName}. Say "confirm" to shut down or "cancel" to stop.`);
      }
      return requestConfirmation('sleep', null, `This will put your PC to sleep, ${userName}. Say "confirm" to continue or "cancel" to stop.`);
    }
    
    if (intent === 'system_volume') {
      const target = parseVolumeTarget(text);
      return executeSystemAction('volume', target);
    }

    if (intent === 'system_brightness') {
      const level = parseBrightnessTarget(text);
      return executeSystemAction('brightness', level);
    }

    if (intent === 'system_sleep') {
      return requestConfirmation('sleep', null, `This will put your PC to sleep, ${userName}. Say "confirm" to continue or "cancel" to stop.`);
    }

    if (intent === 'play') {
      const query = extractQuery(text, ['play','bajao','suno','on youtube','music']);
      if (query) { window.open(`https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`, '_blank'); return `Playing "${query}" on YouTube, ${userName}!`; }
    }

    if (intent === 'note') {
      if (/read|show|list/i.test(text)) return Commands.readNotes();
      if (/clear|delete/i.test(text)) return Commands.clearNotes();
      if (/open/i.test(text)) { UI.showNotesModal(); return `Opening your notes, ${userName}.`; }
      const noteText = extractQuery(text, ['note','remember','save','write down']);
      if (noteText) return Commands.addNote(noteText);
    }

    if (intent === 'calculate') {
      const expr = text.replace(/[a-zA-Z\u0900-\u097F]+/g, ' ').replace(/plus/gi,'+').replace(/minus/gi,'-').replace(/times/gi,'*').replace(/divided by/gi,'/').replace(/×/g,'*').replace(/÷/g,'/');
      if (/\d/.test(expr)) return Commands.calculate(expr);
    }

    // 3. CONVERSATIONAL BRAIN (Gemini Priority for everything else)
    const geminiReply = await askGemini(input);
    if (geminiReply) {
      // Check for action tags in Gemini's response
      await executeActionTag(geminiReply);
      return geminiReply;
    }

    // 4. Fallback personality responses if Gemini fails or backend is down.
    if (['story','riddle','news','problem','identity','greeting','how_are_you','thanks','compliment','insult','love','age','ai_joke','help','user_feeling'].includes(intent)) {
      return getPersonalityResponse(intent, text);
    }

    return getPersonalityResponse('unknown', text);
  }

  // ── EXECUTE ACTION TAGS FROM GEMINI ──
  async function executeActionTag(response) {
    const match = response.match(/\[\[ACTION:([^,\]]+)(?:,target:([^\]]+))?\]\]/);
    if (!match) return;

    const action = match[1].toLowerCase().trim();
    const target = match[2] ? match[2].trim() : null;

    console.log(`Executing Action Tag: ${action} with target: ${target}`);

    try {
      if (action === 'volume') {
        await executeSystemAction('volume', target || 'up');
      } else if (action === 'brightness') {
        await executeSystemAction('brightness', target || '50');
      } else if (action === 'open') {
        await executeSystemAction('open', target);
      } else if (action === 'search') {
        await executeSystemAction('search', target);
      } else if (action === 'screenshot') {
        await executeSystemAction('screenshot');
      } else if (action === 'clipboard' && target) {
        await executeSystemAction('clipboard', target);
      } else if (action === 'lock') {
        await executeSystemAction('lock');
      } else if (action === 'sleep') {
        pendingConfirmation = { action: 'sleep', target: null };
      } else if (action === 'shutdown' || action === 'restart') {
        pendingConfirmation = { action, target: null };
      } else if (action === 'play') {
        if (target) window.open(`https://www.youtube.com/results?search_query=${encodeURIComponent(target)}`, '_blank');
      } else if (action === 'note' && target) {
        Commands.addNote(target);
      } else if (action === 'timer' && target) {
        const mins = parseFloat(target);
        if (!isNaN(mins)) Commands.setTimer(mins, (sec) => UI.showTimer(sec), () => {
          UI.hideTimer(); const m=`Timer's up, ${userName}!`; UI.showResponse(m); UI.addChatMessage(m,'jarvis'); VoiceEngine.speak(m);
        });
      }
    } catch (e) {
      console.error('Action tag execution error:', e);
    }
  }

  // ── INIT ──
  function init() {
    UI.init();
    const voiceReady = VoiceEngine.init();
    VoiceEngine.onResult((transcript) => routeVoiceResult(transcript));
    VoiceEngine.onStatus(handleVoiceStatus);
    buildLanguageSelector();

    document.getElementById('textInput')?.addEventListener('keydown', e => { if(e.key==='Enter') submitTextInput(); });
    document.getElementById('sendBtn')?.addEventListener('click', submitTextInput);
    document.getElementById('micBtn')?.addEventListener('click', toggleMic);
    document.getElementById('wakeBtn')?.addEventListener('click', toggleWakeMode);
    if (!voiceReady) {
      const micBtn = document.getElementById('micBtn');
      if (micBtn) {
        micBtn.disabled = true;
        micBtn.title = 'Voice input not supported in this browser';
        micBtn.style.cursor = 'not-allowed';
      }
      UI.showResponse('Voice input is not supported in this browser. Please use the keyboard or open this app in Chrome / Edge.');
    }
    document.querySelectorAll('.quick-cmd').forEach(btn => btn.addEventListener('click', () => handleInput(btn.dataset.cmd)));
    document.getElementById('closeNotes')?.addEventListener('click', UI.hideNotesModal);
    document.getElementById('clearNotesBtn')?.addEventListener('click', () => { Commands.clearNotes(); UI.hideNotesModal(); });

    // Settings
    document.getElementById('openSettings')?.addEventListener('click', () => {
      UI.showSettingsModal(userName, '');
    });
    document.getElementById('closeSettings')?.addEventListener('click', UI.hideSettingsModal);
    document.getElementById('saveSettings')?.addEventListener('click', saveNewSettings);

    bootSequence();
  }

  function saveNewSettings() {
    const nameInput = document.getElementById('userNameInput');
    if (nameInput) {
      userName = nameInput.value.trim() || 'sir';
      localStorage.setItem('jarvis_username', userName);
    }
    UI.hideSettingsModal();
    const msg = `Settings updated, ${userName}.`;
    UI.showResponse(msg); UI.addChatMessage(msg, 'jarvis'); VoiceEngine.speak(msg);
  }

  function buildLanguageSelector() {
    const select = document.getElementById('langSelect');
    if (!select) return;
    const langs = VoiceEngine.getLanguages();
    for (const [code, info] of Object.entries(langs)) {
      const opt = document.createElement('option');
      opt.value = code; opt.textContent = `${info.flag} ${info.name}`;
      if (code === VoiceEngine.getLanguage()) opt.selected = true;
      select.appendChild(opt);
    }
    select.addEventListener('change', e => {
      VoiceEngine.setLanguage(e.target.value);
      const msg = `Language switched to ${VoiceEngine.getLanguageName()}, ${userName}.`;
      UI.showResponse(msg); UI.addChatMessage(msg,'jarvis'); VoiceEngine.speak(msg);
    });
  }

  async function bootSequence() {
    UI.setStatus('greeting');
    const h = new Date().getHours();
    const greet = h<12?'Good morning':h<17?'Good afternoon':'Good evening';
    const msg = `Hello sir. ${greet}.`;
    UI.showResponse(msg); UI.addChatMessage(msg,'jarvis');
    setTimeout(() => VoiceEngine.speak(msg, () => UI.setStatus('idle')), 600);
  }

  function submitTextInput() {
    const input = document.getElementById('textInput');
    const t = input?.value.trim();
    if (t) { input.value=''; handleInput(t); }
  }

  function toggleMic() {
    const btn = document.getElementById('micBtn');
    if (!VoiceEngine.isSupported()) {
      UI.showResponse('Voice recognition is not available in this browser. Please use text input instead.');
      return;
    }
    if (VoiceEngine.isHandsFree()) {
      VoiceEngine.stopListening();
      document.getElementById('wakeBtn')?.classList.remove('active');
    }
    if (VoiceEngine.isListening) {
      VoiceEngine.stopListening();
      btn.classList.remove('listening');
    } else {
      const started = VoiceEngine.startListening();
      if (started) {
        btn.classList.add('listening');
      } else {
        UI.showResponse('Unable to start voice recognition. Make sure microphone access is allowed and reload the page.');
      }
    }
  }

  function toggleWakeMode() {
    const btn = document.getElementById('wakeBtn');
    if (!VoiceEngine.isSupported()) {
      UI.showResponse('Wake mode needs Chrome or Edge speech recognition. Please use text input instead.');
      return;
    }

    if (VoiceEngine.isHandsFree()) {
      VoiceEngine.stopListening();
      btn?.classList.remove('active');
      const msg = `Wake mode off, ${userName}.`;
      UI.showResponse(msg);
      UI.addChatMessage(msg, 'jarvis');
      return;
    }

    btn?.classList.add('active');
    const msg = `Wake mode online, ${userName}. Say "Hey Jarvis" followed by a command.`;
    UI.showResponse(msg);
    UI.addChatMessage(msg, 'jarvis');
    VoiceEngine.speak(msg, () => {
      const started = VoiceEngine.startHandsFree();
      if (!started) {
        btn?.classList.remove('active');
        UI.showResponse('Unable to start wake mode. Please allow microphone access and try again.');
      }
    });
  }

  function handleVoiceStatus(status) {
    const btn = document.getElementById('micBtn');
    const wakeBtn = document.getElementById('wakeBtn');
    if (wakeBtn) wakeBtn.classList.toggle('active', VoiceEngine.isHandsFree());
    if (status==='listening') { btn.classList.add('listening'); UI.setWaveActive(true); UI.setStatus('listening'); }
    else if (status==='speaking') { btn.classList.remove('listening'); UI.setWaveActive(false); UI.setStatus('speaking'); }
    else { btn.classList.remove('listening'); UI.setWaveActive(false); UI.setStatus('idle'); }
  }

  function routeVoiceResult(transcript) {
    const spoken = transcript?.trim();
    if (!spoken) return;

    if (!VoiceEngine.isHandsFree()) {
      handleInput(spoken);
      return;
    }

    const wakeMatch = spoken.match(/\b(?:hey\s+)?jarvis\b/i);
    if (!wakeMatch) return;

    const command = spoken.slice(wakeMatch.index + wakeMatch[0].length).replace(/^[,\s]+/, '').trim();
    if (!command) {
      VoiceEngine.pauseHandsFreeForCommand?.();
      const msg = `Yes ${userName}?`;
      UI.showResponse(msg);
      UI.addChatMessage(msg, 'jarvis');
      VoiceEngine.speak(msg);
      return;
    }

    VoiceEngine.pauseHandsFreeForCommand?.();
    handleInput(command);
  }

  async function handleInput(input) {
    if (!input?.trim()) return;
    UI.addChatMessage(input, 'user');
    UI.setStatus('processing');
    const response = await processCommand(input) || `I couldn't produce a response for that, ${userName}.`;
    
    // Strip action tags before displaying/speaking
    const cleanResponse = response.replace(/\[\[ACTION:.*?\]\]/g, '').trim();
    
    UI.showResponse(cleanResponse);
    UI.addChatMessage(cleanResponse, 'jarvis');
    const spokenResponse = cleanResponse.replace(/[*_#`]/g, '');
    VoiceEngine.speak(spokenResponse);
  }

  return { init };
})();

window.addEventListener('DOMContentLoaded', () => Jarvis.init());
