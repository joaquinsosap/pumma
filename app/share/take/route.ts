import { SHARE_TEXT_MAX } from "@/lib/share/link";
import { smallBody } from "@/lib/share/phone-request";

export const dynamic = "force-dynamic";

/**
 * Where Android's share menu sends things (see app/manifest.ts). Nothing is
 * saved here, because any site can make a browser post to it: it goes on to
 * the page that asks, in the "#" part, which no server and no log sees.
 */
export async function POST(req: Request) {
  const bytes = await smallBody(req);
  const type = req.headers.get("content-type") ?? "";
  let parts: string[] = [];
  if (bytes) {
    try {
      const form = await new Response(bytes, {
        headers: { "content-type": type },
      }).formData();
      parts = ["title", "text", "url"].flatMap((name) => {
        const value = form.get(name);
        return typeof value === "string" && value.trim() ? [value.trim()] : [];
      });
    } catch {
      // Not a form: the page says there was nothing in it.
    }
  }
  // Many apps send the same words as title and as text.
  const text = parts
    .filter((part, i) => !parts.some((other, j) => j !== i && other.includes(part) && (other !== part || j < i)))
    .join("\n")
    .slice(0, SHARE_TEXT_MAX + 1);
  return new Response(null, {
    status: 303,
    headers: {
      Location: `/share#${encodeURIComponent(text.toWellFormed())}`,
      "Cache-Control": "no-store",
    },
  });
}

/** Opened by hand, or by a reload: there is nothing to take. */
export const GET = () =>
  new Response(null, { status: 303, headers: { Location: "/share" } });
