import { NextRequest, NextResponse } from 'next/server';
import { anthropic } from '@/lib/anthropic';
import type { CheeseGenerationInput, CheeseGenerationOutput } from '@/lib/ai-types';

export async function POST(request: NextRequest) {
  const body = await request.json() as CheeseGenerationInput;
  const { name, type, origin } = body;

  if (!name) {
    return NextResponse.json({ error: 'name is required' }, { status: 400 });
  }

  const typeStr = Array.isArray(type) ? type.join(', ') : (type ?? 'Unknown');
  const originStr = origin ?? 'Unknown';

  const prompt = `You are an expert cheesemonger and food writer. Generate authoritative, engaging content for the following cheese.

Cheese: ${name}
Type: ${typeStr}
Origin: ${originStr}

Respond with ONLY a JSON object matching this exact schema (no markdown, no explanation):
{
  "tasting_notes": "2-3 sentences describing flavor, texture, aroma. Be specific and evocative.",
  "pairing_suggestions": "2-3 sentences covering wine, beer, and food pairings. Be specific with varietals and complementary foods.",
  "ratings": {
    "flavor_intensity": <integer 1-10>,
    "complexity": <integer 1-10>,
    "creaminess": <integer 1-10>,
    "overall_rating": <integer 1-10>
  }
}`;

  const message = await anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 1024,
    messages: [{ role: 'user', content: prompt }],
  });

  const textContent = message.content.find(c => c.type === 'text');
  if (!textContent || textContent.type !== 'text') {
    return NextResponse.json({ error: 'No text response from Claude' }, { status: 500 });
  }

  let generated: CheeseGenerationOutput;
  try {
    generated = JSON.parse(textContent.text) as CheeseGenerationOutput;
  } catch {
    return NextResponse.json(
      { error: 'Failed to parse Claude response as JSON', raw: textContent.text },
      { status: 500 }
    );
  }

  return NextResponse.json(generated);
}
