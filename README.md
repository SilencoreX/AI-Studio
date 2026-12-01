---
title: SilencoreX AI Reel Studio
sdk: docker
app_port: 3000
---

# SilencoreX AI Reel Studio

Idea -> script -> storyboard -> images -> voice -> captions -> MP4. Edit everything in the web editor, or drive it from Claude / ChatGPT / any MCP client.

## Deploy from your phone (GitHub + Render)
1. Create a GitHub repo, add these files at the repo root: `package.json`, `server.js`, `index.html`, `Dockerfile`, `render.yaml`, `README.md`.
2. On render.com: New > Blueprint > pick the repo. It builds the Docker image (FFmpeg included).
3. Open the service > Environment. Copy `APP_TOKEN` (your login). Add at least one AI key.
4. Open the Render URL, enter the token. Setup tab shows which providers are connected.

Render needs a paid instance with a disk (Starter) so FFmpeg has RAM and projects persist.

## Deploy from phone with GitHub only
1. In a mobile browser (use Desktop site) open github.com > New repository > "uploading an existing file". Upload `package.json`, `server.js`, `index.html`, `Dockerfile`, `render.yaml`, `README.md`. Commit.
2. Pick one host:

**A) Render (paid Starter, simplest):** render.com > New > Blueprint > choose the repo. Copy APP_TOKEN from Environment and add your AI keys.

**B) Hugging Face Space (free, auto-deploys from GitHub):**
- huggingface.co/new-space > SDK Docker > Blank > CPU basic > **Public**. Public is required so Claude/ChatGPT can reach it. Your token still protects it.
- huggingface.co/settings/tokens > create a token with Write access.
- GitHub repo > Add file > Create new file > name it `.github/workflows/hf-sync.yml`, paste the contents of `hf-sync.yml`, commit.
- GitHub repo > Settings > Secrets and variables > Actions: secret `HF_TOKEN` = your HF token. Variable `HF_SPACE` = `yourname/spacename`.
- Actions tab > Sync to Hugging Face Space > Run workflow. Later pushes sync automatically.
- Space > Settings > Variables and secrets: add `APP_TOKEN` (your own password, 12+ chars) and your AI keys.
- App URL: `https://yourname-spacename.hf.space`. MCP URL: that + `/mcp?token=APP_TOKEN`.

## Environment variables
| Variable | Purpose |
|---|---|
| APP_TOKEN | Required. 12+ chars. Web login and MCP auth. |
| OPENAI_API_KEY | Script, images (gpt-image-1), voice (TTS) |
| ANTHROPIC_API_KEY | Script (Claude) |
| GEMINI_API_KEY | Script + voice (Gemini, free tier) |
| GROQ_API_KEY | Script (Groq, free tier) |
| POLLINATIONS_KEY | Optional. Images work without it but rate limited |
| OPENROUTER_API_KEY | Script via OpenRouter |
| CUSTOM_BASE_URL, CUSTOM_API_KEY, CUSTOM_TEXT_MODEL, CUSTOM_IMAGE_MODEL, CUSTOM_TTS_MODEL | Any OpenAI-compatible API |
| PUBLIC_URL | Optional. Public base URL for download links |

No key = that step fails with a clear error. Nothing is faked. With no image provider, scenes render as text cards; with no voice provider, the video is silent.

## Connect an AI (MCP)
Endpoint: `https://YOUR-APP.onrender.com/mcp` (Streamable HTTP).
- URL-only connectors (ChatGPT developer mode, many clients): use `https://YOUR-APP.onrender.com/mcp?token=APP_TOKEN`
- Header clients (Claude Code): `claude mcp add --transport http silencorex https://YOUR-APP.onrender.com/mcp --header "Authorization: Bearer APP_TOKEN"`

Tools: create_reel_plan, get_project, update_plan, generate_scene, generate_voiceover, render_video, get_job_status, export_video.
The AI creates the project; open it in the web app (Projects tab) to edit manually.

## Free setup (no card)
APP_TOKEN is not an AI token. It is a password you choose for your own studio.

| Job | Free option | Where |
|---|---|---|
| Script, tools | Gemini | aistudio.google.com, create API key, set GEMINI_API_KEY |
| Script, tools | Groq | console.groq.com, set GROQ_API_KEY |
| Script, tools | OpenRouter `:free` models | openrouter.ai, set OPENROUTER_API_KEY and OPENROUTER_MODEL to a model ending in `:free` |
| Images | Pollinations | No key needed. Anonymous use is rate limited (about 1 image per 15 s), so scenes generate slowly. A free key from enter.pollinations.ai raises limits |
| Voice | Gemini TTS | Same GEMINI_API_KEY. Override model with GEMINI_TTS_MODEL if it changes |
| Hosting | Hugging Face Spaces (Docker) | New Space > Docker > upload these files > Settings > Secrets: APP_TOKEN and keys |

Free tiers change often and have daily limits. Gemini free-tier data may be used by Google to improve products outside the EU/UK/CH. Hugging Face free Spaces sleep when idle and have no persistent disk, so download your MP4 right after rendering. Render free has no disk and little RAM; use Starter there.

## Not built yet
Multi-track timeline, true cross-dissolve transitions (scenes fade through black), video-generation providers, long-video to clips (needs transcription), animated word-by-word captions, sound effects, multi-user accounts, Postgres/S3/Redis. Storage is a JSON file plus disk; one job runs at a time.
