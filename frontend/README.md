# Aura — Frontend

React + TypeScript + Vite app for **[Aura](../README.md)**.

```bash
npm install
npm run dev      # http://localhost:5173 (expects the backend on port 8000)
npm run build    # type-check + production build
```

- `src/components/` — UI panels (LiveMode, MoodCamera, MusicPlayer, HomePanel, FunPanel, MemoryPage…)
- `src/lib/` — WebSocket clients (`liveClient`, `wakeClient`), on-device emotion model, MediaPipe hands
- `public/models/` — Aura's own face-emotion (`aura-emotion-v1.int8.onnx`) and music-mood (`aura-music-mood.onnx`) models, FER+ as backup, face-api for face ID
- `public/pcm-recorder-worklet.js` — streams 16 kHz mic audio to the backend

See the [main README](../README.md) for features, architecture and backend setup.
