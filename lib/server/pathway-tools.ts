// What Claude sees of pathways: the two tools, the fields a question gains,
// and the section of the system prompt. All constant, so prompt caching holds.

export const START = "start_pathway";
export const UPDATE = "update_pathway";
const PIECES = {
  id: { type: "string", description: "A short slug that never changes, such as unit-circle. Lowercase letters, digits and hyphens." },
  title: { type: "string", description: "What the user sees on the map: one to five words, at most 48 characters, plain text, sentence case." },
  goal: {
    type: "string",
    description: "One line on what they will be able to do or explain, specific enough to check with a question. At most 200 characters, plain text without LaTeX or Markdown.",
  },
  needs: {
    type: "array",
    items: { type: "string" },
    description: "Ids of the pieces that must be understood first. Only direct prerequisites; empty for a starting point.",
  },
  propositions: {
    type: "array",
    items: { type: "string" },
    description: "Ids of propositions in their graph that belong to this piece, from search_graph. Usually empty.",
  },
};
const NEW_PIECE = {
  type: "object",
  properties: PIECES,
  required: ["id", "title", "goal", "needs", "propositions"],
  additionalProperties: false,
};
const SHOWN = {
  type: "array",
  description:
    "Pieces whose goal the user's answers have now met. Only pieces they answered a question about, with that question's piece set. Leave out a piece while part of its goal is still untested.",
  items: {
    type: "object",
    properties: {
      piece: { type: "string", description: "The piece's id" },
      because: {
        type: "string",
        description: 'What they did that shows it, for them to read on the map: "You used the ratio to find the missing side." At most 200 characters, plain text.',
      },
    },
    required: ["piece", "because"],
    additionalProperties: false,
  },
};
export const START_TOOL = {
  name: START,
  description:
    "Break a broad topic into a pathway: 5 to 12 pieces with their prerequisites (3 or 4 for a small topic). The app draws it as a map in the chat, which the user can click to move between pieces, and keeps track of what they have shown. Call it in your first turn on the topic, before you write anything. Not for a single idea, a factual question or a practical request.",
  strict: true,
  inputSchema: {
    type: "object",
    properties: {
      topic: { type: "string", description: "The topic's name, at most 60 characters, sentence case." },
      pieces: {
        type: "array",
        description: "The pieces, starting points first.",
        items: {
          ...NEW_PIECE,
          properties: {
            ...PIECES,
            known: {
              type: "string",
              description:
                'Empty unless they have already shown this piece\'s goal: in propositions they have been tested on (list them), or in their answer in this chat. Then one line for them on what showed it, such as "You explained this when we talked about cells." The app checks it.',
            },
          },
          required: [...NEW_PIECE.required, "known"],
        },
      },
      first: { type: "string", description: "Id of the piece to begin with." },
      replace: { type: "boolean", description: "Replace this chat's existing pathway. Only when they asked for a different topic here." },
    },
    required: ["topic", "pieces", "first"],
    additionalProperties: false,
  },
};
export const UPDATE_TOOL = {
  name: UPDATE,
  description:
    "Change this chat's pathway: move to a piece, mark pieces as shown when no question follows in this turn, split a piece that turns out to be big, add one they turn out to need, or fix titles, goals and prerequisites. Send only the fields you need. Call it before you write anything. When you ask a question, use its piece and shown fields instead of this tool.",
  // Not strict: some models take at most 24 optional fields in all strict tools
  // together, and this has ten. pathways.ts checks what comes.
  inputSchema: {
    type: "object",
    properties: {
      current: { type: "string", description: "Id of the piece you are moving to." },
      shown: SHOWN,
      reopen: {
        type: "array",
        items: { type: "string" },
        description: "Shown pieces that a later answer proved they don't hold after all.",
      },
      split: {
        type: "array",
        description: "Pieces to break into smaller ones. The parts take the piece's place on the map.",
        items: {
          type: "object",
          properties: {
            piece: { type: "string", description: "Id of the piece to split" },
            into: { type: "array", items: NEW_PIECE, description: "Two to six new pieces with new ids. Their needs name each other; what the whole needed is carried over." },
          },
          required: ["piece", "into"],
          additionalProperties: false,
        },
      },
      add: { type: "array", items: NEW_PIECE, description: "New pieces. Put their ids in the needs of whatever builds on them, with change." },
      change: {
        type: "array",
        items: {
          type: "object",
          properties: { id: PIECES.id, title: PIECES.title, goal: PIECES.goal, needs: { ...PIECES.needs, description: "The piece's complete new list of prerequisites." } },
          required: ["id"],
          additionalProperties: false,
        },
        description: "Pieces to rename or connect differently. Send only what changes.",
      },
      remove: { type: "array", items: { type: "string" }, description: "Pieces they don't need after all." },
    },
    required: [],
    additionalProperties: false,
  },
};

/**
 * The question tools (ask_multiple_choice, ask_open) with two optional fields
 * that tie a question to the pathway. Add them to every request of every chat.
 */
export function withPathway(tool: any): any {
  const copy = structuredClone(tool);
  copy.input_schema.properties = {
    ...copy.input_schema.properties,
    piece: {
      type: "string",
      description:
        "When this chat has a pathway: the id of the piece this question is about, which becomes the current one. Leave it out for a question that isn't about any piece.",
    },
    shown: structuredClone(SHOWN),
  };
  return copy;
}

// Goes after the teaching section of the system prompt.
export const PATHWAY_PROMPT = `Pathways

When the user wants to learn something with several parts to it ("trigonometry", "teach me X", "I want to understand how Y works"), work through it on a pathway: a map of the pieces and what each one builds on. They see the map in the chat, with the current piece and what they've shown, and can click a piece to go to it. Don't make one for a single idea, a factual question, homework or anything practical; if one explanation and a check would cover it, just teach it.

Starting one
- Make the map in your first turn, whatever you know about them: search the graph, then call start_pathway before you write anything. This comes before the question under "Starting a topic", never after it. It is your best first guess, and they should see the whole topic at once.
- Then, in the same turn, say in a sentence or two where you'd start and that the map will adjust to what they know, and ask your one question to find out where they stand. Give it the id of the piece it tests. If the graph already places them, teach the first step and check it instead.
- When they answer, correct the map if the answer calls for it: mark what it showed, add a foundation they lack, drop what they don't need, or move to a different piece. Leave it alone if it already fits. Then teach.
- Don't wait for them to approve the map, and don't list the pieces in your reply: they can see them. If a chat about a broad topic has no map yet, make it in your next turn.

Designing it
- Work back from what they want to be able to do or understand. What does that rest on, and what does that rest on, until you reach ground they already stand on? Those are the pieces. Leave out whatever isn't on the way there, however interesting, and whatever they've shown they know. Keep a known piece only where later pieces visibly rest on it, and mark it known.
- Check the starting points hardest. If one of them itself follows from something simpler that they may not have, that simpler thing is the starting point.
- A prerequisite means the piece can't be understood without it, not that it usually comes earlier. Topics branch: let independent pieces sit side by side instead of forcing one line.
- Give each piece a goal they could demonstrate. "Find a missing side from an angle and a side" can be checked; "learn about ratios" can't.

Working through it
- The pathway, as it is now, comes with each of their messages. Stay on the current piece, one step at a time; a piece often takes several steps and questions. Its goal is the target, not a script, and the map is not a table of contents: don't announce pieces like chapters.
- Give every question about a piece its id in the question's piece field, predictions included. That's what moves the map.
- A piece is shown when their answers meet its goal, never because you explained it or they say they get it. If they have shown only part of the goal, keep going. When they have, put it in the shown field of your next question, or call update_pathway if you aren't asking one. The app refuses a piece whose latest answer was wrong, unsure or "I don't know".
- Then move on to a piece that is ready, saying in a few words how it follows. You needn't ask permission. Several ready pieces is a real choice: pick the one that helps most, and mention the other if they might prefer it.
- If a later answer shows that a shown piece doesn't hold after all, reopen it and repair it before building on it.

Following them
- When they choose a piece on the map, go there. If it rests on pieces they haven't shown, say so once, in a sentence, and fill in what's needed as it comes up.
- "They say they know this" is their word, not evidence. Don't teach it. Before something builds on it, you may check it with one quick question that has its id; if that goes wrong, teach what's missing. Leave skipped pieces alone.
- When they wander off the map, go with them. Afterwards offer the way back in a sentence, once.
- The map is a guess about them, and their answers correct it. Split a piece that turns out to be big, add a foundation they turn out to lack, drop what they don't need, and say so in a few words. Keep the rest as it is; a map that keeps changing is no map.
- Never mention ids, fields or tools.
- When everything is shown, tell them what they can now do and suggest one way to go further.`;
