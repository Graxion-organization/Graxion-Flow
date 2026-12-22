import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

// English translations
const enTranslation = {
  nav: {
    dashboard: 'Dashboard',
    home: 'Home',
    liveinbox: 'Live Inbox',
    contactscrm: 'Contacts CRM',
    customers: 'Customers',
    leads: 'Leads',
    dealspipeline: 'Deals Pipeline',
    inbox: 'Inbox',
    aiagents: 'AI Agents',
    myaiteam: 'My AI Team',
    socialai: 'Social AI',
    socialhub: 'Social Hub',
    'socialauto-dm': 'Social Auto-DM',
    flowbuilder: 'Flow Builder',
    chatflows: 'Chat Flows',
    keywordtriggers: 'Keyword Triggers',
    'auto-replies': 'Auto-Replies',
    templates: 'Templates',
    broadcasts: 'Broadcasts',
    campaigns: 'Campaigns',
    analytics: 'Analytics',
    whatsappsetup: 'WhatsApp Setup',
    telegram: 'Telegram',
    botmanagement: 'Bot Management',
    formbot: 'Form Bot',
    integrations: 'Integrations',
    metaquality: 'Meta Quality',
    salespartner: 'Sales Partner',
    team: 'Team',
    adminlogs: 'Admin Logs',
    billing: 'Billing',
    settings: 'Settings'
  },
  header: {
    welcome: 'Welcome back',
    search: 'Search...',
    language: 'Language'
  }
};

// Hindi translations
const hiTranslation = {
  nav: {
    dashboard: 'डैशबोर्ड',
    home: 'होम',
    liveinbox: 'लाइव इनबॉक्स',
    contactscrm: 'संपर्क सीआरएम',
    customers: 'ग्राहक',
    leads: 'लीड्स',
    dealspipeline: 'डील्स पाइपलाइन',
    inbox: 'इनबॉक्स',
    aiagents: 'एआई एजेंट',
    myaiteam: 'मेरी एआई टीम',
    socialai: 'सोशल एआई',
    socialhub: 'सोशल हब',
    'socialauto-dm': 'सोशल ऑटो-डीएम',
    flowbuilder: 'फ्लो बिल्डर',
    chatflows: 'चैट फ्लो',
    keywordtriggers: 'कीवर्ड ट्रिगर',
    'auto-replies': 'ऑटो-रिप्लाई',
    templates: 'टेम्पलेट्स',
    broadcasts: 'प्रसारण',
    campaigns: 'अभियान',
    analytics: 'एनालिटिक्स',
    whatsappsetup: 'व्हाट्सएप सेटअप',
    telegram: 'टेलीग्राम',
    botmanagement: 'बॉट मैनेजमेंट',
    formbot: 'फॉर्म बॉट',
    integrations: 'एकीकरण',
    metaquality: 'मेटा क्वालिटी',
    salespartner: 'सेल्स पार्टनर',
    team: 'टीम',
    adminlogs: 'एडमिन लॉग्स',
    billing: 'बिलिंग',
    settings: 'सेटिंग्स'
  },
  header: {
    welcome: 'वापसी पर स्वागत है',
    search: 'खोजें...',
    language: 'भाषा'
  }
};

i18n
  .use(initReactI18next)
  .init({
    resources: {
      en: { translation: enTranslation },
      hi: { translation: hiTranslation }
    },
    lng: localStorage.getItem('language') || 'en', // default language
    fallbackLng: 'en',
    interpolation: {
      escapeValue: false // react already safes from xss
    }
  });

export default i18n;
