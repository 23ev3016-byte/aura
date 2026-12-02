import asyncio
import json
import time

import websockets


async def main():
    async with websockets.connect("ws://localhost:8000/ws/live") as ws:
        print(await ws.recv())  # ready + model
        t0, first, nbytes, aura = time.time(), None, 0, ""
        await ws.send(json.dumps({"type": "text", "text": "Yaar aaj mood thoda off hai, kuch romantic gaane bajao"}))
        while True:
            m = await ws.recv()
            if isinstance(m, bytes):
                if first is None:
                    first = time.time() - t0
                nbytes += len(m)
            else:
                d = json.loads(m)
                if d["type"] == "aura_text":
                    aura += d["text"]
                else:
                    print(d)
                if d["type"] == "turn_complete" and nbytes > 0:
                    break
        print("⚡ Pehli aawaaz:", round(first or -1, 2), "s | audio bytes:", nbytes)
        print("📝 Aura:", aura)


asyncio.run(main())