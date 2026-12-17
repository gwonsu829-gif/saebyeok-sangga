// 새벽상가 화면. 핵심: 질문 하나를 읽고, 이름 없이 한 줄 답한다.
// 쓰는 중인 글과 단서 확인 결과는 이 기기 밖으로 나가지 않는다(게시를 누를 때만 본문을 보낸다).
import { clues, soften } from "./clues.js";
import { polls, threshold } from "./polls.js";

const $ = (s) => document.querySelector(s);
const h = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter((k) => k != null && k !== false));
  return n;
};
const box = {
  get(k, d) {
    try {
      return JSON.parse(localStorage.getItem(k)) ?? d;
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
      return true;
    } catch {
      return false;
    }
  },
};
const secret = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
const short = (s, n = 70) => (s.length > n ? s.slice(0, n) + "…" : s);
const ago = (t) => {
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  return m < 1 ? "방금" : m < 60 ? m + "분 전" : m < 1440 ? Math.floor(m / 60) + "시간 전" : Math.floor(m / 1440) + "일 전";
};
const until = (p) =>
  p.expires
    ? new Date(p.expires).toLocaleString("ko-KR", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) + "까지 공개"
    : "";
const NOTE =
  "이 기기에서 일부 표현만 찾아요. 처음 보는 문장으로 재 보니 단서 10개 중 4개는 놓쳤어요. 회사·투자사·플랫폼 이름, 드문 업종, 우리 회사만 겪은 사건은 직접 봐 주세요.";

async function api(path, data) {
  let res;
  try {
    res = await fetch("/api/" + path, data ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) } : undefined);
  } catch {
    throw Error("연결이 끊겼어요. 잠시 뒤 다시 해 주세요.");
  }
  const obj = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(Error(obj.error || "잠시 뒤 다시 해 주세요."), { status: res.status });
  return obj;
}
let toastTimer;
function toast(t) {
  $("#toast").textContent = t;
  $("#toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("#toast").hidden = true), 3200);
}

// 이 기기에만 있는 것: 내 글·내 답의 삭제 키, 공감용 키, 사업자 확인 표식, 내가 가린 글
const rooms = () => box.get("rooms", []); // [{key,id}]
const answers = () => box.get("answers", []); // [{key,id,post}]
const lamp = () => box.get("lamp") || (box.set("lamp", secret()), box.get("lamp"));
const pass = () => {
  const p = box.get("pass", "");
  return typeof p === "string" && Number(p.split(".")[0]) > Date.now() ? p : "";
};
const gone = new Set(box.get("gone", []));

let cfg,
  list = [],
  more = false,
  topic = "",
  cur = null,
  badge = true;

const badgeOf = (v) =>
  v === 2
    ? h("span", { className: "badge op", textContent: "오늘의 질문", title: "운영자가 쓴 질문이에요." })
    : v === 1
      ? h("span", { className: "badge", textContent: "✓ 사업자 확인", title: "국세청 사업자등록 확인을 거친 기기에서 썼어요. 어느 사업자인지는 저장하지 않아요." })
      : null;

const pollOf = p => p.verified === 2 && polls.get(p.body);
function ballotCard(p, poll, form) {
  const name = "ballot:" + p.id;
  const ta = form.querySelector("textarea");
  const title = h("strong", { textContent: "익명 투표" });
  const status = h("span", { role: "status", textContent: "하나를 누르면 바로 투표돼요" });
  const note = h("div", { className: "ballotNote" });
  const prompt = h("strong", { className: "follow", textContent: "투표 없이도 답할 수 있어요" });
  const cancel = h("button", { textContent: "투표 취소", hidden: true, onclick: () => vote(null) });
  const error = h("div", { role: "alert", className: "err" });
  const buttons = poll.options.map((label, i) => h("button",
    { className: "option", ariaPressed: "false", onclick: () => vote(i) },
    h("i", { ariaHidden: "true" }), h("span", { textContent: label }), h("b")));
  const card = h("div", { className: "ballot" },
    h("div", { className: "ballotTop" }, title, status), ...buttons,
    h("div", { className: "ballotFoot" }, note, cancel), error, prompt,
    h("small", { textContent: "답은 누구나 읽을 수 있어요. 선택한 항목은 답에 표시되지 않아요." }));
  note.textContent = threshold + "표부터 투표한 분께 결과를 보여드려요.";
  let busy = false;
  async function vote(choice) {
    if (busy) return;
    const key = box.get(name, null) || secret();
    if (!box.set(name, key)) {
      error.textContent = "투표하려면 브라우저 저장 기능을 허용해 주세요.";
      return;
    }
    busy = true;
    error.textContent = "";
    card.setAttribute("aria-busy", "true");
    try {
      const { mine, total, counts } = await api("posts/" + p.id + "/vote", { key, choice });
      const voted = mine != null;
      title.textContent = voted ? "✓ 투표 완료" : "익명 투표";
      status.textContent = (voted ? "총 " + total + "표" : "하나를 누르면 바로 투표돼요");
      cancel.hidden = !voted;
      note.textContent = counts ? "다른 항목을 누르면 바뀌어요." :
        total < threshold ? threshold + "표부터 투표한 분께 결과를 보여드려요." : "투표하면 결과를 볼 수 있어요.";
      buttons.forEach((b, i) => {
        const percent = counts ? Math.round(100 * counts[i] / total) : 0;
        b.setAttribute("aria-pressed", String(mine === i));
        b.firstChild.style.width = percent + "%";
        b.lastChild.textContent = counts ? counts[i] + "표 · " + percent + "%" : "";
      });
      prompt.textContent = voted ? poll.prompt + "  ·  선택 사항" : "투표 없이도 답할 수 있어요";
      ta.placeholder = voted ? poll.hint : "이름 없이 한 줄 답하기";
      if (choice === null) buttons[0].focus({ preventScroll: true });
    } catch (e) {
      error.textContent = e.message + " 선택지를 다시 눌러 주세요.";
    } finally {
      busy = false;
      card.removeAttribute("aria-busy");
    }
  }
  if (box.get(name, null)) vote();
  return card;
}

/* ── 질문 카드 ─────────────────────────────── */
async function show(p, fresh) {
  cur = p;
  history.replaceState(null, "", p ? "/?p=" + p.id : "/");
  const q = $("#q");
  q.classList.remove("swap");
  void q.offsetWidth;
  q.classList.add("swap");
  if (!p) {
    q.replaceChildren(
      h("p", { className: "question", textContent: "아직 질문이 없어요." }),
      h("p", { className: "empty", textContent: "대표로 일하면서 남에게 못 물어본 걸 처음으로 남겨 보세요." }),
    );
    renderList();
    return;
  }
  const mine = rooms().find((k) => k.id === p.id);
  const lit = box.get("lit", []).includes(p.id);
  const metoo = h("button", { id: "metoo", textContent: "나도 그래요 " + (p.metoo || "") });
  metoo.setAttribute("aria-pressed", lit);
  metoo.onclick = async () => {
    const on = metoo.getAttribute("aria-pressed") !== "true";
    metoo.setAttribute("aria-pressed", on);
    p.metoo = Math.max(0, (p.metoo || 0) + (on ? 1 : -1));
    metoo.textContent = "나도 그래요 " + (p.metoo || "");
    box.set("lit", on ? [...box.get("lit", []), p.id] : box.get("lit", []).filter((i) => i !== p.id));
    try {
      await api("posts/" + p.id + "/metoo", { key: lamp(), on });
    } catch (e) {
      toast(e.message);
    }
  };
  const copy = h("button", { textContent: "링크 복사" });
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(location.origin + "/?p=" + p.id);
      toast("이 질문의 주소를 복사했어요.");
    } catch {
      toast("복사하지 못했어요. 주소창의 주소를 복사해 주세요.");
    }
  };
  const act = mine ? h("button", { textContent: "내 글 지우기" }) : h("button", { textContent: "신고" });
  act.onclick = async () => {
    if (mine) {
      if (!confirm("이 글과 달린 답을 모두 지울까요? 되돌릴 수 없어요.")) return;
      try {
        await api("posts/" + p.id + "/delete", { key: mine.key });
        box.set("rooms", rooms().filter((k) => k.id !== p.id));
        toast("지웠어요.");
        await loadList();
        show(list[0] || null);
      } catch (e) {
        toast(e.message);
      }
    } else {
      if (!confirm("신상 노출·비방·홍보인가요? 신고하면 이 기기에서는 바로 가려져요.")) return;
      try {
        await api("posts/" + p.id + "/report", {});
      } catch (e) {
        return toast(e.message);
      }
      gone.add(p.id);
      box.set("gone", [...gone]);
      list = list.filter((x) => x.id !== p.id);
      toast("신고했어요. 3건이 쌓이면 모두에게 가려져요.");
      show(list[0] || null);
    }
  };
  const ul = h("ul", { id: "replies" });
  const count = h("h3", { textContent: "답 불러오는 중…" });
  const form = composer(p, ul, count);
  const poll = pollOf(p);
  q.replaceChildren(
    h("div", { className: "meta" }, h("span", { className: "chip", textContent: p.topic }), badgeOf(p.verified), h("span", { textContent: ago(p.created) + (until(p) ? " · " + until(p) : "") })),
    h("p", { className: "question", textContent: p.body }),
    ...(poll ? [ballotCard(p, poll, form), form] : []),
    h("div", { className: "acts" }, !poll && metoo, copy, act),
    count,
    ul,
    ...(poll ? [] : [form]),
    ...(list.length > 1 ? [h("button", { id: "next", className: "ghost wide", textContent: "다른 질문 보기 →", onclick: next })] : []),
  );
  if (fresh) toast("올렸어요. 답이 달리면 이 화면에서 볼 수 있어요.");
  renderList();
  try {
    const { replies } = await api("posts/" + p.id + "/replies");
    if (cur !== p || !ul.isConnected) return;
    for (const r of replies) ul.append(replyRow(r, p, ul, count));
    tally(p, ul, count);
  } catch (e) {
    count.textContent = e.message;
  }
}
function tally(p, ul, count) {
  p.replies = ul.children.length;
  count.textContent = p.replies ? "답 " + p.replies + "개" : pollOf(p) ? "한 줄 답이 모이면 여기에 보여요." : "아직 답이 없어요. 첫 답을 남겨 보세요.";
  renderList();
}
function replyRow(r, p, ul, count, isNew) {
  const own = answers().find((a) => a.id === r.id);
  const b = h("button", { textContent: own ? "지우기" : "신고" });
  const li = h("li", { className: (own ? "mine " : "") + (isNew ? "new" : "") }, h("p", { textContent: r.body }), h("div", { className: "meta" }, badgeOf(r.verified), h("span", { textContent: ago(r.created) }), b));
  b.onclick = async () => {
    if (!confirm(own ? "이 답을 지울까요?" : "이 답을 신고할까요? 이 기기에서는 바로 가려져요.")) return;
    try {
      await api("replies/" + r.id + (own ? "/delete" : "/report"), own ? { key: own.key } : {});
      if (own) box.set("answers", answers().filter((a) => a.id !== r.id));
      li.remove();
      tally(p, ul, count);
      toast(own ? "지웠어요." : "신고했어요.");
    } catch (e) {
      toast(e.message);
    }
  };
  return li;
}
function composer(p, ul, count) {
  const ta = h("textarea", { rows: 2, maxLength: 200, placeholder: "이름 없이 한 줄 답하기", ariaLabel: "답" });
  const n = h("span", { textContent: "0 / 200" });
  const send = h("button", { className: "primary", textContent: "답 남기기", disabled: true });
  const warn = h("div", { className: "warn", hidden: true });
  const err = h("p", { className: "err", role: "alert" });
  const proof = cfg.verify && pass() ? h("label", { className: "check" }, h("input", { type: "checkbox", checked: badge, onchange: (e) => (badge = e.target.checked) }), "‘사업자 확인’ 표시 붙이기") : null;
  let key = secret(),
    busy = false;
  ta.oninput = () => {
    n.textContent = ta.value.trim().length + " / 200";
    send.disabled = ta.value.trim().length < 2;
    warn.hidden = true;
    err.textContent = "";
    ta.style.height = "auto";
    ta.style.height = ta.scrollHeight + "px";
  };
  async function post() {
    if (busy) return;
    const body = ta.value.trim();
    busy = send.disabled = true;
    send.textContent = "보내는 중…";
    // 삭제 키를 먼저 저장한다. 저장이 안 되면 지울 방법이 없으니 보내지 않는다.
    if (!box.set("answers", [{ key, post: p.id }, ...answers().filter((a) => a.key !== key)])) {
      err.textContent = "삭제 키를 저장할 수 없어 올리지 않았어요.";
    } else
      try {
        const { reply } = await api("posts/" + p.id + "/replies", { body, key, ...(proof && badge && pass() ? { pass: pass() } : {}) });
        box.set("answers", answers().map((a) => (a.key === key ? { ...a, id: reply.id } : a)));
        ul.append(replyRow(reply, p, ul, count, true));
        tally(p, ul, count);
        ta.value = "";
        ta.oninput();
        if (pollOf(p)) ul.lastChild.scrollIntoView({ block: "nearest" });
        key = secret();
        toast("답을 남겼어요. 내 답은 이 기기에서 언제든 지울 수 있어요.");
      } catch (e) {
        if (e.status && e.status < 500) box.set("answers", answers().filter((a) => a.key !== key));
        err.textContent = e.message;
      }
    busy = false;
    send.textContent = "답 남기기";
    send.disabled = ta.value.trim().length < 2;
  }
  const form = h("form", { id: "answer" }, ta, h("div", { className: "row" }, n, send), proof, warn, err);
  form.onsubmit = (e) => {
    e.preventDefault();
    const body = ta.value.trim();
    if (body.length < 2) return;
    const hits = clues(body);
    if (!hits.length || !warn.hidden) return post();
    warn.replaceChildren(
      h("b", { textContent: "나를 알아볼 만한 표현이 보여요: " + hits.map((x) => x.from.trim()).join(", ") }),
      "직원이나 투자자가 읽어도 나인 줄 모를까요?",
      h(
        "div",
        { className: "row" },
        h("button", {
          type: "button",
          className: "ghost",
          textContent: "흐리게 바꾸기",
          onclick: () => {
            ta.value = soften(body, hits);
            ta.oninput();
            ta.focus();
          },
        }),
        h("button", { type: "button", className: "link", textContent: "그대로 올리기", onclick: post }),
      ),
    );
    warn.hidden = false;
  };
  ta.onkeydown = (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) form.requestSubmit();
  };
  return form;
}
function next() {
  const i = list.findIndex((x) => x.id === cur?.id);
  show(list[(i + 1) % list.length]);
  $("#q").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
}

/* ── 다른 질문 목록 ─────────────────────────── */
async function loadList(reset = true) {
  const before = reset ? 0 : list.at(-1)?.id || 0;
  const r = await api("find", { topic, limit: 20, ...(before ? { before } : {}) });
  const rows = r.posts.filter((p) => !gone.has(p.id));
  list = reset ? rows : [...list, ...rows];
  more = r.more;
  renderList();
}
function renderList() {
  $("#list").replaceChildren(
    ...(list.length
      ? list.map((p) => {
          const b = h(
            "button",
            {
              onclick: () => {
                show(p);
                if (innerWidth < 820) $("#q").scrollIntoView({ block: "start" });
              },
            },
            h("b", { textContent: short(p.body, 90) }),
            p.last ? h("span", { className: "last", textContent: "└ " + short(p.last, 60) }) : null,
            h("small", {},pollOf(p) ? h("em", { textContent: "익명 투표 · " }) : null, p.topic + " · " + ago(p.created) + " · ", p.replies ? h("em", { textContent: "답 " + p.replies }) : "답 기다리는 중"),
          );
          b.setAttribute("aria-current", p.id === cur?.id);
          return b;
        })
      : [h("p", { className: "empty", textContent: topic ? "이 주제에는 아직 질문이 없어요." : "아직 질문이 없어요." })]),
  );
  $("#more").hidden = !more;
}
function renderTopics() {
  $("#topics").replaceChildren(
    ...["", ...cfg.topics].map((t) => {
      const b = h("button", { className: "chip", textContent: t || "전체" });
      b.setAttribute("aria-pressed", t === topic);
      b.onclick = async () => {
        topic = t;
        renderTopics();
        try {
          await loadList();
          if (list.length && !list.some((x) => x.id === cur?.id)) show(list[0]);
        } catch (e) {
          toast(e.message);
        }
      };
      return b;
    }),
  );
}

/* ── 창(물어보기 · 내 글 · 안내 · 사업자 확인) ─── */
const sheet = $("#sheet");
function open(title, ...kids) {
  $("#sheetTitle").textContent = title;
  $("#body").replaceChildren(...kids.filter((k) => k != null && k !== false));
  if (!sheet.open) sheet.showModal();
}
$("#close").onclick = () => sheet.close();
sheet.onclick = (e) => e.target === sheet && sheet.close();
const steps = (n) => h("ol", { className: "steps" }, ...["1 쓰기", "2 확인", "3 게시"].map((t, i) => h("li", { className: i + 1 === n ? "on" : "", textContent: t })));

let draft = "",
  atopic = "기타",
  hours = 24,
  attempt = null;
function ask() {
  const ta = h("textarea", { maxLength: 700, placeholder: "남에게 못 물어본 것, 못 한 말을 그대로 써 보세요.", ariaLabel: "내 질문", value: draft });
  const n = h("span", { textContent: draft.trim().length + " / 700" });
  const err = h("p", { className: "err", role: "alert" });
  ta.oninput = () => {
    draft = ta.value;
    n.textContent = draft.trim().length + " / 700";
    err.textContent = "";
  };
  const sub = h("select", { onchange: (e) => (atopic = e.target.value) }, ...cfg.topics.map((t) => h("option", { textContent: t, selected: t === atopic })));
  const hr = h("select", { onchange: (e) => (hours = Number(e.target.value)) }, ...[[24, "24시간"], [168, "7일"], [0, "내가 지울 때까지"]].map(([v, t]) => h("option", { value: v, textContent: t, selected: v === hours })));
  const proof = !cfg.verify
    ? null
    : pass()
      ? h("label", { className: "check" }, h("input", { type: "checkbox", checked: badge, onchange: (e) => (badge = e.target.checked) }), "‘사업자 확인’ 표시 붙이기")
      : h("button", { className: "link", textContent: "사업자 확인 받기 (선택)", onclick: verify });
  open(
    "나도 물어보기",
    steps(1),
    h("p", { textContent: "누구나 읽을 수 있어요. 이름과 회사명은 빼 주세요." }),
    ta,
    h("div", { className: "fields" }, h("label", {}, "주제", sub), h("label", {}, "언제까지 보일까요", hr)),
    proof,
    err,
    h(
      "div",
      { className: "row" },
      n,
      h("button", {
        className: "primary",
        textContent: "다음 →",
        onclick: () => {
          if (draft.trim().length < 10) return (err.textContent = "10자 이상 써 주세요.");
          review();
        },
      }),
    ),
    h("p", { textContent: "다음 화면에서 나를 알아볼 만한 표현이 있는지 같이 봐요. 아직 게시되지 않아요." }),
  );
  if (!matchMedia("(pointer:coarse)").matches) ta.focus();
}
function review() {
  const body = draft.trim(),
    hits = clues(body);
  const view = h("div", { className: "preview" });
  let at = 0;
  for (const x of hits) {
    view.append(body.slice(at, x.start), h("mark", { textContent: body.slice(x.start, x.end) }));
    at = x.end;
  }
  view.append(body.slice(at));
  const err = h("p", { className: "err", role: "alert" });
  const send = h("button", { className: "primary", textContent: "게시하기" });
  const back = h("button", { className: "link", textContent: "다시 쓰기", onclick: ask });
  send.onclick = async () => {
    const sig = JSON.stringify([atopic, body, hours]);
    if (attempt?.sig !== sig) attempt = { sig, key: secret() };
    const key = attempt.key;
    if (!box.set("rooms", [{ key }, ...rooms().filter((k) => k.key !== key)])) return (err.textContent = "삭제 키를 저장할 수 없어 올리지 않았어요.");
    send.disabled = back.disabled = true;
    send.textContent = "보내는 중…";
    try {
      const { post } = await api("posts", { body, topic: atopic, key, hours, ...(cfg.verify && badge && pass() ? { pass: pass() } : {}) });
      box.set("rooms", [{ key, id: post.id }, ...rooms().filter((k) => k.key !== key)]);
      draft = "";
      attempt = null;
      sheet.close();
      topic = "";
      renderTopics();
      await loadList();
      show(list.find((x) => x.id === post.id) || post, true);
    } catch (e) {
      if (e.status && e.status < 500) box.set("rooms", rooms().filter((k) => k.key !== key));
      err.textContent = e.message;
      send.disabled = back.disabled = false;
      send.textContent = "다시 시도";
    }
  };
  open(
    "올리기 전에 한 번만",
    steps(2),
    view,
    hits.length
      ? h(
          "div",
          { className: "warn" },
          h("b", { textContent: "다시 볼 표현 " + hits.length + "곳" }),
          h("ul", { className: "hits" }, ...hits.map((x) => h("li", { textContent: x.label + " · " + x.from.trim() + (x.to ? " → " + x.to : " → 지움") }))),
          h(
            "div",
            { className: "row" },
            h("button", {
              className: "ghost",
              textContent: "한꺼번에 흐리게 바꾸기",
              onclick: () => {
                draft = soften(body, hits);
                review();
              },
            }),
          ),
        )
      : h("div", { className: "warn" }, h("b", { textContent: "찾은 표현은 없어요. 그래도 직접 한 번 더 봐 주세요." })),
    h("p", { textContent: NOTE }),
    h("p", { textContent: (hours ? (hours === 24 ? "24시간" : "7일") + " 공개 · 기한이 지나면 공개만 끝나요. " : "내가 지울 때까지 공개 · ") + "복사본은 회수할 수 없어요. 이 브라우저의 데이터를 지우면 직접 삭제할 수 없어요." }),
    err,
    h("div", { className: "row" }, back, send),
  );
}
function verify() {
  const f = (label, props) => h("label", {}, label, h("input", { autocomplete: "off", ...props }));
  const bno = f("사업자등록번호", { inputMode: "numeric", maxLength: 12, placeholder: "숫자 10자리" }),
    pnm = f("대표자 이름", { maxLength: 30 }),
    sdt = f("개업일", { inputMode: "numeric", maxLength: 10, placeholder: "예: 20230315" });
  const err = h("p", { className: "err", role: "alert" });
  const go = h("button", { className: "primary", textContent: "확인하기" });
  go.onclick = async () => {
    go.disabled = true;
    try {
      const r = await api("verify", { b_no: bno.lastChild.value, p_nm: pnm.lastChild.value, start_dt: sdt.lastChild.value });
      box.set("pass", r.pass);
      badge = true;
      toast("확인됐어요. 입력한 내용은 저장하지 않았어요.");
      ask();
    } catch (e) {
      err.textContent = e.message;
      go.disabled = false;
    }
  };
  open(
    "사업자 확인 (선택)",
    h("p", { textContent: "원할 때만 해요. 확인하지 않아도 똑같이 쓰고 읽을 수 있어요. 국세청에 한 번 물어본 뒤 입력한 값은 저장하지 않고, 이 기기에 30일짜리 표식만 남겨요." }),
    h("div", { className: "fields one" }, bno, pnm, sdt),
    h("p", { textContent: "한계: 등록 정보를 아는 사람이면 통과할 수 있어요. ‘이 글을 쓴 사람이 그 대표 본인’이라는 증명은 아니에요." }),
    err,
    h("div", { className: "row" }, h("button", { className: "link", textContent: "돌아가기", onclick: ask }), go),
  );
}
$("#ask").onclick = ask;
$("#mine").onclick = async () => {
  open("내 글", h("p", { textContent: "확인하는 중…" }));
  const keys = rooms().slice(0, 30);
  try {
    const { posts } = keys.length ? await api("mine", { keys: keys.map((k) => k.key) }) : { posts: [] };
    open(
      "내 글",
      h("p", { textContent: "이 기기에 저장된 삭제 키로 찾은 글이에요. 내 답은 각 질문 안에서 ‘내 답’으로 보이고 거기서 지울 수 있어요." }),
      ...(posts.length
        ? posts.map((p) => {
            const closed = p.hidden ? "[가려짐] " : p.expires && p.expires <= Date.now() ? "[공개 종료] " : "";
            const row = h(
              "div",
              { className: "mineRow" },
              h("button", {
                textContent: closed + short(p.body, 60),
                onclick: () => {
                  if (closed) return toast("지금은 공개되지 않는 글이에요.");
                  sheet.close();
                  show(list.find((x) => x.id === p.id) || p);
                },
              }),
              h("button", {
                className: "link",
                textContent: "지우기",
                onclick: async () => {
                  if (!confirm("이 글과 달린 답을 모두 지울까요? 되돌릴 수 없어요.")) return;
                  try {
                    await api("posts/" + p.id + "/delete", { key: keys[p.index].key });
                    box.set("rooms", rooms().filter((k) => k.id !== p.id));
                    row.remove();
                    await loadList();
                    if (cur?.id === p.id) show(list[0] || null);
                  } catch (e) {
                    toast(e.message);
                  }
                },
              }),
            );
            return row;
          })
        : [h("p", { className: "empty", textContent: "이 기기에서 쓴 글이 없어요." })]),
    );
  } catch (e) {
    open("내 글", h("p", { textContent: e.message }));
  }
};
$("#info").onclick = () =>
  open(
    "안내",
    ...[
      "가입 없는 공개 게시판이에요. 누구나 읽고, 이름 없이 묻고 답할 수 있어요.",
      "투표는 질문별로 브라우저에 저장한 키로 바꾸거나 취소할 수 있어요. 데이터를 지우면 이 권한을 잃어요. 투표와 답에는 서로 다른 키를 써요. 투표 수는 실제 사람 수와 다를 수 있어요.",
      "글쓴이가 실제 대표인지는 확인하지 않아요. 익명을 지키기 위한 선택이에요. 원하는 분만 사업자 확인을 받을 수 있고, 그 글과 답에는 ‘사업자 확인’ 표시가 붙어요. 확인에 쓴 번호·이름·개업일은 저장하지 않아요.",
      "글과 답에는 누가 썼는지 가리키는 값을 저장하지 않아요. 도배와 중복 신고를 줄이려고 접속 주소로 만든 하루짜리 임시 표식만 써요. 그래도 글 속 단서로 누군지 알아볼 수는 있으니, 올리기 전 확인 화면을 꼭 봐 주세요.",
      "‘오늘의 질문’ 표시가 붙은 글은 대표가 아니라 운영자가 쓴 질문이에요. 그 밖의 글과 답은 운영자가 쓰지 않아요.",
      "신상 노출·비방·홍보는 신고해 주세요. 신고 3건이 쌓이면 자동으로 가리고 운영자가 봐요. 전화번호·이메일·링크는 올릴 수 없어요.",
      "내 글과 내 답은 이 브라우저에 저장된 삭제 키로만 지울 수 있어요. 브라우저 데이터를 지우면 직접 지울 수 없고, 공용 기기에서는 다른 사람도 지울 수 있어요.",
      "공개 기간이 지나도 글은 서버에 남고, 같은 브라우저의 ‘내 글’과 운영자 화면에서 보여요. 글을 지우면 달린 답도 함께 지워져요.",
      "혼자 버티기 어려울 만큼 힘들 때는 자살예방 상담전화 109(24시간)에 전화해 주세요.",
    ].map((t) => h("p", { textContent: t })),
  );
$("#more").onclick = () => loadList(false).catch((e) => toast(e.message));

(async function start() {
  try {
    cfg = await api("config");
    $("#demo").hidden = !cfg.demo;
    renderTopics();
    await loadList();
    const id = Number(new URLSearchParams(location.search).get("p"));
    let first = list.find(p => pollOf(p) === polls.values().next().value) || list[0] || null;
    if (id)
      try {
        first = list.find((x) => x.id === id) || (await api("posts?id=" + id)).post;
      } catch {
        toast("그 글은 공개가 끝났거나 지워졌어요.");
      }
    show(first);
  } catch (e) {
    $("#q").replaceChildren(h("p", { className: "question", textContent: "불러오지 못했어요." }), h("p", { className: "empty", textContent: e.message }));
  }
})();
setTimeout(() => document.documentElement.classList.add("settled"), 1500);
