import type { Language } from '../api/types';

export interface Translations {
  tagline: string;
  nav: {
    dashboard: string;
    routes: string;
    weather: string;
    shifts: string;
    safety: string;
    hazards: string;
    contacts: string;
    notifications: string;
    detections: string;
    settings: string;
  };
  risk: {
    low: string;
    moderate: string;
    high: string;
    unassessed: string;
    rideRisk: string;
    mainHazard: string;
  };
  common: {
    getStarted: string;
    loading: string;
    retry: string;
    cancel: string;
    save: string;
    close: string;
    delete: string;
    unavailable: string;
    selectZone: string;
    useMyLocation: string;
    logout: string;
    register: string;
  };
  safety: {
    areYouSafe: string;
    iAmSafe: string;
    startSession: string;
    pause: string;
    takeBreak: string;
    resume: string;
    endSession: string;
    sos: string;
  };
  voice: {
    getWarnings: string;
    playAudio: string;
    browserSpeech: string;
    parseHazard: string;
    confirmReport: string;
  };
}

export const TRANSLATIONS: Record<Language, Translations> = {
  en: {
    tagline: 'Ride Smarter. Stay Safer.',
    nav: {
      dashboard: 'Dashboard',
      routes: 'Route Planner',
      weather: 'Weather & Risk',
      shifts: 'Shift Planner',
      safety: 'Safety & Voice',
      hazards: 'Hazard Reports',
      contacts: 'Trusted Contacts',
      notifications: 'Notifications',
      detections: 'Detections',
      settings: 'Settings',
    },
    risk: {
      low: 'Low Risk',
      moderate: 'Moderate Risk',
      high: 'High Risk',
      unassessed: 'Unassessed',
      rideRisk: 'Ride Risk',
      mainHazard: 'Main Hazard',
    },
    common: {
      getStarted: 'Get Started',
      loading: 'Loading...',
      retry: 'Retry',
      cancel: 'Cancel',
      save: 'Save',
      close: 'Close',
      delete: 'Delete',
      unavailable: 'Data unavailable',
      selectZone: 'Select a zone',
      useMyLocation: 'Use My Location',
      logout: 'Sign Out',
      register: 'Register Rider',
    },
    safety: {
      areYouSafe: 'Are you safe?',
      iAmSafe: 'I AM SAFE',
      startSession: 'Start Safety Session',
      pause: 'Pause',
      takeBreak: 'Take Break',
      resume: 'Resume',
      endSession: 'End Session',
      sos: 'Raise Manual SOS',
    },
    voice: {
      getWarnings: 'Get Voice Warnings',
      playAudio: 'Play Audio',
      browserSpeech: 'Speak (Browser Fallback)',
      parseHazard: 'Analyze Description',
      confirmReport: 'Confirm & Submit Report',
    },
  },
  hi: {
    tagline: 'समझदारी से चलें। सुरक्षित रहें।',
    nav: {
      dashboard: 'डैशबोर्ड',
      routes: 'रूट प्लानर',
      weather: 'मौसम व जोखिम',
      shifts: 'शिफ्ट प्लानर',
      safety: 'सुरक्षा व वॉइस',
      hazards: 'खतरे की रिपोर्ट',
      contacts: 'भरोसेमंद संपर्क',
      notifications: 'सूचनाएं',
      detections: 'डिटेक्शन इवेंट्स',
      settings: 'सेटिंग्स',
    },
    risk: {
      low: 'कम जोखिम',
      moderate: 'मध्यम जोखिम',
      high: 'उच्च जोखिम',
      unassessed: 'मूल्यांकन नहीं',
      rideRisk: 'राइड जोखिम',
      mainHazard: 'मुख्य खतरा',
    },
    common: {
      getStarted: 'शुरू करें',
      loading: 'लोड हो रहा है...',
      retry: 'पुनः प्रयास करें',
      cancel: 'रद्द करें',
      save: 'सहेजें',
      close: 'बंद करें',
      delete: 'हटाएं',
      unavailable: 'डेटा उपलब्ध नहीं',
      selectZone: 'ज़ोन चुनें',
      useMyLocation: 'मेरी लोकेशन लें',
      logout: 'लॉग आउट',
      register: 'राइडर रजिस्टर करें',
    },
    safety: {
      areYouSafe: 'क्या आप सुरक्षित हैं?',
      iAmSafe: 'मैं सुरक्षित हूँ',
      startSession: 'सुरक्षा सत्र शुरू करें',
      pause: 'रोकें',
      takeBreak: 'ब्रेक लें',
      resume: 'फिर शुरू करें',
      endSession: 'सत्र समाप्त करें',
      sos: 'मैनुअल SOS भेजें',
    },
    voice: {
      getWarnings: 'वॉइस चेतावनी सुनें',
      playAudio: 'ऑडियो चलाएं',
      browserSpeech: 'ब्राउज़र से बोलें (फ़ॉलबैक)',
      parseHazard: 'विवरण जांचें',
      confirmReport: 'पुष्टि करें और भेजें',
    },
  },
};
