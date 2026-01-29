import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { sql } from "@/lib/db";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    // Don't return credentials in the response
    const networks = await sql`
      SELECT id, name, api_type, created_at
      FROM affiliate_networks
      ORDER BY name
    `;
    return NextResponse.json(networks);
  } catch (error) {
    console.error("Error fetching networks:", error);
    return NextResponse.json({ error: "Failed to fetch networks" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const { name, api_type } = body;

    if (!name) {
      return NextResponse.json({ error: "Name is required" }, { status: 400 });
    }

    const result = await sql`
      INSERT INTO affiliate_networks (name, api_type)
      VALUES (${name}, ${api_type || 'manual'})
      RETURNING id
    `;

    return NextResponse.json({ id: result[0].id, success: true });
  } catch (error) {
    console.error("Error creating network:", error);
    return NextResponse.json({ error: "Failed to create network" }, { status: 500 });
  }
}
