import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { getNiches } from "@/lib/db";
import ContentAuditClient from "./ContentAuditClient";

export default async function ContentAuditPage() {
  const session = await getServerSession(authOptions);
  if (!session) {
    redirect("/auth/signin");
  }

  const niches = await getNiches();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
          AI Content Audit Studio
        </h1>
        <p className="text-gray-500 dark:text-gray-400 mt-1">
          Generate, review, edit, and apply AI descriptions and rubric ratings across Cheese and Chef&apos;s Knives.
        </p>
      </div>
      <ContentAuditClient
        niches={niches.map((n) => ({
          id: n.id,
          name: n.name,
          slug: n.slug,
          display_name: n.display_name,
        }))}
      />
    </div>
  );
}
