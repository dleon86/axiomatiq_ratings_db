import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { sql } from "@/lib/db";
import { DiscoverPageClient } from "./client";

async function getNiches() {
  const result = await sql`SELECT id, name, display_name FROM niches ORDER BY name`;
  return result as { id: number; name: string; display_name: string | null }[];
}

export default async function DiscoverPage() {
  const session = await getServerSession(authOptions);
  if (!session) {
    redirect("/auth/signin");
  }

  const niches = await getNiches();

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Discover Products</h1>
      </div>
      <DiscoverPageClient niches={niches} />
    </div>
  );
}
