import { DurableObject } from "cloudflare:workers";
import { Store } from "./store.js";
export class Forest extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.store = new Store(ctx.storage, env);
  }
  fetch(req) {
    return this.store.fetch(req);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    // 다른 사이트에서 몰래 글을 쓰게 하는 요청은 받지 않는다.
    if (request.method === "POST") {
      if (Number(request.headers.get("content-length")) > 16384)
        return Response.json({ error: "요청이 너무 커요." }, { status: 413 });
      const origin = request.headers.get("Origin");
      if (origin !== url.origin)
        return Response.json(
          { error: "허용되지 않은 요청이에요." },
          { status: 403 },
        );
    }
    return env.FOREST.get(env.FOREST.idFromName("main")).fetch(request);
  },
};
