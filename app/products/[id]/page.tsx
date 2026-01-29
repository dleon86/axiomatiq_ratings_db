import { getServerSession } from "next-auth";
import { redirect, notFound } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { sql, Product, Niche, AffiliateNetwork } from "@/lib/db";
import { ProductForm } from "@/components/ProductForm";

interface ProductListing {
  id: number;
  network_id: number;
  network_name: string;
  external_id: string | null;
  affiliate_url: string | null;
  current_price: number | null;
  weight: string | null;
  unit: string | null;
}

async function getProduct(id: number): Promise<(Product & { listings: ProductListing[] }) | null> {
  const products = await sql`
    SELECT p.*, n.name as niche_name
    FROM products p
    JOIN niches n ON p.niche_id = n.id
    WHERE p.id = ${id}
    LIMIT 1
  `;

  if (products.length === 0) return null;

  const listings = await sql`
    SELECT pl.*, an.name as network_name
    FROM product_listings pl
    JOIN affiliate_networks an ON pl.network_id = an.id
    WHERE pl.product_id = ${id}
  `;

  return {
    ...(products[0] as Product),
    listings: listings as ProductListing[],
  };
}

async function getNiches(): Promise<Niche[]> {
  const result = await sql`SELECT * FROM niches ORDER BY name`;
  return result as Niche[];
}

async function getNetworks(): Promise<AffiliateNetwork[]> {
  const result = await sql`SELECT id, name, api_type, created_at FROM affiliate_networks ORDER BY name`;
  return result as AffiliateNetwork[];
}

export default async function EditProductPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await getServerSession(authOptions);
  if (!session) {
    redirect("/auth/signin");
  }

  const { id } = await params;
  const productId = parseInt(id);

  const [product, niches, networks] = await Promise.all([
    getProduct(productId),
    getNiches(),
    getNetworks(),
  ]);

  if (!product) {
    notFound();
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Edit Product</h1>
      <ProductForm product={product} niches={niches} networks={networks} />
    </div>
  );
}
