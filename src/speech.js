// src/speech.js
// Lectura por voz accesible usando Web Speech API (sin dependencias externas).

export function isSpeechSupported() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function stopSpeaking() {
  if (isSpeechSupported()) {
    window.speechSynthesis.cancel();
  }
}

export function speakAlert(text, lang = 'es', onEnd = () => {}) {
  if (!isSpeechSupported()) {
    onEnd(false);
    return false;
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  // Spanish Peru voice works well for both Castellano and Quechua Wanka phonetic reading
  utterance.lang = lang === 'qu' ? 'es-PE' : 'es-PE';
  utterance.rate = 0.94;
  utterance.pitch = 1.0;
  utterance.onend = () => onEnd(true);
  utterance.onerror = () => onEnd(false);
  window.speechSynthesis.speak(utterance);
  return true;
}
