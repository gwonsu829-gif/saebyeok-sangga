// 로컬 전용. 실제 배포 진입점에서 가져오지 않는다.
import { DatabaseSync } from "node:sqlite";
import { Store } from "./store.js";
import { TOPICS } from "./rules.js";

export function fixture(n = 5000) {
  const db = new DatabaseSync(":memory:");
  const storage = {
    sql: {
      exec(sql, ...args) {
        if (sql.includes("CREATE TABLE")) return db.exec(sql);
        const st = db.prepare(sql);
        if (st.columns().length) {
          const rows = st.all(...args);
          return { one: () => rows[0], toArray: () => rows };
        }
        return { rowsWritten: st.run(...args).changes };
      },
    },
    transactionSync(fn) {
      db.exec("BEGIN");
      try {
        const r = fn();
        db.exec("COMMIT");
        return r;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
  const store = new Store(storage, { demo: true, ADMIN_KEY: "fixture-only" });
  const samples = [
    "이번 달엔 제 월급도 줄 수 있게 됐어요. 그런데 이체 버튼 앞에서 한참 멈췄어요.",
    "같이 창업한 친구와 오랜만에 일 얘기 없이 밥을 먹었어요. 이런 저녁이 그리웠어요.",
    "반품 상자에 손편지가 들어 있었어요. 다음에 꼭 다시 주문하겠다는 짧은 말이었어요.",
    "투자 미팅이 끝나고 돌아오는 길에 처음 가게를 열던 날을 떠올렸어요.",
    "매일 일찍 나와서 늦게 들어갔는데 오늘은 쉬어 보기로 했어요.",
    "폐점 시간을 한 시간 당겼더니 아이가 식탁에서 저를 기다리고 있었어요.",
    "그만두고 싶다는 말을 공동대표에게 처음으로 털어놨어요. 내일 다시 얘기하기로 했어요.",
    "서버 점검을 미뤘어요. 첫 유료 고객 한 명이 아직 접속 중이거든요.",
  ];
  const put = db.prepare("INSERT INTO posts(body,topic,created) VALUES(?,?,?)");
  const now = Date.now();
  storage.transactionSync(() => {
    for (let i = 1; i <= n; i++) {
      const k = (i - 1) % TOPICS.length;
      put.run(
        samples[k] + "\n\n[가상 이야기 " + i + "]",
        TOPICS[k],
        now - (n - i) * 60000,
      );
    }
  });
  return { db, store };
}
