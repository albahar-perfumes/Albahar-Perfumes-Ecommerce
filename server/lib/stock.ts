// Derived stock, defined once: variant stock when the product has variants,
// product stock otherwise. This is the number checkout actually decrements,
// so every reader (listings, sitemap, admin stats, search index) uses this
// expression instead of the raw products.stock column.
//
// Interface contract: the expression references `products.id` and
// `products.stock` unaliased, so every consumer must select
// `FROM products` without a table alias.
export const EFFECTIVE_STOCK_SQL =
  'COALESCE((SELECT SUM(pv.stock) FROM product_variants pv WHERE pv.product_id = products.id), products.stock)'

/** Counts the sizes of one `products` row with fewer than 5 bottles left. A product without sizes counts as one size. */
export const LOW_SIZES_SQL = `CASE WHEN EXISTS(SELECT 1 FROM product_variants pv WHERE pv.product_id = products.id)
  THEN (SELECT COUNT(*) FROM product_variants pv WHERE pv.product_id = products.id AND pv.stock < 5) ELSE products.stock < 5 END`
