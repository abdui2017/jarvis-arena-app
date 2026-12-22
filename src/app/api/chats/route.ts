import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { conversations } from "@/db/schema";
import { readJsonBody, requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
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

export async function POST(request: Request) {
  try {
    const body = await readJsonBody<{
      title?: unknown;
      sessionToken?: unknown;
    }>(request);
    const user = await requireUser(request, body.sessionToken);
    const title =
      typeof body.title === "string" && body.title.trim()
        ? body.title.trim().slice(0, 100)
        : "New conversation";

    const [conversation] = await db
      .insert(conversations)
      .values({ userId: user.id, title })
      .returning();

    return Response.json(
      { conversation },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof Response) return error;
    console.error("Create conversation failed", error);
    return Response.json(
      { error: "Could not create a conversation." },
      { status: 500 },
    );
  }
}
