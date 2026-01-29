import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { sql } from "@/lib/db";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const postId = parseInt(id);

  try {
    const posts = await sql`SELECT * FROM blog_posts WHERE id = ${postId} LIMIT 1`;
    if (posts.length === 0) {
      return NextResponse.json({ error: "Post not found" }, { status: 404 });
    }

    return NextResponse.json(posts[0]);
  } catch (error) {
    console.error("Error fetching blog post:", error);
    return NextResponse.json({ error: "Failed to fetch blog post" }, { status: 500 });
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const postId = parseInt(id);

  try {
    const body = await request.json();
    const { title, slug, content, excerpt, featured_image, status } = body;

    // Get current post to check status change
    const current = await sql`SELECT status FROM blog_posts WHERE id = ${postId}`;
    const wasPublished = current[0]?.status === 'published';
    const isPublishing = status === 'published' && !wasPublished;

    await sql`
      UPDATE blog_posts
      SET
        title = ${title},
        slug = ${slug},
        content = ${content},
        excerpt = ${excerpt || null},
        featured_image = ${featured_image || null},
        status = ${status || 'draft'},
        published_at = CASE
          WHEN ${isPublishing}::boolean THEN NOW()
          ELSE published_at
        END,
        updated_at = NOW()
      WHERE id = ${postId}
    `;

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error updating blog post:", error);
    return NextResponse.json({ error: "Failed to update blog post" }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const postId = parseInt(id);

  try {
    await sql`DELETE FROM blog_posts WHERE id = ${postId}`;
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error deleting blog post:", error);
    return NextResponse.json({ error: "Failed to delete blog post" }, { status: 500 });
  }
}
