import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { extractAsin, buildAmazonAffiliateUrl, getPartnerTag } from "@/lib/amazon";

const ALLOWED_REDIRECT_HOSTS = ["amzn.to", "a.co", "amazon.com", "www.amazon.com"];

function isAllowedAmazonHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    ALLOWED_REDIRECT_HOSTS.includes(lower) ||
    lower.endsWith(".amazon.com")
  );
}

async function resolveShortUrl(shortUrl: string): Promise<string> {
  let current = shortUrl;
  for (let hop = 0; hop < 5; hop++) {
    const parsed = new URL(current);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      throw new Error("Only HTTP/HTTPS URLs are supported");
    }
    if (!isAllowedAmazonHost(parsed.hostname)) {
      throw new Error("Only Amazon and amzn.to URLs are supported");
    }

    const directAsin = extractAsin(current);
    if (directAsin) return current;

    const res = await fetch(current, {
      method: "HEAD",
      redirect: "manual",
      signal: AbortSignal.timeout(8_000),
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; AxiomatiqLinkHelper/1.0)",
      },
    });

    const location = res.headers.get("location");
    if (!location) break;
    current = new URL(location, current).toString();
  }
  return current;
}

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const input = typeof body.input === "string" ? body.input.trim() : "";
    if (!input) {
      return NextResponse.json({ error: "URL or ASIN is required" }, { status: 400 });
    }

    const partnerTag = getPartnerTag();
    let asin = extractAsin(input);

    if (!asin && /^https?:\/\//i.test(input)) {
      const resolved = await resolveShortUrl(input);
      asin = extractAsin(resolved);
    }

    if (!asin) {
      return NextResponse.json(
        { error: "Could not find a 10-character Amazon ASIN in that URL or input" },
        { status: 400 }
      );
    }

    return NextResponse.json({
      asin,
      affiliateUrl: buildAmazonAffiliateUrl(asin, partnerTag),
      partnerTag,
    });
  } catch (error) {
    console.error("Amazon URL parse error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to parse Amazon link" },
      { status: 400 }
    );
  }
}
