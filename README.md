# SilencoreX AI Reel Studio — Starter v0.1

A Next.js starter for a provider-neutral AI reel workflow.

## What works now
- Premium dark UI, responsive for mobile and desktop.
- Brief form for idea, visual style, platform, duration, voice and language.
- `POST /api/generate` creates a storyboard, hook, voiceover draft, scene list and caption.
- Works immediately in Demo Mode with no API key.
- Optional server-side adapter for an OpenAI-compatible text endpoint.
- API keys remain server-side; no `NEXT_PUBLIC_` secrets.

## What is not connected yet
- Video generation and rendering.
- Voice generation.
- Real MCP server transport / OAuth connection.
- User accounts, job queue, storage and export pipeline.

These require choosing actual providers and reviewing their API terms, pricing, rate limits and age/account requirements. The starter deliberately does not silently spend credits.

## Run locally
1. Install Node.js 20+.
2. Extract the ZIP and open this folder in a terminal.
3. Run `npm install`.
4. Copy `.env.example` to `.env.local`.
5. Run `npm run dev`.
6. Open `http://localhost:3000`.

No environment variables are needed for Demo Mode.

## Optional text provider
Set `TEXT_PROVIDER_URL`, `TEXT_PROVIDER_API_KEY`, and `TEXT_PROVIDER_MODEL` in `.env.local` only if your provider documents an OpenAI-compatible chat-completions API and JSON response format. Restart the dev server after editing environment variables.

## Architecture

Browser UI
  -> Next.js API route (`/api/generate`)
  -> provider adapter (`lib/providers.ts`)
  -> text model (optional)

Future media pipeline:
  -> storyboard
  -> image/video provider adapter
  -> voice provider adapter
  -> render/composition worker
  -> MP4 storage + download URL

Future MCP:
  -> MCP server with authenticated tools such as `create_reel_plan`, `generate_scene`, `create_voiceover`, `render_video`, `get_job_status`
  -> connect compatible AI clients through their supported MCP connection flow.

## Security and cost guardrails
- Never expose API keys in browser code or `NEXT_PUBLIC_` variables.
- Add authentication, per-user quotas, request validation and rate limits before public deployment.
- Require explicit confirmation before any paid generation.
- Store provider job IDs and poll status; do not repeat a generation request to check its status.
- Do not accept arbitrary remote URLs for server-side fetching without SSRF protections.
