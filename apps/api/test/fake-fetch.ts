export type FakeCall = { url: string; method: string; headers: Record<string, string>; body: string };

/** Fetch giả cho test nhà cung cấp AI: ghi lại mọi request (đã chuẩn hoá) và trả Response do `handler` quyết định. */
export function fakeFetch(handler: (req: FakeCall) => Response | Promise<Response>): typeof fetch & { calls: FakeCall[] } {
  const calls: FakeCall[] = [];
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const headers: Record<string, string> = {};
    req.headers.forEach((v, k) => { headers[k.toLowerCase()] = v; });
    const call = { url: req.url, method: req.method, headers, body: await req.clone().text() };
    calls.push(call);
    return handler(call);
  }) as typeof fetch & { calls: FakeCall[] };
  f.calls = calls;
  return f;
}

export const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "request-id": "req_test", ...headers } });
