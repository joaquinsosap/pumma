// How the MCP endpoint says no to a call it will not run.

/** The id of the call in a request's body, or null when it holds no single call. */
async function callId(request: Request): Promise<string | number | null> {
  const body: unknown = await request.json().catch(() => null);
  if (typeof body !== "object" || body === null) return null;
  const { id, method } = body as { id?: unknown; method?: unknown };
  // Without a method it is an answer, and its id is not the client's numbering.
  if (typeof method !== "string") return null;
  return typeof id === "string" || typeof id === "number" ? id : null;
}

/**
 * JSON-RPC shaped refusal, so a client reports a reason rather than a parse error.
 *
 * It names the call: Codex drops one that does not, and waits 300 s for another.
 */
export async function refuse(
  request: Request,
  status: number,
  code: number,
  message: string,
): Promise<Response> {
  return Response.json(
    { jsonrpc: "2.0", error: { code, message }, id: await callId(request) },
    { status },
  );
}
