// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { NextRequest } from "next/server";
import { resolveGatewayUrl } from "../../../../lib/safeUrl";

export const dynamic = "force-dynamic";

const GATEWAY_URL = resolveGatewayUrl(process.env.AGENT_GATEWAY_URL);

function sse(data: unknown): string {
  return `data: ${JSON.stringify(data)}\n\n`
}

export async function POST(req: NextRequest): Promise<Response> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON body" }), { status: 400 });
  }

  if (
    typeof body !== "object" ||
    body === null ||
    !("query" in body) ||
    typeof (body as Record<string, unknown>).query !== "string"
  ) {
    return new Response(JSON.stringify({ error: "Body must contain a string field 'query'" }), { status: 400 });
  }

  const { query, studentId, audience = "teacher" } = body as {
    query: string;
    studentId?: string;
    audience?: string;
  };

  if (!query.trim()) {
    return new Response(JSON.stringify({ error: "'query' must not be empty" }), { status: 400 });
  }

  const validAudiences = ["teacher", "parent", "leadership"];
  const safeAudience = validAudiences.includes(audience) ? audience : "teacher";

  let gatewayRes: Response;
  try {
    gatewayRes = await fetch(`${GATEWAY_URL}/query/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: query.trim(),
        student_id: studentId ?? null,
        audience: safeAudience,
      }),
      signal: AbortSignal.timeout(120_000),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to reach backend gateway";
    return new Response(JSON.stringify({ error: message }), { status: 502 });
  }

  if (!gatewayRes.ok || !gatewayRes.body) {
    const errText = await gatewayRes.text();
    return new Response(JSON.stringify({ error: errText || "Gateway error" }), { status: gatewayRes.status });
  }

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const gatewayReader = gatewayRes.body.getReader();

  const stream = new ReadableStream({
    async start(controller) {
      let buffer = "";

      try {
        while (true) {
          const { done, value } = await gatewayReader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";

          for (const line of lines) {
            if (!line.startsWith("data: ")) continue;
            const raw = line.slice(6).trim();

            if (raw === "[DONE]") {
              controller.enqueue(encoder.encode("data: [DONE]\n\n"));
              controller.close();
              return;
            }

            // Forward every gateway event as-is
            controller.enqueue(encoder.encode(`data: ${raw}\n\n`));
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Stream error";
        controller.enqueue(encoder.encode(sse({ t: "error", message: msg })));
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
