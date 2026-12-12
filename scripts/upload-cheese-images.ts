import { config } from "dotenv";
import path from "node:path";
import fs from "node:fs/promises";
import { neon } from "@neondatabase/serverless";
import { v2 as cloudinary } from "cloudinary";

config();

const databaseUrl = process.env.POSTGRES_DATABASE_URL;
if (!databaseUrl) {
  throw new Error("POSTGRES_DATABASE_URL is required");
}

if (
  !process.env.CLOUDINARY_CLOUD_NAME ||
  !process.env.CLOUDINARY_API_KEY ||
  !process.env.CLOUDINARY_API_SECRET
) {
  throw new Error("Cloudinary credentials (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET) are required");
}

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const sql = neon(databaseUrl);

const TASTEMONGERS_PUBLIC_DIR = path.resolve(
  process.cwd(),
  "..",
  "tastemongers_website_public",
  "tastemongers",
  "public"
);

function mimeForExt(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  return "image/jpeg";
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

async function uploadLegacyCheeseImages() {
  console.log("Scanning cheese products with local /images/ paths...");

  const rows = (await sql`
    SELECT p.id, p.name, p.cloudinary_url, p.images
    FROM products p
    JOIN niches n ON p.niche_id = n.id
    WHERE n.slug = 'cheese'
    ORDER BY p.name
  `) as Array<{
    id: number;
    name: string;
    cloudinary_url: string | null;
    images: Array<{ url: string; publicId: string; sort_order: number }> | null;
  }>;

  let uploaded = 0;
  let skipped = 0;
  let failed = 0;

  for (const row of rows) {
    const currentUrl = row.cloudinary_url || "";
    if (currentUrl.startsWith("https://res.cloudinary.com/")) {
      skipped++;
      continue;
    }

    // Determine local path from cloudinary_url or fallback to slugified cheese name
    const relativePath = currentUrl.startsWith("/images/")
      ? currentUrl.replace(/^\/+/, "")
      : path.join("images", "cheeses", `${slugify(row.name)}.jpg`);

    const localFilePath = path.join(TASTEMONGERS_PUBLIC_DIR, relativePath);

    try {
      await fs.access(localFilePath);
    } catch {
      console.warn(`  [SKIP] Local image not found for "${row.name}": ${localFilePath}`);
      failed++;
      continue;
    }

    try {
      const buffer = await fs.readFile(localFilePath);
      const mime = mimeForExt(localFilePath);
      const dataUri = `data:${mime};base64,${buffer.toString("base64")}`;
      const publicId = slugify(row.name);

      const result = await cloudinary.uploader.upload(dataUri, {
        folder: "cheese",
        public_id: publicId,
        overwrite: true,
        transformation: [
          { width: 800, height: 800, crop: "limit" },
          { quality: "auto:good" },
          { fetch_format: "auto" },
        ],
        resource_type: "image",
      });

      const updatedImages = [
        {
          url: result.secure_url,
          publicId: result.public_id,
          sort_order: 0,
        },
      ];

      await sql`
        UPDATE products
        SET
          cloudinary_url = ${result.secure_url},
          images = ${JSON.stringify(updatedImages)}::jsonb,
          updated_at = NOW()
        WHERE id = ${row.id}
      `;

      console.log(`  [OK] ${row.name} -> ${result.secure_url}`);
      uploaded++;
    } catch (err) {
      console.error(`  [ERR] Failed to upload "${row.name}":`, err);
      failed++;
    }
  }

  console.log(`\nDone! Uploaded: ${uploaded}, Already on Cloudinary: ${skipped}, Failed/Missing: ${failed}`);
}

uploadLegacyCheeseImages()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Fatal error:", err);
    process.exit(1);
  });
