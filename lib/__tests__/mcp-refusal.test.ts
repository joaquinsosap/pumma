// Codex (0.179) drops a refusal that names no call and waits out its whole
// tool timeout, 300 s, for an answer it already had.
import { describe, expect, it } from "vitest";
import { refuse } from "@/lib/mcp/refusal";

const post = (body: string) =>
  new Request("https://pumma.test/api/mcp", { method: "POST", body });

const idIn = async (body: unknown) => {
  const request = post(typeof body === "string" ? body : JSON.stringify(body));
  const answer = await refuse(request, 429, -32001, "Too many requests.");
  return ((await answer.json()) as { id: unknown }).id;
};

const call = {
  jsonrpc: "2.0",
  id: 7,
  method: "tools/call",
  params: { name: "get_task", arguments: {} },
};

describe("refusing an MCP call", () => {
  it("names the call it refuses, with the status and the reason", async () => {
    const answer = await refuse(
      post(JSON.stringify(call)),
      429,
      -32001,
      "Too many requests.",
    );
    expect(answer.status).toBe(429);
    expect(await answer.json()).toEqual({
      jsonrpc: "2.0",
      id: 7,
      error: { code: -32001, message: "Too many requests." },
    });
  });

  it("keeps whichever id the client picked", async () => {
    // Codex counts from 0, and its call number 0 is the one that connects.
    expect(await idIn({ ...call, id: 0 })).toBe(0);
    expect(await idIn({ ...call, id: "a1" })).toBe("a1");
  });

  it("names nothing when the request holds no single call", async () => {
    expect(await idIn({ jsonrpc: "2.0", method: "notifications/initialized" })).toBeNull();
    expect(await idIn({ ...call, id: { odd: true } })).toBeNull();
    expect(await idIn([call])).toBeNull();
    expect(await idIn("null")).toBeNull();
    expect(await idIn("not json")).toBeNull();
    expect(await idIn("")).toBeNull();
  });

  it("does not take a client's answer for a call", async () => {
    // Its id is the server's own numbering, and may match a call still open.
    expect(await idIn({ jsonrpc: "2.0", id: 7, result: {} })).toBeNull();
  });

  it("answers a GET, which has no body", async () => {
    const answer = await refuse(
      new Request("https://pumma.test/api/mcp"),
      405,
      -32601,
      "MCP requests use POST.",
    );
    expect(answer.status).toBe(405);
    expect(((await answer.json()) as { id: unknown }).id).toBeNull();
  });
});
