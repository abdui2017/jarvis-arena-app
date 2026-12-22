import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { conversations, messages } from "@/db/schema";
import { isUuid, readJsonBody, requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

async function ownedConversation(id: string, userId: string) {
  if (!isUuid(id)) return null;
  const [conversation] = await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.userId, userId)))
    .limit(1);
  return conversation ?? null;
}

async function loadConversation(id: string, userId: string) {
  const conversation = await ownedConversation(id, userId);
  if (!conversation) {
    return Response.json({ error: "Conversation not found." }, { status: 404 });
  }
  const items = await db
    .select()
    .from(messages)
    .where(eq(messages.conversationId, id))
    .orderBy(asc(messages.createdAt));
  return Response.json(
    { conversation, messages: items },
    { headers: { "Cache-Control": "no-store" } },
  );
}

async function renameConversation(
  id: string,
  userId: string,
  rawTitle: unknown,
) {
  const conversation = await ownedConversation(id, userId);
  if (!conversation) {
    return Response.json({ error: "Conversation not found." }, { status: 404 });
  }
  const title = typeof rawTitle === "string" ? rawTitle.trim().slice(0, 100) : "";
  if (!title) {
    return Response.json({ error: "Enter a title." }, { status: 400 });
  }
  const [updated] = await db
    .update(conversations)
    .set({ title, updatedAt: new Date() })
    .where(eq(conversations.id, id))
    .returning();
  return Response.json(
    { conversation: updated },
    { headers: { "Cache-Control": "no-store" } },
  );
}

async function removeConversation(id: string, userId: string) {
  const conversation = await ownedConversation(id, userId);
  if (!conversation) {
    return Response.json({ error: "Conversation not found." }, { status: 404 });
  }
  await db.delete(conversations).where(eq(conversations.id, id));
  return Response.json(
    { ok: true },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireUser(request);
    const { id } = await params;
    return await loadConversation(id, user.id);
  } catch (error) {
    if (error instanceof Response) return error;
    console.error("Load conversation failed", error);
    return Response.json(
      { error: "Could not load this conversation." },
      { status: 500 },
    );
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const body = await readJsonBody<{
      action?: unknown;
      title?: unknown;
      sessionToken?: unknown;
    }>(request);
    const user = await requireUser(request, body.sessionToken);
    const { id } = await params;
    const action = typeof body.action === "string" ? body.action : "get";

    if (action === "rename") {
      return await renameConversation(id, user.id, body.title);
    }
    if (action === "delete") {
      return await removeConversation(id, user.id);
    }
    if (action === "get") {
      return await loadConversation(id, user.id);
    }
    return Response.json({ error: "Unsupported action." }, { status: 400 });
  } catch (error) {
    if (error instanceof Response) return error;
    console.error("Conversation action failed", error);
    return Response.json(
      { error: "Could not complete conversation action." },
      { status: 500 },
    );
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const body = await readJsonBody<{
      title?: unknown;
      sessionToken?: unknown;
    }>(request);
    const user = await requireUser(request, body.sessionToken);
    const { id } = await params;
    return await renameConversation(id, user.id, body.title);
  } catch (error) {
    if (error instanceof Response) return error;
    console.error("Rename conversation failed", error);
    return Response.json(
      { error: "Could not rename this conversation." },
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
    return await removeConversation(id, user.id);
  } catch (error) {
    if (error instanceof Response) return error;
    console.error("Delete conversation failed", error);
    return Response.json(
      { error: "Could not delete this conversation." },
      { status: 500 },
    );
  }
}
