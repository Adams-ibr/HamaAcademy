const { withAppBuildGradle } = require('expo/config-plugins')

// Expo generates a debug-signed release by default. Only use that for local previews.
module.exports = config => withAppBuildGradle(config, config => {
  const gradle = config.modResults
  if (gradle.contents.includes('signingConfigs.hamaRelease')) return config
  const release = /signingConfig signingConfigs\.debug(?![\s\S]*signingConfig signingConfigs\.debug)/
  if (!release.test(gradle.contents) || !gradle.contents.includes('signingConfigs {')) {
    throw new Error('Unexpected Android signing configuration; check the Expo template.')
  }
  gradle.contents = gradle.contents.replace('signingConfigs {', `signingConfigs {
        if (System.getenv("KEYSTORE_PATH")) {
            hamaRelease {
                storeFile file(System.getenv("KEYSTORE_PATH"))
                storePassword System.getenv("KEYSTORE_PASSWORD")
                keyAlias System.getenv("KEY_ALIAS")
                keyPassword System.getenv("KEY_PASSWORD")
            }
        }`).replace(release, 'signingConfig System.getenv("KEYSTORE_PATH") ? signingConfigs.hamaRelease : signingConfigs.debug')
  return config
})
