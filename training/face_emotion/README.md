# Aura's own face-emotion model (Step 8)

Aura reads the mood from the camera in the browser. Since Step 8 it uses its own model, trained here on a laptop CPU (no GPU needed). The old Microsoft FER+ model stays as an automatic backup.

## Result (FER+ test set, never used for training or tuning)

| | FER+ (Microsoft, old) | Aura v1 (int8, in the app) |
|---|---|---|
| Accuracy (majority vote) | 80.1% | **82.4%** |
| Average over the 8 emotions | 55.6% | **70.9%** |
| sad | 47% | **65%** |
| angry | 67% | **81%** |
| fear | 30% | **52%** |
| disgust / contempt | 30% / 4% | **78% / 32%** |
| neutral | **93%** | 86% |
| happy / surprise | 90% / 83% | **92% / 82%** |
| File size | 35 MB | **11.4 MB** |
| Time per face (onnxruntime-web, laptop) | 162 ms | **38 ms** |

Aura v1 catches sad, angry and fear much better. That matters most for Aura. In exchange it calls a calm face "neutral" a little less often.

Browser check: a fake webcam video made of 10 test faces (Chrome `--use-file-for-fake-video-capture`) went through MediaPipe face detection → Aura v1 → the mood card. All 10 were read correctly, in order. These were clear faces (8+ of 10 raters agreed), so the table above is the honest number for harder faces.

Not checked yet: real webcam faces of many different people, lighting and skin tones (no such labelled set here). FER+ is mostly frontal, low-resolution internet photos.

## How it was made

- **Data:** FER2013 photos (35,887 faces, 48×48 grayscale, from the ICML 2013 challenge) with **FER+ labels** (Microsoft, MIT licence: 10 people labelled each photo). `prepare.py` downloads both and checks that photos and labels line up.
  - Licence note: FER2013 images were collected from the web and released for research. They have no clear commercial licence. This is fine for a personal or college project; recheck the data before any commercial use. The old FER+ model was trained on the same photos.
- **Model:** ResNet-18 starting from ImageNet weights, first layer changed to 1 channel, 64×64 input.
- **Labels:** the full vote distribution of the 10 raters, not just one answer, because many faces are mixed.
- **Augmentation:** rotate ±15°, zoom, shift, mirror, brightness/contrast/gamma, random patches hidden (hands, glasses).
- **Training:** AdamW, lr 1e-3, 1-epoch warm-up then cosine, 20 epochs, about 3 hours on an i3 laptop CPU. The best epoch by validation accuracy is kept.
- **Export** (`export.py`, tuned on the validation set only):
  - Mirror averaging: the model looks at the face and its mirror image.
  - A small bias for rare emotions (values in `aura-emotion-v1.export.json`), kept only if validation accuracy drops at most 0.5 points.
  - Then int8 quantisation.
- **Same contract as the old model:** `[1,1,64,64]` grayscale 0–255 in, 8 logits out (neutral, happy, surprise, sad, angry, disgust, fear, contempt). So `frontend/src/lib/emotionModel.ts` only had to change the file name.

## Run it again

```powershell
cd training
py -3.12 -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt --extra-index-url https://download.pytorch.org/whl/cpu
cd face_emotion
..\.venv\Scripts\python prepare.py                 # data → data/ferplus.npz
..\.venv\Scripts\python evaluate.py                # old model's score
..\.venv\Scripts\python train.py --quick           # 2-minute pipeline check
..\.venv\Scripts\python train.py                   # full training (--resume to continue)
..\.venv\Scripts\python export.py runs/resnet18_v1/best.pt
..\.venv\Scripts\python evaluate.py runs/resnet18_v1/aura-emotion.int8.onnx
copy runs\resnet18_v1\aura-emotion.int8.onnx ..\..\frontend\public\models\aura-emotion-v1.int8.onnx
```

`data/` and `runs/` are not committed (large).
