// 움직임만 담당한다. 글·키·검색어는 읽지도 보내지도 않는다. 꺼도 사이트는 그대로 동작한다.
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const $ = (id) => document.getElementById(id);

// 지금 시각에 맞는 한 줄과 하늘빛
(function hour() {
  const aside = document.querySelector("#street aside > p");
  if (!aside) return;
  const line = document.createElement("div");
  line.id = "hour";
  aside.after(line);
  const paint = () => {
    const d = new Date(),
      h = d.getHours(),
      t = (h % 12 || 12) + "시 " + String(d.getMinutes()).padStart(2, "0") + "분";
    const [part, word, key] =
      h < 5 ? ["새벽", "오늘도 늦게까지 버텼네요.", "night"]
      : h < 9 ? ["아침", "밤새 켜 둔 불이 아직 남아 있어요.", "dawn"]
      : h < 18 ? ["낮", "못 한 말은 밤까지 기다리지 않아도 돼요.", "day"]
      : ["밤", "문 닫고 나서야 하고 싶은 말이 있죠.", "night"];
    document.documentElement.dataset.time = key;
    line.replaceChildren(Object.assign(document.createElement("b"), { textContent: part + " " + t }), "  ·  " + word);
  };
  paint();
  setInterval(paint, 30000);
})();

setTimeout(() => document.documentElement.classList.add("settled"), 2600);

// 창마다 다른 박자
const rooms = () => [...document.querySelectorAll(".room")];
rooms().forEach((r, i) => {
  r.style.setProperty("--beat", 3.8 + ((i * 1.7) % 3.1) + "s");
  r.style.setProperty("--lag", -i * 1.3 + "s");
});

if (!calm) {
  // 가끔 한 창의 전등이 깜빡인다
  setInterval(() => {
    if (document.hidden || $("paper").open) return;
    const all = rooms(),
      r = all[Math.floor(Math.random() * all.length)];
    if (!r) return;
    r.classList.add("flick");
    setTimeout(() => r.classList.remove("flick"), 750);
  }, 9000);

  // 마우스를 따라 건물이 아주 조금 기운다
  const win = $("window");
  if (matchMedia("(pointer:fine)").matches)
    addEventListener("pointermove", (e) => {
      const x = e.clientX / innerWidth - 0.5,
        y = e.clientY / innerHeight - 0.5;
      win.style.transform = `rotateY(${x * 2.2}deg) rotateX(${-y * 1.6}deg) translate3d(${x * -6}px,${y * -4}px,0)`;
    }, { passive: true });

  // 눈과 별: 화면 뒤에 한 장
  const sky = Object.assign(document.createElement("canvas"), { id: "sky" });
  document.body.prepend(sky);
  const fx = Object.assign(document.createElement("canvas"), { id: "fx" });
  const sc = sky.getContext("2d"),
    fc = fx.getContext("2d");
  let W, H, R;
  const size = () => {
    R = Math.min(devicePixelRatio || 1, 2);
    for (const c of [sky, fx]) {
      c.width = (W = innerWidth) * R;
      c.height = (H = innerHeight) * R;
    }
    sc.setTransform(R, 0, 0, R, 0, 0);
    fc.setTransform(R, 0, 0, R, 0, 0);
  };
  size();
  addEventListener("resize", size);
  const rnd = (a, b) => a + Math.random() * (b - a);
  const flakes = Array.from({ length: innerWidth < 700 ? 34 : 70 }, () => ({
    x: rnd(0, 1), y: rnd(0, 1), r: rnd(0.6, 2.2), v: rnd(0.012, 0.04), s: rnd(0, 6.28),
  }));
  const stars = Array.from({ length: 26 }, () => ({ x: rnd(0, 1), y: rnd(0, 0.5), p: rnd(0, 6.28), r: rnd(0.5, 1.3) }));
  let sparks = [],
    last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!document.hidden) {
      sc.clearRect(0, 0, W, H);
      for (const s of stars) {
        sc.globalAlpha = 0.25 + 0.3 * Math.sin(now / 1300 + s.p);
        sc.fillStyle = "#dfe8ff";
        sc.beginPath();
        sc.arc(s.x * W, s.y * H, s.r, 0, 6.3);
        sc.fill();
      }
      for (const f of flakes) {
        f.y += f.v * dt * (0.6 + f.r / 2);
        f.s += dt * 0.6;
        if (f.y > 1.03) { f.y = -0.03; f.x = rnd(0, 1); }
        sc.globalAlpha = 0.12 + f.r * 0.12;
        sc.fillStyle = "#fff";
        sc.beginPath();
        sc.arc(f.x * W + Math.sin(f.s) * 14, f.y * H, f.r, 0, 6.3);
        sc.fill();
      }
      if (sparks.length) {
        fc.clearRect(0, 0, W, H);
        fc.globalCompositeOperation = "lighter";
        sparks = sparks.filter((p) => (p.t += dt) < p.life);
        for (const p of sparks) {
          p.vy += 40 * dt * p.g;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          const k = 1 - p.t / p.life;
          fc.globalAlpha = k;
          fc.fillStyle = p.c;
          fc.beginPath();
          fc.arc(p.x, p.y, p.r * (0.4 + k), 0, 6.3);
          fc.fill();
        }
        if (!sparks.length) { fc.clearRect(0, 0, W, H); fx.remove(); }
      }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // 불빛: 누른 자리에서 위로 올라간다
  function burst(el, n = 26, up = 1) {
    const b = el.getBoundingClientRect(),
      host = $("paper").open ? $("paper") : document.body;
    if (fx.parentNode !== host) host.append(fx);
    for (let i = 0; i < n; i++)
      sparks.push({
        x: b.left + b.width * Math.random(), y: b.top + b.height / 2,
        vx: rnd(-70, 70), vy: rnd(-260, -90) * up, g: -0.6, r: rnd(1.2, 3.4),
        t: 0, life: rnd(0.9, 1.9), c: ["#ffd28a", "#ffb857", "#fff1c9"][i % 3],
      });
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest?.("#respond");
    if (b) setTimeout(() => b.getAttribute("aria-pressed") === "true" && burst(b), 0);
  });

  // 편지는 누른 창에서 펼쳐진다
  let origin = null;
  document.addEventListener("pointerdown", (e) => {
    const r = e.target.closest?.(".room, #peek, #write, #start button, #results button, #campaign");
    origin = r ? r.getBoundingClientRect() : null;
  }, true);
  const paper = $("paper");
  new MutationObserver(() => {
    if (!paper.open) return;
    const d = paper.getBoundingClientRect();
    paper.style.setProperty("--ox", origin ? ((origin.left + origin.width / 2 - d.left) / d.width) * 100 + "%" : "50%");
    paper.style.setProperty("--oy", origin ? ((origin.top + origin.height / 2 - d.top) / d.height) * 100 + "%" : "50%");
  }).observe(paper, { attributes: true, attributeFilter: ["open"] });

  // 글을 올리면 내 방에 불이 켜진다
  new MutationObserver(() => {
    if (!$("number").textContent.startsWith("불을 켰어요")) return;
    const mine = rooms()[5];
    mine?.classList.add("ignite");
    setTimeout(() => mine?.classList.remove("ignite"), 1700);
    burst($("number"), 46, 1.2);
  }).observe($("number"), { childList: true, characterData: true, subtree: true });
}
