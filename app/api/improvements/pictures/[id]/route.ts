import { apiUserId } from "@/lib/auth/api-user";
import { readPicture } from "@/lib/db/improvements";
import { entityId } from "@/lib/validation";

export const dynamic = "force-dynamic";

/** A picture of something offered, for the account it was offered to. */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const who = await apiUserId(req);
  if (!who.ok) return who.response;
  const id = entityId.safeParse((await params).id);
  const picture = id.success ? await readPicture(who.userId, id.data) : null;
  if (!picture) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(picture.bytes), {
    headers: {
      // Told from the bytes when it came in, one of four that hold no script.
      "Content-Type": picture.type,
      "X-Content-Type-Options": "nosniff",
      // Another picture has another address, so this one never goes stale.
      "Cache-Control": "private, max-age=604800, immutable",
    },
  });
}
