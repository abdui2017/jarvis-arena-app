import { getCurrentUser, publicUser, readJsonBody } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = await getCurrentUser(request);
  return Response.json(
    { user: user ? publicUser(user) : null },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  const body = await readJsonBody<{ sessionToken?: unknown }>(request);
  const user = await getCurrentUser(request, body.sessionToken);
  return Response.json(
    { user: user ? publicUser(user) : null },
    { headers: { "Cache-Control": "no-store" } },
  );
}
