import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import type { CheeseGenerationOutput } from '@/lib/ai-types';

interface ApplyRequest {
  id: number;
  content: CheeseGenerationOutput;
}

export async function POST(request: NextRequest) {
  const body = await request.json() as ApplyRequest;
  const { id, content } = body;

  if (!id || !content) {
    return NextResponse.json({ error: 'id and content are required' }, { status: 400 });
  }

  const { tasting_notes, pairing_suggestions, ratings } = content;

  await sql`
    UPDATE products
    SET
      tasting_notes = ${tasting_notes},
      pairing_suggestions = ${pairing_suggestions},
      ratings = ${JSON.stringify(ratings)}::jsonb,
      updated_at = NOW()
    WHERE id = ${id}
  `;

  return NextResponse.json({ success: true });
}
