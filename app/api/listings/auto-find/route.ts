import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { searchAmazon, searchProduct } from "@/lib/tavily";
import { mergeListingEstimates, parseListingFromText } from "@/lib/listing-parser";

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

    const amazon = await searchAmazon(productName);

    // If Amazon snippet already yields both price & weight/unit, avoid extra search;
    // otherwise do a quick general product search to pick up typical retail price/size.
    let estimate = mergeListingEstimates({
      amazonTitle: amazon.title,
      amazonSnippet: amazon.snippet,
      nicheSlug,
    });

    if (estimate.price === null || !estimate.weight) {
      const web = await searchProduct(productName, nicheSlug || "product", []);
      const combinedWebText = web.results
        .map((r) => `${r.title} ${r.content}`)
        .join(" | ");
      const fromWeb = parseListingFromText(combinedWebText, nicheSlug);

      estimate = {
        price: estimate.price ?? fromWeb.price,
        weight: estimate.weight ?? fromWeb.weight,
        unit: estimate.weight ? estimate.unit : fromWeb.unit ?? estimate.unit,
        pack_info: estimate.pack_info ?? fromWeb.pack_info,
        confidence:
          estimate.confidence === "high"
            ? "high"
            : fromWeb.price !== null || fromWeb.weight !== null
            ? "medium"
            : "low",
        source_note:
          estimate.source_note ||
          (fromWeb.price !== null || fromWeb.weight !== null
            ? "Extracted from web retail snippets (verify live price)"
            : "No retail price or size found in search snippets"),
      };
    }

    return NextResponse.json({
      asin: amazon.asin,
      affiliateUrl: amazon.direct ? amazon.url : null,
      searchUrl: amazon.url,
      direct: amazon.direct,
      price: estimate.price,
      weight: estimate.weight,
      unit: estimate.unit,
      pack_info: estimate.pack_info,
      confidence: estimate.confidence,
      source_note: estimate.source_note,
    });
  } catch (error) {
    console.error("Auto-find listing error:", error);
    return NextResponse.json(
      { error: "Failed to fetch price and size information" },
      { status: 500 }
    );
  }
}
