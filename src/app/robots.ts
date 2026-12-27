import type { MetadataRoute } from "next";
import { EXAMPLES } from "@/lib/examples";
import { SITE_URL } from "@/lib/site";

const PRIVATE = ["/api/", "/admin", "/account", "/auth/", "/s/"];

/**
 * Search engines get the site's own pages and the front page of each example. Every other repository
 * page is rendered on request, and there is one for each theorem of each repository on GitHub: a crawler
 * following those links would use up the server's monthly allowance by itself. Services that draw a
 * link's preview card fetch one page at a time and may read any public page.
 */
export default function robots(): MetadataRoute.Robots {
  const examples = [...new Set(EXAMPLES.map((e) => `/${e.owner}/${e.repo}$`))];
  return {
    rules: [
      { userAgent: ["Twitterbot", "facebookexternalhit", "LinkedInBot", "Slackbot-LinkExpanding", "WhatsApp", "TelegramBot", "Discordbot"], allow: "/", disallow: PRIVATE },
      { userAgent: "*", allow: ["/", "/_next/", ...examples], disallow: [...PRIVATE, "/*/*"] },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
