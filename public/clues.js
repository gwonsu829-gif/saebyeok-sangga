// Browser-only hints. Never log matches, send drafts, or infer who wrote them.
const rules = [
  [
    "연락처",
    /(?:01[016789][ .-]?\d{3,4}[ .-]?\d{4}|[\w.+-]+@[\w.-]+\.[A-Za-z]+|https?:\/\/\S+|www\.\S+)/gi,
    "",
  ],
  ["회사명", /(?:주식회사|㈜|\(주\))\s*[가-힣a-zA-Z0-9]{2,20}/g, "우리 회사"],
  [
    "지역",
    /(?:서울|부산|대전|대구|울산|인천|광주|세종|제주|판교|성수동|강남|역삼동|마포|강릉|해운대|송도|수원|청주|천안|창원|전주|성남|분당)(?:특별시|광역시|시|구)?(?=에서|에|의|으로|로|[ ,.\n]|$)/g,
    "이곳",
  ],
  ["인원", /\d+(?:,\d{3})*\s*(?:명|인조|인 팀)/g, "여러 명"],
  [
    "금액",
    /\d[\d,]*(?:\.\d+)?\s*(?:억|천만|백만|만|천|조)(?:\s*\d+\s*만)?(?:\s*원)?|\d[\d,]*\s*(?:원|달러)/g,
    "일정 금액",
  ],
  [
    "날짜",
    /(?:20\d{2}[./-]\d{1,2}[./-]\d{1,2}|(?:20\d{2}년\s*)?\d{1,2}월\s*\d{1,2}일|지난주|어제|그제)/g,
    "얼마 전",
  ],
  [
    "업종",
    /바이오|헬스케어|핀테크|반도체|에듀테크|푸드테크|뷰티테크|의료기기|로보틱스/g,
    "관련 분야",
  ],
];
export function clues(body) {
  const hits = [];
  for (const [label, re, to] of rules)
    for (const m of body.matchAll(re)) {
      const start = m.index,
        end = start + m[0].length;
      if (!hits.some((h) => start < h.end && end > h.start))
        hits.push({ label, start, end, to, from: m[0] });
    }
  return hits.sort((a, b) => a.start - b.start);
}
export function soften(body, hits) {
  return [...hits]
    .sort((a, b) => b.start - a.start)
    .reduce((s, h) => s.slice(0, h.start) + h.to + s.slice(h.end), body);
}
