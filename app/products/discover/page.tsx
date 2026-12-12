import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { sql } from "@/lib/db";
import { DiscoverPageClient } from "./client";

async function getPageData() {
  const [niches, networks] = await Promise.all([
    sql`SELECT id, name, slug, display_name FROM niches ORDER BY name`,
    sql`SELECT id, name FROM affiliate_networks ORDER BY name`,
  ]);

  const typedNetworks = networks as Array<{ id: number; name: string }>;
  const amazonNetwork = typedNetworks.find((n) => n.name.toLowerCase().includes("amazon"));

  return {
    niches: niches as Array<{ id: number; name: string; slug: string; display_name: string | null }>,
    amazonNetworkId: amazonNetwork?.id ?? typedNetworks[0]?.id ?? null,
  };
}

export default async function DiscoverPage() {
  const session = await getServerSession(authOptions);
  if (!session) {
    redirect("/auth/signin");
  }

  const { niches, amazonNetworkId } = await getPageData();

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Discover Products</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            AI product discovery + Tavily web research + automatic tagged Amazon link attachment
          </p>
        </div>
      </div>
      <DiscoverPageClient niches={niches} amazonNetworkId={amazonNetworkId} />
    </div>
  );
}
