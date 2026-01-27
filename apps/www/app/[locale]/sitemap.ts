import type { MetadataRoute } from "next";

import { env } from "@/env";

const url = new URL(env.NEXT_PUBLIC_WWW_URL);
const legalSlugs = ["privacy", "terms"];

const sitemap = async (): Promise<MetadataRoute.Sitemap> => [
  {
    url: new URL("/", url).href,
    lastModified: new Date(),
  },
  {
    url: new URL("/pricing", url).href,
    lastModified: new Date(),
  },
  ...legalSlugs.map((slug) => ({
    url: new URL(`/legal/${slug}`, url).href,
    lastModified: new Date(),
  })),
];

export default sitemap;
