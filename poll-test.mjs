import assert from "node:assert/strict";
import { fixture } from "./fixture.mjs";
import { polls } from "./public/polls.js";
const { store, db } = fixture(3);
const question = polls.keys().next().value;
db.prepare("UPDATE posts SET body=?,verified=2 WHERE id=3").run(question);
async function vote(n, choice, status = 200, id = 3) {
  const res = await store.fetch(new Request("http://localhost/api/posts/"+id+"/vote", {
    method: "POST", body: JSON.stringify({key:String(n).padStart(64,"0"),choice})
  }));
  assert.equal(res.status,status);
  return res.json();
}
await vote(1,3,400);
await vote(1,"0",400);
await vote(1,0,404,1);
await Promise.all(Array.from({length:20},()=>vote(1,0)));
assert.deepEqual(await vote(1),{mine:0,total:1,counts:null});
await vote(1,1);
for(let i=2;i<5;i++) assert.equal((await vote(i,0)).counts,null);
assert.deepEqual(await vote(5,2),{mine:2,total:5,counts:[3,1,1]});
assert.equal((await vote(6)).counts,null);
assert.deepEqual(await vote(5,null),{mine:null,total:4,counts:null});
assert.equal((await vote(1)).counts,null);
db.exec("UPDATE posts SET hidden=1 WHERE id=3");
await vote(1,0,404);
db.exec("UPDATE posts SET hidden=0,verified=0 WHERE id=3");
await vote(1,0,404);
db.exec("UPDATE posts SET verified=2 WHERE id=3; INSERT OR REPLACE INTO deadlines VALUES(3,1)");
await vote(1,0,404);
console.log("poll OK");
