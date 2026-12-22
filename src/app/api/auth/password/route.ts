import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import {
  createSession,
  destroyUserSessions,
  hashPassword,
  readJsonBody,
  requireUser,
  verifyPassword,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = await readJsonBody<{
      currentPassword?: unknown;
      newPassword?: unknown;
      sessionToken?: unknown;
    }>(request);
    const user = await requireUser(request, body.sessionToken);
    const currentPassword =
      typeof body.currentPassword === "string" ? body.currentPassword : "";
    const newPassword =
      typeof body.newPassword === "string" ? body.newPassword : "";

    if (newPassword.length < 8 || newPassword.length > 200) {
      return Response.json(
        { error: "Use a new password between 8 and 200 characters." },
        { status: 400 },
      );
    }

    const valid = await verifyPassword(
      currentPassword,
      user.passwordSalt,
      user.passwordHash,
    );
    if (!valid) {
      return Response.json(
        { error: "Your current password is incorrect." },
        { status: 401 },
      );
    }

    const allUsers = await db.select().from(users);
    for (const other of allUsers) {
      if (other.id === user.id) continue;
      if (
        await verifyPassword(
          newPassword,
          other.passwordSalt,
          other.passwordHash,
        )
      ) {
        return Response.json(
          {
            error:
              "Choose a different password not already used by another workspace.",
          },
          { status: 409 },
        );
      }
    }

    const { salt, hash } = await hashPassword(newPassword);
    await db
      .update(users)
      .set({
        passwordSalt: salt,
        passwordHash: hash,
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id));

    await destroyUserSessions(user.id);
    const sessionToken = await createSession(user.id, request);

    return Response.json(
      { ok: true, sessionToken },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof Response) return error;
    console.error("Password update failed", error);
    return Response.json(
      { error: "Could not update the password." },
      { status: 500 },
    );
  }
}
