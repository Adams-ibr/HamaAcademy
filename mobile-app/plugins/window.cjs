const { withAndroidManifest, withMainActivity, withMainApplication } = require('expo/config-plugins')

const insert = (source, anchor, text, after) => {
  if (!source.includes(anchor)) throw new Error(`Expected "${anchor}" in the Android template; check plugins/window.cjs.`)
  return source.replace(anchor, () => after ? anchor + text : text + anchor)
}

/**
 * Light dialogs and system bars on a phone in dark mode. userInterfaceStyle alone is applied when the activity is
 * already being created, which is too late for them.
 */
const light = config => withMainApplication(config, config => {
  const file = config.modResults
  if (!file.contents.includes('MODE_NIGHT_NO')) file.contents = insert(file.contents, 'super.onCreate()', `
    androidx.appcompat.app.AppCompatDelegate.setDefaultNightMode(androidx.appcompat.app.AppCompatDelegate.MODE_NIGHT_NO)`, true)
  return config
})

/**
 * Keeps everything above the keyboard. An edge-to-edge window is not resized for it, and React Native reports only
 * that it opens and closes, not that an open one changes height, as it does between letters and numbers.
 */
const keyboard = config => withMainActivity(config, config => {
  const file = config.modResults
  if (!file.contents.includes('Type.ime()')) file.contents = insert(file.contents, 'super.onCreate(null)', `
    val content = findViewById<android.view.View>(android.R.id.content)
    androidx.core.view.ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      view.setPadding(0, 0, 0, insets.getInsets(androidx.core.view.WindowInsetsCompat.Type.ime()).bottom)
      insets
    }`, true)
  return config
})

/** Hausa and English both read from left to right, also on a phone in Arabic. */
const leftToRight = config => withAndroidManifest(config, config => {
  config.modResults.manifest.application[0].$['android:supportsRtl'] = 'false'
  return config
})

module.exports = config => leftToRight(keyboard(light(config)))
