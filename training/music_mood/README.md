# Aura's own music-mood model

**🎧 Gaana suno** (Fun tab): Aura listens for 10 seconds to a song playing nearby (radio, a party, a friend's phone), tells its vibe, and then plays songs with the same vibe. Everything runs on the phone or laptop. The audio is not sent anywhere and not saved.

The model is trained here on a laptop CPU, on free and legal audio (DEAM, Creative Commons). Playback still goes through YouTube; no songs are downloaded for playback.

## Result (test set: 271 songs never used for training or tuning)

| | 10 s clip (what the app hears) | Whole 45 s clip (8 windows) |
|---|---|---|
| Vibe, 3 levels (dheema/udaas · shaant · tez/khush) | **71.6%** | **73.8%** |
| Guess the most common level (baseline) | 36.2% | 36.2% |
| Opposite-end mistakes (slow called upbeat, or the reverse) | 1.1% | 0.4% |
| Recall: dheema / shaant / tez | 77% / 61% / 78% | 78% / 70% / 73% |
| R² valence / arousal | 0.51 / 0.49 | 0.55 / 0.53 |

- File: 1.2 MB ONNX (float32, 308k parameters).
- Speed: in the browser (onnxruntime-web, laptop), about 80 ms for the features and under 200 ms for the model.
- Numbers: `aura-music-mood-v1.test.json`, made by `evaluate.py --onnx` on the exported file.

**Browser check:** Chrome with a fake microphone (`--use-file-for-fake-audio-capture`) playing three test-set songs. The slowest song was read as 🥺 dheema, the middle one as 😌 shaant, the most upbeat one as 😄 tez. A matching YouTube song started each time and Aura replied with real Gemini. These were three songs chosen by their labels, not a measurement; the table above is the measurement.

## Why 3 levels and not 4 moods (honest note)

The plan was four moods: happy, calm, sad and tense (the valence × arousal quadrants). On this data the model did not learn valence and arousal separately:

- its two outputs correlate at 0.999;
- a ridge probe on its internal features predicts valence − arousal with R² 0.04 on the validation set;
- with four quadrants, test accuracy was 67%, but calm and tense were almost never predicted (0–8% recall).

In DEAM, valence and arousal move together (r = 0.57), and log-mel features mostly carry energy and timbre. So the app uses one honest scale, slow/sad ↔ calm ↔ upbeat/happy, which the model gets right about 72% of the time from 10 seconds. Separating calm from tense would need other cues (for example key or mode, chroma features, or lyrics). That is not done.

## How it was made

- **Data:** [DEAM](https://cvml.unige.ch/databases/DEAM/) (MediaEval Emotion in Music), 1,802 songs with valence and arousal ratings from 1 to 9 averaged per song. Audio from freemusicarchive.org, jamendo.com and medleyDB, under Creative Commons licences.
  - Licence note: the licences differ per song, and some are NonCommercial. This is fine for a personal or college project; recheck before any commercial use. The trained model contains no audio.
- **Features** (`features.py`, mirrored exactly in `frontend/src/lib/melFeatures.ts`):
  - 16 kHz mono, STFT 1024 / hop 512 with a periodic Hann window, 64 mel bands (HTK, 50–8000 Hz), dB.
  - 10 s = 311 frames.
  - A vitest test compares the TypeScript and Python results (within 0.05 dB). On a real song the whole browser chain gave the same model output as Python to 7 decimals.
- **Model** (`train.py`):
  - a small CNN (4 blocks, 16→128 channels), then the average over frequency, then the mean and max over time, then valence and arousal through tanh;
  - normalisation per clip is inside the model, so a loud or quiet mic does not matter.
- **Augmentation:** loudness ±15 dB, spectral tilt (small phone speakers have less bass), room noise, SpecAugment masks.
- **Split:** by song: 70% train, 15% validation (best epoch, and the vibe cut points), 15% test (only in `evaluate.py`).
- **Training:** MSE, AdamW, one-cycle LR 2e-3, 30 epochs × 4 random 10 s windows per song. About 70 minutes on an i3 laptop CPU.
- **Vibe cut points** (`VIBE_CUTS = (-0.212, 0.131)` on (valence + arousal) / 2): set on the validation set so that each level has as many songs as the true tertiles there.

## Run it again

```powershell
cd training
python -m venv .venv; .venv\Scripts\pip install -r requirements.txt
cd music_mood
# data\DEAM_audio.zip (1.3 GB) and data\DEAM_Annotations.zip from https://cvml.unige.ch/databases/DEAM/
..\.venv\Scripts\python prepare.py       # ~9 min → data\mels.npz, data\labels.csv
..\.venv\Scripts\python train.py         # ~70 min → runs\cnn_v1\best.pt   (--quick = 1 min check)
..\.venv\Scripts\python export.py        # → runs\cnn_v1\aura-music-mood.onnx (ONNX = PyTorch check)
..\.venv\Scripts\python evaluate.py --onnx runs\cnn_v1\aura-music-mood.onnx
copy runs\cnn_v1\aura-music-mood.onnx ..\..\frontend\public\models\
```

If you change `VIBE_CUTS` in `features.py`, change it in `melFeatures.ts` too (a test checks the edges).

## Not checked yet

- Real microphones in real rooms (phone speaker, party noise, people talking). The training adds noise and bass loss to imitate this, but it has not been measured.
- Indian film music: DEAM is mostly Western indie, rock, pop and electronic music. Bollywood and ghazals may be judged less well.
