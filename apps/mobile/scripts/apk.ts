/**
 * The Android app's package: apps/mobile/release/TitanGCS-<version>-android.apk, with checksums.txt and version.txt as the desktop's have. The page is built, copied into the
 * Android project, and packed by Gradle. It is signed by the key that TGCS_KEYSTORE names (android/app/build.gradle); without one by this
 * computer's own debug key, and goes over no other computer's package.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..'), android = join(root, 'android'), release = join(root, 'release')
const run = (program: string, args: string[], cwd = root) => execFileSync(program, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' })

run('node', ['scripts/build.ts'])
run('node', ['node_modules/@capacitor/cli/bin/capacitor', 'sync', 'android'])
run(process.platform === 'win32' ? '.\\gradlew.bat' : './gradlew', ['assembleRelease', '--console=plain'], android)

const made = join(android, 'app/build/outputs/apk/release')
const { elements: [{ versionName, outputFile }] } = JSON.parse(readFileSync(join(made, 'output-metadata.json'), 'utf8')) as { elements: [{ versionName: string; outputFile: string }] }
const name = `TitanGCS-${versionName}-android.apk`
rmSync(release, { recursive: true, force: true })
mkdirSync(release)
cpSync(join(made, outputFile), join(release, name))
writeFileSync(join(release, 'checksums.txt'), `${createHash('sha256').update(readFileSync(join(release, name))).digest('hex')}  ${name}\n`)
writeFileSync(join(release, 'version.txt'), `${versionName}\n`)
console.log(`release/${name}`)
