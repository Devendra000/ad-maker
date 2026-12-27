# Ad maker

Makes short video ads on your own computer, for free: big words, screen recordings in a phone, short facts, hand drums, and a man's voice with feeling.
Give it the address of a website and it looks at it, records it, writes a draft and makes the video.

## Start

You need [Docker](https://docs.docker.com/engine/install/) on Linux, about 10 GB of free disk and 8 GB of memory.

```sh
git clone https://github.com/Devendra000/ad-maker.git
cd ad-maker
docker compose up -d --build
```

Open <http://localhost:3050>. Docker starts it again after a restart of the computer. To stop it: `docker compose down`. Your ads stay.
To update: `git pull`, then `docker compose up -d --build`.

The first spoken line downloads the voice, about 3 GB, so it takes several minutes. After that a line takes about 15 to 40 seconds on the processor, and lines that didn't change are kept.

## Make an ad

1. **From a website:** write its name and address, for example `http://localhost:3000`, and press *Look at it and write a draft*. It opens up to three pages as a phone would.
2. **From a description:** open *No website?* and describe it.
3. **By hand:** press *New ad* and fill in the scenes. Add your own recordings or pictures.

Read the draft before you use it: an AI can get facts wrong. Then change what you like and press *Make the video*. *Say it differently* gives another take of a line. Shapes: 9:16, 1:1 and 16:9.

## Which AI writes

Choose at the top of the page. Everything else is the same for all of them.

- **On this computer:** any model in [Ollama](https://ollama.com), for example `ollama pull qwen3:8b`. Free, and nothing leaves the computer. If Ollama runs elsewhere, put `OLLAMA_URL=…` in a file named `.env`.
- **Gemini:** open *Use Gemini* and paste a key from [Google AI Studio](https://aistudio.google.com/apikey). The text of the description or website goes to Google, and on the free plan Google may use it to improve its products. Recordings are never sent. The key is kept in Docker's `ads` volume and never shown again.

## How it works

| Part | What it does |
|---|---|
| `app/web` | The page you use |
| `app/stage` | Draws any moment of an ad, for both the preview and the video |
| `app/src` | Visits websites, asks the AI, photographs the stage 30 times a second with Chromium, mixes the sound and joins it with ffmpeg |
| `voice` | Speaks, with Chatterbox |

There is no login, so it only listens on this computer. Don't put it on the internet.
Tests: `cd app && node --test` (Node 22 or newer).

## Other people's work

- Voice: [Chatterbox](https://github.com/resemble-ai/chatterbox) by Resemble AI, MIT. It puts an inaudible watermark in the sound that says it was made by an AI.
- Letters: Anek, SIL Open Font License, in `app/fonts/OFL.txt`.
- The drums are made by the code itself.
