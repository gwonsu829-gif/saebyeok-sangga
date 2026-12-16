// 실행: node test.mjs
import assert from "node:assert";
import { checkPost, MAX } from "./rules.js";

const ok = "이번 달 급여를 줄 수 있을지 모르겠다. 직원들한테는 괜찮다고 말했다.";
assert.equal(checkPost(ok, "돈"), null);
assert.ok(checkPost("짧다", "돈"));
assert.ok(checkPost("가".repeat(MAX + 1), "돈"));
assert.ok(checkPost(ok, "없는주제"));
assert.ok(checkPost(ok + " 010-1234-5678 로 연락 주세요", "돈"));
assert.ok(checkPost(ok + " 01012345678", "돈"));
assert.ok(checkPost(ok + " abc@example.com", "돈"));
assert.ok(checkPost(ok + " https://example.com", "돈"));
assert.ok(checkPost(ok + " example.co.kr 참고", "돈"));
assert.ok(checkPost(ok + " 오픈채팅 open.kakao 로", "돈"));
assert.ok(checkPost(null, "돈"));
// 숫자·금액은 막지 않는다
assert.equal(checkPost("통장에 2000만원 남았다. 석 달 치 급여다. 1월이 무섭다.", "돈"), null);
console.log("규칙 시험 통과");
