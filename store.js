// 대표의 대나무숲: 창업자 익명 게시판. 핵심 기능은 "익명으로 쓰고 읽기" 하나.
// 저장소는 Durable Object 안의 SQLite 하나(따로 만들 DB 없음).

import { checkPost, checkReply, TOPICS } from "./rules.js";
import { polls, threshold } from "./public/polls.js";

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });

const digest = async (key) => {
  const buf = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(key),
  );
  return Array.from(new Uint8Array(buf), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
};
const validKey = (k) => typeof k === "string" && /^[a-f0-9]{64}$/.test(k);
// 국세청 사업자등록 진위확인. 세 값이 등록 정보와 같고 계속사업자일 때만 true.
// 입력값은 이 함수 안에서만 쓰고 저장·기록하지 않는다.
async function askNts(key, b) {
  const res = await fetch(
    "https://api.odcloud.kr/api/nts-businessman/v1/validate?serviceKey=" +
      (key.includes("%") ? key : encodeURIComponent(key)),
    {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        businesses: [{ ...b, p_nm2: "", b_nm: "", corp_no: "", b_sector: "", b_type: "", b_adr: "" }],
      }),
    },
  );
  if (!res.ok) throw Error("nts " + res.status);
  const row = (await res.json())?.data?.[0];
  // valid "01" = 일치, b_stt_cd "01" = 계속사업자(02 휴업·03 폐업 제외)
  return row?.valid === "01" && row?.status?.b_stt_cd === "01";
}
const PASS_DAYS = 30; // 확인 표식 유효 기간
const VERIFY_PER_HOUR = 5; // 번호를 마구 넣어 보는 것을 막는다
const PER_HOUR = 3; // 같은 접속 주소에서 한 시간에 올릴 수 있는 글 수
const REPLIES_PER_HOUR = 10; // 같은 접속 주소에서 한 시간에 달 수 있는 답 수
const HIDE_AT = 3; // 신고가 이만큼 쌓이면 자동으로 숨김

export class Store {
  constructor(storage, env = {}) {
    this.env = env;
    this.storage = storage;
    this.sql = storage.sql;
    this.misses = new Map();
    // posts에는 작성자를 가리키는 칸이 아예 없다. 운영자도 누가 썼는지 알 수 없다.
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS posts(
        id INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT NOT NULL, topic TEXT NOT NULL,
        created INTEGER NOT NULL, metoo INTEGER NOT NULL DEFAULT 0,
        reports INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS acts(k TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS rate(who TEXT NOT NULL, t INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS feed_recent ON posts(hidden,id DESC);
      CREATE INDEX IF NOT EXISTS feed_topic ON posts(hidden,topic,id DESC);
      CREATE INDEX IF NOT EXISTS by_reports ON posts(reports DESC,id DESC);
      CREATE INDEX IF NOT EXISTS rate_by_time ON rate(who,t);
      CREATE TABLE IF NOT EXISTS ownership(hash TEXT PRIMARY KEY, post INTEGER UNIQUE);
      CREATE TABLE IF NOT EXISTS deadlines(post_id INTEGER PRIMARY KEY,expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS lights(post INTEGER, hash TEXT, PRIMARY KEY(post,hash));
      CREATE TABLE IF NOT EXISTS ballots(post INTEGER, token TEXT, choice INTEGER NOT NULL, PRIMARY KEY(post,token));
      CREATE INDEX IF NOT EXISTS ballot_totals ON ballots(post,choice);
      CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS replies(
        id INTEGER PRIMARY KEY AUTOINCREMENT, post INTEGER NOT NULL, body TEXT NOT NULL,
        created INTEGER NOT NULL, reports INTEGER NOT NULL DEFAULT 0,
        hidden INTEGER NOT NULL DEFAULT 0, verified INTEGER NOT NULL DEFAULT 0, own TEXT UNIQUE);
      CREATE INDEX IF NOT EXISTS replies_by_post ON replies(post,hidden,id);
    `);
    // 글에는 "사업자 확인을 거친 사람이 썼다"는 0/1만 남긴다. 어느 사업자인지는 어디에도 없다.
    try {
      this.sql.exec("ALTER TABLE posts ADD COLUMN verified INTEGER NOT NULL DEFAULT 0");
    } catch {} // 이미 있는 칸이면 넘어간다
  }

  // 확인 표식 = 만료 시각 + 임의 값 + 서명. 사업자 정보는 들어 있지 않아서
  // 표식만으로는 어느 회사인지, 같은 사람이 쓴 글인지 알 수 없다.
  // ponytail: 한 사업자가 표식을 여러 번 받을 수 있다. 막으려면 번호를 기억해야 해서 막지 않는다.
  async sign(msg) {
    let row = this.sql.exec("SELECT v FROM meta WHERE k='passkey'").toArray()[0];
    if (!row) {
      row = { v: crypto.randomUUID() + crypto.randomUUID() };
      this.sql.exec("INSERT INTO meta(k,v) VALUES('passkey',?)", row.v);
    }
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey("raw", enc.encode(row.v), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const sig = await crypto.subtle.sign("HMAC", key, enc.encode(msg));
    return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
  }
  async issuePass() {
    const msg = Date.now() + PASS_DAYS * 86400e3 + "." + crypto.randomUUID();
    return msg + "." + (await this.sign(msg));
  }
  async goodPass(pass) {
    if (typeof pass !== "string" || pass.length > 200) return false;
    const [exp, nonce, sig] = pass.split(".");
    if (!sig || !(Number(exp) > Date.now())) return false;
    return sig === (await this.sign(exp + "." + nonce));
  }

  // 첫 쓰기 요청 때 한국 날짜 기준으로 임시 표식을 교체한다.
  async who(request) {
    const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
    const row = this.sql.exec("SELECT v FROM meta WHERE k='salt'").toArray()[0];
    let [d, salt] = row ? row.v.split("|") : [];
    if (d !== day) {
      salt = crypto.randomUUID();
      this.sql.exec(
        "INSERT OR REPLACE INTO meta(k,v) VALUES('salt',?)",
        `${day}|${salt}`,
      );
      this.sql.exec("DELETE FROM acts");
      this.sql.exec("DELETE FROM rate");
    }
    const ip = request.headers.get("CF-Connecting-IP") || "local";
    const buf = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(salt + ip),
    );
    return [...new Uint8Array(buf)]
      .slice(0, 8)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;

    if (path === "/api/config")
      return json({
        topics: TOPICS,
        demo: !!this.env.demo,
        periods: [24, 168, 0],
        verify: !!(this.env.NTS_KEY || this.env.nts),
      });
    if (path === "/api/verify" && method === "POST") {
      const ask = this.env.nts || (this.env.NTS_KEY && ((b) => askNts(this.env.NTS_KEY, b)));
      if (!ask) return json({ error: "사업자 확인은 아직 준비 중이에요." }, 503);
      const d = await request.json().catch(() => null);
      if (d?.pass !== undefined) return json({ ok: await this.goodPass(d.pass) });
      const b_no = String(d?.b_no ?? "").replace(/\D/g, ""),
        start_dt = String(d?.start_dt ?? "").replace(/\D/g, ""),
        p_nm = String(d?.p_nm ?? "").trim();
      if (!/^\d{10}$/.test(b_no) || !/^(19|20)\d{6}$/.test(start_dt) || p_nm.length < 2 || p_nm.length > 30)
        return json({ error: "사업자등록번호 10자리, 개업일 8자리, 대표자 이름을 확인해 주세요." }, 400);
      const who = "v:" + (await this.who(request)),
        now = Date.now();
      if (this.sql.exec("SELECT COUNT(*) AS n FROM rate WHERE who=? AND t>?", who, now - 3600e3).one().n >= VERIFY_PER_HOUR)
        return json({ error: "확인 시도가 많아요. 한 시간 뒤에 다시 해 주세요." }, 429);
      this.sql.exec("INSERT INTO rate(who,t) VALUES(?,?)", who, now);
      let ok;
      try {
        ok = await ask({ b_no, start_dt, p_nm });
      } catch {
        return json({ error: "국세청 확인 서비스에 연결하지 못했어요. 잠시 뒤 다시 해 주세요." }, 502);
      }
      if (!ok) return json({ error: "영업 중인 사업자 등록 정보와 일치하지 않아요." }, 400);
      return json({ pass: await this.issuePass() });
    }
    if (
      (path === "/api/posts" && method === "GET") ||
      (path === "/api/find" && method === "POST")
    ) {
      const params =
        method === "GET"
          ? Object.fromEntries(url.searchParams)
          : await request.json().catch(() => null);
      if (!params || typeof params !== "object")
        return json({ error: "검색 조건을 확인해 주세요." }, 400);
      const { topic = "", q = "" } = params;
      const id = Number(params.id ?? 0),
        before = Number(params.before ?? 0),
        limit = Number(params.limit ?? 20);
      if (
        ![id, before, limit].every((i) => Number.isSafeInteger(i) && i >= 0) ||
        limit < 1 ||
        limit > 30 ||
        (topic && !TOPICS.includes(topic)) ||
        typeof q !== "string" ||
        q.length > 60
      )
        return json({ error: "검색 조건을 확인해 주세요." }, 400);
      const select =
        "SELECT id,body,topic,created,metoo,expires,verified,(SELECT COUNT(*) FROM replies r WHERE r.post=posts.id AND r.hidden=0) AS replies,(SELECT body FROM replies r WHERE r.post=posts.id AND r.hidden=0 ORDER BY r.id DESC LIMIT 1) AS last FROM posts LEFT JOIN deadlines ON post_id=id WHERE posts.hidden=0 AND (expires IS NULL OR expires>?)";
      if (id) {
        const post = this.sql
          .exec(select + " AND id=?", Date.now(), id)
          .toArray()[0];
        return post
          ? json({ post })
          : json({ error: "공개가 끝났거나 찾을 수 없는 글이에요." }, 404);
      }
      const where = [],
        args = [];
      if (before) {
        where.push("id < ?");
        args.push(before);
      }
      if (topic) {
        where.push("topic = ?");
        args.push(topic);
      }
      if (q.trim()) {
        where.push("instr(lower(body),lower(?))>0");
        args.push(q.trim());
      }
      const sql =
        select +
        where.map((s) => " AND " + s).join("") +
        " ORDER BY id DESC LIMIT ?";
      // 짧은 시간 반복되는 빈 검색만 기억한다. 원문과 검색어는 보관하지 않는다.
      const probe = q.trim()
        ? await digest(JSON.stringify([before, topic, q.trim()]))
        : null;
      if (probe && this.misses.get(probe) > Date.now())
        return json({ posts: [], more: false });
      const rows = this.sql.exec(sql, Date.now(), ...args, limit + 1).toArray();
      if (probe && !rows.length) {
        if (this.misses.size >= 128)
          this.misses.delete(this.misses.keys().next().value);
        this.misses.set(probe, Date.now() + 10000);
      }
      return json({ posts: rows.slice(0, limit), more: rows.length > limit });
    }
    if (path === "/api/mine" && method === "POST") {
      const keys = (await request.json().catch(() => null))?.keys;
      if (!Array.isArray(keys) || keys.length > 30 || !keys.every(validKey))
        return json({ error: "삭제 키를 확인해 주세요." }, 400);
      const hashes = await Promise.all(keys.map(digest));
      const posts = hashes.flatMap((h, index) =>
        this.sql
          .exec(
            "SELECT id,topic,body,created,hidden,metoo,expires,verified FROM posts JOIN ownership ON id=post LEFT JOIN deadlines ON post_id=id WHERE hash=?",
            h,
          )
          .toArray()
          .map((p) => ({ ...p, index })),
      );
      return json({ posts });
    }
    if (path === "/api/posts" && method === "POST") {
      const raw = await request.text();
      if (raw.length > 4000) return json({ error: "글이 너무 길어요." }, 413);
      let data;
      try {
        data = JSON.parse(raw);
      } catch {
        return json({ error: "잘못된 요청이에요." }, 400);
      }
      const why = checkPost(data?.body, data?.topic);
      if (why) return json({ error: why }, 400);
      // Legacy clients did not offer a time limit.
      const hours = data.hours === undefined ? 0 : data.hours;
      if (![0, 24, 168].includes(hours))
        return json({ error: "공개 기간을 다시 선택해 주세요." }, 400);
      if (!validKey(data.key))
        return json({ error: "삭제 키가 없어요. 새로고침해 주세요." }, 400);
      const hash = await digest(data.key);
      const who = await this.who(request);
      const now = Date.now();
      const existing = this.sql
        .exec("SELECT post FROM ownership WHERE hash=?", hash)
        .toArray()[0];
      if (existing) {
        const p = this.sql
          .exec(
            "SELECT id,body,topic,created,expires,verified FROM posts LEFT JOIN deadlines ON post_id=id WHERE id=?",
            existing.post,
          )
          .toArray()[0];
        return p &&
          p.body === data.body.trim() &&
          p.topic === data.topic &&
          (p.expires ?? 0) === (hours ? p.created + hours * 3600000 : 0)
          ? json({ post: p })
          : json(
              { error: "이 요청은 이미 처리됐어요. 내 글을 확인해 주세요." },
              409,
            );
      }
      const recent = this.sql
        .exec(
          "SELECT COUNT(*) AS n FROM rate WHERE who=? AND t>?",
          who,
          now - 3600e3,
        )
        .one().n;
      if (recent >= PER_HOUR)
        return json(
          { error: "같은 네트워크에서 한 시간에 3개까지 쓸 수 있어요." },
          429,
        );
      const body = data.body.trim();
      const expires = hours ? now + hours * 3600000 : null;
      const verified = (await this.goodPass(data.pass)) ? 1 : 0; // 표식 자체는 저장하지 않는다
      const id = this.storage.transactionSync(() => {
        this.sql.exec("INSERT INTO rate(who,t) VALUES(?,?)", who, now);
        const id = this.sql
          .exec(
            "INSERT INTO posts(body,topic,created,verified) VALUES(?,?,?,?) RETURNING id",
            body,
            data.topic,
            now,
            verified,
          )
          .one().id;
        this.sql.exec("INSERT INTO ownership VALUES(?,?)", hash, id);
        if (expires)
          this.sql.exec(
            "INSERT INTO deadlines(post_id,expires) VALUES(?,?)",
            id,
            expires,
          );
        return id;
      });
      this.misses.clear();
      return json(
        {
          post: {
            id,
            body,
            topic: data.topic,
            created: now,
            metoo: 0,
            expires,
            verified,
          },
        },
        201,
      );
    }
    const ballot = path.match(/^\/api\/posts\/(\d+)\/vote$/);
    if (ballot && method === "POST") {
      const post = Number(ballot[1]);
      const data = await request.json().catch(() => null);
      if (!validKey(data?.key)) return json({ error: "투표 키를 확인해 주세요." }, 400);
      const token = await digest("vote/" + post + "/" + data.key);
      const who = data.choice != null ? "vote:" + await this.who(request) : null;
      const now = Date.now();
      const row = this.sql.exec("SELECT body FROM posts LEFT JOIN deadlines ON post_id=id WHERE id=? AND verified=2 AND hidden=0 AND (expires IS NULL OR expires>?)", post, now).toArray()[0];
      const poll = polls.get(row?.body);
      if (!poll) return json({ error: "투표할 수 없는 질문이에요." }, 404);
      const { choice } = data; // omitted = read, null = withdraw
      if (choice != null && (!Number.isInteger(choice) || choice < 0 || choice >= poll.options.length))
        return json({ error: "선택지를 확인해 주세요." }, 400);
      const previous = this.sql.exec("SELECT choice FROM ballots WHERE post=? AND token=?", post, token).toArray()[0]?.choice ?? null;
      if (choice !== undefined && previous !== choice) {
        if (who && this.sql.exec("SELECT COUNT(*) AS n FROM rate WHERE who=? AND t>?", who, now - 3600e3).one().n >= 120)
          return json({ error: "투표 요청이 많아요. 잠시 뒤 다시 시도해 주세요." }, 429);
        this.storage.transactionSync(() => {
          if (choice === null) this.sql.exec("DELETE FROM ballots WHERE post=? AND token=?", post, token);
          else {
            this.sql.exec("INSERT INTO rate(who,t) VALUES(?,?)", who, now);
            this.sql.exec("INSERT OR REPLACE INTO ballots(post,token,choice) VALUES(?,?,?)", post, token, choice);
          }
        });
      }
      const mine = choice === undefined ? previous : choice;
      const counts = poll.options.map(() => 0);
      for (const r of this.sql.exec("SELECT choice, COUNT(*) AS n FROM ballots WHERE post=? GROUP BY choice", post).toArray()) counts[r.choice] = r.n;
      const total = counts.reduce((a,b) => a+b, 0);
      return json({ mine, total, counts: mine !== null && total >= threshold ? counts : null });
    }
    // 답글. replies.own은 답 하나마다 새로 만든 삭제 키의 해시라서 같은 사람의 답끼리 이어지지 않는다.
    const rl = path.match(/^\/api\/posts\/(\d+)\/replies$/);
    if (rl) {
      const post = Number(rl[1]);
      if (
        !this.sql
          .exec(
            "SELECT 1 FROM posts LEFT JOIN deadlines ON post_id=id WHERE id=? AND hidden=0 AND (expires IS NULL OR expires>?)",
            post,
            Date.now(),
          )
          .toArray().length
      )
        return json({ error: "삭제되었거나 가려진 글이에요." }, 404);
      if (method === "GET")
        return json({
          replies: this.sql
            .exec("SELECT id,body,created,verified FROM replies WHERE post=? AND hidden=0 ORDER BY id LIMIT 200", post)
            .toArray(),
        });
      if (method === "POST") {
        const raw = await request.text();
        if (raw.length > 2000) return json({ error: "답이 너무 길어요." }, 413);
        let data;
        try {
          data = JSON.parse(raw);
        } catch {
          return json({ error: "잘못된 요청이에요." }, 400);
        }
        const why = checkReply(data?.body);
        if (why) return json({ error: why }, 400);
        if (!validKey(data.key)) return json({ error: "삭제 키가 없어요. 새로고침해 주세요." }, 400);
        const own = await digest(data.key),
          body = data.body.trim(),
          now = Date.now();
        const dup = this.sql.exec("SELECT id,body,created,verified FROM replies WHERE own=?", own).toArray()[0];
        if (dup) return json({ reply: dup }); // 같은 요청이 두 번 와도 한 번만 남는다
        const who = "r:" + (await this.who(request));
        if (this.sql.exec("SELECT COUNT(*) AS n FROM rate WHERE who=? AND t>?", who, now - 3600e3).one().n >= REPLIES_PER_HOUR)
          return json({ error: "같은 네트워크에서 한 시간에 답 10개까지 쓸 수 있어요." }, 429);
        const verified = (await this.goodPass(data.pass)) ? 1 : 0;
        const id = this.storage.transactionSync(() => {
          this.sql.exec("INSERT INTO rate(who,t) VALUES(?,?)", who, now);
          return this.sql
            .exec("INSERT INTO replies(post,body,created,verified,own) VALUES(?,?,?,?,?) RETURNING id", post, body, now, verified, own)
            .one().id;
        });
        return json({ reply: { id, body, created: now, verified } }, 201);
      }
    }
    const ra = path.match(/^\/api\/replies\/(\d+)\/(report|delete)$/);
    if (ra && method === "POST") {
      const id = Number(ra[1]);
      const data = await request.json().catch(() => null);
      if (ra[2] === "delete") {
        if (!validKey(data?.key)) return json({ error: "키를 확인해 주세요." }, 400);
        if (!this.sql.exec("DELETE FROM replies WHERE id=? AND own=?", id, await digest(data.key)).rowsWritten)
          return json({ error: "이 답의 삭제 권한이 없어요." }, 403);
        return json({ ok: true });
      }
      if (!this.sql.exec("SELECT 1 FROM replies WHERE id=? AND hidden=0", id).toArray().length)
        return json({ error: "삭제되었거나 가려진 답이에요." }, 404);
      const key = "report:r" + id + ":" + (await this.who(request));
      this.storage.transactionSync(() => {
        if (this.sql.exec("INSERT OR IGNORE INTO acts(k) VALUES(?)", key).rowsWritten)
          this.sql.exec(
            "UPDATE replies SET reports=reports+1, hidden=CASE WHEN reports+1>=? THEN 1 ELSE hidden END WHERE id=?",
            HIDE_AT,
            id,
          );
      });
      return json({ ok: true });
    }
    const m = path.match(/^\/api\/posts\/(\d+)\/(metoo|report|delete)$/);
    if (m && method === "POST") {
      const id = Number(m[1]),
        kind = m[2];
      const data = await request.json().catch(() => null);
      if (!Number.isSafeInteger(id) || !id)
        return json({ error: "글 번호를 확인해 주세요." }, 400);
      if (kind !== "report" && !validKey(data?.key))
        return json({ error: "키를 확인해 주세요." }, 400);
      const hash =
        kind === "report" ? await this.who(request) : await digest(data.key);
      if (kind === "delete") {
        if (
          !this.sql
            .exec("SELECT 1 FROM ownership WHERE post=? AND hash=?", id, hash)
            .toArray().length
        )
          return json({ error: "이 글의 삭제 권한이 없어요." }, 403);
        this.storage.transactionSync(() => {
          this.sql.exec("DELETE FROM posts WHERE id=?", id);
          this.sql.exec("DELETE FROM deadlines WHERE post_id=?", id);
          this.sql.exec("DELETE FROM lights WHERE post=?", id);
          this.sql.exec("DELETE FROM ballots WHERE post=?", id);
          this.sql.exec("DELETE FROM replies WHERE post=?", id);
          this.sql.exec("UPDATE ownership SET post=NULL WHERE post=?", id);
          this.sql.exec(
            "DELETE FROM acts WHERE k LIKE ?",
            "report:" + id + ":%",
          );
        });
        return json({ ok: true });
      }
      if (
        !this.sql
          .exec(
            "SELECT 1 FROM posts LEFT JOIN deadlines ON post_id=id WHERE id=? AND hidden=0 AND (expires IS NULL OR expires>?)",
            id,
            Date.now(),
          )
          .toArray().length
      )
        return json({ error: "삭제되었거나 가려진 글이에요." }, 404);
      if (kind === "metoo") {
        if (typeof data.on !== "boolean")
          return json({ error: "공감 상태를 확인해 주세요." }, 400);
        this.storage.transactionSync(() => {
          const changed = this.sql.exec(
            data.on
              ? "INSERT OR IGNORE INTO lights VALUES(?,?)"
              : "DELETE FROM lights WHERE post=? AND hash=?",
            id,
            hash,
          ).rowsWritten;
          if (changed)
            this.sql.exec(
              "UPDATE posts SET metoo=max(0,metoo+?) WHERE id=?",
              data.on ? 1 : -1,
              id,
            );
        });
      } else {
        const key = "report:" + id + ":" + hash;
        this.storage.transactionSync(() => {
          if (
            this.sql.exec("INSERT OR IGNORE INTO acts(k) VALUES(?)", key)
              .rowsWritten
          )
            this.sql.exec(
              "UPDATE posts SET reports=reports+1, hidden=CASE WHEN reports+1>=? THEN 1 ELSE hidden END WHERE id=?",
              HIDE_AT,
              id,
            );
        });
      }
      return json({ ok: true });
    }

    // 운영자: 신고된 글 보기, 숨기기/되살리기. 열쇠는 `wrangler secret put ADMIN_KEY`.
    if (path.startsWith("/api/admin/")) {
      const key = request.headers.get("x-admin-key") || "";
      if (!this.env.ADMIN_KEY || key !== this.env.ADMIN_KEY)
        return json({ error: "열쇠가 맞지 않아요." }, 401);
      if (path === "/api/admin/posts" && method === "GET") {
        const offset = Number(url.searchParams.get("offset") || 0);
        if (!Number.isSafeInteger(offset) || offset < 0)
          return json({ error: "목록 위치를 확인해 주세요." }, 400);
        const filter = url.searchParams.get("filter");
        const where =
          filter === "reported"
            ? " WHERE reports>0 AND hidden=0"
            : filter === "hidden"
              ? " WHERE hidden=1"
              : "";
        const posts = this.sql
          .exec(
            "SELECT id, body, topic, created, metoo, reports, hidden, expires, verified FROM posts LEFT JOIN deadlines ON post_id=id" +
              where +
              " ORDER BY reports DESC, id DESC LIMIT 51 OFFSET ?",
            offset,
          )
          .toArray();
        return json({ posts: posts.slice(0, 50), more: posts.length > 50 });
      }
      // 운영자 질문: 빈 방을 채우되 "운영자 질문"이라고 표시한다(verified=2). 지어낸 대표 글이 아니다.
      if (path === "/api/admin/ask" && method === "POST") {
        const d = await request.json().catch(() => null);
        const why = checkPost(d?.body, d?.topic);
        if (why) return json({ error: why }, 400);
        const id = this.sql.exec("INSERT INTO posts(body,topic,created,verified) VALUES(?,?,?,2) RETURNING id", d.body.trim(), d.topic, Date.now()).one().id;
        return json({ id }, 201);
      }
      if (path === "/api/admin/replies" && method === "GET")
        return json({
          replies: this.sql
            .exec("SELECT id,post,body,created,reports,hidden,verified FROM replies WHERE reports>0 OR hidden=1 ORDER BY reports DESC,id DESC LIMIT 100")
            .toArray(),
        });
      if (path === "/api/admin/hide" && method === "POST") {
        const { id, hidden, reply } = (await request.json().catch(() => null)) || {};
        if (!Number.isSafeInteger(id) || typeof hidden !== "boolean")
          return json({ error: "글과 처리 상태를 확인해 주세요." }, 400);
        if (reply) {
          this.sql.exec("UPDATE replies SET hidden=?, reports=CASE WHEN ?=0 THEN 0 ELSE reports END WHERE id=?", hidden ? 1 : 0, hidden ? 1 : 0, id);
          return json({ ok: true });
        }
        this.sql.exec(
          "UPDATE posts SET hidden=?, reports=CASE WHEN ?=0 THEN 0 ELSE reports END WHERE id=?",
          hidden ? 1 : 0,
          hidden ? 1 : 0,
          Number(id) || 0,
        );
        this.misses.clear();
        return json({ ok: true });
      }
    }

    return json({ error: "없는 주소예요." }, 404);
  }
}
