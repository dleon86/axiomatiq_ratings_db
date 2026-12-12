import { v2 as cloudinary } from "cloudinary";

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

export interface UploadResult {
  url: string;
  publicId: string;
  width: number;
  height: number;
  format: string;
}

export async function uploadImage(
  file: File | Buffer | string,
  options: {
    folder?: string;
    publicId?: string;
    mimeType?: string;
    transformation?: Record<string, unknown>;
  } = {}
): Promise<UploadResult> {
  const { folder = "axiomatiq-products", publicId, mimeType = "image/jpeg", transformation } = options;

  let uploadData: string;

  if (typeof file === "string") {
    // Already a base64 or URL
    uploadData = file;
  } else if (Buffer.isBuffer(file)) {
    // Buffer to base64
    uploadData = `data:${mimeType};base64,${file.toString("base64")}`;
  } else {
    // File object
    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);
    const fileMime = file.type || mimeType;
    uploadData = `data:${fileMime};base64,${buffer.toString("base64")}`;
  }

  const result = await cloudinary.uploader.upload(uploadData, {
    folder,
    public_id: publicId,
    transformation: transformation || [
      { width: 800, height: 800, crop: "limit" },
      { quality: "auto:good" },
      { fetch_format: "auto" },
    ],
    resource_type: "image",
  });

  return {
    url: result.secure_url,
    publicId: result.public_id,
    width: result.width,
    height: result.height,
    format: result.format,
  };
}

export async function deleteImage(publicId: string): Promise<boolean> {
  try {
    const result = await cloudinary.uploader.destroy(publicId);
    return result.result === "ok";
  } catch (error) {
    console.error("Error deleting image:", error);
    return false;
  }
}

export function getOptimizedUrl(
  publicId: string,
  options: {
    width?: number;
    height?: number;
    crop?: string;
    quality?: string | number;
    format?: string;
  } = {}
): string {
  const {
    width = 400,
    height = 400,
    crop = "fill",
    quality = "auto:good",
    format = "auto",
  } = options;

  return cloudinary.url(publicId, {
    transformation: [
      { width, height, crop },
      { quality },
      { fetch_format: format },
    ],
    secure: true,
  });
}

export { cloudinary };
