# Aura 🎧✨
**An AI DJ and companion that reads your mood — from your face, your voice and your words — talks back in real time, and plays music to match.**

<!-- DEMO GIF: record 15–20s (say "Hey Aura", show the mood camera picking a song), save as docs/demo.gif, then uncomment the line below -->
<!-- <p align="center"><img src="docs/demo.gif" alt="Aura demo" width="720"></p> -->

![React](https://img.shields.io/badge/React-20232A?style=flat-square&logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white)
![Gemini Live](https://img.shields.io/badge/Gemini_Live-8E75B2?style=flat-square&logo=googlegemini&logoColor=white)
![ONNX](https://img.shields.io/badge/ONNX_Runtime-005CED?style=flat-square&logo=onnx&logoColor=white)
![MediaPipe](https://img.shields.io/badge/MediaPipe-0097A7?style=flat-square&logo=google&logoColor=white)
![Status](https://img.shields.io/badge/status-active-brightgreen?style=flat-square)

---

## 💡 Why Aura?
Music apps make you search. Aura just *notices*. Smile at the camera, say "Hey Aura, I'm tired", or doodle a sad face — Aura picks the right song, announces it like a radio DJ, and remembers what you like. For people living away from home, **Home Mode** brings family voices, stories and reminders into the same app.

---

## ✨ Features

**🎙️ Talk to it — like Alexa**
- **"Hey Aura" wake word** — custom-trained openWakeWord model, auto-sleep when idle
- **Real-time voice conversation** over WebSockets with **Gemini Live** (streams 16 kHz mic audio in, 24 kHz voice out)
- Voice tools: play / pause / skip songs, change volume, remember facts, call a contact, search memory
- **Hybrid speech-to-text:** Groq Whisper (`whisper-large-v3-turbo`) in the cloud, local `faster-whisper` as fallback

**😊 It reads your mood**
- **Face emotion** in the browser with the FER+ ONNX model (runs on-device via `onnxruntime-web`)
- **Hand gestures & air-writing** with MediaPipe — write "sad" in the air with your finger
- **Fun inputs:** emoji, mood ring, doodle pad, photo/OCR — interpreted by Gemini Vision

**🎵 It plays the right music**
- Mood-based song search via **YouTube Data API v3** (2–8 min singles, no "nonstop" mixes)
- Avoids repeats, caches searches for 6 h to save API quota
- **AI DJ voice** announces each song (Gemini TTS)

**🧠 It remembers you**
- **Memory Engine:** structured facts in SQLite + conversation summaries with **Gemini embeddings** (768-dim) for hybrid search
- Memory page to view / forget anything, plus proactive check-ins

**🏠 Home Mode & daily routine**
- Contacts, call cards, reminders, `.vcf` import
- Stories, quotes and podcasts
- Family voice clips (IndicF5 voice-cloning notebook — used only with the speaker's permission)
- **Morning / Night mode:** weather (Open-Meteo), Hindi news headlines, day recap, sleep timer, do-not-disturb

**🛡️ Safety built in**
- Detects crisis messages, stops music, replies gently and shows the **Tele-MANAS helpline (14416)**
- Never stores passwords, OTPs, bank or ID numbers

---

## 🧠 How it works
```
 Browser (React + TypeScript)                       Backend (FastAPI)
 ───────────────────────────                        ─────────────────
 Mic ─► PCM worklet ───── WebSocket /ws/live ─────► Gemini Live bridge ──► Gemini Live API
 Camera ─► FER+ (ONNX) ─┐                            │   tool calls: play_song, remember, call…
 Hands ─► MediaPipe ────┼─► mood ──► /api/songs ───► music.py ──► YouTube Data API
 Doodle / photo ────────┘            /api/chat  ───► brain.py ──► Gemini (fallback chain)
 "Hey Aura" ─────────── WebSocket ─────────────────► wake.py  ──► openWakeWord
                                                     memory.py / recall.py ──► SQLite + embeddings
```

---

## 🛠️ Tech stack
| Layer | Tools |
|---|---|
| Frontend | React, TypeScript, Vite, Web Audio (AudioWorklet) |
| On-device AI | ONNX Runtime Web (FER+ emotion), MediaPipe Tasks Vision (hands) |
| Backend | FastAPI, WebSockets, Uvicorn, httpx |
| AI services | Gemini Live, Gemini (chat, vision, TTS, embeddings), Groq Whisper, faster-whisper, openWakeWord |
| Data | SQLite (facts, sessions, playlists) |
| APIs | YouTube Data API v3, Open-Meteo, Google News RSS |

---

## ⚡ Setup

**1. Backend**
```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate   |   Mac/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env        # then add your own keys
uvicorn main:app --reload --port 8000
```

**2. Frontend**
```bash
cd frontend
npm install
npm run dev                 # opens http://localhost:5173
```

**Keys you need** (all have free tiers): `GEMINI_API_KEY`, `YOUTUBE_API_KEY`, `GROQ_API_KEY` (optional — local Whisper is the fallback).

---

## 📁 Project structure
```
aura/
├── backend/
│   ├── main.py          # FastAPI app + REST routes
│   ├── live.py          # Gemini Live WebSocket bridge + voice tools
│   ├── brain.py         # chat brain with model fallback + safety flag
│   ├── wake.py          # "Hey Aura" wake word
│   ├── stt.py / tts.py  # speech-to-text / text-to-speech
│   ├── music.py         # YouTube mood search + picking
│   ├── memory.py        # facts, contacts, reminders (SQLite)
│   ├── recall.py        # conversation summaries + embedding search
│   ├── daily.py         # morning / night briefings
│   ├── fun.py           # doodle, air-writing, emoji inputs
│   ├── voicenotes.py    # family voice notes
│   └── models/hey_aura.onnx
├── frontend/
│   ├── src/components/  # LiveMode, MoodCamera, MusicPlayer, HomePanel, FunPanel…
│   ├── src/lib/         # liveClient, wakeClient, emotionModel, hands…
│   └── public/models/   # emotion-ferplus-8.onnx
└── colab/               # IndicF5 voice-clip notebook
```

---

## 🗺️ Roadmap
- [x] Mood-based music + AI DJ voice
- [x] Real-time voice mode (Gemini Live) + "Hey Aura" wake word
- [x] Memory Engine (facts + embeddings)
- [x] Home Mode, Morning / Night mode, fun inputs
- [ ] Train my own face-emotion model and swap it in
- [ ] Deploy a public demo
- [ ] Mobile-friendly PWA

## 👨‍💻 Author
**Manas Mishra** · B.Tech Electrical Engineering (EV), RGIPT · [GitHub](https://github.com/23ev3016-byte)
