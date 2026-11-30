# SnapDeploy test

Deploy the `snapdeploy-test` branch using the root Dockerfile. Set `MONGO_URL` to the Atlas application connection URI and `DB_NAME=file_organizer`. Container listens on PORT or 8000. Use HTTPS and private access for this single-user test; the existing API has no authentication. Never commit credentials.

At startup choose Groq, Gemini, OpenRouter, OpenAI or xKiro endpoint, enter model ID and key. Credentials remain in browser session memory and are sent to backend per analysis request; no credential persistence. Use a provider-enforced free quota. Each file makes one request with up to 4000 characters and 350 output tokens. Audio transcription removed; text content supported, other files use filename only. Organization currently records metadata, not physical file moves. Build and runtime testing still required.

## xKiro safeguards
Free chat models only, verified against the live catalog (five-minute cache). Usage checked at start of active processing, at 60-second intervals, near exhaustion, and after 429. Completion tokens update the local balance. One inference at a time in the single worker. Retry-After takes precedence over exponential backoff with jitter; at most four attempts for 429/500/502/503. Waits over ten seconds pause the queue for manual resume rather than holding the HTTP connection. Pending files and completed results remain in the current screen session; completed metadata is stored in MongoDB. No paid fallback. No fixed plan RPM is assumed; gateway cooldowns are honored. Other providers retain their existing behavior.

## Test preflight
Docker build checks the web entry point and Python syntax. After deployment open `/api/health` to verify Atlas connectivity. MongoDB uses a five-second server selection timeout and small connection pool. Database writes retry separately from inference. Malformed or truncated AI results are rejected. Unreadable text files are skipped. Connection failures before submission retry; uncertain response timeouts pause. RPM exhaustion headers trigger a conservative cooldown where available. Full persistent recovery is outside this test scope.
