# Salar Dev AI

A 2D side-scrolling action-platformer built with plain HTML5 canvas and packaged for Android with Capacitor.
Pick one of four heroes, beat 99 rivals for 99 Marks, then take on the final boss, **Salar Dev**.

## How it plays

| | Touch (Android) | Keyboard / mouse |
|---|---|---|
| Move | on-screen ◀ ▶ | `A` `D` or arrow keys |
| Jump | **JUMP** button | `W`, `Up` or `Space` |
| Punch | **PUNCH** button | `J`, `Z` or left-click |

- Punch rivals or land on their heads (stomp) to win **+1 Mark**. Touching a rival costs 1 Mark.
- At **99 Marks** the sky shifts, the **SALAR DEV** health bar appears and the boss enters.
- Salar Dev fires `-1` orbs. Each hit costs you 1 Mark. Punch an orb to block it. Rivals keep trickling in so you can win Marks back.
- Punch him (1 damage) or stomp him (2 damage). When his bar is empty you get the 100th Mark, he flips to the turned-away pose and the **VICTORY! 100/100 MARKS** screen appears.

## Run it in a browser (quickest check)

```bash
npm start            # serves ./www at http://localhost:8080
```

Open <http://localhost:8080>. Opening `www/index.html` directly from disk will not work, because browsers block pixel access to local files.
The game removes the sprite backgrounds in code, so it needs to be served over http (the Android app does this automatically).

## Build the APK

### Option A: on your computer

You need: **Node 20+**, **JDK 21**, and the **Android SDK** (installing Android Studio gives you both the SDK and a JDK 21 in its `jbr` folder).

```bash
npm install
npm run apk          # -> SalarDevAI-debug.apk in this folder
```

`npm run apk` runs these steps for you (you can also run them by hand):

```bash
npx cap add android            # only the first time, creates ./android
node scripts/setup-android.mjs # landscape lock, fullscreen, icon, splash, then `npx cap sync android`
cd android
./gradlew assembleDebug        # Windows: gradlew.bat assembleDebug
# APK: android/app/build/outputs/apk/debug/app-debug.apk
```

The first build downloads Gradle and Android build tools, so give it a few minutes.
If the SDK is not found, set `ANDROID_HOME` (for example `export ANDROID_HOME=$HOME/Android/Sdk`).

Install on a phone: copy `SalarDevAI-debug.apk` over (WhatsApp, Drive, USB...) and open it, allowing "install unknown apps" when asked.
Or with a cable and USB debugging on: `adb install -r SalarDevAI-debug.apk`.
The debug APK is signed with Android's debug key, which is fine for sharing with friends.

### Option B: no Android setup, build it on GitHub

1. Create a new GitHub repository and push this folder to it.
2. Open the repository's **Actions** tab, choose **Build Android APK**, and click **Run workflow**.
3. When it finishes (about 5-10 minutes), download the **SalarDevAI-debug-apk** artifact and unzip it to get the `.apk`.

The workflow lives in `.github/workflows/build-apk.yml`.

### Release APK (optional)

```bash
npm run apk:release            # -> SalarDevAI-release-unsigned.apk
keytool -genkey -v -keystore salar-release.jks -alias salar -keyalg RSA -keysize 2048 -validity 10000
$ANDROID_HOME/build-tools/<version>/zipalign -p 4 SalarDevAI-release-unsigned.apk aligned.apk
$ANDROID_HOME/build-tools/<version>/apksigner sign --ks salar-release.jks --out SalarDevAI-release.apk aligned.apk
```

Keep `salar-release.jks` safe. You need the same key for every future update.

## Project layout

```
www/                 the whole game (served as-is inside the Android WebView)
  index.html  style.css  game.js
  assets/sheets/     the 4 character sheets (Taha, Faizan, Huzaifa, Konain)
  assets/photos/     the 3 cut-out photos (rival, boss, boss defeated)
resources/android-res/   launcher icon + splash screens copied into the Android project
scripts/setup-android.mjs  creates/patches ./android (landscape, fullscreen, icon) and syncs www
scripts/build-apk.mjs      one-command APK build
capacitor.config.json      app id com.friends.salardevai, web dir www
.github/workflows/build-apk.yml  cloud build
```

## How the sprites are cut out

At startup `game.js` crops regions from each character sheet and removes the background on offscreen canvases (a flood fill from the image border, so white clothes inside the character are kept). Everything is baked once, then just drawn each frame.

| From each sheet | Used for |
|---|---|
| big standing figure | character-select card |
| square face box (bottom right) | HUD portrait frame |
| 3 mini sprites (bottom left) | idle, walk, punch animation |

The black backgrounds on the three photos are removed the same way. The crop rectangles are in the `HEROES` table at the top of `game.js`. If you swap in a new sheet with a different layout, adjust the rectangles there.

## Tuning

At the top of `www/game.js`:

- `BOSS_MAX_HP` (default 14): boss health. A punch does 1, a stomp does 2.
- `CONTACT_PENALTY` (default 1): Marks lost when a rival or the boss touches you. Set to `0` for a gentler game.
- `MOVE_SPEED`, `JUMP_V`, `GRAV`: how the hero feels.

## Troubleshooting

- **"JDK 21 required"**: Capacitor 7 builds with Java 21. Install it, or set `JAVA_HOME` to Android Studio's `jbr` folder.
- **"SDK not found"**: install Android Studio or the command-line tools and set `ANDROID_HOME`.
- **Loading screen shows a "browsers block pixel access" message**: you opened the file from disk. Use `npm start` instead.
- **Changed something in `www/`**: run `npm run apk` again (it re-syncs the files into the Android project).
