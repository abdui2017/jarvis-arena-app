import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { conversations } from "@/db/schema";
import { readJsonBody, requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = await readJsonBody<{ sessionToken?: unknown }>(request);
    const user = await requireUser(request, body.sessionToken);
    const items = await db
      .select()
      .from(conversations)
      .where(eq(conversations.userId, user.id))
      .orderBy(desc(conversations.updatedAt));
    return Response.json(
      { conversations: items },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof Response) return error;
    console.error("List conversations failed", error);
    return Response.json(
      { error: "Could not load conversations." },
      { status: 500 },
    );
  }
}
