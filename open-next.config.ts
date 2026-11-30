import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// Sem binding R2 obrigatório para facilitar o primeiro deploy.
// Caso habilite cache incremental em R2 no futuro, descomente abaixo e configure
// `r2_buckets` (NEXT_INC_CACHE_R2_BUCKET) no wrangler.jsonc:
// import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";

export default defineCloudflareConfig({
  // incrementalCache: r2IncrementalCache,
});

