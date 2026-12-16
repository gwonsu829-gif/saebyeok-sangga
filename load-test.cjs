// Local workerd only. No remote URL or production storage.
const fs = require("node:fs"),
  assert = require("node:assert/strict");
const modules = ["worker.js", "store.js", "rules.js"].map((path) => {
  let contents = fs.readFileSync(path, "utf8");
  if (path === "worker.js")
    contents = contents.replace(
      "this.store = new Store(ctx.storage, env);",
      `$&
 ctx.storage.sql.exec("WITH RECURSIVE cnt(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM cnt WHERE i<5000) INSERT OR IGNORE INTO posts(id,topic,body,created) SELECT i,CASE WHEN i%2 THEN '돈' ELSE '고객' END, '고객과 마주한 작은 가게의 하루.' || i, i FROM cnt");`,
    );
  return { type: "ESModule", path, contents };
});
if (process.argv.includes("--prepare")) {
  fs.mkdirSync(".wrangler/benchmark", { recursive: true });
  for (const m of modules)
    fs.writeFileSync(".wrangler/benchmark/" + m.path, m.contents);
  fs.writeFileSync(
    ".wrangler/benchmark/wrangler.toml",
    fs
      .readFileSync("wrangler.toml", "utf8")
      .replace("daepyo-forest", "local-benchmark")
      .replace(/\[assets\][\s\S]*?\[\[durable_objects/, "[[durable_objects"),
  );
  process.exit(0);
}
(async () => {
  const origin = "http://127.0.0.1:8793";
  assert.equal(new URL(origin).hostname, "127.0.0.1");
  async function call(path, data) {
    const res = await fetch(origin + "/api/" + path, {
      method: "POST",
      body: JSON.stringify(data),
      headers: { Origin: origin, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(10000),
    });
    const r = await res.json();
    assert.equal(res.status, 200);
    return r;
  }
  assert.equal((await call("find", { limit: 5 })).posts[0].id, 5000);
  for (const clients of [10, 50, 100]) {
    const times = [],
      errors = [],
      start = performance.now();
    await Promise.all(
      Array.from({ length: clients }, async (_, c) => {
        for (let i = 0; i < 20; i++) {
          const t = performance.now(),
            k = (c + i) % 10;
          try {
            if (k === 9) {
              const a = await call("posts/4000/metoo", {
                on: i < 10,
                key: (clients * 1000 + c).toString(16).padStart(64, "0"),
              });
              assert(a.ok);
            } else if (k === 8) {
              assert.equal(
                (
                  await call("find", {
                    q:
                      "일치하지않는문장" +
                      (process.argv.includes("--unique") ? c + "-" + i : ""),
                  })
                ).posts.length,
                0,
              );
            } else if (k === 7) {
              assert.equal((await call("find", { id: 3456 })).post.id, 3456);
            } else if (k >= 5) {
              assert.equal(
                (await call("find", { topic: "돈", before: 3000, q: "작은" }))
                  .posts.length,
                20,
              );
            } else
              assert.equal(
                (await call("find", { limit: 5, before: 4500 - i * 5 })).posts
                  .length,
                5,
              );
            times.push(performance.now() - t);
          } catch (e) {
            errors.push(e.message);
          }
        }
      }),
    );
    const duration = performance.now() - start;
    times.sort((a, b) => a - b);
    const pct = (p) => Math.round(times[Math.ceil(times.length * p) - 1]);
    console.log(
      JSON.stringify({
        clients,
        ok: times.length,
        errors: errors.length,
        firstError: errors[0],
        rps: Math.round((times.length * 1000) / duration),
        p50: pct(0.5),
        p95: pct(0.95),
        p99: pct(0.99),
      }),
    );
    if (errors.length) process.exitCode = 1;
    assert.equal((await call("find", { id: 4000 })).post.metoo, 0);
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
