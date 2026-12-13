import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { AiProviderKey, searchLiveProviderCatalogs } from "@/lib/ai-models";

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const query = searchParams.get("q") || "";
  const rawProvider = searchParams.get("provider") || "all";
  const provider: AiProviderKey | "all" =
    rawProvider === "gemini" || rawProvider === "anthropic" || rawProvider === "openrouter"
      ? rawProvider
      : "all";

  try {
    const models = await searchLiveProviderCatalogs({ query, provider, limit: 60 });
    return NextResponse.json({ models });
  } catch (error) {
    console.error("Error searching live model catalogs:", error);
    return NextResponse.json({ error: "Failed to search provider models" }, { status: 500 });
  }
}
