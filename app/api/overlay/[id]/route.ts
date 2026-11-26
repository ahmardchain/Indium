import { PublicKey } from "@solana/web3.js";
import { OPEN, type ReceiptKind, readRoom, teeConnection } from "@/lib/chain";
import { privateReady } from "@/lib/lifecycle";

const feeds = new Map<string, ReceiptKind[]>();
const headers = { "Cache-Control": "no-store" };
type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  return Response.json({ events: feeds.get((await params).id) ?? [] }, { headers });
}

export async function POST(request: Request, { params }: Context) {
  const { id } = await params;
  const token = request.headers.get("authorization")?.match(/^Bearer ([^\s]+)$/)?.[1];
  if (!token) return new Response(null, { status: 401, headers });

  try {
    const set = new PublicKey(id);
    const connection = teeConnection(token);
    if (!await privateReady(connection, set)) return new Response(null, { status: 403, headers });
    const { state, tab } = await readRoom(connection, set);
    if (state.status !== OPEN) return new Response(null, { status: 409, headers });
    const events = tab.receipts.map(({ kind }) => kind);
    if (events.length > (feeds.get(id)?.length ?? 0)) feeds.set(id, events);
    return new Response(null, { status: 204, headers });
  } catch {
    return new Response(null, { status: 403, headers });
  }
}
