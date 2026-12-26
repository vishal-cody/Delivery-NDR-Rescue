# AI assistance

OpenAI Codex assisted with requirements analysis, original implementation, multilingual templates, tests, sandbox verification, the web console and documentation. The brief, transcript, sample data and the public Dhakshin2007/ndr-rescue project were reviewed for requirements and benchmarking. This project uses a separate Node.js implementation.

The public demo uses local intent classification, a conversation state machine and language templates. No hosted language model receives public demo messages. Optional Gemini and Ollama adapters can suggest a topic and slot from approved vocabulary in a separately configured desk. The model never receives the shipment, address, phone number, event history or raw customer transcript. Policy checks, confirmation and writes stay in application code.

Codex also assisted with a separate branch for evaluation, operator recovery, voice simulation, Render hosting and static Vercel configuration. The supplied samples were visible during development. The additional challenges are developer-authored. These checks measure regression behaviour. Unseen accuracy, translation quality, final delivery lift and production economics require independent evaluation.
