const { readFileSync, writeFileSync } = require('node:fs')
const { createRequire } = require('node:module')
const { dirname, join } = require('node:path')

const expo = createRequire(require.resolve('expo/package.json'))
const expoMetro = createRequire(expo.resolve('@expo/metro/package.json'))

function patch(packageJson, relativePath, original, replacement) {
  const file = join(dirname(packageJson), relativePath)
  const source = readFileSync(file, 'utf8')
  if (source.includes(replacement)) return
  if (source.split(original).length !== 2) {
    throw new Error(`Review the Hama Expo SDK 54 compatibility patch for ${relativePath}`)
  }
  writeFileSync(file, source.replace(original, replacement))
}

// SDK 54 pipes into tar 7. tar 8 consumes an async iterable and returns a promise.
// Keep hashing the original bytes and preserve Expo's template entry handling.
patch(
  expo.resolve('@expo/cli/package.json'),
  'build/src/utils/npm.js',
  `    const transformStream = new (_stream()).PassThrough();
    transformStream.on('data', (chunk)=>{
        hash.update(chunk);
    });
    await pipeline(stream, transformStream, (0, _tar().extract)({
        cwd,
        filter,
        onentry: (0, _createFileTransform.createEntryResolver)(name),
        strip: strip ?? 1
    }, fileList));`,
  `    const input = (async function* () {
        for await (const chunk of stream) {
            hash.update(chunk);
            yield chunk;
        }
    })();
    await (0, _tar().extract)({
        input,
        cwd,
        filter,
        onentry: (0, _createFileTransform.createEntryResolver)(name),
        strip: strip ?? 1
    }, fileList);`
)

// image-size 2 accepts bytes. Metro 0.83.3 still passes a path for ordinary assets.
patch(
  expoMetro.resolve('metro/package.json'),
  'src/Assets.js',
  `  const isImageInput = assetInfo.files[0].includes(".zip/")
    ? _fs.default.readFileSync(assetInfo.files[0])
    : assetInfo.files[0];
  const dimensions = isImage ? (0, _imageSize.default)(isImageInput) : null;`,
  `  const dimensions = isImage
    ? (0, _imageSize.default)(await _fs.default.promises.readFile(assetInfo.files[0]))
    : null;`
)
