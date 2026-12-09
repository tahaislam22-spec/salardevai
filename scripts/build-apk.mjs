#!/usr/bin/env node
/**
 * One command APK build:   npm run apk            (debug, installable right away)
 *                          npm run apk:release    (unsigned release, see README to sign it)
 */
import { existsSync, copyFileSync, writeFileSync, readFileSync, chmodSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { spawnSync } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const p = (...a) => join(root, ...a);
const win = process.platform === 'win32';
const release = process.argv.includes('--release');
const fail = (msg) => { console.error(`\n✖ ${msg}\n`); process.exit(1); };

// --- Java 21 (required by Capacitor 7 / Android Gradle Plugin 8) -------------
{
  const r = spawnSync('java', ['-version'], { encoding: 'utf8', shell: win });
  const out = `${r.stderr || ''}${r.stdout || ''}`;
  const m = out.match(/version "(\d+)(?:\.(\d+))?/);
  if (r.status !== 0 || !m) fail('Java was not found. Install a JDK 21 (e.g. Temurin 21) and make sure `java` is on your PATH,\nor set JAVA_HOME to Android Studio\'s bundled JDK (the "jbr" folder).');
  const major = m[1] === '1' ? Number(m[2]) : Number(m[1]);
  if (major < 21) fail(`Java ${major} found, but JDK 21 or newer is required. Install JDK 21 (or point JAVA_HOME at Android Studio's "jbr" folder).`);
  console.log(`✔ Java ${major}`);
}

// --- Android SDK --------------------------------------------------------------
function findSdk() {
  const cands = [
    process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT,
    win && process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Android', 'Sdk'),
    join(homedir(), 'Library', 'Android', 'sdk'),
    join(homedir(), 'Android', 'Sdk'),
  ].filter(Boolean);
  return cands.find((c) => existsSync(join(c, 'platforms')) || existsSync(join(c, 'cmdline-tools')) || existsSync(join(c, 'platform-tools')));
}
const sdk = findSdk();
if (!sdk) fail('Android SDK not found.\nInstall Android Studio (it includes the SDK) or the command-line tools, then set ANDROID_HOME\n(e.g. export ANDROID_HOME=$HOME/Android/Sdk) and run this again.\nNo Android setup? Use the GitHub Actions workflow instead - see README.md.');
console.log(`✔ Android SDK: ${sdk}`);

// --- prepare project ----------------------------------------------------------
let r = spawnSync(process.execPath, [p('scripts', 'setup-android.mjs')], { cwd: root, stdio: 'inherit' });   // no shell: safe for paths with spaces
if (r.status !== 0) process.exit(r.status || 1);

const lp = p('android', 'local.properties');
if (!existsSync(lp) || !readFileSync(lp, 'utf8').includes('sdk.dir')) {
  writeFileSync(lp, `sdk.dir=${sdk.replace(/\\/g, '\\\\')}\n`);
}

// --- Gradle -------------------------------------------------------------------
if (!win) { try { chmodSync(p('android', 'gradlew'), 0o755); } catch (_) { /* zip tools sometimes drop the executable bit */ } }
const task = release ? 'assembleRelease' : 'assembleDebug';
console.log(`\n▶ Gradle ${task} (the first run downloads Gradle + Android build tools, so it can take a few minutes)`);
r = spawnSync(win ? 'gradlew.bat' : './gradlew', [task], { cwd: p('android'), stdio: 'inherit', shell: win });
if (r.status !== 0) fail(`Gradle failed (see the log above).`);

const built = release
  ? p('android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release-unsigned.apk')
  : p('android', 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
if (!existsSync(built)) fail(`Build finished but the APK was not found at ${built}`);
const dest = p(release ? 'SalarDevAI-release-unsigned.apk' : 'SalarDevAI-debug.apk');
copyFileSync(built, dest);
console.log(`\n✔ APK ready: ${dest}`);
if (release) console.log('  This release APK is UNSIGNED - sign it before installing (see README.md, "Release APK").');
else console.log('  Send this file to your friends, or install it with:  adb install -r SalarDevAI-debug.apk');
