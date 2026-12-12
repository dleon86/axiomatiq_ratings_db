import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import { authOptions } from "@/lib/auth";
import { getNiches, getAffiliateNetworks } from "@/lib/db";
import { ProductForm } from "@/components/ProductForm";

export default async function NewProductPage({
  searchParams,
}: {
  searchParams: Promise<{ niche?: string }>;
}) {
  const session = await getServerSession(authOptions);
  if (!session) {
    redirect("/auth/signin");
  }

  const [params, niches, networks] = await Promise.all([
    searchParams,
    getNiches(),
    getAffiliateNetworks(),
  ]);

  const initialNicheId = params.niche ? Number(params.niche) : undefined;

  if (niches.length === 0) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Add Product</h1>
        <div className="card text-center py-12">
          <p className="text-gray-600 dark:text-gray-400 mb-4">
            You need to create at least one niche before adding products.
          </p>
          <Link href="/niches" className="btn btn-primary">
            Manage Niches
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Add Product</h1>
      <ProductForm
        niches={niches}
        networks={networks}
        initialNicheId={initialNicheId && Number.isInteger(initialNicheId) ? initialNicheId : undefined}
      />
    </div>
  );
}
