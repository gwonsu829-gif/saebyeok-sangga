import { fixture } from "./fixture.mjs";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { polls } from "./public/polls.js";
const { store, db } = fixture();
for (const body of polls.keys())
  db.prepare("INSERT INTO posts(body,topic,created,verified) VALUES(?,?,?,2)").run(body,"사람",Date.now());
// 체험용: 국세청에 묻지 않는다. 가짜 번호 123-45-67890만 통과한다.
store.env.nts = async (b) => b.b_no === "1234567890";
const port = Number(process.env.DEMO_PORT || process.env.PORT || 8792);
const origin = "http://127.0.0.1:" + port;
const files = {
  "/": "index.html",
  "/app.js": "app.js",
  "/polls.js": "polls.js",
  "/pretendard.woff2": "pretendard.woff2",
  "/clues.js": "clues.js",
  "/style.css": "style.css",
  "/night-share.jpg": "night-share.jpg",
  "/lantern.svg": "lantern.svg",
};
createServer(async (req, res) => {
  try {
    const url = new URL(req.url, origin);
    if (
      req.headers.host !== url.host ||
      url.origin !== origin ||
      (req.method === "POST" && req.headers.origin !== origin)
    ) {
      res.writeHead(403);
      return res.end();
    }
    if (
      url.pathname.startsWith("/api/") &&
      !url.pathname.startsWith("/api/admin")
    ) {
      const parts = [];
      for await (const p of req) parts.push(p);
      const result = await store.fetch(
        new Request(url, {
          method: req.method,
          body: parts.length ? Buffer.concat(parts) : undefined,
        }),
      );
      res.writeHead(result.status, Object.fromEntries(result.headers));
      return res.end(await result.text());
    }
    const file = Object.hasOwn(files, url.pathname)
      ? files[url.pathname]
      : null;
    if (!file) {
      res.writeHead(404);
      return res.end();
    }
    const body = await readFile(new URL("./public/" + file, import.meta.url));
    res.setHeader(
      "Content-Type",
      {
        "style.css": "text/css",
        "pretendard.woff2": "font/woff2",
        "lantern.svg": "image/svg+xml",
        "night-share.jpg": "image/jpeg",
      }[file] ||
        (file.endsWith("js")
          ? "text/javascript"
          : file.endsWith("png")
            ? "image/png"
            : "text/html; charset=utf-8"),
    );
    res.end(body);
  } catch (err) {
    console.error(err);
    res.writeHead(500);
    res.end();
  }
}).listen(port, "127.0.0.1", () => console.log(origin));
