import CryptoJS from "crypto-js";

interface PaapiConfig {
  accessKey: string;
  secretKey: string;
  partnerTag: string;
  host: string;
  region: string;
}

interface ProductInfo {
  asin: string;
  title: string;
  price: number | null;
  currency: string | null;
  imageUrl: string | null;
  detailPageUrl: string;
  features: string[];
  weight: string | null;
  unit: string | null;
  rawResponse: Record<string, unknown>;
}

function getConfig(): PaapiConfig {
  const accessKey = process.env.AMAZON_ACCESS_KEY;
  const secretKey = process.env.AMAZON_SECRET_KEY;
  const partnerTag = process.env.AMAZON_PARTNER_TAG;
  const host = process.env.AMAZON_HOST || "webservices.amazon.com";
  const region = process.env.AMAZON_REGION || "us-east-1";

  if (!accessKey || !secretKey || !partnerTag) {
    throw new Error("Amazon PAAPI credentials not configured");
  }

  return { accessKey, secretKey, partnerTag, host, region };
}

function createSignature(
  stringToSign: string,
  secretKey: string,
  dateStamp: string,
  region: string,
  service: string
): string {
  const kDate = CryptoJS.HmacSHA256(dateStamp, "AWS4" + secretKey);
  const kRegion = CryptoJS.HmacSHA256(region, kDate);
  const kService = CryptoJS.HmacSHA256(service, kRegion);
  const kSigning = CryptoJS.HmacSHA256("aws4_request", kService);
  return CryptoJS.HmacSHA256(stringToSign, kSigning).toString(CryptoJS.enc.Hex);
}

function createAuthorizationHeader(
  config: PaapiConfig,
  amzDate: string,
  dateStamp: string,
  payload: string
): string {
  const method = "POST";
  const service = "ProductAdvertisingAPI";
  const target = "com.amazon.paapi5.v1.ProductAdvertisingAPIv1.GetItems";
  const contentType = "application/json; charset=UTF-8";
  const canonicalUri = "/paapi5/getitems";

  // Create canonical request
  const payloadHash = CryptoJS.SHA256(payload).toString(CryptoJS.enc.Hex);
  const signedHeaders = "content-encoding;content-type;host;x-amz-date;x-amz-target";

  const canonicalHeaders = [
    "content-encoding:amz-1.0",
    `content-type:${contentType}`,
    `host:${config.host}`,
    `x-amz-date:${amzDate}`,
    `x-amz-target:${target}`,
  ].join("\n") + "\n";

  const canonicalRequest = [
    method,
    canonicalUri,
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  // Create string to sign
  const algorithm = "AWS4-HMAC-SHA256";
  const credentialScope = `${dateStamp}/${config.region}/${service}/aws4_request`;
  const canonicalRequestHash = CryptoJS.SHA256(canonicalRequest).toString(CryptoJS.enc.Hex);

  const stringToSign = [
    algorithm,
    amzDate,
    credentialScope,
    canonicalRequestHash,
  ].join("\n");

  // Create signature
  const signature = createSignature(stringToSign, config.secretKey, dateStamp, config.region, service);

  // Create authorization header
  return `${algorithm} Credential=${config.accessKey}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
}

export async function lookupAsin(asin: string): Promise<ProductInfo> {
  const config = getConfig();

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);

  const payload = JSON.stringify({
    PartnerTag: config.partnerTag,
    PartnerType: "Associates",
    Marketplace: "www.amazon.com",
    ItemIds: [asin],
    Resources: [
      "ItemInfo.Title",
      "ItemInfo.Features",
      "ItemInfo.ProductInfo",
      "Offers.Listings.Price",
      "Images.Primary.Large",
      "BrowseNodeInfo.BrowseNodes",
    ],
  });

  const authorization = createAuthorizationHeader(config, amzDate, dateStamp, payload);

  const response = await fetch(`https://${config.host}/paapi5/getitems`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json; charset=UTF-8",
      "Content-Encoding": "amz-1.0",
      "X-Amz-Date": amzDate,
      "X-Amz-Target": "com.amazon.paapi5.v1.ProductAdvertisingAPIv1.GetItems",
      "Authorization": authorization,
      "Host": config.host,
    },
    body: payload,
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`PAAPI request failed: ${response.status} - ${errorText}`);
  }

  const data = await response.json();

  if (data.Errors && data.Errors.length > 0) {
    throw new Error(`PAAPI error: ${data.Errors[0].Message}`);
  }

  const item = data.ItemsResult?.Items?.[0];
  if (!item) {
    throw new Error(`No product found for ASIN: ${asin}`);
  }

  // Extract price
  let price: number | null = null;
  let currency: string | null = null;
  const listing = item.Offers?.Listings?.[0];
  if (listing?.Price?.Amount) {
    price = listing.Price.Amount;
    currency = listing.Price.Currency || "USD";
  }

  // Extract weight
  let weight: string | null = null;
  let unit: string | null = null;
  const productInfo = item.ItemInfo?.ProductInfo;
  if (productInfo?.ItemDimensions?.Weight) {
    weight = productInfo.ItemDimensions.Weight.DisplayValue?.toString() || null;
    unit = productInfo.ItemDimensions.Weight.Unit || null;
  }

  return {
    asin: item.ASIN,
    title: item.ItemInfo?.Title?.DisplayValue || asin,
    price,
    currency,
    imageUrl: item.Images?.Primary?.Large?.URL || null,
    detailPageUrl: item.DetailPageURL,
    features: item.ItemInfo?.Features?.DisplayValues || [],
    weight,
    unit,
    rawResponse: item,
  };
}

export async function lookupAsins(asins: string[]): Promise<Map<string, ProductInfo>> {
  const results = new Map<string, ProductInfo>();

  // PAAPI allows max 10 ASINs per request
  const chunks: string[][] = [];
  for (let i = 0; i < asins.length; i += 10) {
    chunks.push(asins.slice(i, i + 10));
  }

  for (const chunk of chunks) {
    const config = getConfig();

    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
    const dateStamp = amzDate.slice(0, 8);

    const payload = JSON.stringify({
      PartnerTag: config.partnerTag,
      PartnerType: "Associates",
      Marketplace: "www.amazon.com",
      ItemIds: chunk,
      Resources: [
        "ItemInfo.Title",
        "Offers.Listings.Price",
        "Images.Primary.Large",
      ],
    });

    const authorization = createAuthorizationHeader(config, amzDate, dateStamp, payload);

    try {
      const response = await fetch(`https://${config.host}/paapi5/getitems`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json; charset=UTF-8",
          "Content-Encoding": "amz-1.0",
          "X-Amz-Date": amzDate,
          "X-Amz-Target": "com.amazon.paapi5.v1.ProductAdvertisingAPIv1.GetItems",
          "Authorization": authorization,
          "Host": config.host,
        },
        body: payload,
      });

      if (response.ok) {
        const data = await response.json();
        const items = data.ItemsResult?.Items || [];

        for (const item of items) {
          const listing = item.Offers?.Listings?.[0];
          results.set(item.ASIN, {
            asin: item.ASIN,
            title: item.ItemInfo?.Title?.DisplayValue || item.ASIN,
            price: listing?.Price?.Amount || null,
            currency: listing?.Price?.Currency || null,
            imageUrl: item.Images?.Primary?.Large?.URL || null,
            detailPageUrl: item.DetailPageURL,
            features: [],
            weight: null,
            unit: null,
            rawResponse: item,
          });
        }
      }
    } catch (error) {
      console.error("Error fetching chunk:", error);
    }

    // Rate limiting: wait between chunks
    if (chunks.length > 1) {
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
  }

  return results;
}

// Helper to extract ASIN from various Amazon URL formats
export function extractAsinFromUrl(url: string): string | null {
  // Match various Amazon URL patterns
  const patterns = [
    /\/dp\/([A-Z0-9]{10})/i,
    /\/gp\/product\/([A-Z0-9]{10})/i,
    /\/product\/([A-Z0-9]{10})/i,
    /\/ASIN\/([A-Z0-9]{10})/i,
    /amzn\.to\/([A-Z0-9]+)/i, // Short URLs - need to follow redirect
  ];

  for (const pattern of patterns) {
    const match = url.match(pattern);
    if (match && match[1].length === 10) {
      return match[1];
    }
  }

  // Check if the input itself is an ASIN
  if (/^[A-Z0-9]{10}$/i.test(url.trim())) {
    return url.trim().toUpperCase();
  }

  return null;
}
