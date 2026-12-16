import assert from "node:assert/strict";
import { fixture } from "./fixture.mjs";
const { store, db } = fixture();
async function call(path, data, status = 200, headers = {}) {
  const req = new Request("http://localhost/api/" + path, {
    method: data ? "POST" : "GET",
    headers,
    body: data ? JSON.stringify(data) : undefined,
  });
  const res = await store.fetch(req),
    obj = await res.json();
  assert.equal(res.status, status, JSON.stringify(obj));
  return obj;
}
const first = await call("find", { limit: 5 });
const data = {
  key: "a".repeat(64),
  body: "반품 접수 창구에서 다시 만난 손님입니다",
  topic: "고객",
};
const miss = { q: "접수 창구에서" };
assert.equal((await call("find", miss)).posts.length, 0);
assert.equal((await call("find", miss)).posts.length, 0);
const { post } = await call("posts", data, 201);
assert.equal((await call("find", miss)).posts[0].id, post.id);
assert.equal((await call("posts", data)).post.id, post.id);
assert.equal(post.id, 5001);
let ids = first.posts.map((p) => p.id),
  more = first.more,
  calls = 1;
while (more) {
  const r = await call("find", { before: ids.at(-1), limit: 5 });
  ids.push(...r.posts.map((p) => p.id));
  more = r.more;
  calls++;
}
assert.deepEqual(
  ids,
  Array.from({ length: 5000 }, (_, i) => 5000 - i),
);
assert.equal(calls, 1000);
console.log("5,000편 / 1,000동, 새 글 삽입 후 중복·누락 없음");
const archiveIds = [];
let pages = 0;
while (true) {
  const r = await call("find", {
    before: archiveIds.at(-1) ?? 5001,
    limit: 20,
  });
  archiveIds.push(...r.posts.map((p) => p.id));
  pages++;
  if (!r.more) break;
}
assert.equal(pages, 250);
assert.deepEqual(archiveIds, ids);
console.log("기록실 250쪽과 상가 1,000동의 순서 일치");
const matches = await call("find", { topic: "고객", q: "반품" });
assert.equal(matches.posts.length, 20);
assert(
  matches.posts.every((p) => p.topic === "고객" && p.body.includes("반품")),
);
assert.equal((await call("find", { q: "없는문장" })).posts.length, 0);
assert.equal((await call("find", { before: 21 })).more, false);
assert.equal((await call("find", { before: 22 })).more, true);
await call("find", { limit: 5000 }, 400);
const base = "posts/" + post.id + "/",
  light = { key: "b".repeat(64), on: true };
for (const on of [true, true, false, false]) {
  await call(base + "metoo", { ...light, on });
  assert.equal((await call("posts?id=5001")).post.metoo, Number(on));
}
assert.equal((await call("mine", { keys: [data.key] })).posts.length, 1);
await call(base + "delete", { key: light.key }, 403);
await call(base + "delete", { key: data.key });
await call("posts?id=5001", null, 404);
await call("posts", data, 409);
for (let i of [1, 1, 2, 3])
  await call("posts/5000/report", {}, 200, {
    "CF-Connecting-IP": "192.0.2." + i,
  });
await call("posts?id=5000", null, 404);
await call("admin/posts", null, 401);
const admin = { "x-admin-key": "fixture-only" };
assert.equal(
  (await call("admin/posts?filter=hidden", null, 200, admin)).posts[0].id,
  5000,
);
const firstPage = await call("admin/posts", null, 200, admin);
const secondPage = await call("admin/posts?offset=50", null, 200, admin);
assert(firstPage.more && firstPage.posts.length === 50);
assert(
  !secondPage.posts.some((p) => firstPage.posts.some((f) => p.id === f.id)),
);
await call("admin/hide", { id: 5000, hidden: false }, 200, {
  "x-admin-key": "fixture-only",
});
await call("posts?id=5000");
for (let k of ["c", "d", "e"])
  await call("posts", { ...data, key: k.repeat(64) }, k === "e" ? 429 : 201);
console.log(
  "검색, 경계값, 재시도, 공감 취소, 삭제 권한, 신고·복구, 등록 제한 통과",
);
console.log(
  db
    .prepare(
      "EXPLAIN QUERY PLAN SELECT id FROM posts WHERE hidden=0 AND topic=? AND id<? ORDER BY id DESC LIMIT 21",
    )
    .all("돈", 2000),
);
db.close();
