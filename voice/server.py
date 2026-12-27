"""Speaks one line at a time. POST /say {"text", "emotion", "take"} answers with a WAV file."""
import io
import json
import multiprocessing as mp
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = 8000
MOST_BYTES = 4096
MOST_LETTERS = 300
IDLE_SECONDS = 600
# How strongly it's acted, and how closely it keeps to an even pace.
EMOTIONS = {"calm": (0.4, 0.5), "warm": (0.6, 0.4), "excited": (0.8, 0.35)}


def speak(jobs):
    """Runs in its own process, so all its memory comes back when it ends."""
    import torch
    import torchaudio
    from chatterbox.tts import ChatterboxTTS

    model = ChatterboxTTS.from_pretrained(device="cpu")
    while True:
        text, emotion, take = jobs.recv()
        try:
            exaggeration, pace = EMOTIONS[emotion]
            torch.manual_seed(300 + take)
            sound = model.generate(text, exaggeration=exaggeration, cfg_weight=pace, temperature=0.75)
            wav = io.BytesIO()
            torchaudio.save(wav, sound.cpu(), model.sr, format="wav")
            jobs.send((wav.getvalue(), None))
        except Exception as error:  # Told to whoever asked; the next line can still work.
            jobs.send((None, str(error)))


class Speaker:
    def __init__(self):
        self.lock = threading.Lock()
        self.process = None
        self.jobs = None
        self.timer = None

    def say(self, *job):
        with self.lock:
            if self.timer:
                self.timer.cancel()
            if self.process is None or not self.process.is_alive():
                self.jobs, theirs = mp.Pipe()
                self.process = mp.Process(target=speak, args=(theirs,), daemon=True)
                self.process.start()
                theirs.close()
            try:
                self.jobs.send(job)
                return self.jobs.recv()
            except (EOFError, OSError):
                self.process = None
                return None, "The voice stopped. There may not be enough free memory, or the first download failed"
            finally:
                self.timer = threading.Timer(IDLE_SECONDS, self.rest)
                self.timer.daemon = True
                self.timer.start()

    def rest(self):
        with self.lock:
            if self.process:
                self.process.kill()
                self.process.join()
            self.process = None


speaker = Speaker()


class Handler(BaseHTTPRequestHandler):
    def answer(self, status, body, kind="application/json"):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def refuse(self, status, problem):
        self.answer(status, json.dumps({"error": problem}).encode())

    def do_GET(self):
        if self.path != "/health":
            return self.refuse(404, "Not found")
        self.answer(200, b'{"ok": true}')

    def do_POST(self):
        length = int(self.headers.get("Content-Length") or 0)
        if self.path != "/say" or not 0 < length <= MOST_BYTES:
            return self.refuse(400, "Expected a short line to say")
        try:
            job = json.loads(self.rfile.read(length))
            text, emotion, take = job["text"], job["emotion"], job["take"]
        except (ValueError, KeyError, TypeError):
            return self.refuse(400, "Expected text, emotion and take")
        if not isinstance(text, str) or not 0 < len(text.strip()) <= MOST_LETTERS or emotion not in EMOTIONS or not isinstance(take, int):
            return self.refuse(400, "That line can't be spoken")
        wav, problem = speaker.say(text.strip(), emotion, take)
        if wav is None:
            return self.refuse(500, problem)
        self.answer(200, wav, "audio/wav")


if __name__ == "__main__":
    mp.set_start_method("spawn")
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
