// 실행: node verify-test.mjs  (사업자 확인 기능 시험. 국세청 대신 가짜 응답을 쓴다)
import assert from "node:assert/strict";
import { fixture } from "./fixture.mjs";
const { store, db } = fixture(3);
let answer = true;
store.env.nts = async () => {
  if (answer === "down") throw Error("down");
  return answer;
};
async function call(path, data, status = 200) {
  const res = await store.fetch(
    new Request("http://localhost/api/" + path, {
      method: data ? "POST" : "GET",
      body: data ? JSON.stringify(data) : undefined,
    }),
  );
  const obj = await res.json();
  assert.equal(res.status, status, JSON.stringify(obj));
  return obj;
}
const biz = { b_no: "123-45-67890", p_nm: "홍길동", start_dt: "2023-03-15" };
assert.equal((await call("config")).verify, true);
await call("verify", { ...biz, b_no: "123" }, 400); // 형식 오류
answer = false;
assert.equal((await call("verify", biz, 400)).pass, undefined); // 불일치면 표식 없음
answer = "down";
await call("verify", biz, 502); // 국세청 연결 실패
answer = true;
const { pass } = await call("verify", biz);
assert.ok(pass && !pass.includes("1234567890") && !pass.includes("홍길동"));
assert.equal((await call("verify", { pass })).ok, true);
const forged = pass.slice(0, -1) + (pass.at(-1) === "0" ? "1" : "0");
assert.equal((await call("verify", { pass: forged })).ok, false);
const old = "1." + pass.split(".")[1] + "." + pass.split(".")[2]; // 만료된 표식
assert.equal((await call("verify", { pass: old })).ok, false);

const post = (key, extra) =>
  call("posts", { key: key.repeat(64), body: "사업자 확인 시험용 가상 글입니다. " + key, topic: "기타", ...extra }, 201);
assert.equal((await post("a", { pass })).post.verified, 1);
assert.equal((await post("b", {})).post.verified, 0);
assert.equal((await post("c", { pass: forged })).post.verified, 0);
const list = (await call("find", { limit: 5 })).posts;
assert.deepEqual(list.slice(0, 3).map((p) => p.verified), [0, 0, 1]);

// 저장소 어디에도 번호·이름·개업일·표식이 남지 않는다
const dump = JSON.stringify(
  db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((t) => db.prepare("SELECT * FROM " + t.name).all()),
);
for (const s of ["1234567890", "123-45-67890", "홍길동", "20230315", pass]) assert.ok(!dump.includes(s), s);

// 번호 대입 방지: 한 시간 5번까지(위에서 4번 씀: 불일치·연결 실패·성공 + 형식 오류는 세지 않음)
await call("verify", biz);
await call("verify", biz);
await call("verify", biz, 429);
console.log("사업자 확인 시험 통과");
