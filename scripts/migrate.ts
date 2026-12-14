import { config } from "dotenv";
import { neon } from "@neondatabase/serverless";
import { normalizeProductTypes } from "../lib/types";
import { slugifyProductName } from "../lib/validation";

// Load environment variables from .env file
config();

const databaseUrl = process.env.POSTGRES_DATABASE_URL;
if (!databaseUrl) {
  throw new Error("POSTGRES_DATABASE_URL environment variable is required");
}

const sql = neon(databaseUrl);

async function createSchema() {
  console.log("Creating database schema...");

  // Create niches table
  await sql`
    CREATE TABLE IF NOT EXISTS niches (
      id SERIAL PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      slug VARCHAR(100) UNIQUE NOT NULL,
      display_name VARCHAR(255),
      created_at TIMESTAMP DEFAULT NOW()
    )
  `;
  console.log("Created niches table");

  // Create rating_rubrics table
  await sql`
    CREATE TABLE IF NOT EXISTS rating_rubrics (
      id SERIAL PRIMARY KEY,
      niche_id INT REFERENCES niches(id),
      metric_key VARCHAR(100) NOT NULL,
      display_name VARCHAR(255) NOT NULL,
      description TEXT,
      min_value INT DEFAULT 1,
      max_value INT DEFAULT 10,
      sort_order INT DEFAULT 0
    )
  `;
  console.log("Created rating_rubrics table");

  // Create trusted_sources table
  await sql`
    CREATE TABLE IF NOT EXISTS trusted_sources (
      id SERIAL PRIMARY KEY,
      niche_id INT REFERENCES niches(id),
      domain VARCHAR(255) NOT NULL,
      priority INT DEFAULT 0
    )
  `;
  console.log("Created trusted_sources table");

  // Create products table
  await sql`
    CREATE TABLE IF NOT EXISTS products (
      id SERIAL PRIMARY KEY,
      niche_id INT REFERENCES niches(id),
      name VARCHAR(255) NOT NULL,
      type VARCHAR(100),
      origin VARCHAR(100),
      ratings JSONB,
      research_data JSONB,
      tasting_notes TEXT,
      pairing_suggestions TEXT,
      cloudinary_url VARCHAR(500),
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW()
    )
  `;
  console.log("Created products table");

  // Create affiliate_networks table
  await sql`
    CREATE TABLE IF NOT EXISTS affiliate_networks (
      id SERIAL PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      api_type VARCHAR(50),
      credentials JSONB,
      created_at TIMESTAMP DEFAULT NOW()
    )
  `;
  console.log("Created affiliate_networks table");

  // Create product_listings table
  await sql`
    CREATE TABLE IF NOT EXISTS product_listings (
      id SERIAL PRIMARY KEY,
      product_id INT REFERENCES products(id),
      network_id INT REFERENCES affiliate_networks(id),
      external_id VARCHAR(50),
      affiliate_url VARCHAR(500),
      current_price DECIMAL(10,2),
      price_updated_at TIMESTAMP,
      weight VARCHAR(50),
      unit VARCHAR(20),
      raw_api_data JSONB,
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW()
    )
  `;
  console.log("Created product_listings table");

  // Create blog_posts table
  await sql`
    CREATE TABLE IF NOT EXISTS blog_posts (
      id SERIAL PRIMARY KEY,
      title VARCHAR(255) NOT NULL,
      slug VARCHAR(255) UNIQUE NOT NULL,
      content TEXT NOT NULL,
      excerpt TEXT,
      featured_image VARCHAR(500),
      status VARCHAR(20) DEFAULT 'draft',
      published_at TIMESTAMP,
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW()
    )
  `;
  console.log("Created blog_posts table");

  console.log("Schema creation complete!");
}

async function seedInitialData() {
  console.log("\nSeeding initial data...");

  // Check if cheese niche already exists
  const existingNiche = await sql`SELECT id FROM niches WHERE slug = 'cheese' LIMIT 1`;

  let cheeseNicheId: number;

  if (existingNiche.length > 0) {
    cheeseNicheId = existingNiche[0].id;
    console.log("Cheese niche already exists, skipping creation");
  } else {
    // Create cheese niche
    const nicheResult = await sql`
      INSERT INTO niches (name, slug, display_name)
      VALUES ('cheese', 'cheese', 'Artisan Cheeses')
      RETURNING id
    `;
    cheeseNicheId = nicheResult[0].id;
    console.log("Created cheese niche");

    // Create rating rubrics for cheese
    const rubrics = [
      { key: "flavor_intensity", name: "Flavor Intensity", desc: "How bold and pronounced is the flavor?" },
      { key: "complexity", name: "Complexity", desc: "How many layers of flavor are present?" },
      { key: "creaminess", name: "Creaminess", desc: "How smooth and creamy is the texture?" },
      { key: "overall_rating", name: "Overall Rating", desc: "Overall quality assessment" },
    ];

    for (let i = 0; i < rubrics.length; i++) {
      await sql`
        INSERT INTO rating_rubrics (niche_id, metric_key, display_name, description, min_value, max_value, sort_order)
        VALUES (${cheeseNicheId}, ${rubrics[i].key}, ${rubrics[i].name}, ${rubrics[i].desc}, 1, 10, ${i})
      `;
    }
    console.log("Created cheese rating rubrics");

    // Create trusted sources for cheese
    const sources = ["cheese.com", "seriouseats.com", "culturecheese.com"];
    for (let i = 0; i < sources.length; i++) {
      await sql`
        INSERT INTO trusted_sources (niche_id, domain, priority)
        VALUES (${cheeseNicheId}, ${sources[i]}, ${sources.length - i})
      `;
    }
    console.log("Created cheese trusted sources");
  }

  // Create Amazon US network if not exists
  const existingNetwork = await sql`SELECT id FROM affiliate_networks WHERE name = 'Amazon US' LIMIT 1`;

  if (existingNetwork.length === 0) {
    await sql`
      INSERT INTO affiliate_networks (name, api_type)
      VALUES ('Amazon US', 'paapi')
    `;
    console.log("Created Amazon US network");
  } else {
    console.log("Amazon US network already exists");
  }

  console.log("Initial data seeding complete!");
}

async function migrateExistingData() {
  console.log("\nChecking for existing data to migrate...");

  // Check if old tables exist
  const oldTablesExist = await sql`
    SELECT EXISTS (
      SELECT FROM information_schema.tables
      WHERE table_name = 'expert_food_ratings'
    ) as exists
  `;

  if (!oldTablesExist[0].exists) {
    console.log("No legacy tables found, skipping migration");
    return;
  }

  console.log("Found legacy tables, migrating data...");

  // Get the cheese niche ID
  const cheeseNiche = await sql`SELECT id FROM niches WHERE slug = 'cheese' LIMIT 1`;
  if (cheeseNiche.length === 0) {
    console.log("Cheese niche not found, cannot migrate");
    return;
  }
  const cheeseNicheId = cheeseNiche[0].id;

  // Get Amazon US network ID
  const amazonNetwork = await sql`SELECT id FROM affiliate_networks WHERE name = 'Amazon US' LIMIT 1`;
  if (amazonNetwork.length === 0) {
    console.log("Amazon US network not found, cannot migrate");
    return;
  }
  const amazonNetworkId = amazonNetwork[0].id;

  // Migrate products from expert_food_ratings
  const existingProducts = await sql`SELECT * FROM expert_food_ratings`;
  console.log(`Found ${existingProducts.length} products to migrate`);

  for (const oldProduct of existingProducts) {
    // Get the product name - check different possible column names
    const productName = oldProduct.name || oldProduct.cheese_name || oldProduct.product_name;

    if (!productName) {
      console.log(`Skipping product with no name (id: ${oldProduct.id})`);
      continue;
    }

    // Check if product already migrated
    const existing = await sql`
      SELECT id FROM products WHERE name = ${productName} AND niche_id = ${cheeseNicheId} LIMIT 1
    `;

    if (existing.length > 0) {
      console.log(`Product "${productName}" already migrated, skipping`);
      continue;
    }

    // Build ratings JSONB
    const ratings: Record<string, number> = {};
    if (oldProduct.flavor_intensity) ratings.flavor_intensity = oldProduct.flavor_intensity;
    if (oldProduct.complexity) ratings.complexity = oldProduct.complexity;
    if (oldProduct.creaminess) ratings.creaminess = oldProduct.creaminess;
    if (oldProduct.overall_rating) ratings.overall_rating = oldProduct.overall_rating;

    // Insert new product
    const newProduct = await sql`
      INSERT INTO products (niche_id, name, type, origin, ratings, tasting_notes, pairing_suggestions, cloudinary_url)
      VALUES (
        ${cheeseNicheId},
        ${productName},
        ${oldProduct.type || oldProduct.cheese_type || null},
        ${oldProduct.origin || null},
        ${JSON.stringify(ratings)},
        ${oldProduct.tasting_notes || null},
        ${oldProduct.pairing_suggestions || null},
        ${oldProduct.cloudinary_url || null}
      )
      RETURNING id
    `;

    console.log(`Migrated product: ${productName}`);

    // Migrate affiliate links if they exist
    try {
      const affiliateLinks = await sql`
        SELECT * FROM affiliate_links WHERE product_id = ${oldProduct.id}
      `;

      for (const link of affiliateLinks) {
        await sql`
          INSERT INTO product_listings (product_id, network_id, external_id, affiliate_url, current_price, weight, unit, price_updated_at)
          VALUES (
            ${newProduct[0].id},
            ${amazonNetworkId},
            ${link.asin || null},
            ${link.affiliate_url || null},
            ${link.current_price || null},
            ${link.weight || null},
            ${link.unit || null},
            ${link.price_updated_at || null}
          )
        `;
      }

      if (affiliateLinks.length > 0) {
        console.log(`  Migrated ${affiliateLinks.length} affiliate links`);
      }
    } catch {
      // affiliate_links table might not exist
    }
  }

  console.log("Data migration complete!");
}

async function addNichePromptColumns() {
  console.log("\nAdding niche prompt columns...");

  // Check if columns already exist
  const columnCheck = await sql`
    SELECT column_name FROM information_schema.columns
    WHERE table_name = 'niches' AND column_name = 'description_prompt'
  `;

  if (columnCheck.length > 0) {
    console.log("Niche prompt columns already exist, skipping");
    return;
  }

  await sql`
    ALTER TABLE niches
    ADD COLUMN description_prompt TEXT,
    ADD COLUMN description_field_label VARCHAR(100) DEFAULT 'Tasting Notes',
    ADD COLUMN pairing_prompt TEXT,
    ADD COLUMN pairing_field_label VARCHAR(100) DEFAULT 'Pairing Suggestions'
  `;
  console.log("Added prompt template columns to niches table");

  // Seed cheese niche with rich prompts
  await sql`
    UPDATE niches
    SET
      description_prompt = '3-4 sentences covering: (1) visual appearance including rind/exterior, (2) texture when eaten, (3) specific flavor notes and taste progression, (4) aroma characteristics, (5) ideal serving temperature. Write in an engaging, descriptive style for food enthusiasts.',
      description_field_label = 'Tasting Notes',
      pairing_prompt = '2-3 sentences covering: (1) specific wine or beverage pairings with named varietals, (2) complementary foods like fruits, breads, or accompaniments, (3) serving context. Be specific rather than generic.',
      pairing_field_label = 'Pairing Suggestions'
    WHERE slug = 'cheese'
  `;
  console.log("Seeded cheese niche with prompt templates");
}

async function migrateTypeToArray() {
  console.log("\nMigrating type column to JSONB array...");

  // Check if already migrated (type is JSONB)
  const columnCheck = await sql`
    SELECT data_type FROM information_schema.columns
    WHERE table_name = 'products' AND column_name = 'type'
  `;

  if (columnCheck.length > 0 && columnCheck[0].data_type === 'jsonb') {
    console.log("Type column already JSONB, skipping migration");
    return;
  }

  // Add new JSONB column
  await sql`ALTER TABLE products ADD COLUMN IF NOT EXISTS type_array JSONB DEFAULT '[]'`;

  // Migrate existing comma-separated values to array
  await sql`
    UPDATE products
    SET type_array = CASE
      WHEN type IS NULL OR type = '' THEN '[]'::jsonb
      ELSE (
        SELECT COALESCE(jsonb_agg(trim(value)), '[]'::jsonb)
        FROM unnest(string_to_array(type, ',')) AS value
        WHERE trim(value) != ''
      )
    END
  `;
  console.log("Migrated existing type data to arrays");

  // Drop old column and rename new
  await sql`ALTER TABLE products DROP COLUMN type`;
  await sql`ALTER TABLE products RENAME COLUMN type_array TO type`;
  console.log("Replaced type column with JSONB array");
}

async function addProductStatusColumn() {
  console.log("\nAdding product status column...");

  const columnCheck = await sql`
    SELECT column_name FROM information_schema.columns
    WHERE table_name = 'products' AND column_name = 'status'
  `;

  if (columnCheck.length > 0) {
    console.log("Status column already exists, skipping");
    return;
  }

  await sql`
    ALTER TABLE products
    ADD COLUMN status VARCHAR(20) DEFAULT 'published'
  `;
  console.log("Added status column to products table");

  // Set all existing products to published
  await sql`UPDATE products SET status = 'published' WHERE status IS NULL`;
  console.log("Set all existing products to published");
}

async function addProductImagesColumn() {
  console.log("\nAdding product images column...");

  const columnCheck = await sql`
    SELECT column_name FROM information_schema.columns
    WHERE table_name = 'products' AND column_name = 'images'
  `;

  if (columnCheck.length > 0) {
    console.log("Images column already exists, skipping");
    return;
  }

  await sql`
    ALTER TABLE products
    ADD COLUMN images JSONB DEFAULT '[]'
  `;
  console.log("Added images column to products table");

  // Migrate existing cloudinary_url values into images array
  await sql`
    UPDATE products
    SET images = CASE
      WHEN cloudinary_url IS NOT NULL AND cloudinary_url != ''
      THEN jsonb_build_array(jsonb_build_object(
        'url', cloudinary_url,
        'publicId', '',
        'sort_order', 0
      ))
      ELSE '[]'::jsonb
    END
    WHERE images = '[]'::jsonb OR images IS NULL
  `;
  console.log("Migrated existing cloudinary_url values into images array");
}

async function seedEdgeMongersNiche() {
  console.log("\nSeeding EdgeMongers niche...");

  const existing = await sql`SELECT id FROM niches WHERE slug = 'knives' LIMIT 1`;
  if (existing.length > 0) {
    console.log("Knives niche already exists, skipping");
    return;
  }

  const nicheResult = await sql`
    INSERT INTO niches (name, slug, display_name, description_prompt, description_field_label, pairing_prompt, pairing_field_label)
    VALUES (
      'knives',
      'knives',
      'Kitchen Knives',
      '3-4 sentences covering: (1) blade construction, steel type, and heat treatment, (2) handle material and ergonomics, (3) cutting performance across different ingredients, (4) maintenance requirements and ease of sharpening. Write in an engaging style for cooking enthusiasts who appreciate craftsmanship.',
      'Performance Notes',
      '2-3 sentences covering: (1) ideal cutting tasks and ingredients this knife excels at, (2) complementary knives that round out a collection alongside this one, (3) recommended cutting boards and care accessories. Be specific with named products or categories.',
      'Recommended Uses'
    )
    RETURNING id
  `;
  const knivesNicheId = nicheResult[0].id;
  console.log("Created knives niche");

  // Rating rubrics
  const rubrics = [
    { key: "edge_retention", name: "Edge Retention", desc: "How long the blade stays sharp under regular use" },
    { key: "hardness", name: "Hardness", desc: "HRC rating relative to knife style and steel type" },
    { key: "blade_geometry", name: "Blade Geometry", desc: "Thickness behind edge, grind type, and cutting feel" },
    { key: "balance_feel", name: "Balance & Feel", desc: "Weight distribution, handle comfort, and ergonomics" },
    { key: "fit_finish", name: "Fit & Finish", desc: "Handle craftsmanship, blade polish, and build quality" },
    { key: "overall_rating", name: "Overall Rating", desc: "Overall quality assessment considering price point" },
  ];

  for (let i = 0; i < rubrics.length; i++) {
    await sql`
      INSERT INTO rating_rubrics (niche_id, metric_key, display_name, description, min_value, max_value, sort_order)
      VALUES (${knivesNicheId}, ${rubrics[i].key}, ${rubrics[i].name}, ${rubrics[i].desc}, 1, 10, ${i})
    `;
  }
  console.log("Created knife rating rubrics");

  // Trusted sources
  const sources = [
    { domain: "reddit.com/r/chefknives", priority: 3 },
    { domain: "kitchenknifeforums.com", priority: 3 },
    { domain: "seriouseats.com", priority: 2 },
    { domain: "sharpeningsupplies.com", priority: 1 },
  ];
  for (const source of sources) {
    await sql`
      INSERT INTO trusted_sources (niche_id, domain, priority)
      VALUES (${knivesNicheId}, ${source.domain}, ${source.priority})
    `;
  }
  console.log("Created knife trusted sources");
}

async function reconcileBlogPostsAndIndexes() {
  console.log("\nReconciling blog_posts schema, trusted_sources, images, and indexes...");

  // Ensure newsletter_subscribers exists in unified schema
  await sql`
    CREATE TABLE IF NOT EXISTS newsletter_subscribers (
      id SERIAL PRIMARY KEY,
      email VARCHAR(255) UNIQUE NOT NULL,
      first_name VARCHAR(100),
      last_name VARCHAR(100),
      subscribed_at TIMESTAMP DEFAULT NOW(),
      is_subscribed BOOLEAN DEFAULT TRUE
    )
  `;

  // Reconcile blog_posts columns between legacy TasteMongers and api_db_ratings
  await sql`ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS slug VARCHAR(255)`;
  await sql`ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS excerpt TEXT`;
  await sql`ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS featured_image VARCHAR(500)`;
  await sql`ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'published'`;
  await sql`ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS published_at TIMESTAMP`;
  await sql`ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS affiliate_link VARCHAR(500)`;
  await sql`ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS niche_id INT REFERENCES niches(id)`;

  // Backfill slug, status, published_at, and niche_id on legacy blog posts
  const legacyPosts = (await sql`
    SELECT id, title, slug, status, published_at, created_at, niche_id FROM blog_posts
  `) as Array<{
    id: number;
    title: string;
    slug: string | null;
    status: string | null;
    published_at: Date | null;
    created_at: Date | null;
    niche_id: number | null;
  }>;

  const cheeseNicheRows = (await sql`SELECT id FROM niches WHERE slug = 'cheese' LIMIT 1`) as Array<{ id: number }>;
  const cheeseNicheId = cheeseNicheRows[0]?.id ?? null;

  for (const post of legacyPosts) {
    const slug =
      post.slug ||
      post.title
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") ||
      `post-${post.id}`;
    const status = post.status || "published";
    const nicheId = post.niche_id ?? cheeseNicheId;

    await sql`
      UPDATE blog_posts
      SET
        slug = COALESCE(slug, ${slug}),
        status = COALESCE(status, ${status}),
        published_at = CASE
          WHEN status = 'published' OR status IS NULL THEN COALESCE(published_at, created_at, NOW())
          ELSE published_at
        END,
        niche_id = COALESCE(niche_id, ${nicheId})
      WHERE id = ${post.id}
    `;
  }

  // Fix known typo in knife trusted_sources
  await sql`
    UPDATE trusted_sources
    SET domain = 'sharpeningsupplies.com'
    WHERE domain = 'sharpeningsupp.com'
  `;

  // Sync any products that have cloudinary_url set but empty images JSONB
  await sql`
    UPDATE products
    SET images = jsonb_build_array(jsonb_build_object(
      'url', cloudinary_url,
      'publicId', '',
      'sort_order', 0
    ))
    WHERE cloudinary_url IS NOT NULL
      AND cloudinary_url != ''
      AND (images IS NULL OR images = '[]'::jsonb)
  `;

  // Create helpful indexes
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_blog_posts_slug ON blog_posts(slug)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_blog_posts_niche_status ON blog_posts(niche_id, status)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_products_niche_status ON products(niche_id, status)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_product_listings_product_id ON product_listings(product_id)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_rating_rubrics_niche_id ON rating_rubrics(niche_id)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_trusted_sources_niche_id ON trusted_sources(niche_id)`;

  console.log("Schema reconciliation and indexes complete!");
}

async function cleanCorruptedProductTypes() {
  console.log("\nNormalizing and canonicalizing product type arrays...");
  const rows = (await sql`SELECT id, name, type FROM products WHERE type IS NOT NULL`) as Array<{
    id: number;
    name: string;
    type: unknown;
  }>;

  let fixed = 0;
  for (const row of rows) {
    const cleaned = normalizeProductTypes(row.type);
    const currentJson = JSON.stringify(row.type);
    const cleanedJson = JSON.stringify(cleaned);
    if (currentJson !== cleanedJson) {
      await sql`
        UPDATE products
        SET type = ${cleanedJson}::jsonb, updated_at = NOW()
        WHERE id = ${row.id}
      `;
      console.log(`  Normalized "${row.name}": ${currentJson} -> ${cleanedJson}`);
      fixed++;
    }
  }
  console.log(`Normalized ${fixed} product type array(s).`);
}

async function addSettingsAiRunsAndProductSlugs() {
  console.log("\nCreating app_settings, ai_runs, and backfilling product slugs...");

  await sql`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value JSONB NOT NULL,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `;
  console.log("Ensured app_settings table");

  await sql`
    CREATE TABLE IF NOT EXISTS ai_runs (
      id SERIAL PRIMARY KEY,
      task TEXT NOT NULL,
      niche_id INT REFERENCES niches(id) ON DELETE SET NULL,
      product_name TEXT,
      model_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      input_tokens INT DEFAULT 0,
      output_tokens INT DEFAULT 0,
      estimated_cost_usd NUMERIC(10,6) DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'success',
      error_message TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS idx_ai_runs_created_at ON ai_runs (created_at DESC)`;
  console.log("Ensured ai_runs table and index");

  await sql`ALTER TABLE products ADD COLUMN IF NOT EXISTS slug TEXT`;

  const allProducts = (await sql`
    SELECT id, niche_id, name, slug
    FROM products
    ORDER BY id ASC
  `) as Array<{
    id: number;
    niche_id: number | null;
    name: string;
    slug: string | null;
  }>;

  const takenByNiche = new Map<string, Set<string>>();
  const getTakenSet = (nicheId: number | null): Set<string> => {
    const key = nicheId === null ? "null" : String(nicheId);
    let set = takenByNiche.get(key);
    if (!set) {
      set = new Set<string>();
      takenByNiche.set(key, set);
    }
    return set;
  };

  // First pass: record existing non-empty slugs per niche
  for (const row of allProducts) {
    const existingSlug = row.slug?.trim();
    if (existingSlug) {
      getTakenSet(row.niche_id).add(existingSlug);
    }
  }

  // Second pass: backfill missing/blank slugs with per-niche deduplication
  let backfilled = 0;
  for (const row of allProducts) {
    if (row.slug && row.slug.trim() !== "") {
      continue;
    }

    const taken = getTakenSet(row.niche_id);
    const baseSlug = slugifyProductName(row.name);
    let candidate = baseSlug;

    if (taken.has(candidate)) {
      candidate = `${baseSlug}-${row.id}`;
    }
    let suffix = 2;
    while (taken.has(candidate)) {
      candidate = `${baseSlug}-${row.id}-${suffix}`;
      suffix++;
    }

    taken.add(candidate);

    await sql`
      UPDATE products
      SET slug = ${candidate}
      WHERE id = ${row.id}
    `;
    backfilled++;
  }
  console.log(`Backfilled ${backfilled} product slug(s).`);

  await sql`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_products_niche_slug_unique ON products (niche_id, slug)
  `;
  console.log("Ensured idx_products_niche_slug_unique index");
}

async function main() {
  try {
    await createSchema();
    await seedInitialData();
    await migrateExistingData();
    await addNichePromptColumns();
    await migrateTypeToArray();
    await addProductStatusColumn();
    await addProductImagesColumn();
    await seedEdgeMongersNiche();
    await reconcileBlogPostsAndIndexes();
    await cleanCorruptedProductTypes();
    await addSettingsAiRunsAndProductSlugs();
    console.log("\n=== Migration completed successfully! ===");
    process.exit(0);
  } catch (error) {
    console.error("Migration failed:", error);
    process.exit(1);
  }
}

main();
