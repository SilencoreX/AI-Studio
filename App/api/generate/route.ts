import { NextResponse } from "next/server";
import { createReelPlan } from "@/lib/providers";
import type { ReelRequest } from "@/lib/types";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Partial<ReelRequest>;

    if (typeof body.idea !== "string" || body.idea.trim().length < 3) {
      return NextResponse.json({ error: "Add a little more detail about your reel idea." }, { status: 400 });
    }

    const input: ReelRequest = {
      idea: body.idea.trim().slice(0, 1200),
      style: typeof body.style === "string" ? body.style : "Cinematic",
      platform: typeof body.platform === "string" ? body.platform : "Instagram Reel",
      duration: typeof body.duration === "number" ? Math.min(60, Math.max(5, body.duration)) : 15,
      voice: typeof body.voice === "string" ? body.voice : "Natural male",
      language: typeof body.language === "string" ? body.language : "English"
    };

    const plan = await createReelPlan(input);
    const mode = process.env.TEXT_PROVIDER_URL && process.env.TEXT_PROVIDER_API_KEY
      ? "connected-provider"
      : "demo";

    return NextResponse.json({ plan, mode });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Something went wrong.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
