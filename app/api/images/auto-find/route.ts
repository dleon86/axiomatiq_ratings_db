import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { searchProductImagesOnly } from "@/lib/tavily";
import { ingestBestProductImages } from "@/lib/image-ingest";
import { slugify } from "@/lib/amazon";

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const productName = typeof body.productName === "string" ? body.productName.trim() : "";
    const nicheSlug = typeof body.nicheSlug === "string" && body.nicheSlug.trim()
      ? body.nicheSlug.trim()
      : "axiomatiq-products";
    const maxImages = Math.min(3, Math.max(1, Number(body.maxImages) || 1));

    if (!productName) {
      return NextResponse.json({ error: "productName is required" }, { status: 400 });
    }

    const candidates = await searchProductImagesOnly(productName, nicheSlug);
    if (candidates.length === 0) {
      return NextResponse.json({
        results: [],
        message: "No product images found in web search. Try uploading or pasting a URL.",
      });
    }

    const { uploaded } = await ingestBestProductImages({
      candidates,
      folder: nicheSlug,
      namePrefix: slugify(productName),
      productName,
      maxImages,
      requireRelevant: true,
    });

    return NextResponse.json({
      results: uploaded.map((u) => ({
        url: u.url,
        publicId: u.publicId,
        width: u.width,
        height: u.height,
      })),
      message:
        uploaded.length === 0
          ? "No confident match found automatically. Use 'Browse & Pick Images' to choose manually."
          : undefined,
    });
  } catch (error) {
    console.error("Auto-find image error:", error);
    return NextResponse.json({ error: "Failed to find product images" }, { status: 500 });
  }
}
