# SnapDeploy test

Deploy the `snapdeploy-test` branch using the root Dockerfile. Set `MONGO_URL` to the Atlas application connection URI and `DB_NAME=file_organizer`. Container listens on PORT or 8000. Use HTTPS and private access for this single-user test; the existing API has no authentication. Never commit credentials.

At startup choose Groq, Gemini, OpenRouter, OpenAI or xKiro endpoint, enter model ID and key. Credentials remain in browser session memory and are sent to backend per analysis request; no persistence or automatic retries. Use a provider-enforced free quota. Each file makes one request with up to 4000 characters and 350 output tokens. Audio transcription removed; text content supported, other files use filename only. Organization currently records metadata, not physical file moves. Build and runtime testing still required.
