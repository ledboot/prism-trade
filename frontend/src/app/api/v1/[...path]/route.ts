import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

async function proxyRequest(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params;
  const backendBase = (
    process.env.BACKEND_INTERNAL_URL || "http://127.0.0.1:8080"
  ).replace(/\/$/, "");

  const targetPath = path.join("/");
  const search = req.nextUrl.search || "";
  const targetURL = `${backendBase}/api/v1/${targetPath}${search}`;

  const headers = new Headers();
  const contentType = req.headers.get("content-type");
  if (contentType) headers.set("content-type", contentType);
  const auth = req.headers.get("authorization");
  if (auth) headers.set("authorization", auth);
  const cookie = req.headers.get("cookie");
  if (cookie) headers.set("cookie", cookie);
  const webhookTok = req.headers.get("x-prism-webhook-token");
  if (webhookTok) headers.set("x-prism-webhook-token", webhookTok);

  let body: BodyInit | undefined = undefined;
  if (req.method !== "GET" && req.method !== "HEAD") {
    const raw = await req.arrayBuffer();
    if (raw.byteLength > 0) {
      body = raw;
    }
  }

  try {
    const upstream = await fetch(targetURL, {
      method: req.method,
      headers,
      body,
      cache: "no-store",
    });

    const respBody = await upstream.arrayBuffer();
    const respHeaders = new Headers();
    const upstreamCT = upstream.headers.get("content-type");
    if (upstreamCT) respHeaders.set("content-type", upstreamCT);
    const setCookie = upstream.headers.get("set-cookie");
    if (setCookie) respHeaders.set("set-cookie", setCookie);

    return new NextResponse(respBody, {
      status: upstream.status,
      headers: respHeaders,
    });
  } catch (err) {
    return NextResponse.json(
      { error: `后端量化引擎连接中或暂不可达: ${(err as Error).message}` },
      { status: 502 }
    );
  }
}

export const GET = proxyRequest;
export const POST = proxyRequest;
export const PUT = proxyRequest;
export const DELETE = proxyRequest;
