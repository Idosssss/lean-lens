/** The public address, for absolute links (previews, sitemap). Vercel sets the production host. */
export const SITE_URL = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "https://lean-lens.vercel.app";
