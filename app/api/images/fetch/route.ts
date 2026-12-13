import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { ingestSingleImageToCloudinary } from "@/lib/image-ingest";

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { urls, folder, namePrefix } = await request.json();

    if (!urls || !Array.isArray(urls) || urls.length === 0) {
      return NextResponse.json({ error: "urls array is required" }, { status: 400 });
    }

    if (urls.length > 10) {
      return NextResponse.json({ error: "Maximum 10 images per request" }, { status: 400 });
    }

    const safeFolder =
      typeof folder === "string" && /^[a-z0-9/_-]+$/i.test(folder)
        ? folder
        : "axiomatiq-products";
    const safePrefix =
      typeof namePrefix === "string"
        ? namePrefix
            .toLowerCase()
            .replace(/[^a-z0-9-]+/g, "-")
            .replace(/^-|-$/g, "")
            .slice(0, 60)
        : undefined;

    const results = [];
    const errors = [];

    for (let i = 0; i < urls.length; i++) {
      const rawUrl = typeof urls[i] === "string" ? urls[i].trim() : "";
      try {
        const publicId = safePrefix ? `${safePrefix}-${Date.now()}-${i + 1}` : undefined;
        const result = await ingestSingleImageToCloudinary({
          rawUrl,
          folder: safeFolder,
          publicId,
          enforceQuality: false,
        });
        results.push({
          url: result.url,
          publicId: result.publicId,
          width: result.width,
          height: result.height,
        });
      } catch (err) {
        errors.push({
          url: rawUrl,
          error: err instanceof Error ? err.message : "Failed to fetch image",
        });
      }
    }

    return NextResponse.json({ results, errors });
  } catch (error) {
    console.error("Image fetch error:", error);
    return NextResponse.json({ error: "Failed to fetch images" }, { status: 500 });
  }
}
