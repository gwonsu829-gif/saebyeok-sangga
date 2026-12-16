import assert from "node:assert/strict";
import { fixture } from "./fixture.mjs";
import { clues, soften } from "./public/clues.js";
const message =
  "대전에서 직원 8명과 바이오 회사를 운영해요. 지난주 15억 투자 유치에 실패했습니다.";
const hits = clues(message);
assert.deepEqual(
  hits.map((x) => x.label),
  ["지역", "인원", "업종", "날짜", "금액"],
);
assert.equal(
  soften(message, hits),
  "이곳에서 직원 여러 명과 관련 분야 회사를 운영해요. 얼마 전 일정 금액 투자 유치에 실패했습니다.",
);
assert.equal(clues("지난밤에도 뒤척이다 겨우 잠들었어요.").length, 0);
assert.equal(clues("010-1234-5678").length, 1);
assert.equal(clues("7월 25일, 3명, 주식회사 예시, 500만 원").length, 4);
const { store, db } = fixture(3);
let now = Date.now();
const old = Date.now;
Date.now = () => now;
async function api(path, body, status = 200) {
  const r = await store.fetch(
    new Request("http://localhost/api/" + path, {
      method: body ? "POST" : "GET",
      body: body ? JSON.stringify(body) : undefined,
    }),
  );
  const obj = await r.json();
  assert.equal(r.status, status, JSON.stringify(obj));
  return obj;
}
try {
  const newPost = (i, hours) => ({
    key: String(i).repeat(64),
    body: "기한 테스트를 위한 이야기입니다. " + i,
    topic: "돈",
    hours,
  });
  for (const h of [-1, 1, 100, "24", false, null])
    await api("posts", newPost(1, h), 400);
  const day = newPost(1, 24),
    week = newPost(2, 168),
    forever = newPost(3, 0);
  for (const p of [day, week, forever]) await api("posts", p, 201);
  const retry = await api("posts", day);
  assert.equal(retry.post.expires, now + 86400000);
  await api("posts", { ...day, hours: 168 }, 409);
  now += 86400000 - 1;
  await api("posts?id=4");
  now += 1;
  await api("posts?id=4", null, 404);
  await api("posts/4/metoo", { key: week.key, on: true }, 404);
  await api("posts/4/report", {}, 404);
  assert.deepEqual(
    (await api("find", { q: "기한", topic: "돈" })).posts.map((p) => p.id),
    [6, 5],
  );
  assert.equal((await api("mine", { keys: [day.key] })).posts.length, 1);
  await api("posts/4/delete", { key: day.key });
  assert.equal((await api("mine", { keys: [day.key] })).posts.length, 0);
  assert.equal(db.prepare("select count(*) n from deadlines").get().n, 1);
  now += 6 * 86400000;
  await api("posts?id=5", null, 404);
  await api("posts?id=6");
  await api("posts?id=1");
  assert.deepEqual(
    (await api("posts")).posts.map((p) => p.id),
    [6, 3, 2, 1],
  );
  console.log(
    "단서 탐지와 수정, 24시간·7일 경계, 무기한·기존 글, 검색·공감·신고 차단, 내 글 삭제 통과",
  );
} finally {
  Date.now = old;
  db.close();
}
