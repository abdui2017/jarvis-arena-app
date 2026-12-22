import "server-only";

import {
  createHash,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { and, eq, gt } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { db } from "@/db";
import { sessions, users, type User } from "@/db/schema";

const scrypt = promisify(scryptCallback);
const COOKIE_NAME = "jarvis_session";
const SESSION_DAYS = 30;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const INITIAL_ACCOUNTS = [
  { name: "Abdul", password: "Abdul4321" },
  { name: "Berat", password: "Berat4321" },
  { name: "Roro", password: "Roro4321" },
] as const;

export type PublicUser = {
  id: string;
  name: string;
  createdAt: Date;
};

export function isUuid(value: string) {
  return UUID_PATTERN.test(value);
}

export function publicUser(user: User): PublicUser {
  return {
    id: user.id,
    name: user.name,
    createdAt: user.createdAt,
  };
}

export async function readJsonBody<
  T extends Record<string, unknown> = Record<string, unknown>,
>(request: Request): Promise<Partial<T>> {
  try {
    const text = await request.text();
    if (!text.trim()) return {};
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Partial<T>;
    }
    return {};
  } catch {
    return {};
  }
}

async function derive(password: string, salt: string) {
  const derived = (await scrypt(password, salt, 64)) as Buffer;
  return derived.toString("hex");
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  return { salt, hash: await derive(password, salt) };
}

export async function verifyPassword(
  password: string,
  salt: string,
  expectedHash: string,
) {
  const actual = Buffer.from(await derive(password, salt), "hex");
  const expected = Buffer.from(expectedHash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function tokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function cleanToken(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 256) return null;
  return trimmed;
}

async function isHttpsRequest(request?: Request) {
  const headerStore = request?.headers ?? (await headers());
  const forwardedProto = headerStore.get("x-forwarded-proto");
  if (forwardedProto) {
    return forwardedProto.split(",")[0].trim().toLowerCase() === "https";
  }
  const origin = headerStore.get("origin");
  if (origin) {
    return origin.startsWith("https://");
  }
  if (request?.url) {
    return request.url.startsWith("https://");
  }
  return false;
}

async function collectCandidateTokens(
  request?: Request,
  bodyToken?: unknown,
): Promise<string[]> {
  const seen = new Set<string>();
  const add = (value: unknown) => {
    const token = cleanToken(value);
    if (token) seen.add(token);
  };

  add(bodyToken);

  const headerStore = request?.headers ?? (await headers());
  add(headerStore.get("x-jarvis-session"));

  const auth = headerStore.get("authorization");
  if (auth) {
    const match = /^Bearer\s+(\S+)$/i.exec(auth.trim());
    if (match) add(match[1]);
  }

  try {
    const cookieStore = await cookies();
    add(cookieStore.get(COOKIE_NAME)?.value);
  } catch {
    // Ignore if cookie context is unavailable.
  }

  return Array.from(seen);
}

export async function ensureInitialAccounts() {
  const existing = await db.select({ name: users.name }).from(users);
  const names = new Set(existing.map((user) => user.name));

  for (const account of INITIAL_ACCOUNTS) {
    if (names.has(account.name)) continue;
    const { salt, hash } = await hashPassword(account.password);
    await db
      .insert(users)
      .values({
        name: account.name,
        passwordSalt: salt,
        passwordHash: hash,
      })
      .onConflictDoNothing();
  }
}

export async function createSession(
  userId: string,
  request?: Request,
): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);

  await db.insert(sessions).values({
    userId,
    tokenHash: tokenHash(token),
    expiresAt,
  });

  try {
    const isHttps = await isHttpsRequest(request);
    const cookieStore = await cookies();
    cookieStore.set(COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: isHttps ? "none" : "lax",
      secure: isHttps,
      path: "/",
      expires: expiresAt,
    });
  } catch {
    // JSON sessionToken handles auth even when cookies cannot be set.
  }

  return token;
}

async function lookupSessionUser(token: string): Promise<User | null> {
  const [session] = await db
    .select({ user: users })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(
      and(
        eq(sessions.tokenHash, tokenHash(token)),
        gt(sessions.expiresAt, new Date()),
      ),
    )
    .limit(1);

  return session?.user ?? null;
}

export async function getCurrentUser(
  request?: Request,
  bodyToken?: unknown,
): Promise<User | null> {
  const candidates = await collectCandidateTokens(request, bodyToken);
  for (const token of candidates) {
    const user = await lookupSessionUser(token);
    if (user) return user;
  }
  return null;
}

export async function requireUser(request?: Request, bodyToken?: unknown) {
  const user = await getCurrentUser(request, bodyToken);
  if (!user) {
    throw new Response(
      JSON.stringify({ error: "Please unlock Jarvis first." }),
      {
        status: 401,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        },
      },
    );
  }
  return user;
}

export async function destroyCurrentSession(
  request?: Request,
  bodyToken?: unknown,
) {
  const candidates = await collectCandidateTokens(request, bodyToken);
  for (const token of candidates) {
    await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash(token)));
  }

  try {
    const isHttps = await isHttpsRequest(request);
    const cookieStore = await cookies();
    cookieStore.set(COOKIE_NAME, "", {
      httpOnly: true,
      sameSite: isHttps ? "none" : "lax",
      secure: isHttps,
      path: "/",
      maxAge: 0,
    });
  } catch {
    // Ignore cookie clearing issues.
  }
}

export async function destroyUserSessions(userId: string) {
  await db.delete(sessions).where(eq(sessions.userId, userId));
}
