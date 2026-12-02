// ==================== VOICE ENGINE (MULTI-LANGUAGE) ====================
const VoiceEngine = (() => {
  let recognition = null;
  let synth = window.speechSynthesis || null;
  let isListening = false;
  let supported = true;
  let onResultCallback = null;
  let onStatusCallback = null;
  let selectedVoice = null;
  let currentLang = 'en-IN';
  let handsFreeMode = false;
  let pausedForSpeech = false;
  let microphonePermission = 'prompt';
  let microphonePermissionRequest = null;
  let microphonePermissionCheck = null;
  try {
    if (localStorage.getItem('jarvis_mic_permission') === 'granted') microphonePermission = 'granted';
  } catch { /* storage can be unavailable in private browsing */ }

  function saveMicrophonePermission(state) {
    microphonePermission = state;
    try {
      if (state === 'granted') localStorage.setItem('jarvis_mic_permission', 'granted');
      else localStorage.removeItem('jarvis_mic_permission');
    } catch { /* browser permission itself remains authoritative */ }
  }

  async function checkMicrophonePermission() {
    if (!navigator.permissions?.query) return;
    try {
      const permission = await navigator.permissions.query({ name: 'microphone' });
      saveMicrophonePermission(permission.state);
      permission.onchange = () => saveMicrophonePermission(permission.state);
    } catch { /* use the one-time getUserMedia request as the fallback */ }
  }

  async function ensureMicrophonePermission(allowPrompt = true) {
    if (!allowPrompt && microphonePermissionCheck) await microphonePermissionCheck;
    if (microphonePermission === 'granted') return true;
    if (microphonePermission === 'denied' || !allowPrompt) return false;
    if (!navigator.mediaDevices?.getUserMedia) return true;
    if (microphonePermissionRequest) return microphonePermissionRequest;

    // Start this directly from the user's WAKE/mic click so browsers can show
    // their permission dialog once and remember the choice for this site.
    microphonePermissionRequest = navigator.mediaDevices.getUserMedia({ audio: true })
      .then(stream => {
        stream.getTracks().forEach(track => track.stop());
        saveMicrophonePermission('granted');
        return true;
      })
      .catch(error => {
        console.warn('Microphone permission was not granted:', error.name || error.message);
        saveMicrophonePermission('denied');
        if (onStatusCallback) onStatusCallback('permission-denied');
        return false;
      })
      .finally(() => { microphonePermissionRequest = null; });
    return microphonePermissionRequest;
  }

  // Supported languages
  const LANGUAGES = {
    'en-IN': { name: 'English (India)', flag: '🇮🇳' },
    'hi-IN': { name: 'Hindi', flag: '🇮🇳' },
    'es-ES': { name: 'Spanish', flag: '🇪🇸' },
    'fr-FR': { name: 'French', flag: '🇫🇷' },
    'de-DE': { name: 'German', flag: '🇩🇪' },
    'ja-JP': { name: 'Japanese', flag: '🇯🇵' },
    'ko-KR': { name: 'Korean', flag: '🇰🇷' },
    'zh-CN': { name: 'Chinese', flag: '🇨🇳' },
    'ar-SA': { name: 'Arabic', flag: '🇸🇦' },
    'pt-BR': { name: 'Portuguese', flag: '🇧🇷' },
    'ru-RU': { name: 'Russian', flag: '🇷🇺' },
    'it-IT': { name: 'Italian', flag: '🇮🇹' },
    'bn-IN': { name: 'Bengali', flag: '🇮🇳' },
    'ta-IN': { name: 'Tamil', flag: '🇮🇳' },
    'te-IN': { name: 'Telugu', flag: '🇮🇳' },
    'mr-IN': { name: 'Marathi', flag: '🇮🇳' },
    'gu-IN': { name: 'Gujarati', flag: '🇮🇳' },
    'kn-IN': { name: 'Kannada', flag: '🇮🇳' },
    'ml-IN': { name: 'Malayalam', flag: '🇮🇳' },
    'pa-IN': { name: 'Punjabi', flag: '🇮🇳' },
    'ur-PK': { name: 'Urdu', flag: '🇵🇰' },
    'tr-TR': { name: 'Turkish', flag: '🇹🇷' },
    'nl-NL': { name: 'Dutch', flag: '🇳🇱' },
    'pl-PL': { name: 'Polish', flag: '🇵🇱' },
    'sv-SE': { name: 'Swedish', flag: '🇸🇪' },
    'th-TH': { name: 'Thai', flag: '🇹🇭' },
    'vi-VN': { name: 'Vietnamese', flag: '🇻🇳' },
    'id-ID': { name: 'Indonesian', flag: '🇮🇩' },
    'ms-MY': { name: 'Malay', flag: '🇲🇾' },
    'fil-PH': { name: 'Filipino', flag: '🇵🇭' }
  };

  function init() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      supported = false;
      console.warn('Speech Recognition not supported');
      return false;
    }
    supported = true;
    recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = currentLang;

    recognition.onresult = (e) => {
      const transcript = e.results[0][0].transcript.trim();
      const detectedLang = currentLang;
      if (onResultCallback) onResultCallback(transcript, detectedLang);
    };
    recognition.onend = () => {
      isListening = false;
      if (onStatusCallback) onStatusCallback('idle');
      if (handsFreeMode && !pausedForSpeech) {
        setTimeout(() => startRecognition(true), 600);
      }
    };
    recognition.onerror = (e) => {
      isListening = false;
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        handsFreeMode = false;
        pausedForSpeech = false;
        saveMicrophonePermission('denied');
        if (onStatusCallback) onStatusCallback('permission-denied');
        return;
      }
      if (e.error !== 'no-speech' && e.error !== 'aborted') {
        console.error('Speech error:', e.error);
      }
      if (onStatusCallback) onStatusCallback('idle');
      if (handsFreeMode && !pausedForSpeech && e.error !== 'not-allowed') {
        setTimeout(() => startRecognition(true), 1000);
      }
    };

    // Voice output is optional on mobile browsers.
    if (synth) {
      loadVoices();
      synth.onvoiceschanged = loadVoices;
    }
    microphonePermissionCheck = checkMicrophonePermission();
    return true;
  }

  function loadVoices() {
    const voices = synth.getVoices();
    pickVoiceForLang(currentLang, voices);
  }

  function pickVoiceForLang(lang, voices) {
    if (!synth) {
      selectedVoice = null;
      return;
    }
    if (!voices) voices = synth.getVoices();
    const langPrefix = lang.split('-')[0];

    // List of high-quality Indian voices to look for
    const premiumIndianVoices = [
      'Microsoft Neerja', // Edge - Great English (India)
      'Microsoft Prabhat', // Edge - Male English (India)
      'Microsoft Swara', // Edge - Hindi
      'Microsoft Madhur', // Edge - Male Hindi
      'Google हिन्दी', // Chrome - Hindi
      'Google English (India)' // Chrome - English (India)
    ];

    // 1. Try to find a premium voice first
    selectedVoice = voices.find(v => v.lang === lang && premiumIndianVoices.some(name => v.name.includes(name)));
    
    // 2. If no premium voice, fallback to exact language match (like 'en-IN' or 'hi-IN')
    if (!selectedVoice) {
      selectedVoice = voices.find(v => v.lang === lang);
    }
    
    // 3. Fallback to generic prefix match
    if (!selectedVoice) {
      selectedVoice = voices.find(v => v.lang.startsWith(langPrefix)) || voices.find(v => v.lang.startsWith('en')) || voices[0];
    }
  }

  function setLanguage(langCode) {
    if (LANGUAGES[langCode]) {
      currentLang = langCode;
      if (recognition) recognition.lang = langCode;
      pickVoiceForLang(langCode);
      try { localStorage.setItem('jarvis_lang', langCode); } catch (e) {
        console.warn('Could not save language preference:', e);
      }
    }
  }

  function getLanguage() { return currentLang; }
  function getLanguages() { return LANGUAGES; }
  function getLanguageName() { return LANGUAGES[currentLang]?.name || 'English'; }

  function startRecognition(continuous) {
    if (!supported) return false;
    if (!recognition || isListening) return false;
    try {
      recognition.lang = currentLang;
      // Chrome speech recognition is more reliable when each cycle is short.
      recognition.continuous = false;
      recognition.start();
      isListening = true;
      if (onStatusCallback) onStatusCallback('listening');
      return true;
    } catch (e) {
      console.error('Speech recognition start failed:', e);
      if (onStatusCallback) onStatusCallback('idle');
      return false;
    }
  }

  async function startListening(allowPermissionPrompt = true) {
    handsFreeMode = false;
    pausedForSpeech = false;
    if (!await ensureMicrophonePermission(allowPermissionPrompt)) return false;
    return startRecognition(false);
  }

  async function startHandsFree(allowPermissionPrompt = true) {
    handsFreeMode = true;
    pausedForSpeech = false;
    if (!await ensureMicrophonePermission(allowPermissionPrompt)) {
      handsFreeMode = false;
      return false;
    }
    return startRecognition(false);
  }

  function stopListening() {
    if (recognition && isListening) {
      recognition.abort();
      isListening = false;
    }
    handsFreeMode = false;
    pausedForSpeech = false;
    if (onStatusCallback) onStatusCallback('idle');
  }

  function resumeHandsFree() {
    if (!handsFreeMode || pausedForSpeech || !recognition) return false;
    if (isListening) {
      try { recognition.abort(); } catch { /* recognition may already be suspended */ }
      isListening = false;
    }
    window.setTimeout(() => {
      if (handsFreeMode && !pausedForSpeech) startRecognition(false);
    }, 250);
    return true;
  }

  function pauseHandsFreeForCommand() {
    if (!handsFreeMode) return;
    pausedForSpeech = true;
    if (recognition && isListening) {
      recognition.abort();
      isListening = false;
    }
    if (onStatusCallback) onStatusCallback('idle');
  }

  function speak(text, callback) {
    if (!synth || typeof window.SpeechSynthesisUtterance !== 'function') {
      if (callback) callback();
      return;
    }
    synth.cancel();
    const shouldResumeHandsFree = handsFreeMode;
    if (handsFreeMode) {
      pausedForSpeech = true;
    }
    if (handsFreeMode && recognition && isListening) {
      recognition.abort();
      isListening = false;
    }
    // Advanced text cleaning to prevent TTS from reading spelling separately
    let spokenText = text
      // 1. Remove URLs (TTS spells them out character by character)
      .replace(/https?:\/\/[^\s]+/g, ' [Link omitted] ')
      // 2. Remove code blocks (TTS spells out syntax)
      .replace(/```[\s\S]*?```/g, ' [Code omitted] ')
      // 3. Remove markdown formatting and weird punctuation
      .replace(/[*#_~`"“”]/g, ' ')
      // 4. Split CamelCase words (e.g. "JavaScript" -> "Java Script") so TTS reads them as words, not letters
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      // 5. Handle ALL CAPS. TTS spells out all-caps words (like "HELLO" -> H-E-L-L-O).
      // We lowercase words with 4+ uppercase letters so they are spoken normally,
      // but we leave 2-3 letter words (API, CPU, RAM) uppercase so they are correctly spelled out.
      .replace(/\b[A-Z]{4,}\b/g, match => match.toLowerCase())
      // 6. Fix specific tech words that often get spelled out or mispronounced
      .replace(/\bGUI\b/gi, 'gooey')
      .replace(/\bSQL\b/gi, 'sequel')
      .replace(/\bJSON\b/gi, 'jay sawn')
      // 7. Your custom name pronunciation
      .replace(/\baryan\b/gi, 'AH-ryun');
    const utter = new SpeechSynthesisUtterance(spokenText);
    pickVoiceForLang(currentLang);
    if (selectedVoice) utter.voice = selectedVoice;
    utter.lang = currentLang;
    utter.rate = 1.0;
    utter.pitch = 0.95;
    utter.volume = 1;
    if (onStatusCallback) onStatusCallback('speaking');
    utter.onend = () => {
      if (onStatusCallback) onStatusCallback('idle');
      if (callback) callback();
      pausedForSpeech = false;
      if (shouldResumeHandsFree && handsFreeMode) {
        setTimeout(() => startRecognition(false), 500);
      }
    };
    utter.onerror = () => {
      if (onStatusCallback) onStatusCallback('idle');
      if (callback) callback();
      pausedForSpeech = false;
      if (shouldResumeHandsFree && handsFreeMode) {
        setTimeout(() => startRecognition(false), 500);
      }
    };
    synth.speak(utter);
  }

  function onResult(cb) { onResultCallback = cb; }
  function onStatus(cb) { onStatusCallback = cb; }
  function isSupported() { return supported; }
  function isHandsFree() { return handsFreeMode; }

  // Restore saved language
  let savedLang = null;
  try { savedLang = localStorage.getItem('jarvis_lang'); } catch (e) {
    console.warn('Could not read saved language preference:', e);
  }
  if (savedLang && LANGUAGES[savedLang]) currentLang = savedLang;

  return { init, startListening, startHandsFree, stopListening, resumeHandsFree, pauseHandsFreeForCommand, speak, onResult, onStatus, setLanguage, getLanguage, getLanguages, getLanguageName, isSupported, isHandsFree, get isListening() { return isListening; } };
})();
