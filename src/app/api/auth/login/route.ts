import { db } from "@/db";
import { users } from "@/db/schema";
import {
  createSession,
  ensureInitialAccounts,
  publicUser,
  readJsonBody,
  verifyPassword,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = await readJsonBody<{ password?: unknown }>(request);
    const password = typeof body.password === "string" ? body.password : "";

    if (!password || password.length > 200) {
      return Response.json(
        { error: "Enter your workspace password." },
        { status: 400 },
      );
    }

    await ensureInitialAccounts();
    const accounts = await db.select().from(users);
    const trimmed = password.trim();
    const candidates =
      trimmed && trimmed !== password ? [password, trimmed] : [password];

    for (const attempt of candidates) {
      for (const account of accounts) {
        if (
          await verifyPassword(
            attempt,
            account.passwordSalt,
            account.passwordHash,
          )
        ) {
          const sessionToken = await createSession(account.id, request);
          return Response.json(
            {
              user: publicUser(account),
              sessionToken,
            },
            { headers: { "Cache-Control": "no-store" } },
          );
        }
      }
    }

    await new Promise((resolve) => setTimeout(resolve, 450));
    return Response.json(
      { error: "That password does not match a workspace." },
      { status: 401 },
    );
  } catch (error) {
    console.error("Login failed", error);
    return Response.json(
      { error: "Jarvis could not open the workspace. Try again." },
      { status: 500 },
    );
  }
}
