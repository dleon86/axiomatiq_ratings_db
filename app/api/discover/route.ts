import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { formatAiError } from "@/lib/anthropic";
import { discoverForNicheService, NicheNotFoundError } from "@/lib/services/discover";

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const query = typeof body.query === "string" ? body.query.trim() : "";
    const nicheId = Number(body.nicheId);
    const modelId =
      typeof body.modelId === "string" && body.modelId.trim() ? body.modelId.trim() : undefined;

    if (!query || !Number.isInteger(nicheId) || nicheId <= 0) {
      return NextResponse.json(
        { error: "Valid query and nicheId are required" },
        { status: 400 }
      );
    }

    const result = await discoverForNicheService({ nicheId, query, modelId });

    return NextResponse.json({
      suggestions: result.suggestions,
      modelId: result.modelId,
      modelName: result.modelName,
      usage: result.usage,
    });
  } catch (error) {
    if (error instanceof NicheNotFoundError) {
      return NextResponse.json({ error: "Niche not found" }, { status: 404 });
    }
    console.error("Discovery error:", error);
    return NextResponse.json(
      { error: formatAiError(error, "Product discovery failed") },
      { status: 500 }
    );
  }
}
