// 글 규칙. 서버(worker.js)와 시험(test.mjs)이 같이 쓴다.
export const TOPICS = ["돈", "사람", "고객", "투자", "번아웃", "가족", "그만둘까", "기타"];
export const MIN = 10;
export const MAX = 700;

// 연락처·링크를 막는 이유: 익명 게시판에서 남의 신상을 올리거나 광고하는 것을 막기 위해서다.
// ponytail: 글자 무늬만 본다. 실명·회사명은 못 잡는다 → 신고 3번 자동 숨김 + 운영자 화면으로 보완.
const BLOCK = [
  [/01[016789][\s.\-]?\d{3,4}[\s.\-]?\d{4}/, "전화번호는 올릴 수 없어요."],
  [/[\w.+-]+@[\w-]+\.[\w.-]+/, "이메일 주소는 올릴 수 없어요."],
  [/(https?:\/\/|www\.)\S+|\S+\.(com|co\.kr|kr|net|io|me)(\/|\b)/i, "링크는 올릴 수 없어요."],
  [/(open\.kakao|카톡\s*아이디|카카오톡\s*아이디|텔레그램)/i, "연락처는 올릴 수 없어요."],
];

/** 올릴 수 있으면 null, 아니면 사용자에게 보여 줄 이유를 돌려준다. */
export function checkPost(body, topic) {
  if (typeof body !== "string" || typeof topic !== "string") return "글과 주제를 확인해 주세요.";
  const text = body.trim();
  if (!TOPICS.includes(topic)) return "주제를 골라 주세요.";
  if (text.length < MIN) return `${MIN}자 이상 써 주세요.`;
  if (text.length > MAX) return `${MAX}자까지 쓸 수 있어요.`;
  for (const [re, why] of BLOCK) if (re.test(text)) return why;
  return null;
}

export const REPLY_MAX = 200;
/** 답글 규칙. 글과 같은 차단 무늬를 쓴다. */
export function checkReply(body) {
  if (typeof body !== "string") return "답을 확인해 주세요.";
  const text = body.trim();
  if (text.length < 2) return "2자 이상 써 주세요.";
  if (text.length > REPLY_MAX) return REPLY_MAX + "자까지 쓸 수 있어요.";
  for (const [re, why] of BLOCK) if (re.test(text)) return why;
  return null;
}
