import { clsx } from "clsx";
import { twMerge } from "tailwind-merge"

export function cn(...inputs) {
  return twMerge(clsx(inputs));
}

/** v425 (dev fixes B3): one read-time rule for the blog list and the post page — 200 words a minute. Pure.
 *  (v489: moved here from utils/readTime.js to stay inside the 999-file zip.) */
export function readTime(html) {
  const words = String(html || "").replace(/<[^>]*>/g, " ").trim().split(/\s+/).filter(Boolean).length;
  return `${Math.max(1, Math.ceil(words / 200))} min read`;
}
