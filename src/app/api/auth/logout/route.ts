import { destroyCurrentSession, readJsonBody } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = await readJsonBody<{ sessionToken?: unknown }>(request);
  await destroyCurrentSession(request, body.sessionToken);
  return Response.json(
    { ok: true },
    { headers: { "Cache-Control": "no-store" } },
  );
}
