import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { sql, Niche, AffiliateNetwork } from "@/lib/db";
import { ProductForm } from "@/components/ProductForm";

async function getNiches(): Promise<Niche[]> {
  const result = await sql`SELECT * FROM niches ORDER BY name`;
  return result as Niche[];
}

async function getNetworks(): Promise<AffiliateNetwork[]> {
  const result = await sql`SELECT id, name, api_type, created_at FROM affiliate_networks ORDER BY name`;
  return result as AffiliateNetwork[];
}

export default async function NewProductPage() {
  const session = await getServerSession(authOptions);
  if (!session) {
    redirect("/auth/signin");
  }

  const [niches, networks] = await Promise.all([
    getNiches(),
    getNetworks(),
  ]);

  if (niches.length === 0) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Add Product</h1>
        <div className="card text-center py-12">
          <p className="text-gray-600 dark:text-gray-400 mb-4">
            You need to create at least one niche before adding products.
          </p>
          <a href="/niches" className="btn btn-primary">
            Manage Niches
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Add Product</h1>
      <ProductForm niches={niches} networks={networks} />
    </div>
  );
}
