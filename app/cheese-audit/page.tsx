import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { redirect } from 'next/navigation';
import CheeseAuditClient from './CheeseAuditClient';

export const metadata = { title: 'Cheese Content Audit | Admin' };

export default async function CheeseAuditPage() {
  const session = await getServerSession(authOptions);
  if (!session) {
    redirect('/auth/signin');
  }

  return (
    <main className="min-h-screen bg-gray-50 dark:bg-gray-900 p-4 md:p-8">
      <div className="max-w-7xl mx-auto">
        <div className="mb-8">
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white">
            Cheese Content Audit
          </h1>
          <p className="mt-2 text-gray-600 dark:text-gray-400">
            Generate AI content for each cheese, compare with existing data, edit if needed, then apply.
          </p>
        </div>
        <CheeseAuditClient />
      </div>
    </main>
  );
}
