import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { searchProductImagesOnly } from "@/lib/tavily";
import { rankProductImageCandidates } from "@/lib/image-ingest";

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const productName = typeof body.productName === "string" ? body.productName.trim() : "";
    const nicheSlug =
      typeof body.nicheSlug === "string" && body.nicheSlug.trim()
        ? body.nicheSlug.trim()
        : "axiomatiq-products";

    if (!productName) {
      return NextResponse.json({ error: "productName is required" }, { status: 400 });
    }

    const rawCandidates = await searchProductImagesOnly(productName, nicheSlug);
    const candidates = rankProductImageCandidates({
      candidates: rawCandidates,
      productName,
      niche: nicheSlug,
      limit: 12,
    });

    return NextResponse.json({ candidates });
  } catch (error) {
    console.error("Image search error:", error);
    return NextResponse.json({ error: "Failed to search for product images" }, { status: 500 });
  }
}
