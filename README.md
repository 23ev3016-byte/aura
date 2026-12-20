# Aura ✨

Aura is a mood-aware AI music companion. It notices how you feel (face, voice, text, gestures and more), plays matching music, talks to you like a friend, remembers you, and helps you stay close to family.

The full brief, rules and current feature status are in [CLAUDE.md](CLAUDE.md).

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

## Features you can try

| Where | Try this |
|---|---|
| 🎙️ Aura Live | Tap **Aura Live chalu karo**, then say "Hey Aura" (or tap **⚡ Abhi jagao**), and talk in any language. |
| 🎙️ Aura Live → chat box | **Backup voice and text:** type, or tap 🎤 to speak. This uses Groq Whisper and Gemini chat, so it works even when Live is down. |
| 🏠 Home | Mood camera, the daily plan, and the 🌅 Good morning / 🌙 Good night briefings. |
| 🎨 Fun | Emoji, colours, doodles, photo OCR (lyrics or playlists), air-writing, hand gestures. |
| 👨‍👩‍👦 Apne log | Contacts (.vcf import), call or WhatsApp card, family voice notes, AI voice clips (labelled). |
| 🧠 Yaadein | What Aura remembers. Delete anything you want. |

## Safety

If a message sounds like a crisis (self-harm, danger), Aura does not play music. It answers with care and shows a card with one-tap calls to **Tele-MANAS 14416** (free, 24x7) and **Emergency 112**. This happens in Live, in the chat box and in the fun inputs.

## Manual test checklist (stability pass)

- [ ] Backend starts with `uvicorn main:app`, and `/api/health` returns `ok`.
- [ ] Set `WAKE_MODEL` to a missing file. The backend still starts, and Live shows "Wake word model nahi mila · ⚡ Abhi jagao dabao".
- [ ] Live tab → chat box: type "kuch sad gaane bajao". Aura replies out loud and a song plays.
- [ ] Live tab → chat box: tap 🎤, speak, tap ⏹. The words are transcribed and answered.
- [ ] A crisis message in the chat box shows the helpline card on every tab, and no song plays.
- [ ] Turn the internet off, then send a chat. The app shows an error message instead of crashing.
- [ ] `npm run build` passes.
