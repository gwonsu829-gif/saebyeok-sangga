import { clues, soften } from "./clues.js";
const $ = (id) => document.getElementById(id);
let hours = 24,
  original = null,
  expiryTimer,
  publicTimer;
const expired = (p) => !!p.expires && p.expires <= Date.now();
const period = (h) =>
  h === 24 ? "24시간" : h === 168 ? "7일" : "직접 삭제할 때까지";
const until = (p) =>
  p.expires
    ? expired(p)
      ? "공개 종료"
      : new Date(p.expires).toLocaleString("ko-KR", {
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        }) + "까지 공개"
    : "직접 삭제할 때까지 공개";
const paper = $("paper"),
  content = $("content");
let cfg,
  seq = 0,
  current = 0,
  editing = false,
  pending = false,
  reader = 0,
  timer;
const street = { size: 5, history: [0], rows: [], more: false },
  archive = { size: 20, history: [0], rows: [], more: false, q: "", topic: "" };
let view = street;
const hidden = new Set(read(sessionStorageSafe(), "hidden", []));
// 사업자 확인 표식(선택). 회사 정보가 없는 임의 문자열이다.
const pass = () => read(keep(), "pass", "");
let badge = true;
function verify() {
  panel("사업자 확인   /   선택", "등록증 내용으로 한 번만 확인해요", "<p>원할 때만 해요. 확인하지 않아도 똑같이 쓰고 읽을 수 있어요.</p><div class=\"verify\"><label>사업자등록번호<input id=\"bno\" inputmode=\"numeric\" autocomplete=\"off\" maxlength=\"12\" placeholder=\"숫자 10자리\"></label><label>대표자 이름<input id=\"pnm\" autocomplete=\"off\" maxlength=\"30\" placeholder=\"등록증에 적힌 이름\"></label><label>개업일<input id=\"sdt\" inputmode=\"numeric\" autocomplete=\"off\" maxlength=\"10\" placeholder=\"예: 20230315\"></label></div><p><b>저장하지 않아요.</b> 세 가지는 국세청 확인에만 쓰고 바로 버려요. 맞으면 이 브라우저에 30일짜리 표식만 남고, 표식에는 회사 정보가 없어요. 글에는 ‘사업자 확인’ 표시만 붙어요.</p><p>한계도 있어요. 등록증 내용을 아는 사람이면 대표가 아니어도 통과할 수 있어요.</p><div id=\"error\" role=\"alert\"></div><div class=\"line\"><button id=\"back\">돌아가기</button><button id=\"ask\" class=\"action\">확인하기</button></div>");
  $("back").onclick = () => write();
  $("ask").onclick = async () => {
    $("ask").disabled = true;
    $("error").textContent = "국세청에 확인하는 중…";
    try {
      const r = await api("verify", { b_no: $("bno").value, p_nm: $("pnm").value, start_dt: $("sdt").value });
      if (!save(keep(), "pass", r.pass)) throw Error("브라우저 저장을 허용해 주세요.");
      badge = true;
      write();
      toast("확인됐어요. 입력한 내용은 저장하지 않았어요.");
    } catch (e) {
      $("error").textContent = e.message;
      $("ask").disabled = false;
    }
  };
}
function sessionStorageSafe() {
  try {
    return sessionStorage;
  } catch {
    return null;
  }
}
function keep() {
  try {
    return localStorage;
  } catch {
    return null;
  }
}
function read(storage, key, fallback) {
  try {
    return JSON.parse(storage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}
function save(storage, key, val) {
  try {
    storage.setItem(key, JSON.stringify(val));
    return true;
  } catch {
    return false;
  }
}
const myKeys = () => read(keep(), "rooms", []);
const secret = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
const short = (body, n = 30) => {
  const chars = Array.from(body.replace(/\s+/g, " "));
  return chars.slice(0, n).join("") + (chars.length > n ? "…" : "");
};
function clock() {
  $("clock").textContent = new Date().toLocaleTimeString("ko-KR", {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
  });
}
clock();
setInterval(clock, 30000);
function toast(t) {
  $("notice").textContent = t;
  $("notice").hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => ($("notice").hidden = true), 3300);
}
function el(tag, text) {
  const e = document.createElement(tag);
  e.textContent = text;
  return e;
}
function panel(num, title, html) {
  clearTimeout(expiryTimer);
  const switching = paper.open;
  reader++;
  $("number").textContent = num;
  $("title").textContent = title;
  content.innerHTML = html;
  if (!paper.open) paper.showModal();
  if (switching)
    animate(
      content,
      [
        { opacity: 0.25, transform: "translateX(8px)" },
        { opacity: 1, transform: "none" },
      ],
      170,
    );
  paper.scrollTop = 0;
  $("close").focus({ preventScroll: true });
}
function dismiss() {
  if (pending) return;
  if (editing && draft.trim() && !confirm("작성하던 글을 버릴까요?")) return;
  if (location.hash === "#letter")
    history.replaceState(null, "", location.pathname);
  reader++;
  editing = false;
  draft = "";
  original = null;
  hours = 24;
  clearTimeout(expiryTimer);
  question = null;
  topic = "";
  attempt = null;
  paper.close();
  content.replaceChildren();
}
$("close").onclick = dismiss;
paper.oncancel = (e) => {
  e.preventDefault();
  dismiss();
};
async function api(path, data) {
  const options =
    data === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        };
  let res, body;
  try {
    const ctrl = new AbortController(),
      timeout = setTimeout(() => ctrl.abort(), 12000);
    try {
      res = await fetch("/api/" + path, { ...options, signal: ctrl.signal });
      body = await res.json();
    } finally {
      clearTimeout(timeout);
    }
  } catch {
    throw Error("연결을 확인한 뒤 다시 시도해 주세요.");
  }
  if (!res.ok)
    throw Object.assign(Error(body.error || "다시 시도해 주세요."), {
      status: res.status,
    });
  return body;
}
const prompts = [
  ["돈", "내 월급을 뒤로 미룬 날, 집에 가며 무슨 생각을 했나요?"],
  ["사람", "팀 앞에서 괜찮다고 말한 뒤, 혼자 남아 하고 싶었던 말은요?"],
  ["고객", "아직도 떠오르는 첫 손님의 한마디가 있나요?"],
  ["번아웃", "마지막으로 일 생각 없이 쉬었던 날은 언제였나요?"],
  ["가족", "가게 문을 조금 일찍 닫으면 누구와 저녁을 먹고 싶나요?"],
  ["그만둘까", "그만둘까 하던 날, 다시 문을 열게 한 건 뭐였나요?"],
  ["투자", "투자자 앞에서 꺼내지 못한 진짜 고민은요?"],
];
let question = null;
const today = (i) =>
  prompts[
    (Math.floor((Date.now() + 32400000) / 86400000) + i) % prompts.length
  ];
function animate(node, frames, duration = 220, delay = 0) {
  if (!node?.animate || matchMedia("(prefers-reduced-motion: reduce)").matches)
    return;
  node.animate(frames, {
    duration,
    delay,
    easing: "cubic-bezier(.21,.74,.2,1)",
  });
}
const rooms = ["201", "202", "203", "101", "102", "103"].map((num, i) => {
  const b = el("button", "");
  b.className = "room";
  b.style.left = [6, 36.7, 67.4][i % 3] + "%";
  b.style.top = i < 3 ? "10%" : "50%";
  b.append(el("span", i === 5 ? "＋ 글쓰기" : num));
  b.disabled = true;
  b.onpointerenter = (e) => {
    if (e.pointerType === "mouse" && !b.disabled) peek(i);
  };
  b.onfocus = () => peek(i);
  b.onclick = () => openSlot(i);
  $("window").append(b);
  return b;
});
function peek(i) {
  const p = street.rows[i];
  const prompt = !p && i !== 5 ? today(i) : null;
  current = i;
  rooms.forEach((b, k) => b.classList.toggle("selected", i === k));
  $("address").textContent = p
    ? p.topic + "   /   편지 " + p.id
    : prompt
      ? "오늘의 질문   /   " + prompt[0]
      : "103호   /   새 이야기";
  $("hint").textContent = p
    ? short(p.body, 32)
    : prompt
      ? prompt[1]
      : "오늘, 끝내 못 한 말은요?";
  $("read").textContent = p
    ? "이 글 읽기 →"
    : prompt
      ? "이 질문에 답하기 →"
      : "자유롭게 쓰기 →";
  animate(
    $("hint"),
    [
      { opacity: 0.45, transform: "translateY(3px)" },
      { opacity: 1, transform: "none" },
    ],
    160,
  );
}
function openSlot(i) {
  if (i === 5) return write();
  if (street.rows[i]) return show(street.rows[i], street);
  question = today(i);
  topic = question[0];
  write();
}
$("peek").onclick = () => openSlot(current);
function renderStreet() {
  rooms.forEach((b, i) => {
    const p = street.rows[i];
    b.disabled = false;
    b.classList.toggle("question", !p && i !== 5);
    b.setAttribute(
      "aria-label",
      p
        ? p.topic + " · " + short(p.body)
        : i === 5
          ? "이야기 쓰기"
          : "오늘의 질문 · " + today(i)[1],
    );
    b.classList.toggle("lit", i === 5 && myKeys().some((k) => k.id));
    if (i < 5) b.firstChild.textContent = p ? p.topic : today(i)[0] + " ?";
    animate(
      b,
      [
        { backgroundColor: "rgba(5,14,31,.55)" },
        { backgroundColor: "rgba(255,184,85,.18)" },
        { backgroundColor: "transparent" },
      ],
      440,
      i * 42,
    );
  });
  $("building").textContent = street.rows.length
    ? "최근 글 " + street.rows.length + "편 · " + street.history.length + "쪽"
    : "아직 글이 없어요";
  $("prev").disabled = street.history.length === 1;
  $("nextBlock").disabled = !street.more;
  $("route").hidden = street.history.length === 1 && !street.more;
  $("startRead").hidden = !street.rows.length;
  peek(0);
}
function renderArchive() {
  $("results").replaceChildren();
  $("status").textContent = archive.rows.length
    ? archive.history.length + "쪽 · " + archive.rows.length + "편 · 최신순"
    : "일치하는 글이 없어요.";
  for (const p of archive.rows) {
    const b = el("button", "");
    b.append(
      el("span", p.topic),
      el("b", short(p.body, 90)),
      el("small", (p.verified ? "사업자 확인 · " : "") + "#" + p.id),
    );
    b.onclick = () => show(p, archive);
    $("results").append(b);
    if ($("results").childElementCount <= 6)
      animate(
        b,
        [
          { opacity: 0, transform: "translateY(4px)" },
          { opacity: 1, transform: "none" },
        ],
        185,
        18 * $("results").childElementCount,
      );
  }
  $("earlier").disabled = archive.history.length === 1;
  $("later").disabled = !archive.more;
}
function note(t = "", fn = null) {
  $("note").textContent = t;
  if (fn) {
    const b = el("button", "다시 시도");
    b.onclick = fn;
    $("note").append(" ", b);
  }
}
async function load(
  v,
  history = v.history,
  query = { topic: v.topic, q: v.q },
  scroll = false,
) {
  const token = ++seq;
  view = v;
  $("street").hidden = v !== street;
  $("catalog").hidden = v !== archive;
  $("list").textContent = v === archive ? "← 처음 화면" : "전체 글 보기";
  const area = v === street ? $("street") : $("results");
  area.inert = true;
  if (v === archive) {
    $("status").textContent = "기록을 찾는 중…";
    $("earlier").disabled = $("later").disabled = true;
  }
  note();
  let before = history.at(-1),
    rows = [],
    more = true;
  try {
    // 신고로 건너뛴 자리는 다음 글로 채우고, 한 번에 필요한 만큼만 받는다.
    while (rows.length < v.size && more) {
      const r = await api("find", {
        ...query,
        before,
        limit: v.size - rows.length,
      });
      if (token !== seq) return false;
      rows.push(...r.posts.filter((p) => !hidden.has(p.id)));
      more = r.more;
      before = r.posts.at(-1)?.id;
    }
    if (!rows.length && history.length > 1)
      return load(v, history.slice(0, -1), query, scroll);
    if (v === archive) {
      $("query").value = query.q;
      $("topic").value = query.topic;
    }
    Object.assign(v, { history, rows, more, ...query });
    clearTimeout(publicTimer);
    const ends = rows.map((p) => p.expires).filter(Boolean);
    if (ends.length)
      publicTimer = setTimeout(
        () => {
          if (view !== v) return;
          v.rows = v.rows.filter((p) => !expired(p));
          if (v === street) renderStreet();
          else renderArchive();
          load(v);
        },
        Math.max(1000, Math.min(...ends) - Date.now() + 100),
      );
    if (v === street) renderStreet();
    else renderArchive();
    if (scroll && v === archive) window.scrollTo(0, 0);
    if (cfg.demo) note("테스트 전용 · 가상 글 5,000편 포함");
    else if (v === street && rows.length < 5)
      note(
        rows.length
          ? "물음표가 있는 창은 오늘의 질문이에요."
          : "아직 올라온 글이 없어요. 창문을 골라 첫 이야기를 남겨 보세요.",
      );
    return true;
  } catch (e) {
    if (token === seq) {
      if (v === archive) {
        $("results").replaceChildren();
        $("status").textContent = "기록을 가져오지 못했어요.";
      }
      note(e.message, () => load(v, history, query, scroll));
    }
    return false;
  } finally {
    if (token === seq) {
      $("street").inert = false;
      $("results").inert = false;
    }
  }
}
async function move(v, step) {
  const h = v.history;
  if ((step > 0 && !v.more) || (step < 0 && h.length === 1)) return false;
  return load(
    v,
    step > 0 ? [...h, v.rows.at(-1).id] : h.slice(0, -1),
    undefined,
    true,
  );
}
$("prev").onclick = () => move(street, -1);
$("nextBlock").onclick = () => move(street, 1);
$("earlier").onclick = () => move(archive, -1);
$("later").onclick = () => move(archive, 1);
$("return").onclick = () => load(street);
$("list").onclick = () => load(view === street ? archive : street);
$("fresh").onclick = () => load(street, [0]);
function updateMark() {
  const id = read(keep(), "bookmark", null);
  $("resume").hidden = !id;
  $("resume").textContent = "책갈피  ·  편지 #" + id + "부터 이어 읽기 →";
}
updateMark();
async function jump(id) {
  if (!Number.isSafeInteger(id) || id < 1 || id >= Number.MAX_SAFE_INTEGER)
    return note("편지 번호를 확인해 주세요.");
  $("topic").value = $("query").value = "";
  if (await load(archive, [id + 1], { topic: "", q: "" }, true)) {
    if (archive.rows[0]?.id === id) show(archive.rows[0], archive);
    else note("이 글은 찾을 수 없어요. 이전 글을 표시합니다.");
  }
}
$("resume").onclick = () => jump(read(keep(), "bookmark", null));
function search() {
  const q = $("query").value.trim();
  if (/^#\d+$/.test(q)) return jump(Number(q.slice(1)));
  load(archive, [0], { topic: $("topic").value, q }, true);
}
$("search").onsubmit = (e) => {
  e.preventDefault();
  search();
};
$("topic").onchange = search;
$("reset").onclick = () => {
  $("query").value = $("topic").value = "";
  search();
};
function show(p, v, key) {
  const mine = key || myKeys().find((k) => k.id === p.id)?.key;
  if (expired(p) && !mine) {
    dismiss();
    load(view);
    toast("이 편지의 공개 기간이 끝났어요.");
    return;
  }
  panel(
    "편지 " + p.id + "   /   " + p.topic,
    p.hidden ? "가려진 글" : p.topic + " 이야기",
    '<blockquote></blockquote><div class="line"><button id="respond" class="action"></button><button id="next">다음 이야기 →</button></div><div class="line quiet"><button id="flag"></button><button id="backList">돌아가기</button></div><p id="error" role="status"></p>',
  );
  content.querySelector("blockquote").textContent = p.body;
  const deadline = el("p", until(p));
  deadline.className = "deadline";
  if (p.verified) {
    const v = el("span", "사업자 확인");
    v.className = "verified";
    v.title = "국세청 사업자등록 확인을 거친 브라우저에서 쓴 글이에요. 어느 사업자인지는 저장하지 않아요.";
    deadline.append(" · ", v);
  }
  content.prepend(deadline);
  if (p.expires && !expired(p))
    expiryTimer = setTimeout(
      () => {
        if (mine) deadline.textContent = "공개 종료";
        else {
          dismiss();
          load(view);
          toast("이 편지의 공개 기간이 끝났어요.");
        }
      },
      p.expires - Date.now() + 25,
    );
  $("backList").onclick = dismiss;
  const token = reader,
    err = $("error"),
    react = $("respond"),
    next = $("next"),
    flag = $("flag");
  const mark = el("button", "");
  function paintMark() {
    mark.textContent =
      read(keep(), "bookmark", null) === p.id ? "책갈피 빼기" : "책갈피 꽂기";
  }
  paintMark();
  flag.after(mark);
  mark.onclick = () => {
    const value = read(keep(), "bookmark", null) === p.id ? null : p.id;
    if (!save(keep(), "bookmark", value)) {
      err.textContent = "브라우저 저장을 허용해 주세요.";
      return;
    }
    paintMark();
    updateMark();
    err.textContent = value
      ? "이 브라우저의 기록실에 편지 번호를 저장했어요."
      : "책갈피를 뺐어요.";
  };
  const loc = "light:" + p.id;
  function paint(on) {
    react.setAttribute("aria-pressed", on);
    react.textContent = on ? "불빛을 보냈어요 ✦" : "나도 깨어 있어요 ✧";
  }
  paint(!!read(keep(), loc, null));
  react.hidden = !!mine;
  react.onclick = async () => {
    const on = react.getAttribute("aria-pressed") !== "true",
      k = read(keep(), loc, null) || secret();
    if (!save(keep(), loc, k)) {
      err.textContent = "브라우저 저장 설정을 확인해 주세요.";
      return;
    }
    paint(on);
    react.disabled = true;
    try {
      await api("posts/" + p.id + "/metoo", { key: k, on });
      if (on)
        animate(
          react,
          [
            { transform: "scale(.96)" },
            { transform: "scale(1.035)", boxShadow: "0 0 22px #e8a33299" },
            { transform: "none", boxShadow: "none" },
          ],
          360,
        );
      if (!on) keep().removeItem(loc);
    } catch (e) {
      if (on) keep()?.removeItem(loc);
      paint(!on);
      err.textContent = e.message;
    } finally {
      react.disabled = false;
    }
  };
  const i = v?.rows.findIndex((x) => x.id === p.id) ?? -1;
  next.hidden = i < 0 || (!v.more && i === v.rows.length - 1);
  next.onclick = async () => {
    if (v.rows[i + 1]) return show(v.rows[i + 1], v);
    next.disabled = true;
    const ok = await move(v, 1);
    if (token !== reader) return;
    if (ok && v.rows[0] && v.rows[0].id < p.id) show(v.rows[0], v);
    else {
      err.textContent = ok
        ? "마지막 이야기예요."
        : "잠시 후 다시 시도해 주세요.";
      next.disabled = false;
    }
  };
  flag.textContent = mine ? "내 글 지우기" : "신고하고 가리기";
  flag.onclick = async () => {
    if (
      !confirm(
        mine
          ? "공개 목록에서 삭제할까요? 이미 복사된 글은 남을 수 있어요."
          : "신상 노출·광고·비방을 신고할까요? 현재 탭에서 이 글을 가려요.",
      )
    )
      return;
    flag.disabled = true;
    pending = true;
    try {
      await api(
        "posts/" + p.id + (mine ? "/delete" : "/report"),
        mine ? { key: mine } : {},
      );
      if (mine)
        save(
          keep(),
          "rooms",
          myKeys().filter((k) => k.key !== mine),
        );
      else {
        hidden.add(p.id);
        save(sessionStorageSafe(), "hidden", [...hidden]);
      }
      if (read(keep(), "bookmark", null) === p.id) {
        save(keep(), "bookmark", null);
        updateMark();
      }
      pending = false;
      dismiss();
      history.replaceState(null, "", "/");
      await load(view);
      toast(mine ? "글을 삭제했어요." : "신고를 접수했어요.");
    } catch (e) {
      err.textContent = e.message;
      flag.disabled = false;
    } finally {
      pending = false;
    }
  };
}
let draft = "",
  topic = "",
  attempt;
function preview() {
  const body = draft.trim(),
    hits = clues(body),
    quote = content.querySelector("blockquote");
  let offset = 0;
  for (const h of hits) {
    quote.append(body.slice(offset, h.start), el("mark", h.from));
    offset = h.end;
  }
  quote.append(body.slice(offset));
  const box = $("clues");
  box.append(
    el(
      "b",
      hits.length
        ? "다시 볼 표현 " + hits.length + "곳"
        : "이름과 사건을 한 번 더 확인해 주세요.",
    ),
  );
  box.append(
    el(
      "p",
      "이 기기에서 일부 표현만 찾아요. 처음 보는 문장으로 재 보니 단서 10개 중 4개는 놓쳤어요. 회사·투자사·플랫폼 이름, 드문 업종, 우리 회사만 겪은 사건은 직접 봐 주세요. 직원이나 투자자가 읽어도 나인 줄 모를까요?",
    ),
  );
  for (const h of hits) {
    const btn = el(
      "button",
      h.label + "  ·  " + h.from + " → " + (h.to || "지우기"),
    );
    btn.type = "button";
    btn.className = "rewrite";
    btn.onclick = () => {
      original ??= draft;
      draft = soften(body, [h]);
      write(true);
    };
    box.append(btn);
  }
  if (original !== null) {
    const undo = el("button", "처음 쓴 글로 되돌리기");
    undo.onclick = () => {
      draft = original;
      original = null;
      write(true);
    };
    box.append(undo);
  }
  $("duration").textContent = period(hours) + " 공개";
  if (!hours)
    $("duration").nextSibling.textContent =
      " · 누구나 읽고 복사할 수 있어요. 이 브라우저에만 삭제 키가 남고, 데이터를 지우면 직접 삭제할 수 없어요.";
}
async function related(post) {
  const token = reader,
    own = new Set(myKeys().map((k) => k.id));
  try {
    const { posts } = await api("find", { topic: post.topic, limit: 20 });
    if (reader !== token || !paper.open) return;
    const others = posts
      .filter(
        (p) =>
          p.id !== post.id &&
          !own.has(p.id) &&
          !hidden.has(p.id) &&
          !expired(p),
      )
      .slice(0, 3);
    if (!others.length) return;
    const section = el("section", "");
    section.className = "related";
    section.append(el("b", "같은 주제의 다른 편지"));
    for (const item of others) {
      const btn = el("button", short(item.body, 44) + "  ↗");
      btn.className = "choice";
      btn.onclick = async () => {
        try {
          const result = await api("posts?id=" + item.id);
          if (reader === token) show(result.post, null);
        } catch {
          btn.textContent = "지금은 볼 수 없는 편지예요.";
          btn.disabled = true;
        }
      };
      section.append(btn);
      if (item.expires)
        setTimeout(
          () => {
            btn.remove();
            if (!section.querySelector("button")) section.remove();
          },
          Math.max(0, item.expires - Date.now() + 25),
        );
    }
    content.append(section);
  } catch {
    /* Recommendations must never make a successful post look like a failure. */
  }
}
function write(review = false) {
  if (!cfg) return;
  editing = true;
  if (!review) {
    panel(
      "새 글",
      question?.[1] || "오늘, 끝내 못 한 말은요?",
      '<ol class="steps"><li class="on">1 쓰기</li><li class="">2 확인</li><li>3 게시</li></ol><p>누구나 읽을 수 있어요. 이름과 회사명은 빼 주세요.</p><textarea aria-label="내 이야기" maxlength="700" spellcheck="false" autocomplete="off" placeholder="문을 닫고 나서야 드는 생각을 그대로 써 보세요."></textarea><div class="options"><label>주제<select id="subject"></select></label><label>언제까지 보일까요<select id="hours"><option value="24">24시간</option><option value="168">7일</option><option value="0">내가 지울 때까지</option></select></label></div><div id="proof" class="proof"></div><div id="error" role="alert"></div><div class="line"><span id="count"></span><button id="check" class="action">다음 →</button></div><p class="tip">다음 화면에서 나를 알아볼 만한 표현이 있는지 같이 봐요. 아직 게시되지 않아요.</p>',
    );
    for (const t of cfg.topics) $("subject").add(new Option(t, t));
    $("subject").value = topic || (view === archive && archive.topic) || "기타";
    $("hours").value = String(hours);
    const t = content.querySelector("textarea");
    t.value = draft;
    t.oninput = () => {
      draft = t.value;
      $("count").textContent = draft.trim().length + " / 700";
      $("error").textContent = "";
    };
    t.oninput();
    if (cfg.verify) {
      if (pass()) {
        const l = el("label", " ‘사업자 확인’ 표시를 붙여서 게시"),
          c = el("input", "");
        c.type = "checkbox";
        c.checked = badge;
        c.onchange = () => (badge = c.checked);
        l.prepend(c);
        $("proof").append(l);
      } else {
        const b = el("button", "사업자 확인 받기 (선택) →");
        b.type = "button";
        b.onclick = verify;
        $("proof").append(b);
      }
    }
    if (!matchMedia("(pointer:coarse)").matches) t.focus();
    $("check").onclick = () => {
      if (draft.trim().length < 10) {
        $("error").textContent = "10자 이상 써 주세요.";
        t.focus();
        return;
      }
      topic = $("subject").value;
      hours = Number($("hours").value);
      original = null;
      write(true);
    };
    return;
  }
  panel(
    "게시 전 확인 · " + topic,
    "알아볼 만한 단서는 없나요?",
    '<ol class="steps"><li class="">1 쓰기</li><li class="on">2 확인</li><li>3 게시</li></ol><blockquote></blockquote><section id="clues"></section><p><b id="duration"></b> · 기한이 지나면 공개만 끝나요. 내 글과 운영자 화면에는 남고, 복사본은 회수할 수 없어요. 이 브라우저의 데이터를 지우면 직접 삭제할 수 없어요.</p><div id="error" role="alert"></div><div class="line"><button id="back">다시 쓰기</button><button id="post" class="action">불 켜고 게시하기</button></div>',
  );
  preview();
  $("back").onclick = () => write();
  $("post").onclick = async () => {
    if (pending) return;
    const body = draft.trim(),
      sig = JSON.stringify([topic, body, hours]);
    if (body.length < 10 || body.length > 700) {
      $("error").textContent = "글을 10~700자로 조정해 주세요.";
      return;
    }
    if (attempt?.sig !== sig) attempt = { sig, key: secret() };
    const key = attempt.key;
    const keys = myKeys().filter((k) => k.key !== key);
    if (!save(keep(), "rooms", [{ key }, ...keys])) {
      $("error").textContent = "삭제 키를 저장할 수 없어 등록하지 않았어요.";
      return;
    }
    pending = true;
    $("post").disabled = $("back").disabled = true;
    $("post").textContent = "보내는 중…";
    try {
      const { post } = await api("posts", {
        body,
        topic,
        key,
        hours,
        ...(cfg.verify && badge && pass() ? { pass: pass() } : {}),
      });
      save(keep(), "rooms", [
        { key, id: post.id },
        ...myKeys().filter((k) => k.key !== key),
      ]);
      draft = "";
      topic = "";
      attempt = null;
      editing = false;
      pending = false;
      dismiss();
      await load(street, [0]);
      show(post, null, key);
      $("number").textContent = "불을 켰어요 · 내 글 #" + post.id;
      related(post);
    } catch (e) {
      if (e.status && e.status < 500)
        save(
          keep(),
          "rooms",
          myKeys().filter((k) => k.key !== key),
        );
      $("error").textContent = e.message;
      $("post").disabled = $("back").disabled = false;
      $("post").textContent = "다시 시도";
    } finally {
      pending = false;
    }
  };
}
$("write").onclick = () => write();
$("mine").onclick = async () => {
  panel("이 브라우저의 삭제 키", "내가 켜 둔 불빛", "<p>확인하는 중…</p>");
  const token = reader,
    keys = myKeys();
  let count = 0;
  try {
    content.replaceChildren();
    for (let start = 0; start < keys.length; start += 30) {
      const group = keys.slice(start, start + 30);
      const { posts } = await api("mine", { keys: group.map((k) => k.key) });
      if (token !== reader) return;
      for (const p of posts) {
        const b = el(
          "button",
          (expired(p)
            ? "[공개 종료] "
            : p.hidden
              ? "[가려짐] "
              : p.metoo
                ? "✦ 불빛 도착 · "
                : "") +
            p.topic +
            " · " +
            short(p.body),
        );
        b.className = "choice";
        b.onclick = () => show(p, null, group[p.index].key);
        content.append(b);
        count++;
      }
    }
    if (!count)
      content.append(el("p", "이 브라우저에서 관리할 수 있는 글이 없어요."));
  } catch (e) {
    if (reader === token) content.append(el("p", e.message));
  }
};
$("info").onclick = () =>
  panel(
    "새벽상가",
    "새벽상가 이용 안내",
    "<p>물음표가 있는 창은 오늘의 질문이에요. 다른 창은 누르면 편지가 열려요. ‘다른 글’로 넘기거나 ‘전체 글 보기’에서 단어나 #번호로 찾아보세요. 그림 속 인물은 실제 작성자나 접속 상태와 무관해요.</p><p>가입 없는 공개 게시판입니다. 글 속 단서로 작성자를 알아볼 수도 있어요. 도배와 중복 신고를 줄이기 위해 접속 주소에서 만든 임시 표식을 사용합니다.</p><p>신상 노출·비방·홍보는 신고해 주세요. 신고 세 건이 쌓이면 자동으로 가리고 운영자가 검토해요. 이 브라우저의 삭제 키로만 본인 글을 지울 수 있어요. 공용 기기에서는 다른 사람도 내 글을 볼 수 있고 삭제할 수 있어요.</p><p>공개 기간은 기본 24시간입니다. 기한이 지나도 글은 서버에 남으며 같은 브라우저의 내 글과 운영자 화면에서 확인할 수 있어요.</p><p>공유 버튼은 홈 주소만 보냅니다. 대표라서 못 한 말에서는 질문 링크만 공유할 수 있어요. 개별 글을 복사해 외부에 게시하지 말아 주세요.</p><p>글쓴이가 실제 대표인지는 확인하지 않아요. 익명을 지키기 위한 선택이에요. 원하는 분만 사업자 확인을 받을 수 있고, 그 글에는 ‘사업자 확인’ 표시가 붙어요. 확인에 쓴 번호·이름·개업일은 저장하지 않아요.</p><p>혼자 버티기 어려울 만큼 힘들 땐 자살예방 상담전화 <b>109</b>(24시간)로 전화해 주세요.</p>",
  );
async function start() {
  try {
    cfg = await api("config");
    for (const t of cfg.topics) $("topic").add(new Option(t, t));
    await load(street);
    const id = new URLSearchParams(location.search).get("p");
    if (id && /^[1-9]\d*$/.test(id) && !hidden.has(Number(id))) {
      try {
        show((await api("posts?id=" + id)).post, null);
      } catch (e) {
        note(e.message);
      }
    }
    if (!paper.open && location.hash === "#letter") campaign();
    if (!paper.open && keep()?.getItem("draft")) {
      panel(
        "이전 버전의 임시 글",
        "이 기기에 남은 초안이 있어요.",
        '<p>작성 화면으로 가져오거나 삭제할 수 있어요. 닫으면 기존 초안이 남습니다.</p><div class="line"><button id="forget">삭제</button><button id="recover" class="action">가져오기</button></div>',
      );
      $("forget").onclick = () => {
        keep().removeItem("draft");
        dismiss();
      };
      $("recover").onclick = () => {
        draft = keep().getItem("draft");
        keep().removeItem("draft");
        write();
      };
    }
  } catch (e) {
    note(e.message, start);
  }
}
function campaign() {
  if (!cfg) return;
  panel(
    "새벽상가   /   대표라서 못 한 말",
    "오늘, 마음과 다르게 한 말이 있나요?",
    '<p>그 말을 듣는 사람이 걱정할까 봐, 뒤에 이어질 말을 삼킨 날이 있죠.</p><div id="said"></div><p>선택은 이 화면에서만 쓰고, 편지에 넣지 않아요.</p><div class="line"><button id="skip">그냥 편지 쓰기</button><button id="invite">질문만 공유 ↗</button></div><p id="shared" role="status"></p>',
  );
  for (const s of [
    "괜찮습니다.",
    "잘되고 있어요.",
    "걱정하지 마세요.",
    "방법을 찾고 있어요.",
  ]) {
    const b = el("button", "“" + s + "”");
    b.className = "choice";
    b.onclick = () => {
      question = [null, "“" + s + "” 그 뒤에 어떤 말을 더 하고 싶었나요?"];
      write();
    };
    $("said").append(b);
  }
  $("skip").onclick = () => write();
  $("invite").onclick = () => share(true);
}
$("campaign").onclick = campaign;
$("startRead").onclick = () => $("peek").click();
$("startWrite").onclick = () => $("write").click();
window.addEventListener("hashchange", () => {
  if (!paper.open && location.hash === "#letter") campaign();
});
$("share").onclick = () => share(false);
async function share(invite) {
  const url = location.origin + "/" + (invite ? "#letter" : "");
  try {
    if (navigator.share) {
      await navigator.share({
        title: "새벽상가",
        text: invite
          ? "대표라서 못 한 말, 오늘은 어떤 말이었나요?"
          : "오늘, 끝내 못 한 말은요? 창업자들의 익명 상가",
        url,
      });
      return;
    }
    await navigator.clipboard.writeText(url);
    if (invite) {
      if ($("shared")) $("shared").textContent = "질문 링크를 복사했어요.";
    } else toast("새벽상가 홈 주소를 복사했어요.");
  } catch (e) {
    if (e.name === "AbortError") return;
    if (invite && $("shared")) {
      const copy = el("input", "");
      copy.readOnly = true;
      copy.value = url;
      copy.style.width = "100%";
      $("shared").replaceChildren(copy);
      copy.select();
      return;
    }
    panel(
      "새벽상가",
      "홈 주소 공유",
      "<p>개별 글 대신 아래 홈 주소를 공유해 주세요.</p><input readonly aria-label='새벽상가 주소' style='width:100%'>",
    );
    const input = content.querySelector("input");
    input.value = url;
    input.select();
  }
}
start();
