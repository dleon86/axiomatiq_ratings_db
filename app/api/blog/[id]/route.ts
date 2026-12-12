import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { sql } from "@/lib/db";

function parsePositiveInt(value: string): number | null {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const postId = parsePositiveInt(id);
  if (!postId) {
    return NextResponse.json({ error: "Invalid post ID" }, { status: 400 });
  }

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
  const postId = parsePositiveInt(id);
  if (!postId) {
    return NextResponse.json({ error: "Invalid post ID" }, { status: 400 });
  }

  try {
    const body = await request.json();
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const slug = typeof body.slug === "string" ? body.slug.trim() : "";
    const content = typeof body.content === "string" ? body.content : "";
    const excerpt = typeof body.excerpt === "string" && body.excerpt.trim() ? body.excerpt.trim() : null;
    const featuredImage =
      typeof body.featured_image === "string" && body.featured_image.trim()
        ? body.featured_image.trim()
        : null;
    const affiliateLink =
      typeof body.affiliate_link === "string" && body.affiliate_link.trim()
        ? body.affiliate_link.trim()
        : null;
    const status = body.status === "published" ? "published" : "draft";
    const nicheId = body.niche_id ? Number(body.niche_id) : null;

    if (!title || !slug || !content) {
      return NextResponse.json(
        { error: "Title, slug, and content are required" },
        { status: 400 }
      );
    }

    const current = (await sql`SELECT status, published_at FROM blog_posts WHERE id = ${postId}`) as Array<{
      status: string | null;
      published_at: Date | null;
    }>;
    if (current.length === 0) {
      return NextResponse.json({ error: "Post not found" }, { status: 404 });
    }

    const wasPublished = current[0].status === "published";
    const publishedAt =
      status === "published" && !wasPublished
        ? new Date().toISOString()
        : current[0].published_at
        ? new Date(current[0].published_at).toISOString()
        : null;

    await sql`
      UPDATE blog_posts
      SET
        niche_id = ${nicheId && Number.isInteger(nicheId) ? nicheId : null},
        title = ${title},
        slug = ${slug},
        content = ${content},
        excerpt = ${excerpt},
        featured_image = ${featuredImage},
        affiliate_link = ${affiliateLink},
        status = ${status},
        published_at = ${publishedAt},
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
  const postId = parsePositiveInt(id);
  if (!postId) {
    return NextResponse.json({ error: "Invalid post ID" }, { status: 400 });
  }

  try {
    await sql`DELETE FROM blog_posts WHERE id = ${postId}`;
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error deleting blog post:", error);
    return NextResponse.json({ error: "Failed to delete blog post" }, { status: 500 });
  }
}
