import i18n, { type BackendModule } from 'i18next'
import { initReactI18next } from 'react-i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import { DEFAULT_LANGUAGE } from './languages'
import ha from './resources/ha'

const loaders: Record<string, () => Promise<{ default: object }>> = {
  en: () => import('./resources/en'),
  ig: () => import('./resources/ig'),
  pcm: () => import('./resources/pcm'),
  yo: () => import('./resources/yo')
}

const translations: BackendModule = {
  type: 'backend',
  init() {},
  read(language, _namespace, done) {
    if (!loaders[language]) return done(null, {})
    loaders[language]()
      .then(module => done(null, module.default))
      .catch(error => done(error, false))
  }
}

i18n.on('languageChanged', language => {
  document.documentElement.lang = language
})

void i18n
  .use(LanguageDetector)
  .use(translations)
  .use(initReactI18next)
  .init({
    resources: { ha: { translation: ha } },
    partialBundledLanguages: true,
    load: 'languageOnly',
    fallbackLng: DEFAULT_LANGUAGE,
    supportedLngs: ['en', 'ha', 'yo', 'ig', 'pcm'],
    nonExplicitSupportedLngs: true,
    detection: {
      order: ['localStorage'],
      caches: ['localStorage'],
      lookupLocalStorage: 'dha:lang'
    },
    interpolation: { escapeValue: false }
  })

export default i18n
