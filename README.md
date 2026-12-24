# Aura 🎧✨
**An AI DJ and companion that reads your mood (from your face, your voice and your words), talks back in real time, plays music to match, and keeps you close to family.**

<!-- DEMO GIF: record 15–20s (say "Hey Aura", show the mood camera picking a song), save as docs/demo.gif, then uncomment the line below -->
<!-- <p align="center"><img src="docs/demo.gif" alt="Aura demo" width="720"></p> -->

![React](https://img.shields.io/badge/React-20232A?style=flat-square&logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white)
![PyTorch](https://img.shields.io/badge/PyTorch-EE4C2C?style=flat-square&logo=pytorch&logoColor=white)
![Gemini Live](https://img.shields.io/badge/Gemini_Live-8E75B2?style=flat-square&logo=googlegemini&logoColor=white)
![ONNX](https://img.shields.io/badge/ONNX_Runtime-005CED?style=flat-square&logo=onnx&logoColor=white)
![MediaPipe](https://img.shields.io/badge/MediaPipe-0097A7?style=flat-square&logo=google&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-5A0FC8?style=flat-square&logo=pwa&logoColor=white)
![Tests](https://img.shields.io/badge/tests-253_pytest_%2B_76_vitest-brightgreen?style=flat-square)

---

## 💡 Why Aura?
Music apps make you search. Aura just *notices*. Say "Hey Aura, I'm tired", or doodle a sad face, and Aura picks the right song, announces it like a radio DJ, and remembers what you like. It is built for people who feel low or alone, like a student who just moved to a new city: **Home Mode** brings family voices, stories and a one-tap call home into the same app. One link works on phone and laptop, and every user gets their own private Aura.

---

## ✨ Features

**🎙️ Talk to it, like Alexa**
- **One power button**: tap ⏻ and Aura starts the conversation herself (with the optional mood camera on, she looks at your face first). 🔇 mutes her voice at any moment (music and text continue)
- **"Hey Aura" wake word**: custom openWakeWord model, plus a small **personal model trained on your own voice** in ~3 s (logistic regression on wake-word embeddings)
- **Real-time voice conversation** with **Gemini Live** over WebSockets (16 kHz mic in, 24 kHz voice out, adaptive jitter buffer), any language
- **Commands first**: "Mummy ko call karo", "play Kesariya", "read Mom's message", "open Home Mode", volume, sleep timer
- **ChatGPT-like chat box**: full text answers to everyday questions, text-only by default; naming a song plays *that* song (best title match, no random covers)
- **Hybrid speech-to-text**: Groq Whisper in the cloud, local `faster-whisper` as fallback
- **Voice fallbacks**: Sarvam AI (bulbul:v3), Gemini TTS, then the browser voice. If Gemini chat is busy, Groq gpt-oss answers

**🤝 It behaves like a friend**
- **Keeps your stories**: tell her about people in your life; she remembers and connects the dots later, always as a hunch with a reason, never as a fact
- **WhatsApp messages** (your choice): the Aura app for Android hears new ones, on any phone you can paste one. She tells you who wrote, what she thinks, and drafts a reply that *you* send. OTPs are never saved; everything is deleted after 7 days
- **Web search** for a specific incident, prices, scores or recommendations, with sources (Groq gpt-oss + browser search)
- **Knows when to be quiet**: Do Not Disturb (30 min to "until I turn it off", by button, voice or notification) releases the microphone, and on a silent or vibrating phone "Hey Aura" only leaves a notification
- **Reminders**: "remind me to call Mom at 8", every day too; the Android app rings them with the app closed
- **Your language, your voice**: 15 language choices (Telugu, Malayalam, Tamil, Kannada, Bangla...) for talk, stories, songs and the mic, 30 voices, and a separate story voice
- **One voice everywhere**: Gemini Live also reads chat replies, DJ lines and briefings, starting in ~1.2 s

**😊 It reads your mood, with my own models**
- **Own face-emotion model**: ResNet-18 trained on FER2013 + FER+ labels, int8 ONNX (11 MB, ~38 ms/face) in the browser. Test set: **82.4%** accuracy (pretrained FER+: 80.1%), sad recall 47% → **65%**
- **Own music-mood model**: small CNN on log-mel spectrograms, trained on DEAM (Creative Commons songs). It *listens to a song playing nearby* for 10 s and plays music with the same vibe (**71.6%** on held-out songs vs 36% baseline). Log-mel is re-implemented in TypeScript and matches Python to 7 decimals
- **Learns your expressions** (optional): show your normal, happy, sad, angry, tired and surprised face once; small changes are then read against your own face, on the device
- **Knows you by face**: on-device face recognition (128-number embeddings, nothing leaves the phone), family faces only with recorded consent
- **Hand gestures, air-writing, shake-to-skip, emoji, mood ring, doodle, camera OCR** (Gemini Vision)

**🎵 It plays the right music**
- **Search any song or artist** and play it, with a queue, previous / next, seek bar, favourites and recently played
- **YouTube picks the next song**: after the song (or playlist) you chose, YouTube's own Mix continues, without using search quota. Mood journey, party mode and a changed camera mood still pick by mood
- **Asks before playing**: mentioning a mood never starts a song; she offers, and plays only after you ask or say yes
- Mood-matched YouTube songs (2–8 min, no repeats, 6 h cache to save quota)
- **Mood journey**: songs move the mood step by step (e.g. Feel it → Calm → Hope → Smile → Joy)
- **Party mode**: reads up to 8 faces + a dance meter from the camera, and the next song follows the room's vibe
- **Liked songs, artists and mood pages**: a playlist of your liked songs, artists you pick or that earn points as you listen, 12 moods with 4 playlists each, and recommendations that say why
- **Mood history graph**: day-by-day happy / calm / low (SVG, colour-blind checked, table view)
- **AI DJ** announces each song

**🧠 It remembers you**
- **Memory Engine**: structured facts in SQLite + conversation summaries with Gemini embeddings, hybrid search (embeddings + FTS5, reciprocal rank fusion), background summarizer, proactive check-ins ("How did the interview go?")
- Memory page: add / edit / forget facts, download all your data, forget everything, delete account

**🏠 Home Mode, family and routine**
- Family voice notes ("Mom sent a new message: listen or read?"), original stories, encouragement lines, "on this day" facts from Wikipedia (fact-checked retelling)
- One-command calls with a 3-second countdown, WhatsApp, "haven't talked in N days" reminders, `.vcf` import
- Familiar voice: a few lines in a cloned family voice (IndicF5 notebook), **only with that person's recorded consent**, with an on/off switch
- **Morning / Night mode**: weather, plan, news, family clip, music; recap, sleep timer, do-not-disturb, dim theme. Starts by time zone or by button

**🛡️ Safety and privacy built in**
- Crisis messages never get music: a helpline card with tap-to-call **Tele-MANAS 14416** and **112**, even if Gemini is down (keyword backup in English / Hinglish / Hindi)
- Per-user data isolation, consent records, honest privacy notes, per-user daily API limits, signup limits, offline page with helplines

**📱 Shareable web app**
- Installable **PWA** (manifest, service worker, offline page), phone + laptop layouts checked automatically (`npm run ui:check`)
- Public signup (name + privacy note) or owner access code; Google sign-in supported

---

## 🧠 How it works
```
 Browser (React + TypeScript)                          Backend (FastAPI)
 ───────────────────────────                           ─────────────────
 Mic ─► PCM worklet ────── WebSocket /ws/live ───────► Gemini Live bridge ──► Gemini Live API
 Camera ─► own ResNet-18 (ONNX) ─┐                       │  tools: play_song, call, read note, news, journey…
 Song nearby ─► log-mel ─► own CNN ┼─► mood ─► /api/chat ─► brain.py ──► Gemini (hedged fallback chain)
 Hands ─► MediaPipe ─────────────┘                       music.py ──► YouTube Data API (cached)
 Face ─► face-api (on device) ─► "who is it"             tts.py ──► Sarvam AI ─► Gemini TTS ─► browser
 "Hey Aura" ─────────── WebSocket ─────────────────────► wake.py ──► openWakeWord + personal model
                                                         memory.py / recall.py ──► SQLite + embeddings
```

---

## 🛠️ Tech stack
| Layer | Tools |
|---|---|
| Frontend | React 19, TypeScript, Vite, Web Audio (AudioWorklet), PWA service worker |
| On-device AI | ONNX Runtime Web (own face-emotion + music-mood models), MediaPipe Tasks Vision, face-api |
| Model training | PyTorch, torchvision, NumPy, SciPy (CPU), exported to int8 ONNX |
| Backend | FastAPI, WebSockets, Uvicorn, httpx, scikit-learn |
| AI services | Gemini Live, Gemini (chat, vision, TTS, embeddings), Sarvam AI TTS, Groq Whisper, faster-whisper, openWakeWord |
| Data | SQLite (per-user facts, sessions, plays, contacts, notes) + FTS5 |
| APIs | YouTube Data API v3, Open-Meteo, Google News RSS, Wikipedia |
| Testing | pytest (253), vitest (76), puppeteer layout checks |

---

## 📁 Project structure
```
aura/
├── backend/            # FastAPI: main, live, brain, music, tts, memory, recall, daily, home,
│                       #   journey, news, voicenotes, wake, users, quota, safety … + tests/
├── frontend/
│   ├── src/components/ # LiveMode, AuraChat, MoodCamera, MusicPlayer, HomeMode, PartyMode, MoodHistory…
│   ├── src/lib/        # liveClient, wakeClient, emotionModel, melFeatures, musicMood, faceId, party…
│   └── public/models/  # aura-emotion-v1.int8.onnx, aura-music-mood.onnx, FER+ backup, face-api
├── training/
│   ├── face_emotion/   # own face-emotion model (prepare / train / export / evaluate)
│   └── music_mood/     # own music-mood model on DEAM
├── colab/              # IndicF5 voice-clip notebook (consent only)
└── start-live.ps1      # one HTTPS link from the laptop (Cloudflare tunnel)
```

---

## 🗺️ Roadmap
- [x] Mood-based music + AI DJ voice
- [x] Real-time voice mode (Gemini Live) + "Hey Aura" wake word + own-voice training
- [x] Memory Engine (facts + embeddings + hybrid search)
- [x] Home Mode, Morning / Night mode, fun inputs, call family
- [x] Train my own face-emotion model and swap it in
- [x] Own music-mood model, mood journey, party mode, mood graph
- [x] Mobile-friendly PWA, multi-user, public signup with limits
- [ ] Test on many real phones and real people
- [x] Permanent public hosting (AWS server in Mumbai)
- [ ] Streaming chat replies

## 👨‍💻 Author
**Manas Mishra** · B.Tech Electrical Engineering (EV), RGIPT · [GitHub](https://github.com/23ev3016-byte)

---

# 🔧 Developer guide

## Run it locally

**Needs:** Python 3.12 and Node 20+.

### 1. Backend (FastAPI, port 8000)
```powershell
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env      # then fill in GEMINI_API_KEY and YOUTUBE_API_KEY
uvicorn main:app --reload --port 8000
```
Check that it is up: http://localhost:8000/api/health

### 2. Frontend (React + Vite, port 5173)
```powershell
cd frontend
npm install
npm run dev
```
Open http://localhost:5173 and allow the camera and microphone.

To point the frontend at another backend address, copy `frontend/.env.example` to `frontend/.env.local` and set `VITE_API_URL`. Also add the frontend's address to `ALLOWED_ORIGINS` in `backend/.env`.

## Go live on a cloud server

Aura runs on a small Ubuntu 24.04 server (AWS `t4g.small`, 2 GB RAM): systemd keeps the backend running, and Caddy gets the HTTPS certificate.

1. Open ports 80 and 443 to everyone, and 22 (SSH) only to your own IP. Point a domain at the server.
2. On the server: `sudo bash setup-server.sh aura.example.com` (from `deploy/`).
3. Copy `backend/.env` to `/opt/aura/backend/.env` over SSH (owner `aura`, mode 600). Copy openWakeWord's `embedding_model.onnx`, `melspectrogram.onnx` and `silero_vad.onnx` into its `resources/models` folder in the venv: the package does not include them.
4. From the laptop, now and after every change: `git push`, then `powershell -ExecutionPolicy Bypass -File deploy\push.ps1`.

Logs: `sudo journalctl -u aura -f`. The daily database backup is on the same server, so also keep a copy somewhere else.

## Go live from a laptop (phone + laptop, one HTTPS link)

Aura can be opened from any phone or laptop through a free Cloudflare quick tunnel. The app and all data stay on your laptop; the tunnel only carries the traffic, over HTTPS (needed for the mic and camera on phones).

**Fixed link:** if ngrok is logged in (`ngrok config add-authtoken ...`), the script uses it and the link never changes. Free plan: 1 GB data and 20,000 requests a month, and a one-time "Visit Site" page. `-Cloudflare` forces the changing Cloudflare link.

**Needs:** `cloudflared` (`winget install Cloudflare.cloudflared`) and `ACCESS_CODE` set in `backend/.env`. The script refuses to start without it, because otherwise anyone with the link could open your memories and contacts.

```powershell
powershell -ExecutionPolicy Bypass -File start-live.ps1     # builds the frontend, starts backend + tunnel, prints the link
powershell -ExecutionPolicy Bypass -File stop-live.ps1      # stops both
powershell -ExecutionPolicy Bypass -File restart-backend.ps1 # backend only (after code / .env / build:live changes); the link stays the same
```

**Start by itself (needs ngrok logged in):**

```powershell
powershell -ExecutionPolicy Bypass -File autostart.ps1          # Aura starts at every Windows login, and right now
powershell -ExecutionPolicy Bypass -File autostart.ps1 -Remove  # turn it off
```

A Windows task runs `aura-watchdog.ps1`, which starts the backend and ngrok again if either one stops. `stop-live.ps1` stops it until the next login. It serves the last frontend build. Log: `backend/data/live/watchdog.log`. A sleeping or switched-off laptop still means the link is offline.

- The link (`https://<random>.trycloudflare.com`) is copied to the clipboard and saved in `backend/data/live/url.txt`. Logs are in the same folder.
- Open it on the phone, type the access code once. The login lasts 30 days on that device. Five wrong codes lock that IP for 15 minutes.
- The backend serves the built frontend itself (`npm run build:live`), so there is one address and no CORS setup.
- Honest limits: the link works only while the laptop is on and awake, and it changes every time the script starts. A fixed address needs a Cloudflare account (named tunnel) or a cloud host.

## Android app ("Hey Aura" when closed, WhatsApp messages, one-tap calls)

`android/` is a small native app: Aura's web page plus what a web page can't do. It hears WhatsApp notifications (single chats only, after you allow it), places calls, and receives Share.

- Build: `powershell -ExecutionPolicy Bypass -File android\build-apk.ps1` (needs Android Studio). It makes two versions with the same key: **full** (`/aura.apk`) reads WhatsApp notifications, **lite** (`/aura-lite.apk`) does not. Share `<your link>/get.html`: it has the lite download and iPhone steps.
- Install: in India, Play Protect blocks this APK from a browser (it reads notifications). Use USB instead: turn on USB debugging, then `adb install -r frontend/public/aura.apk`. Elsewhere, open the link on the phone, allow the install, open Aura, then More → Messages → **Connect WhatsApp**. If the switch is greyed out: Settings → Apps → Aura → ⋮ → **Allow restricted settings**.
- The address is `auraUrl` in `android/gradle.properties`. Raise `versionCode` in `android/app/build.gradle` for every new version.
- **"Hey Aura" with the app closed or the phone locked:** More → **Listen for "Hey Aura"** (off by default). The wake word runs on the phone (openWakeWord models with ONNX Runtime, `WakeDetector.java`), so no sound leaves it until the name is heard. Then `LiveCall.java` talks to `/ws/live?bg=1`. Songs, drafts and screens wait in a notification, because Android does not let a closed app open them. After a phone restart Android needs one tap to turn the microphone back on. Anyone near the phone can wake her, even when it is locked.
- **Tell me new messages** (same place, full version): she reads new WhatsApp messages aloud with the app closed. Not at night, not when the phone is silent or in Do Not Disturb, at most once a minute.
- Detector test against the Python scores: `WAKE_WAVS=<folder with wavs and expect.txt> gradle testFullDebugUnitTest`.
- **Back up `android/keystore/`** (never in git). Without that key, phones refuse the update.
- Manual test: a WhatsApp message shows a banner within a minute; an OTP message does not; Disconnect stops it.

## Backups and account recovery

- The backend copies `aura.db` once a day to `backend/data/backups` and keeps 7 (`BACKUP_DIR` moves them). Same disk as the live data, and voice note files are not included.
- **Backup outside the server:** `powershell -ExecutionPolicy Bypass -File deploy\pull-backup.ps1` brings the database, voice notes and "Hey Aura" voice models to `%USERPROFILE%\AuraBackups`, opens the copy to check it, and removes copies older than 7 days. `-Schedule` runs it every day at 21:00 (or when the laptop is next on), `-Remove` stops that. Result in `backup.log`; a message appears if nothing worked for 3 days. It needs SSH, so it fails when your IP is not the one allowed in the AWS Security Group. The login key (`secret.key`) is included, so people stay signed in after a restore on the same address. `.env` is not: set the API keys again on a new server. The files hold every user's private data and are not encrypted: keep them out of git and cloud drives.
- To restore that copy: stop Aura (`sudo systemctl stop aura`), unpack the `.tgz` into `backend/data`, delete any `aura.db-wal` / `aura.db-shm`, `sudo chown -R aura:aura` the folder, start Aura.
- To restore: stop the backend, copy the backup over `backend/data/aura.db`, start again.
- More → Account → **Get a recovery code** opens the same Aura on another phone or browser ("Already have an Aura?" on the first screen). Only a hash is stored.

## Aura's voice (Sarvam AI)

Put `SARVAM_API_KEY` (free signup credits at https://dashboard.sarvam.ai → API Keys) in `backend/.env`, and optionally `SARVAM_SPEAKER` (priya, neha, kavya, ishita, shreya, simran, ritu, pooja, suhani, tanya...). Chat replies, "Now playing" lines, briefings and Home Mode reading then use Sarvam's Indian voice. Without a key, or if Sarvam fails, Aura uses Gemini TTS and then the browser voice. Live conversation keeps Gemini Live's own voice. Restart the backend after changing `.env`.

## Face emotion model

Aura reads the mood from the camera in the browser (the video never leaves the device). Since Step 8 it uses its own model, trained in [training/face_emotion/](training/face_emotion/README.md): 82.4% on the FER+ test set (the old model got 80.1%), and much better at sad, angry and fear. If the new model cannot load, the old FER+ model takes over by itself. The mood card shows which model is running (🧠).

The mood camera shows three moods: **😊 Bright, 😌 Calm, 😔 Low** (85.5% right on the test photos; calm 91%, bright 88%, low 76%). "Low" can be sad, worried or upset; Aura asks instead of guessing.

**🎯 Set my normal face** (Home → Mood camera): some people look sad or stern even when they are fine. Relax your face for 10 seconds and Aura reads *changes* from it. This is not training: three numbers are stored on that device only, no photo. Redo or remove it any time. How the numbers were chosen: `training/face_emotion/evaluate_moods.py`.

## Music mood model

**🎨 Fun → 🎧 Gaana suno:** Aura listens for 10 seconds to a song playing nearby, tells its vibe (🥺 dheema/udaas, 😌 shaant, 😄 tez/khush), and plays songs with the same vibe. It is Aura's own small model, trained in [training/music_mood/](training/music_mood/README.md) on DEAM (Creative Commons songs). On 271 test songs it gets 71.6% right from 10 seconds (guessing gets 36%). The audio stays on the device. Honest limit: it can't tell "calm" from "tense", only slow ↔ calm ↔ upbeat.

## Login and multiple users

Aura runs in one of three modes:

- **Local mode** (default, `GOOGLE_CLIENT_ID` and `ACCESS_CODE` empty): one user and no login. The app works as it always has on your laptop.
- **Code mode** (`ACCESS_CODE` set): an access-code screen first, then the owner's account. Meant for the live link above.
- **Public signup** (`PUBLIC_SIGNUP=1`, together with code or Google mode): anyone who opens the link types a name, reads a short privacy note (what goes to Gemini, Groq and YouTube, where data is kept, that Aura is not a therapist), ticks "theek hai" and gets their own separate Aura. The owner logs in with "Owner? Code se login".
  - Each new user has daily limits so one person cannot use up the owner's API keys (chat 150, mic 150, voice 120, Live 30, photo 30, Home Mode 60, new YouTube searches 25; change with `QUOTA_*` in `.env`). The owner has no limits. A crisis message still gets the helpline when the chat limit is used up.
  - Abuse guards: 5 new accounts per network per day (`SIGNUP_PER_IP`), 200 users in total (`MAX_USERS`), 6 people listening for "Hey Aura" at once (`MAX_WAKE_STREAMS`; the ⚡ button always works).
  - A signup without Google is tied to that phone/browser (a 1-year token). Clearing the browser data loses the account.
  - "Yaadein" tab → 🗑️ **Account delete karo** removes every row of that user in every table, their voice-note files and wake-word model.
  - Things that stay owner-only for now: making a cloned family voice (needs the Colab notebook), and the wake-word model file.
- **Google mode** (`GOOGLE_CLIENT_ID` set): everyone signs in with Google, and each person gets separate memories, songs, contacts, voice notes and conversations. One user can never see another user's data.

To turn on Google mode:
1. In Google Cloud Console, go to **APIs & Services → Credentials → Create credentials → OAuth client ID** and choose **Web application**.
2. Under **Authorized JavaScript origins**, add `http://localhost:5173` (and later your deployed frontend address).
3. In `backend/.env`, set `GOOGLE_CLIENT_ID=<the client id>` and `OWNER_EMAIL=<your Google email>`.
   The owner's account receives all data saved before multi-user support was added.
4. Restart the backend. The app now shows a "Sign in with Google" screen.

When the backend starts for the first time after this update, it adds a `user_id` to every table and gives all old data to the owner (user #1). Take a backup of `backend/data/aura.db` before that first start.

## Tests

```powershell
cd backend
pip install -r requirements-dev.txt
.venv\Scripts\python -m pytest -q
```
The tests use their own temporary database and never call Gemini, YouTube or Groq.

Frontend logic tests (shared camera, shake, 🤙 gesture, air-written home words), no browser or camera needed:

```powershell
cd frontend
npm test
```

## Features you can try

> **20 Dec: the app is now in English** (Velvet theme, shorter text). Tabs: **Home · Talk · Play · Family · Memories** (old names: Live, Fun, Apne log, Yaadein; links like `#live`, `#fun`, `#log`, `#yaadein` still work). Aura replies in English by default and switches to Hindi / Hinglish / any language when you speak it. Some older checklist lines below still quote the old Hinglish button labels; the buttons are in the same place with an English name (e.g. "Gaana suno" → "Hear a song", "Aura Live chalu karo" → "Start Aura", "Sab bhool jao" → "Forget everything").

| Where | Try this |
|---|---|
| 🎙️ Aura Live | Tap **Aura Live chalu karo**, then say "Hey Aura" (or tap **⚡ Abhi jagao**), and talk in any language. |
| 🎙️ Aura Live → 🎯 | **"Hey Aura" ko apni aawaz sikhao:** record 8× "Hey Aura" and 4 normal lines; a small personal model is made on the backend (recordings are not kept). Switch it off or delete it any time. |
| 🎙️ Aura Live → chat box | **Backup voice and text:** type, or tap 🎤 to speak. This uses Groq Whisper and Gemini chat, so it works even when Live is down. |
| 🏠 Home → ⏻ | **Turn on Aura**, like a Bluetooth speaker: she starts talking by herself at once. If you turned on the optional mood camera (More → Mood camera), she looks at your face for ~2 s first (no face → hello after ~9 s). While she is on and asleep, she speaks up again if your mood clearly changes (at least 5 minutes after the last talk, never in do-not-disturb hours). **🔊 Mute** on every screen silences her at once; or say "chup ho jao" / "ab bolo". |
| 🏠 Home | Mood camera, the daily plan, and the 🌅 Good morning / 🌙 Good night briefings. |
| 🏡 Home Mode | For when you miss home. Tap the **🏡 Home Mode** tile, show the 🤙 "call me" hand sign (gestures on), air-write **ghar / home / maa**, or just tell Aura "ghar ki yaad aa rahi hai". Inside: 🎙️ a family voice note, 📖 a new story read aloud, 💪 one hausla line, 🌍 something new from "on this day" on Wikipedia (with the source link), 📞 one-tap call home, 🎵 songs. |
| 🎨 Play → 🎧 Gaana suno | Let a song play near the phone and tap **🎧 Gaana suno**: after 10 s Aura shows its vibe and starts a song with the same vibe. Nothing is recorded or sent. |
| 🎨 Play | Emoji, colours, doodles, photo OCR (lyrics or playlists) with **📸 Camera se padho** for live capture, air-writing, hand gestures, and 📳 shake the phone for the next song. One camera stream is shared by everything; the mood camera has an on/off switch. |
| 👨‍👩‍👦 Family | Contacts (.vcf import), call or WhatsApp card, family voice notes, AI voice clips (labelled). AI clips need a recorded **🤝 Ijaazat (consent)** from that person first; a switch turns them off any time, and **🚫 Ijaazat wapas** deletes them. |
| 🏠 Home → 🎉 Party mode | Point the camera at your friends: an emoji over every face, the group mood, a 💃 dance meter, and songs that follow the vibe (dance, feel-good, chill, uplift). Tap a vibe (also sing-along, retro) to choose yourself. Or tell Aura "party hai". Nothing from the camera leaves the phone. |
| 🏠 Home → 🌈 Mood safar | Pick how you feel now and where you want to go (khushi, sukoon / neend, focus, josh). Songs change step by step, e.g. Dard → Sukoon → Ummeed → Muskaan → Khushi, with a progress bar on every tab. Or say "dheere dheere mood theek karo" / "neend ke liye sukoon wale gaane" to Aura. |
| 🏠 Home → 📰 Khabrein | Real headlines from Google News: pick a topic (Aaj, Desh, Duniya, Khel, Tech, Bollywood...), switch हिं / EN, tap a headline for the full story, or 🔊 Suno to hear the top 3. Or just ask Aura "aaj ki khabar sunao" / "cricket ki news" in Live or the chat box. When your mood looks low, sad and violent headlines are hidden. |
| 🧠 Memories → 🙂 Chehra pehchaan | Add your face (and family, with their yes) so Aura greets you by name on the mood camera and shows names in Party mode. Only numbers, only on this device; delete any time. |
| 🧠 Memories → 📈 Mood ka safar | A graph of how your mood went day by day (7 / 14 / 30 days): 😊 khush, 😌 shaant, 😔 bhaari moments, counted from songs and chats whose mood was known. Hover or tab onto a day for its numbers; **🔢 Table** shows the same data as a table. |
| 🧠 Memories | What Aura remembers. Add, edit or delete facts, download all your data as JSON, or tap **Sab bhool jao** to wipe memories and history. |

## Safety

If a message sounds like a crisis (self-harm, danger), Aura does not play music. It answers with care and shows a card with one-tap calls to **Tele-MANAS 14416** (free, 24x7) and **Emergency 112**. This happens in Live, in the chat box and in the fun inputs.

## Manual test checklist (stability pass)

- [ ] Backend starts with `uvicorn main:app`, and `/api/health` returns `ok`.
- [ ] Set `WAKE_MODEL` to a missing file. The backend still starts, and Live shows "Wake word model nahi mila · ⚡ Abhi jagao dabao".
- [ ] Talk tab → chat box: type "kuch sad gaane bajao". Aura replies in text (aloud only with 🔊 Voice on) and a song plays.
- [ ] Talk tab → chat box: tap 🎤, speak, tap ⏹. The words are transcribed and the answer is spoken aloud.
- [ ] A crisis message in the chat box shows the helpline card on every tab, and no song plays.
- [ ] Turn the internet off, then send a chat. The app shows an error message instead of crashing.
- [ ] `npm run build` passes.

### Morning / Night (Step 3)
- [ ] Home → ⚙️ Routine: set the morning time 2 minutes from now, tick ⏰ auto-start, Save, and click anywhere on the page. When the time comes, the briefing starts by itself.
- [ ] Same, but switch to another tab. A browser notification appears, and clicking it starts the briefing.
- [ ] Do not tap the page after loading it. At the set time a card appears ("⏰ Briefing ka time ho gaya"), and nothing plays by itself.
- [ ] Remove `GEMINI_API_KEY` (so Live fails), then tap 🌅 Good morning. The 🛟 fallback speaks the briefing, then the family clip plays, then a song.
- [ ] 🌙 fallback: the speech is followed by the clip, then sleep music, with the 😴 timer at 30 min.
- [ ] DND hours in ⚙️ Routine change when the 🔕 label and the dim night theme appear.

### Voice polish (Step 6)
- [ ] Chat box: send 3 messages; replies come in a few seconds (backend log shows `[brain] 🧠 <model> <secs>`), even when a model is busy (log shows a 503 and another model answers).
- [ ] Turn off the internet / remove `GEMINI_API_KEY`, type "I want to kill myself": the helpline card shows and no music plays.
- [ ] Ask Aura something in Tamil or Bengali in the chat box with TTS failing (remove `GEMINI_API_KEY` after the reply): the browser voice reads it in that language if the device has the voice.
- [ ] Talk tab → 🎯 → record 8 + 4 → ✨ Model banao: a result line appears, Live (sleeping) shows "🎯 tumhari aawaz", and saying "Hey Aura" wakes it. While recording, saying "Hey Aura" does not wake Aura.
- [ ] 🎯 switch ⚪ Band → the "🎯" label goes away; 🗑️ deletes the model (file gone from `backend/data/wake/`).

### Fun inputs (Step 5)
- [ ] Play → 📷 Photo → 📸 Camera se padho: on a phone the rear camera opens; hold a lyrics page, tap 📸 Photo lo, then ✨ Aura ko dikhao.
- [ ] Deny camera permission: the mood camera and OCR show a clear message, and chat / voice still work.
- [ ] Mood camera + ✋ gestures + ☝️ air-writing on at the same time: only one camera light, all three work (try on a phone too).
- [ ] Open 📸 Camera se padho while gestures are on (phone): the view flips to the rear camera, and back to the front after ✕.
- [ ] Home → 📷 Camera band karo: the camera light goes off (if nothing else uses it), and the choice stays after reload.
- [ ] Play → ✋ Gestures → 📳 Phone hilao (phone only; iPhone asks permission): shake 2–3 times → next song, and the header shows 📳.

### Home Mode (Step 4)
- [ ] Home → 🏡 Home Mode opens a full screen; ✕ or Esc closes it and stops any speech.
- [ ] 📖 Kahani: a story appears and is read aloud in parts; ⏹ Bolna roko stops it.
- [ ] 💪 Hausla and 🌍 Kuch naya jaano are read aloud; the fact shows a Wikipedia link. With the internet off, an offline fact or story appears instead of an error.
- [ ] 🎙️ Apno ki aawaz plays a real note first; 🔁 Koi aur gives another. With no notes it says how to add one.
- [ ] 📞 Ghar call karo lists contacts with Call / WhatsApp buttons (on a phone, Call opens the dialer).
- [ ] Play → ✋ gestures on → 🤙 (thumb + little finger out, others folded) for 1 sec opens Home Mode. 🤟 still means party.
- [ ] Play → ✍️ air-write "ghar" opens Home Mode.
- [ ] Chat box or Live: "ghar ki yaad aa rahi hai, home mode khol do" opens it.
- [ ] Family → AI aawaz: without consent, AI clips show "⏸ Band" and Aura never plays them; importing a zip is refused. Record consent → they play; switch ⚪ Band → they stop again; 🚫 Ijaazat wapas deletes that person's AI clips only.
- [ ] While Home Mode is open, a helpline or call card still shows on top.

### Memory Engine (Step 2)
- [ ] Send a chat, wait more than 10 minutes without typing, then open 🧠 Memories → Purani baatcheet. A summary appears (the backend log shows `[recall] 💾`).
- [ ] Send a chat, restart the backend straight away, and wait 10 minutes. The summary still appears.
- [ ] Memories → ➕ Khud jodo adds a fact, ✏️ edits it, and Aura uses the change in the next chat.
- [ ] ⬇️ Apna data download karo saves a JSON file that holds only your own data.
- [ ] 🧹 Sab bhool jao asks twice, then clears facts, conversations and favourites. Contacts and voice notes stay.

## Manual test checklist (Step 7: phone and laptop layout)

Automatic check first (backend and `npm run dev` running, Chrome or Edge installed):

```
cd frontend
npm run ui:check            # opens every tab at phone size (390 px)
UI_SHOTS=shots npm run ui:check   # also saves phone + laptop screenshots
```

Every tab should show ✅ (nothing sticks out to the side). Then by hand:

- [ ] Phone (or Chrome DevTools → phone view): all 5 tabs fit in one row (icon + short name), no sideways scrolling on any tab.
- [ ] Play → Emoji: the emoji grid wraps to fit the screen.
- [ ] Memories: long lists show 4 items, "▼ Aur dikhao" shows the rest, "▲ Kam dikhao" folds them again.
- [ ] Open the Play tab, then Live, then press the phone/browser Back button: you return to Fun. A link ending in `#fun` opens the Play tab directly.
- [ ] The music dock at the bottom does not cover the last item of a page (scroll to the end).
- [ ] iPhone with a notch / home bar: the dock sits above the home bar.
- [ ] Laptop: tabs show full names with the tagline under "Aura"; Home tiles in one row of five.
- [ ] Keyboard: Tab key moves through buttons with a visible ring.

## Manual test checklist (voice commands, messages, tour)

- [ ] New user on the public link: after "Mera Aura shuru karo" a 4-card tour appears once; "Tour chhodo" closes it and it does not come back on reload.
- [ ] Family: add Mummy with relation Mother. In Live say "Hey Aura, Mummy ko call karo" (or type it in the chat box). On a phone: "… ko call laga rahi hoon 3, 2, 1" then the dialer opens; ✕ stops it. If the dialer does not open, the card shows a 📞 button.
- [ ] Ask to call someone who is not saved: Aura says the number is not saved (no fake "calling").
- [ ] Record a voice note from someone. Home shows "🔔 Aapke parivaar se … ka naya message aaya hai". 📖 Padho speaks and shows the exact words; ▶ Suno plays the recording.
- [ ] In Live: "Mummy ka message padho" → Aura reads the words (and they appear on screen with 📖); "Mummy ka message sunao" → the recording plays.

## Manual test checklist (mood history graph)

- [ ] Memories: "📈 Mood ka safar" shows 4 tiles (days with Aura, top mood, % khush, heavy days), a legend and one stacked bar per day; the last day is "Today".
- [ ] Hover a bar (laptop) or Tab onto it (keyboard): a box beside the bar shows that day's khush / shaant / bhaari counts.
- [ ] 7 din / 14 din / 30 din change the range; 🔢 Table shows the same numbers as rows.
- [ ] New user with no plays or chats: a short "Abhi koi data nahi" note, no empty chart.
- [ ] Phone (390 px): nothing sticks out sideways (`npm run ui:check`).

## Manual test checklist (friend, messages, web search, voice)

- [ ] Tell Aura a story about a friend. Next day ask about that friend: she remembers. Memories shows it under "Stories about people".
- [ ] More → Messages: paste a message → Aura gives her view in the chat.
- [ ] Android: connect MacroDroid with the shown steps. A new WhatsApp message shows a banner within a minute; with Aura on she says it herself (not in do-not-disturb).
- [ ] Send yourself "123456 is your OTP": it never appears in Aura.
- [ ] "Puneet ko likh do ki..." → a card; Open in WhatsApp opens the chat with the text, and nothing is sent until you press send.
- [ ] Ask about a specific incident: a real answer with source names.
- [ ] 🎤 question in chat: the reply is in the same voice as Aura Live.

## Manual test checklist (Hey Aura when the app is closed)

- [ ] More → Listen for "Hey Aura" → Turn on. A quiet notification stays on top.
- [ ] Lock the phone, say "Hey Aura", wait for the beep, ask something: she answers.
- [ ] "Kesariya bajao" with the phone locked → a notification; tap it and the song plays in Aura.
- [ ] "Mummy ko call karo" → the call starts after a few seconds. **Stop** in the notification cancels it.
- [ ] Swipe Aura away from recent apps: "Hey Aura" still works. (Xiaomi: Battery → No restrictions, Autostart on.)
- [ ] Turn off in the notification: the green microphone dot goes away.
- [ ] Leave it on for a day and note the battery use and how often she wakes by mistake.

## Manual test checklist (quiet Aura, reminders, languages, playlists, my expressions)

- [ ] Home → Do not disturb → 1 hour, close the app, say "Hey Aura": nothing happens and the green microphone dot is off. Turn it off: she hears you again.
- [ ] Put the phone on vibrate, say "Hey Aura": no sound, only a "Did you call me?" notification.
- [ ] "Remind me to drink water in 2 minutes", close the app: the notification comes on time. Restart the phone before a reminder: it still comes.
- [ ] More → Language → Telugu or Malayalam: Aura answers in it, and 🎤 writes your words in the right script.
- [ ] More → voices: listen to a few, pick one for Aura and one for stories, then Home Mode → A story.
- [ ] Heart a few songs → Library → Liked songs → play all. Pick an artist → Home shows songs by them under "Recommended for you".
- [ ] Search → a mood → a playlist → play → next.
- [ ] More → Mood camera → teach your expressions, then make a small smile, a small frown, a tired face.

## Manual test checklist (sing to find, taste, quiet Aura)
- [ ] Home → 🎤 next to search → sing a line of a song you know → right song plays in a few seconds.
- [ ] Hum without words → an honest "couldn't catch that one".
- [ ] "Hey Aura, main ek gaana gaata hoon, dhoondo" → she says one line, the recorder opens.
- [ ] Finish a few songs of one singer → Library → Your taste shows the counts; next day Home shows "Because you play ...".
- [ ] Play a song → Home Mode → A story → the song stops and stays stopped. Voice off → the story is only shown.
- [ ] Next song → Aura says nothing. More → "Announce every song: on" → she says the name.
- [ ] "Hey Aura": "yeh gaana like karo", "pichla gaana", "neon rang karo", "aaj ke din kya hua tha", "Aura off".

## Manual test checklist (search, player, tabs, permission)

- [ ] New user: no camera permission is asked anywhere until More → Mood camera → Turn on camera.
- [ ] Search → "Kesariya" → tap a result: that song plays. ⏭ gives a different song, not another version of the same one. ⏮ goes back.
- [ ] Tap the player: full screen with seek bar, heart, sleep timer. The heart adds the song to Library → Favourites.
- [ ] Say or type "aaj party wala mood hai": Aura talks and offers, **no song starts**. Then "haan laga do": a song starts.
- [ ] "news dikhao", "library kholo", "Arijit Singh ke gaane dikhao": the right page opens.
- [ ] At night (dim theme) the player and tabs stay at the bottom of the screen while scrolling.

## Manual test checklist (power button, mute, chat memory)

- [ ] Home → ⏻: allow mic and camera; within ~5 s Aura starts talking on her own, and her words show under the button.
- [ ] Tap 🔊 Mute while she is speaking: silent at once, a playing song continues, text still appears. Tap again: her voice is back.
- [ ] Say "Aura, chup ho jao": the button turns red (🔇 Muted). "Ab bolo" turns her voice back on.
- [ ] Camera off (the default) → ⏻: she says hello right away. Camera on but no face → after ~9 s.
- [ ] Tap ⏻ again: Aura is off and does not speak by herself.
- [ ] Chat box: "Paneer recipe batao", then "isme kitna time lagega?" → she answers about the paneer.
- [ ] Chat box 🎤: the answer is spoken; a typed message gets text only.

## Manual test checklist (3 moods, normal face)

- [ ] Home → Mood camera: bars show Bright / Calm / Low; smile → Bright.
- [ ] 🎯 Set my normal face: relax for 10 s → "Got it"; your relaxed face now reads Calm, and a clear sad or happy face still changes it.
- [ ] Smile during the 10 s → it asks you to relax and try again. Look away → the percentage waits. A second person in view → it waits.
- [ ] Remove, or Memories → Forget everything, clears it.

## Manual test checklist (news)

- [ ] Home: 📰 Khabrein shows 6 headlines with source and "x ghante pehle"; topic chips change them; हिं / EN switches language; a headline opens the story in a new tab.
- [ ] 🔊 Suno reads the top 3; ⏹ Roko stops.
- [ ] Chat box: "aaj ki khabar sunao" → Aura reads 3 real headlines and a 📰 card appears with links. "cricket ki news" → cricket headlines.
- [ ] Live: "Hey Aura, khabar sunao" → Aura tells 3 in short lines and the same card appears.
- [ ] Sad face on the mood camera → Home shows "💛 ... dukh wali khabrein chhupa di hain" and no death/accident headlines.
- [ ] No internet: "Abhi khabrein nahi mil paayi", nothing crashes.

## Manual test checklist (install as an app)

- [ ] Android Chrome, public link: Home shows "📲 Aura ko app ki tarah rakho" → Install → an Aura icon appears on the home screen and opens full screen.
- [ ] iPhone Safari: the card says Kaise? → "Share → Add to Home Screen"; the icon is the Aura orb.
- [ ] Long-press the icon (Android): shortcuts Aura Live and Family.
- [ ] Turn on airplane mode and open Aura: the offline page shows with 📞 14416 and 🚨 112 buttons.
- [ ] ✕ on the card hides it for good on that phone.

## Manual test checklist (mood journey)

- [ ] Home → 🌈 Mood safar: pick 😢 Udaas and 😊 Khushi → Safar shuru. Aura says the intro, the bar shows 💧 Dard highlighted, the player label says "🌈 💧 Dard (1/5)".
- [ ] When the song ends (or ⏭), the next stage starts with its own line; after the last one the bar says "✨ Safar poora!".
- [ ] ✕ Roko stops the journey; the current song keeps playing.
- [ ] Chat: "bahut udaas hoon, dheere dheere mood theek karo" → a journey to Khushi starts. "neend nahi aa rahi" → journey to Neend.
- [ ] Asking for a specific song in the middle stops the journey.

## Manual test checklist (party mode)

- [ ] Home → 🎉 Party mode: the camera starts, each face gets an emoji, "N log dikh rahe" and 😄/🙂/😢 counts update.
- [ ] Everyone smiling and still → Feel-good; everyone dancing → the dance meter rises and the vibe turns Dance; confetti when it is high.
- [ ] The playing song is not cut when the vibe changes; the next song follows the new vibe. "⏭ Is vibe ka agla" plays one now.
- [ ] Tap a vibe chip → "✋ tumne chuni", camera no longer changes it; "📷 Auto wapas" turns it back on.
- [ ] Deny the camera: a clear message, vibe chips still work, music plays.
- [ ] Chat: "aaj dosto ke saath party hai" opens Party mode.

## Manual test checklist (face recognition)

- [ ] Memories → 🙂 Chehra pehchaan → ➕ Mera chehra jodo → 📸 5 jhalak lo: progress 1/5 … 5/5, then "🙋 Name (tum)" in the list.
- [ ] Two people in front of the camera while adding → "Ek se zyada chehre" and it does not save.
- [ ] ➕ Kisi apne ko jodo: the button stays off until a name is typed and the consent box is ticked.
- [ ] Home mood camera: within ~5 s "👋 Name" badge and a one-time "Namaste" card. Someone not added → no name.
- [ ] Party mode: added people get their name under the emoji.
- [ ] 🗑️ removes one person; "Sab bhool jao" and account delete remove all faces on this device.
- [ ] Open Aura on another phone: no faces there (they never leave the device).

## Manual test checklist (music mood: 🎧 Gaana suno)

- [ ] Play → 🎧 Gaana suno → tap the button: the mic permission is asked (only once), "Sun rahi hoon… 10s" counts down and the level bar moves.
- [ ] A clearly slow or sad song → 🥺 Dheema; a dance song → 😄 Tez; then a matching song starts in the player and Aura replies.
- [ ] Silence → "Kuch sunai nahi diya" and no song.
- [ ] Mic blocked → a clear "Mic ki ijaazat nahi mili" message; the rest of the app still works.
- [ ] Phone (390 px): nothing sticks out sideways (`npm run ui:check`).
