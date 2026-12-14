import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { backfillListingService } from "@/lib/services/discover";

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
      typeof body.nicheSlug === "string" && body.nicheSlug.trim() ? body.nicheSlug.trim() : "";

    if (!productName) {
      return NextResponse.json({ error: "productName is required" }, { status: 400 });
    }

    const result = await backfillListingService({ productName, nicheSlug });
    return NextResponse.json(result);
  } catch (error) {
    console.error("Auto-find listing error:", error);
    return NextResponse.json(
      { error: "Failed to fetch price and size information" },
      { status: 500 }
    );
  }
}
