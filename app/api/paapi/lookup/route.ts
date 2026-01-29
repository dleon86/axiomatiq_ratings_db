import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { lookupAsin, extractAsinFromUrl } from "@/lib/paapi";

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const { input } = body;

    if (!input) {
      return NextResponse.json({ error: "Input is required" }, { status: 400 });
    }

    // Extract ASIN from input (could be ASIN or URL)
    const asin = extractAsinFromUrl(input);
    if (!asin) {
      return NextResponse.json(
        { error: "Could not extract ASIN from input. Please enter a valid ASIN or Amazon product URL." },
        { status: 400 }
      );
    }

    const product = await lookupAsin(asin);
    return NextResponse.json(product);
  } catch (error) {
    console.error("PAAPI lookup error:", error);
    const message = error instanceof Error ? error.message : "Failed to look up product";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
