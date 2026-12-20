# Aura — Frontend

React + TypeScript + Vite app for **[Aura](../README.md)**.

```bash
npm install
npm run dev      # http://localhost:5173 (expects the backend on port 8000)
npm run build    # type-check + production build
```

- `src/components/` — UI panels (LiveMode, MoodCamera, MusicPlayer, HomePanel, FunPanel, MemoryPage…)
- `src/lib/` — WebSocket clients (`liveClient`, `wakeClient`), on-device emotion model, MediaPipe hands
- `public/models/emotion-ferplus-8.onnx` — face-emotion model run in the browser with ONNX Runtime Web
- `public/pcm-recorder-worklet.js` — streams 16 kHz mic audio to the backend

See the [main README](../README.md) for features, architecture and backend setup.
