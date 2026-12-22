import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { conversations, messages } from "@/db/schema";
import { isUuid, readJsonBody, requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const body = await readJsonBody<{
      role?: unknown;
      content?: unknown;
      sessionToken?: unknown;
    }>(request);
    const user = await requireUser(request, body.sessionToken);
    const { id } = await params;
    if (!isUuid(id)) {
      return Response.json({ error: "Conversation not found." }, { status: 404 });
    }
    const [conversation] = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, id), eq(conversations.userId, user.id)))
      .limit(1);

    if (!conversation) {
      return Response.json({ error: "Conversation not found." }, { status: 404 });
    }

    const role = body.role;
    const content = typeof body.content === "string" ? body.content : "";

    if (
      (role !== "user" && role !== "assistant" && role !== "system") ||
      !content.trim() ||
      content.length > 300_000
    ) {
      return Response.json({ error: "Invalid message." }, { status: 400 });
    }

    const [message] = await db
      .insert(messages)
      .values({ conversationId: id, role, content })
      .returning();

    const title =
      conversation.title === "New conversation" && role === "user"
        ? content.replace(/\s+/g, " ").trim().slice(0, 64)
        : conversation.title;

    await db
      .update(conversations)
      .set({ title, updatedAt: new Date() })
      .where(eq(conversations.id, id));

    return Response.json(
      { message, title },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof Response) return error;
    console.error("Save message failed", error);
    return Response.json(
      { error: "Could not save this message." },
      { status: 500 },
    );
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const body = await readJsonBody<{ sessionToken?: unknown }>(request);
    const user = await requireUser(request, body.sessionToken);
    const { id } = await params;
    if (!isUuid(id)) {
      return Response.json({ error: "Message not found." }, { status: 404 });
    }
    const [owned] = await db
      .select({ id: conversations.id })
      .from(conversations)
      .innerJoin(messages, eq(messages.conversationId, conversations.id))
      .where(and(eq(messages.id, id), eq(conversations.userId, user.id)))
      .limit(1);

    if (!owned) {
      return Response.json({ error: "Message not found." }, { status: 404 });
    }

    await db.delete(messages).where(eq(messages.id, id));
    return Response.json(
      { ok: true },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof Response) return error;
    console.error("Delete message failed", error);
    return Response.json(
      { error: "Could not delete this message." },
      { status: 500 },
    );
  }
}
