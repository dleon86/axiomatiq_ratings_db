import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import dns from "node:dns/promises";
import net from "node:net";
import { authOptions } from "@/lib/auth";
import { uploadImage } from "@/lib/cloudinary";

const MAX_BYTES = 10 * 1024 * 1024; // 10MB
const FETCH_TIMEOUT_MS = 10_000;
const ALLOWED_MIME_PREFIXES = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"];

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split(".").map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === "::1" || lower === "::") return true;
    if (lower.startsWith("fc") || lower.startsWith("fd")) return true; // ULA
    if (lower.startsWith("fe80") || lower.startsWith("fe9") || lower.startsWith("fea") || lower.startsWith("feb")) return true;
    if (lower.startsWith("::ffff:")) {
      return isPrivateIp(lower.slice(7));
    }
    return false;
  }
  return true;
}

async function assertSafeUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Invalid URL format");
  }

  if (parsed.protocol !== "https:") {
    throw new Error("Only HTTPS URLs are allowed");
  }

  const host = parsed.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("Private or local hostnames are not allowed");
  }

  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      throw new Error("Private IP addresses are not allowed");
    }
    return parsed;
  }

  const records = await dns.lookup(host, { all: true });
  if (records.length === 0) {
    throw new Error("Hostname could not be resolved");
  }
  for (const record of records) {
    if (isPrivateIp(record.address)) {
      throw new Error("Hostname resolves to a private IP address");
    }
  }

  return parsed;
}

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

    const safeFolder = typeof folder === "string" && /^[a-z0-9/_-]+$/i.test(folder)
      ? folder
      : "axiomatiq-products";
    const safePrefix = typeof namePrefix === "string"
      ? namePrefix.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "").slice(0, 60)
      : undefined;

    const results = [];
    const errors = [];

    for (let i = 0; i < urls.length; i++) {
      const rawUrl = typeof urls[i] === "string" ? urls[i].trim() : "";
      try {
        const safeUrl = await assertSafeUrl(rawUrl);

        const imageResponse = await fetch(safeUrl.toString(), {
          redirect: "error",
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
          headers: {
            "User-Agent": "AxiomatiqImageFetcher/1.0",
          },
        });

        if (!imageResponse.ok) {
          errors.push({ url: rawUrl, error: `HTTP ${imageResponse.status}` });
          continue;
        }

        const contentType = (imageResponse.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
        if (!ALLOWED_MIME_PREFIXES.includes(contentType)) {
          errors.push({ url: rawUrl, error: `Unsupported content type: ${contentType || "unknown"}` });
          continue;
        }

        const contentLengthHeader = imageResponse.headers.get("content-length");
        if (contentLengthHeader && parseInt(contentLengthHeader, 10) > MAX_BYTES) {
          errors.push({ url: rawUrl, error: "Image exceeds 10MB limit" });
          continue;
        }

        const arrayBuffer = await imageResponse.arrayBuffer();
        if (arrayBuffer.byteLength > MAX_BYTES) {
          errors.push({ url: rawUrl, error: "Image exceeds 10MB limit" });
          continue;
        }

        const buffer = Buffer.from(arrayBuffer);
        const publicId = safePrefix ? `${safePrefix}-${Date.now()}-${i + 1}` : undefined;

        const result = await uploadImage(buffer, {
          folder: safeFolder,
          publicId,
          mimeType: contentType,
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
