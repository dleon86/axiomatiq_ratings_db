import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import { authOptions } from "@/lib/auth";
import { sql } from "@/lib/db";

interface NicheWithStats {
  id: number;
  name: string;
  slug: string;
  display_name: string | null;
  product_count: number;
  rubric_count: number;
}

async function getNiches(): Promise<NicheWithStats[]> {
  const result = await sql`
    SELECT
      n.id, n.name, n.slug, n.display_name,
      COUNT(DISTINCT p.id)::int as product_count,
      COUNT(DISTINCT r.id)::int as rubric_count
    FROM niches n
    LEFT JOIN products p ON n.id = p.niche_id
    LEFT JOIN rating_rubrics r ON n.id = r.niche_id
    GROUP BY n.id, n.name, n.slug, n.display_name
    ORDER BY n.name
  `;
  return result as NicheWithStats[];
}

export default async function NichesPage() {
  const session = await getServerSession(authOptions);
  if (!session) {
    redirect("/auth/signin");
  }

  const niches = await getNiches();

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Niches</h1>
        <Link href="/niches/new" className="btn btn-primary">
          + Add Niche
        </Link>
      </div>

      {niches.length === 0 ? (
        <div className="card text-center py-12">
          <svg
            className="w-16 h-16 mx-auto text-gray-400"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10"
            />
          </svg>
          <h3 className="mt-4 text-lg font-medium text-gray-900 dark:text-white">
            No niches yet
          </h3>
          <p className="mt-2 text-gray-500 dark:text-gray-400">
            Create your first niche to start adding products.
          </p>
          <Link href="/niches/new" className="btn btn-primary mt-4 inline-block">
            Create Niche
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {niches.map((niche) => (
            <Link
              key={niche.id}
              href={`/niches/${niche.id}`}
              className="card hover:shadow-lg transition-shadow"
            >
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                {niche.display_name || niche.name}
              </h3>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                /{niche.slug}
              </p>
              <div className="mt-4 flex space-x-4 text-sm">
                <span className="text-gray-600 dark:text-gray-300">
                  <strong className="text-blue-600 dark:text-blue-400">{niche.product_count}</strong> products
                </span>
                <span className="text-gray-600 dark:text-gray-300">
                  <strong className="text-green-600 dark:text-green-400">{niche.rubric_count}</strong> rating metrics
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
