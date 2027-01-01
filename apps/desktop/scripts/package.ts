/**
 * Builds the app and its packages into release/, and checks them: `node scripts/package.ts [mac] [win] [linux] [linux-arm64]`. Without
 * a name, those for this system: a Mac makes the first three. Then version.txt and checksums.txt, which the updater reads.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { join, relative } from 'node:path'
import { Arch, Platform, build as pack } from 'electron-builder'
import { getRawHeader, extractFile, listPackage } from '@electron/asar'
import { codeName } from '@tgcs/core/updates/release.ts'
import { packCode } from '../src/main/code.ts'
import { codeFiles, copyNative, markShell, run, version, type NativeSystem } from './build.ts'

const root = join(import.meta.dirname, '..')
const release = join(root, 'release')
/** Windows and Linux are made for x64, and Linux for ARM, as a Raspberry Pi is; a Mac package for the Mac's own kind. `folder` is electron-builder's name. */
const made = {
  mac: { platform: 'darwin', arch: process.arch === 'arm64' ? 'arm64' : 'x64', target: Platform.MAC, folder: process.arch === 'arm64' ? 'mac-arm64' : 'mac', program: 'TitanGCS.app/Contents/MacOS/TitanGCS' },
  win: { platform: 'win32', arch: 'x64', target: Platform.WINDOWS, folder: 'win-unpacked', program: 'TitanGCS.exe' },
  linux: { platform: 'linux', arch: 'x64', target: Platform.LINUX, folder: 'linux-unpacked', program: 'titangcs' },
  'linux-arm64': { platform: 'linux', arch: 'arm64', target: Platform.LINUX, folder: 'linux-arm64-unpacked', program: 'titangcs' },
} as const
type System = keyof typeof made
const all: System[] = process.platform === 'darwin' ? ['mac', 'win', 'linux'] : process.platform === 'win32' ? ['win'] : [process.arch === 'arm64' ? 'linux-arm64' : 'linux']
// --no-tests: the packages only, without starting the one for this system (CI)
const noTests = process.argv.includes('--no-tests')
const asked = process.argv.slice(2).filter((a) => a !== '--' && a !== '--no-tests') as System[]
for (const a of asked) if (!(a in made)) throw new Error(`${Object.keys(made).join(', ')}, not ${a}`)
const systems = asked.length ? asked : all

const files = async (dir: string): Promise<string[]> => (await readdir(dir, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name))
const starts = async (file: string): Promise<Buffer> => {
  const parts: Buffer[] = []
  for await (const part of createReadStream(file, { end: 1023 })) parts.push(part as Buffer)
  return Buffer.concat(parts)
}
/** "win32-x64", from the file's own header: PE, Mach-O or ELF. Undefined when it is no program. */
async function systemOf(file: string): Promise<string | undefined> {
  const b = await starts(file)
  if (b.length < 64) return undefined
  if (b.readUInt16BE(0) === 0x4d5a) {
    const pe = b.readUInt32LE(0x3c)
    if (pe + 6 > b.length) return undefined
    return { 0x8664: 'win32-x64', 0xaa64: 'win32-arm64', 0x14c: 'win32-ia32' }[b.readUInt16LE(pe + 4)] ?? 'win32-?'
  }
  if (b.readUInt32BE(0) === 0xcafebabe) return 'darwin-universal'
  if (b.readUInt32LE(0) === 0xfeedfacf) return b.readUInt32LE(4) === 0x0100000c ? 'darwin-arm64' : 'darwin-x64'
  if (b.readUInt32BE(0) === 0x7f454c46) return b.readUInt16LE(18) === 62 ? 'linux-x64' : b.readUInt16LE(18) === 183 ? 'linux-arm64' : 'linux-?'
  return undefined
}
/** A Raspberry Pi 5's memory comes in pages of 16 KB: a program that is laid out for smaller ones doesn't load there. */
async function fitsPages(file: string): Promise<boolean> {
  const b = await starts(file), [at, size, count] = [Number(b.readBigUInt64LE(32)), b.readUInt16LE(54), b.readUInt16LE(56)]
  return Array.from({ length: count }, (_, i) => at + i * size).every((h) => b.readUInt32LE(h) !== 1 || b.readBigUInt64LE(h + 48) >= 16384n)
}

/** What would fail only on the other computer: a program for the wrong one, a file left out, a path of this one. */
async function check(system: System): Promise<string[]> {
  const { platform, arch, folder } = made[system]
  const unpacked = join(release, folder)
  const resources = system === 'mac' ? join(unpacked, 'TitanGCS.app', 'Contents', 'Resources') : join(unpacked, 'resources')
  const wrong: string[] = []
  let programs = 0
  for (const f of await files(unpacked)) {
    const is = await systemOf(f)
    if (!is) continue
    programs++
    const fine = is === `${platform}-${arch}` || (platform === 'darwin' && is === 'darwin-universal')
      || (platform === 'win32' && is === 'win32-ia32' && /elevate\.exe$/.test(f)) // electron-builder's helper, made so for every system
    if (!fine) wrong.push(`${relative(unpacked, f)} is for ${is}`)
    if (is === 'linux-arm64' && !(await fitsPages(f))) wrong.push(`${relative(unpacked, f)} doesn't load on a Raspberry Pi 5`)
  }
  const native = await systemOf(join(resources, 'app.asar.unpacked', 'dist', 'native', `serialport-${platform}-${arch}.node`)).catch(() => undefined)
  if (!native) wrong.push('serialport has no native part')
  const asar = join(resources, 'app.asar')
  getRawHeader(asar)
  // asar's own names, with the system's separators, are what it reads a file by; ours have forward slashes, to compare
  const listed = listPackage(asar, { isPack: false }).map((own) => ({ own: own.replace(/^[\\/]/, ''), name: own.replaceAll('\\', '/').replace(/^\//, '') }))
  const inside = listed.map((f) => f.name)
  for (const f of ['package.json', 'dist/start.mjs', 'dist/start.json', 'dist/main.mjs', 'dist/linkhost.mjs', 'dist/services.mjs', 'dist/preload.cjs', 'dist/renderer/index.html']) if (!inside.includes(f)) wrong.push(`app.asar has no ${f}`)
  if (inside.some((f) => f.startsWith('node_modules/') || f.endsWith('.map') || f.includes('.builds') || f.includes('.cache'))) wrong.push('app.asar has files that are not shipped')
  for (const { own, name } of listed.filter((x) => /\.(mjs|cjs|js|html|css|json)$/.test(x.name))) {
    const text = extractFile(asar, own).toString('utf8')
    for (const here of [root, homedir()]) if (text.includes(here)) wrong.push(`${name} has a path of this computer, ${here}`)
  }
  if (!(await stat(join(resources, 'sitl', 'default_params', 'copter.parm')).catch(() => undefined))) wrong.push('SITL\'s parameter files are missing')
  console.log(`${system}: ${programs} programs, all for ${platform}-${arch}; ${inside.length} files in app.asar${wrong.length ? `\n  ${wrong.join('\n  ')}` : ', as they should be'}`)
  return wrong
}

await rm(release, { recursive: true, force: true })
await mkdir(release, { recursive: true })
await run()
const shell = await markShell()
const problems: string[] = []
// the Windows installer says what it installs, with the build's number: resources/installer.nsh
process.env['TGCS_FULL_VERSION'] = version
for (const system of systems) {
  const { platform, arch, target } = made[system]
  await copyNative([`${platform}-${arch}` as NativeSystem])
  await pack({ projectDir: root, config: 'electron-builder.yml', publish: 'never', targets: target.createTarget(null, Arch[arch]) })
  const code = join(release, codeName(version, platform, arch, shell))
  await writeFile(code, await packCode(await codeFiles()))
  problems.push(...(await check(system)))
}
await writeFile(join(release, 'version.txt'), `${version}\n`)
const sums: string[] = []
for (const name of (await readdir(release)).filter((n) => /\.(dmg|zip|exe|AppImage|deb|br)$/.test(n)).sort()) {
  const hash = createHash('sha256')
  for await (const part of createReadStream(join(release, name))) hash.update(part as Buffer)
  sums.push(`${hash.digest('hex')}  ${name}`)
}
/** What changed since the release before, as the updater reads it. TP .github/scripts/release-notes.sh */
const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
let changes = `TitanGCS ${version}\n`
try {
  const before = git('describe', '--tags', '--abbrev=0', 'HEAD^')
  const all = git('log', '--reverse', '--no-merges', '--format=* %s (%h)', `${before}..HEAD`).split('\n').filter(Boolean)
  changes += all.length ? `\nChanges since ${before}.\n\nTitanGCS\n${all.slice(0, 200).join('\n')}\n${all.length > 200 ? `* ...and ${all.length - 200} more\n` : ''}` : `\nNo new commits since ${before}.\n`
} catch {
  // not a git checkout, or no release yet
}
await writeFile(join(release, 'ChangeLog.txt'), changes)
await writeFile(join(release, 'checksums.txt'), `${sums.join('\n')}\n`)
console.log(sums.join('\n'))
await copyNative()
// the package made for this system is started and driven, hidden
const here = systems.find((s) => made[s].platform === process.platform && (made[s].arch === process.arch || s === 'win'))
if (here && !noTests) {
  const tests = spawnSync(process.execPath, [createRequire(import.meta.url).resolve('@playwright/test/cli'), 'test', 'tests/packaged.spec.ts', 'tests/connections.spec.ts'], { cwd: root, stdio: 'inherit', env: { ...process.env, TGCS_APP: join(release, made[here].folder, made[here].program) } })
  if (tests.status !== 0) problems.push('The packaged app failed its tests')
}
if (problems.length) {
  console.error(problems.join('\n'))
  process.exit(1) // electron-builder sets an exit code of its own
}
