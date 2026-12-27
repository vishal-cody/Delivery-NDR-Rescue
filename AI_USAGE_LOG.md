# AI assistance

OpenAI Codex assisted with requirements analysis, original implementation, multilingual templates, tests, sandbox verification, the web console and documentation. The brief, transcript, sample data and the public Dhakshin2007/ndr-rescue project were reviewed for requirements and benchmarking. This project uses a separate Node.js implementation.

## What the running application uses

Relay handles free-form public chat and the grading hooks with local language detection, a character-trigram classifier, a state machine and predefined reply templates. The [₹0 build](docs/trial.md) can use a cached Gemini suggestion on an eligible turn. A private desk may use the existing same-host Ollama adapter. Remote provider generation and real phone calls are disconnected.

The adapter rejects sensitive turns, keeps approved delivery words and adds categorical context. It excludes customer identifiers, shipment numbers, addresses, raw history and credentials from prompts. Relay validates the output against a restricted schema. Application code owns policy decisions, actual dates, customer confirmation and all transport writes. A live trial produced a plausible window alongside an unsupported missed-visit explanation. The copilot now requires local evidence before using a cause. A regression test covers that example.

In [browser calls](docs/voice.md), a Web Speech recognizer supplies text. Browser servers may process audio after disclosure. An installed language pack can keep recognition on device. Relay stores no raw microphone audio. Synthetic calls can match filtered indirect timing cues against cached suggestions. Only a slot suggestion can influence the offer. The local desk decides on policy, confirmation and verification. Sensitive address review uses private text.

The server can reuse a cached ElevenLabs clip for the exact approved prompt. Relay uses available timing data for transcript highlighting. Browser speech, keypad and text remain available as fallbacks. The separate demo payment ledger simulates all outcomes. An operator must own a case and record a justification before granting an allowed COD exception.

## How it was evaluated

Codex also assisted with the evaluation harness, operator recovery, multilingual examples, voice simulation, checkout, Render hosting and static Vercel configuration. The supplied 300 samples were visible during development. The 60 challenges are developer-authored. The automated suite uses provider doubles.

Earlier live checks used synthetic requests before the ₹0 restriction. The trial rehearsal uses synthetic signed packets and a silent MP3 fixture. It requires no provider credentials. One 16-case diagnostic set was written after the initial implementation. Seven eligible turns went to Gemini in one batch with the targets withheld. The local baseline matched 7/16 expected states. Selective assistance matched 13/16. The three misses and method are recorded in [verification](docs/verification.md). Treat the published examples as regression material going forward. Independent bilingual review and mature courier outcomes are still needed to estimate real-world performance.
