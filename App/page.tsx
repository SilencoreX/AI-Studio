"use client";

import { useState } from "react";
import type { ReelPlan } from "@/lib/types";

export default function Home() {
  const [idea, setIdea] = useState("Create a premium cinematic reel for my app or website");
  const [style, setStyle] = useState("Premium cinematic");
  const [platform, setPlatform] = useState("Instagram Reel");
  const [duration, setDuration] = useState("15");
  const [voice, setVoice] = useState("Natural male");
  const [language, setLanguage] = useState("English");
  const [plan, setPlan] = useState<ReelPlan | null>(null);
  const [mode, setMode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function generate() {
    setLoading(true);
    setError("");
    setPlan(null);
    try {
      const response = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idea, style, platform, duration: Number(duration), voice, language })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not create the plan.");
      setPlan(data.plan);
      setMode(data.mode);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="shell">
      <nav className="nav">
        <a className="brand" href="#"><span className="brand-mark">S</span> SILENCORE<span className="muted">X</span></a>
        <span className="nav-pill">AI REEL STUDIO <i /></span>
      </nav>

      <section className="hero">
        <div className="eyebrow"><span /> YOUR CREATIVE WORKFLOW, ONE STUDIO</div>
        <h1>Turn your idea<br /><em>into a reel.</em></h1>
        <p className="sub">Plan cinematic videos, shape the story and prepare your production workflow — all from one place.</p>
      </section>

      <section className="workspace">
        <div className="panel form-panel">
          <div className="panel-heading">
            <div><span className="step">01 / BRIEF</span><h2>Start creating</h2></div>
            <span className="spark">✳</span>
          </div>

          <label htmlFor="idea">What should your reel be about?</label>
          <textarea id="idea" value={idea} onChange={e => setIdea(e.target.value)} placeholder="Paste a website link or describe your project..." />

          <div className="two-col">
            <div>
              <label htmlFor="style">Visual direction</label>
              <select id="style" value={style} onChange={e => setStyle(e.target.value)}>
                <option>Premium cinematic</option><option>Minimal black & white</option><option>Futuristic technology</option><option>Clean product showcase</option><option>Documentary</option>
              </select>
            </div>
            <div>
              <label htmlFor="platform">Platform</label>
              <select id="platform" value={platform} onChange={e => setPlatform(e.target.value)}>
                <option>Instagram Reel</option><option>YouTube Short</option><option>TikTok</option><option>Landscape video</option>
              </select>
            </div>
            <div>
              <label htmlFor="duration">Duration</label>
              <select id="duration" value={duration} onChange={e => setDuration(e.target.value)}>
                <option value="15">15 seconds</option><option value="30">30 seconds</option><option value="45">45 seconds</option><option value="60">60 seconds</option>
              </select>
            </div>
            <div>
              <label htmlFor="voice">Voice style</label>
              <select id="voice" value={voice} onChange={e => setVoice(e.target.value)}>
                <option>Natural male</option><option>Natural female</option><option>Energetic</option><option>No voiceover</option>
              </select>
            </div>
          </div>

          <label htmlFor="language">Voiceover language</label>
          <select id="language" value={language} onChange={e => setLanguage(e.target.value)}>
            <option>English</option><option>Hindi</option><option>Hinglish</option>
          </select>

          <button className="primary" onClick={generate} disabled={loading || idea.trim().length < 3}>
            {loading ? <><span className="loader" /> BUILDING YOUR PLAN</> : <>CREATE REEL PLAN <span>↗</span></>}
          </button>
          <p className="fine">Planning mode is free in this starter. Video generation providers can have separate limits or costs.</p>
          {error && <p className="error">{error}</p>}
        </div>

        <aside className="panel side-panel">
          <span className="step">02 / CONNECT</span>
          <h2>Your AI toolkit</h2>
          <p className="side-copy">Bring compatible providers into one workflow. Keep your API keys private on the server.</p>
          <div className="provider"><span className="provider-icon">✦</span><div><b>Text AI</b><small>Script + storyboard</small></div><span className="status">Adapter ready</span></div>
          <div className="provider"><span className="provider-icon">▶</span><div><b>Video AI</b><small>Scene generation</small></div><span className="status pending">Not connected</span></div>
          <div className="provider"><span className="provider-icon">◉</span><div><b>Voice AI</b><small>Narration + speech</small></div><span className="status pending">Not connected</span></div>
          <div className="provider"><span className="provider-icon">⌘</span><div><b>MCP connection</b><small>Compatible AI assistants</small></div><span className="status pending">Planned</span></div>
          <div className="note"><b>Why this setup?</b><br />The studio uses provider adapters, so one AI service can be replaced without rebuilding the whole website.</div>
        </aside>
      </section>

      {plan && <section className="result panel">
        <div className="result-top"><div><span className="step">03 / YOUR STORYBOARD</span><h2>{plan.title}</h2></div><span className="mode">{mode === "demo" ? "DEMO PLAN" : "AI PROVIDER"}</span></div>
        <div className="hook"><span>OPENING HOOK</span><p>{plan.hook}</p></div>
        <div className="voice"><span>VOICEOVER SCRIPT</span><p>{plan.voiceover}</p></div>
        <div className="scene-list">
          {plan.scenes.map((scene, i) => <article className="scene" key={i}>
            <span className="scene-time">{scene.time}</span><div><b>{scene.onScreenText}</b><p>{scene.visual}</p></div>
          </article>)}
        </div>
        <div className="caption"><span>POST CAPTION</span><p>{plan.caption}</p></div>
        <button className="secondary" onClick={() => navigator.clipboard.writeText([plan.title, plan.hook, plan.voiceover, ...plan.scenes.map(s => `${s.time}: ${s.visual} | Text: ${s.onScreenText}`), plan.caption].join("\n\n"))}>COPY REEL PLAN ↗</button>
      </section>}

      <footer><span>© SILENCOREX</span><span>IDEAS INTO EXPERIENCES.</span><span>V1.0 / STARTER</span></footer>
    </main>
  );
}
