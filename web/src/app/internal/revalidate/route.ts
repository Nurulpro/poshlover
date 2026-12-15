import { timingSafeEqual } from "node:crypto";
import { revalidateTag } from "next/cache";

/** Called by the API after a product, stock level or category changes. */
export async function POST(request: Request) {
  const secret = process.env.REVALIDATE_SECRET;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  if (!secret || given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return Response.json({ error: "Not allowed" }, { status: 401 });
  }
  const { tags } = (await request.json()) as { tags: string[] };
  for (const tag of tags) revalidateTag(tag, { expire: 0 });
  return Response.json({ ok: true });
}
