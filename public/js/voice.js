// ==================== VOICE ENGINE (MULTI-LANGUAGE) ====================
const VoiceEngine = (() => {
  let recognition = null;
  let synth = window.speechSynthesis;
  let isListening = false;
  let supported = true;
  let onResultCallback = null;
  let onStatusCallback = null;
  let selectedVoice = null;
  let currentLang = 'en-IN';
  let handsFreeMode = false;
  let pausedForSpeech = false;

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
      if (e.error !== 'no-speech' && e.error !== 'aborted') {
        console.error('Speech error:', e.error);
      }
      if (onStatusCallback) onStatusCallback('idle');
      if (handsFreeMode && !pausedForSpeech && e.error !== 'not-allowed') {
        setTimeout(() => startRecognition(true), 1000);
      }
    };

    // Load voices
    loadVoices();
    synth.onvoiceschanged = loadVoices;
    return true;
  }

  function loadVoices() {
    const voices = synth.getVoices();
    pickVoiceForLang(currentLang, voices);
  }

  function pickVoiceForLang(lang, voices) {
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
      localStorage.setItem('jarvis_lang', langCode);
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

  function startListening() {
    handsFreeMode = false;
    pausedForSpeech = false;
    return startRecognition(false);
  }

  function startHandsFree() {
    handsFreeMode = true;
    pausedForSpeech = false;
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
    synth.cancel();
    const shouldResumeHandsFree = handsFreeMode;
    if (handsFreeMode) {
      pausedForSpeech = true;
    }
    if (handsFreeMode && recognition && isListening) {
      recognition.abort();
      isListening = false;
    }
    // Clean text to prevent TTS from spelling out ALL CAPS words letter-by-letter
    let spokenText = text
      .replace(/[*#_`~]/g, '') // Remove markdown formatting
      .toLowerCase()           // Lowercase stops the TTS from treating words as acronyms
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
  const savedLang = localStorage.getItem('jarvis_lang');
  if (savedLang && LANGUAGES[savedLang]) currentLang = savedLang;

  return { init, startListening, startHandsFree, stopListening, pauseHandsFreeForCommand, speak, onResult, onStatus, setLanguage, getLanguage, getLanguages, getLanguageName, isSupported, isHandsFree, get isListening() { return isListening; } };
})();
