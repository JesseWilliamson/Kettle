// A chat with a learning pathway, on the mock account. It keeps the pathway
// with the server's own rules (lib/server/pathways.ts).
import { changePathway, createPathway, goTo, markPiece, publicPathway, type StoredPathway } from "../../lib/server/pathways";
import { iso, seed } from "./account";

const piece = (id: string, title: string, goal: string, needs: string[] = []) => ({ id, title, goal, needs, propositions: [] as string[] });
export const pieces = [
  piece("similar", "Similar triangles", "Explain why triangles with the same angles have sides in the same ratios."),
  piece("pythagoras", "Pythagoras’ theorem", "Find a side of a right triangle from the other two."),
  piece("ratios", "Sine, cosine and tangent", "Find a missing side from an angle and a side.", ["similar"]),
  piece("inverse", "Finding angles", "Work back from a ratio to the angle that has it.", ["ratios"]),
  piece("circle", "The unit circle", "Read sine and cosine of any angle from a point on the circle.", ["ratios", "pythagoras"]),
  piece("radians", "Radians", "Measure an angle by arc length and convert to and from degrees."),
  piece("waves", "Sine and cosine waves", "Sketch a wave from its amplitude, period and shift.", ["circle", "radians"]),
  piece("identity", "The Pythagorean identity", "Derive sin² + cos² = 1 and use it.", ["circle"]),
  piece("laws", "Laws of sines and cosines", "Solve a triangle that has no right angle.", ["inverse", "identity"]),
];
export const fresh = () => createPathway({ topic: "Trigonometry", pieces: pieces.map((p) => ({ ...p, known: "" })), first: "similar" });
/** As wide as a real one gets: five pieces beside each other. */
export const wide = () =>
  createPathway({
    topic: "Trigonometry",
    pieces: [
      piece("similar", "Same angles, same shape", "Explain why equal angles give equal ratios."),
      piece("ratios", "Sine, cosine and tangent", "Name the three ratios.", ["similar"]),
      piece("side", "Finding a missing side", "Find a side.", ["ratios"]),
      piece("inverse", "Finding a missing angle", "Find an angle.", ["ratios"]),
      piece("circle", "The unit circle", "Read them off a circle.", ["ratios"]),
      piece("identity", "Linking sine and cosine", "Derive the identity.", ["ratios"]),
      piece("exact", "Exact values", "Find them for 30, 45 and 60 degrees.", ["ratios"]),
      piece("radians", "Radians", "Measure angles by arc length.", ["circle"]),
      piece("waves", "Sine and cosine graphs", "Sketch them.", ["radians"]),
      piece("laws", "Triangles without right angles", "Use both laws.", ["side", "inverse"]),
    ].map((p) => ({ ...p, known: "" })),
    first: "similar",
  });
/** One piece shown, one current, one begun, one known and one skipped. */
export function underWay() {
  let p = changePathway(
    fresh(),
    { shown: [{ piece: "similar", because: "You kept the ratio the same when the triangle doubled in size." }], current: "radians" },
    { answers: [{ question: "m_trig2", piece: "similar", counts: true }] },
  ).pathway;
  p = markPiece(markPiece(goTo(p, "ratios"), "pythagoras", "known"), "laws", "skipped");
  return p;
}
export const splitRatios = (p: StoredPathway) =>
  changePathway(p, {
    split: [{ piece: "ratios", into: [piece("sides", "Naming the sides", "Name them."), piece("sine", "Sine as a ratio", "Use it.", ["sides"])] }],
  }).pathway;
/** As much text as the server takes. */
export const longest = {
  title: "Sine as a ratio, in a triangle and on the circle",
  goal: "Say what sine measures without a picture, find it for any angle in a right triangle and on the unit circle, and explain why it depends on the angle alone and never on how large the triangle is drawn.",
};
/** Every state a piece can have. One was split off, and has the longest text. */
export const everyState = () =>
  changePathway(splitRatios(underWay()), { change: [{ id: "sine", title: longest.title, goal: longest.goal, needs: ["sides", "radians"] }] }).pathway;

export const chatId = "c_Trigonometry";
/** The account's data with such a chat, and the routes and replies it needs. */
export function trigonometry(pathway: StoredPathway = underWay()) {
  const db: any = seed();
  const question = { id: "q_Similar00001", kind: "open", question: "What happens to the ratio when the triangle doubles?", confidence: false };
  const chat: any = {
    id: chatId,
    title: "Teach me trigonometry",
    createdAt: iso(),
    updatedAt: iso(),
    messages: [
      { id: "m_trig1", role: "user", text: "Teach me trigonometry", at: iso() },
      { id: "m_trig2", role: "assistant", text: "Trigonometry rests on one idea about shape.", at: iso(), question, piece: "similar", map: "Mapped out Trigonometry" },
      { id: "m_trig3", role: "user", text: "It stays the same", at: iso(), answer: { questionId: question.id, text: "It stays the same" } },
      {
        id: "m_trig4",
        role: "assistant",
        text: "Right: doubling the triangle leaves the ratio alone. That’s the whole idea behind sine.",
        at: iso(),
        steps: [{ tool: "update_pathway", label: "Updated the pathway" }],
        map: "Added Radians",
      },
    ],
  };
  db.chats.push(chat);
  // What the question put in the graph.
  db.nodes.push({
    id: "n_SimilarTri01",
    name: "Similar triangles keep ratios",
    statement: "Triangles with the same angles have sides in the same ratios.",
    aliases: [],
    createdAt: iso(),
    provenance: [{ source: "chat:" + chatId, messageId: "m_trig2" }],
  });
  const state = { pathway };
  const summary = () => {
    const { topic, shown, total } = publicPathway(state.pathway);
    return { topic, shown, total };
  };
  Object.defineProperty(chat, "pathway", { enumerable: true, get: () => publicPathway(state.pathway) });
  const routes = {
    "/v2/chats": (db: any) => [
      200,
      {
        chats: db.chats
          .map((c: any) => ({ ...c, messages: c.messages.length, ...(c === chat ? { pathway: summary() } : {}) }))
          .sort((a: any, b: any) => b.updatedAt.localeCompare(a.updatedAt)),
      },
    ],
    "/v2/pathway/mark": (_db: any, input: any) => {
      state.pathway = markPiece(state.pathway, input.piece, input.mark);
      return [200, { pathway: chat.pathway }];
    },
  };
  const reply = (input: any) => {
    if (input.jump) state.pathway = goTo(state.pathway, input.jump);
    const text = "Here we go.";
    const id = "m_r" + ++db.seq;
    chat.messages.push({ id, role: "assistant", text, at: iso() });
    return [
      { type: "pathway", pathway: chat.pathway },
      { type: "text", text },
      { type: "done", messageId: id, usd: 0.01 },
    ];
  };
  return { db, routes, reply, state, at: "/c/" + chatId };
}
