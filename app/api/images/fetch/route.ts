import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { uploadImage } from "@/lib/cloudinary";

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

    const results = [];
    const errors = [];

    for (let i = 0; i < urls.length; i++) {
      try {
        const url = urls[i].trim();
        if (!url.startsWith("http")) {
          errors.push({ url, error: "Invalid URL" });
          continue;
        }

        // Download the image
        const imageResponse = await fetch(url);
        if (!imageResponse.ok) {
          errors.push({ url, error: `HTTP ${imageResponse.status}` });
          continue;
        }

        const buffer = Buffer.from(await imageResponse.arrayBuffer());

        // Build public ID
        const publicId = namePrefix
          ? `${namePrefix}-${i + 1}`
          : undefined;

        const result = await uploadImage(buffer, {
          folder: folder || "axiomatiq-products",
          publicId,
        });

        results.push({
          url: result.url,
          publicId: result.publicId,
          width: result.width,
          height: result.height,
        });
      } catch (err) {
        errors.push({
          url: urls[i],
          error: err instanceof Error ? err.message : "Unknown error",
        });
      }
    }

    return NextResponse.json({ results, errors });
  } catch (error) {
    console.error("Image fetch error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to fetch images" },
      { status: 500 }
    );
  }
}
