// 실행: node reply-test.mjs  (익명 답글 시험)
import assert from "node:assert/strict";
import { fixture } from "./fixture.mjs";
const { store, db } = fixture(3);
async function call(path, data, status = 200, headers = {}) {
  const res = await store.fetch(
    new Request("http://localhost/api/" + path, {
      method: data ? "POST" : "GET",
      body: data ? JSON.stringify(data) : undefined,
      headers,
    }),
  );
  const obj = await res.json();
  assert.equal(res.status, status, JSON.stringify(obj));
  return obj;
}
const k = (c) => c.repeat(64);
const from = (ip) => ({ "CF-Connecting-IP": ip });
// 규칙: 너무 짧음·너무 김·연락처·키 없음·없는 글
await call("posts/3/replies", { body: "네", key: k("a") }, 400);
await call("posts/3/replies", { body: "가".repeat(201), key: k("a") }, 400);
await call("posts/3/replies", { body: "연락 주세요 010-1234-5678", key: k("a") }, 400);
await call("posts/3/replies", { body: "저도 그랬어요." }, 400);
await call("posts/999/replies", { body: "저도 그랬어요.", key: k("a") }, 404);
// 달기, 같은 요청 두 번 = 한 번, 목록, 글 목록의 답 수
const first = (await call("posts/3/replies", { body: " 저도 그랬어요. ", key: k("a") }, 201)).reply;
assert.equal(first.body, "저도 그랬어요.");
assert.equal((await call("posts/3/replies", { body: "저도 그랬어요.", key: k("a") })).reply.id, first.id);
await call("posts/3/replies", { body: "두 번째 답입니다.", key: k("b") }, 201);
assert.deepEqual((await call("posts/3/replies")).replies.map((r) => r.body), ["저도 그랬어요.", "두 번째 답입니다."]);
assert.equal((await call("find", { limit: 5 })).posts[0].replies, 2);
assert.equal((await call("posts?id=3")).post.replies, 2);
// 답에는 누가 썼는지 가리키는 값이 없다(삭제 키의 해시뿐, 키 원문은 없음)
const row = db.prepare("SELECT * FROM replies WHERE id=?").get(first.id);
assert.deepEqual(Object.keys(row).sort(), ["body", "created", "hidden", "id", "own", "post", "reports", "verified"]);
assert.ok(row.own !== k("a"));
// 삭제: 남의 키는 안 되고 내 키는 된다
await call("replies/" + first.id + "/delete", { key: k("f") }, 403);
await call("replies/" + first.id + "/delete", { key: k("a") });
assert.equal((await call("posts/3/replies")).replies.length, 1);
// 신고: 같은 곳에서 여러 번 = 1번, 서로 다른 3곳이면 숨김
const second = (await call("posts/3/replies")).replies[0].id;
await call("replies/" + second + "/report", {}, 200, from("1.1.1.1"));
await call("replies/" + second + "/report", {}, 200, from("1.1.1.1"));
await call("replies/" + second + "/report", {}, 200, from("2.2.2.2"));
assert.equal((await call("posts/3/replies")).replies.length, 1);
await call("replies/" + second + "/report", {}, 200, from("3.3.3.3"));
assert.equal((await call("posts/3/replies")).replies.length, 0);
assert.equal((await call("find", { limit: 5 })).posts[0].replies, 0);
// 운영자: 숨긴 답 보기와 되살리기
const admin = { "x-admin-key": "fixture-only" };
assert.equal((await call("admin/replies", null, 200, admin)).replies[0].id, second);
await call("admin/hide", { id: second, hidden: false, reply: true }, 200, admin);
assert.equal((await call("posts/3/replies")).replies.length, 1);
// 한 시간 10개 제한(위에서 같은 곳 'local'로 2개 씀)
for (let i = 0; i < 8; i++) await call("posts/2/replies", { body: "한도 시험 " + i, key: k(String(i)) }, 201);
await call("posts/2/replies", { body: "한도 넘김", key: k("c") }, 429);
// 글을 지우면 답도 같이 지워진다
const mine = (await call("posts", { key: k("d"), body: "답글 시험용 가상 글입니다. 지우면 답도 사라져야 해요.", topic: "기타" }, 201, from("9.9.9.9"))).post;
await call("posts/" + mine.id + "/replies", { body: "곧 사라질 답", key: k("e") }, 201, from("9.9.9.9"));
await call("posts/" + mine.id + "/delete", { key: k("d") });
assert.equal(db.prepare("SELECT COUNT(*) AS n FROM replies WHERE post=?").get(mine.id).n, 0);
// 운영자 질문은 따로 표시된다
const op = (await call("admin/ask", { body: "운영자 질문 시험용 가상 문장입니다.", topic: "기타" }, 201, admin)).id;
assert.equal((await call("posts?id=" + op)).post.verified, 2);
await call("admin/ask", { body: "열쇠 없이", topic: "기타" }, 401);
console.log("답글 시험 통과");
