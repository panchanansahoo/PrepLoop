# Connect AI Job Copilot to the capstone

The standalone Agent-track Git repository is `panchanan-sahoo-agent-capstone`. It owns the Python code, model, tests and grading artifacts. PrepLoop calls its FastAPI service over HTTP. There is no cross-repository file import.

## Local setup

1. Run the demo in the capstone README first. Pull the configured Ollama 4B model and start Ollama. Use a private endpoint reachable from the agent.
2. Apply `backend/db/migration_prep_sheets.sql` to a **development** Supabase database. The existing ATS analysis table stays separate. Confirm that the authenticated user has an entry in `auth.users`.
3. Generate one random service secret, e.g. `node -p "require('node:crypto').randomBytes(32).toString('hex')"`. Set `PREP_AGENT_TOKEN` to this value in both server environments. Never expose it in a Vite variable. Set a separate strong `JWT_SECRET` in Express.
4. In `backend/.env` set `PREP_AGENT_URL=http://127.0.0.1:8100`. In the capstone's ignored `.env` set `PREP_STORAGE_URL=http://127.0.0.1:5000/api/resume/prep-sheets/internal`. Match the actual Express port. Start `uv run uvicorn src.api:app --host 127.0.0.1 --port 8100` in the capstone root.
5. Build contracts with `npm run build --prefix packages/contracts` and start the usual backend and frontend. Sign in, visit `/copilot`, select **Analyze My Resume Fit**, and paste at least 30 characters into each field. Review the score and practice questions, download the PDF and check **Saved sheets**.

For Docker Compose, build the image from the capstone checkout with `docker build -t preploop-capstone:1.0.0 .`. In PrepLoop, set the shared secret and existing backend settings in the Compose environment. Use `PREP_AGENT_URL=http://prep-agent:8100` for container networking. Run `docker compose --profile prep up`. The optional profile does not publish the service port. Configure a reachable private Ollama address for containers. The Python image uses the web path only, so it does not need the demo samples or Node.js.

For hosted traces, set `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY` and the project's regional `LANGFUSE_BASE_URL` in the Python service environment or in the Compose environment when using the prep profile. The US region uses `https://us.cloud.langfuse.com`. The agent accepts `LANGFUSE_HOST` when `LANGFUSE_BASE_URL` is unset. Keep credentials on the server. The separate CLI evaluation uses seeded examples and the capstone checkout's ignored `.env`.

## Service boundary

- Express checks the session, AI rate limits and quota for `POST /api/resume/gap-analysis`. It passes a generated analysis ID and short-lived signed save ticket to `POST /v1/analyze`. The title is for display. Company is accepted for form compatibility. Neither is part of the model prompt.
- The FastMCP save tool calls the configured internal URL using the service secret and signed ticket. The Express writer verifies both and inserts the validated snapshot once per user and analysis. The Python service has no database key.
- Failed saves return the sheet with an owner-bound retry ticket valid for 15 minutes. `POST /api/resume/prep-sheets/retry` needs no new model call. Keep the result open until it is saved or downloaded. A failed generation never creates a row.
- List and reopen with authenticated `GET /api/resume/prep-sheets?page=0` and `GET /api/resume/prep-sheets/:id`. Delete with `DELETE /api/resume/prep-sheets/:id`. PDF requests use `POST /api/resume/prep-sheets/pdf` with an analysis ID or the short-lived ticket. The private `/v1/pdf` renderer does not call Ollama.
- Use private service connectivity or HTTPS, separate server-only credentials and the same API contract version. Keep request bodies, retry tickets and authentication headers out of logs. Allow time for model startup. Check both directions of service traffic before enabling the UI. If unavailable, the new endpoint returns a retryable error instead of inventing a score.

## Verification and rollout

Run `npm run type-check --prefix backend`, `npm run test:ci --prefix backend -- tests/unit/contracts.test.ts tests/unit/phase2Features.test.ts tests/unit/prepSheets.test.ts`, and `npm run test:ci --prefix frontend -- src/pages/Phase2Features.test.jsx src/pages/AIJobCopilot.test.jsx`. In `frontend/`, run `npx playwright test tests/e2e/prep-sheet.spec.js --project=chromium`. Optional environment variables `PLAYWRIGHT_CHROME_CHANNEL=chrome` and `PLAYWRIGHT_PORT=5189` select installed Chrome and an isolated port.

Before production, test two accounts against staging, interrupt a save, retry, compare the re-opened sheet to the PDF and verify deleting one user's sheet leaves the other user's results unchanged. Roll back the UI and Express client together if needed. The additive table can remain in place.
