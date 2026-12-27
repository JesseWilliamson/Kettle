// Changes a piece of the page into a newer version of itself and keeps every
// element that is still the same. A reply is rendered anew for each piece of
// text that arrives; this way what is already there stays: a word being clicked,
// the focus, a selection, and guests.

/** On an element that something else put there, which stays where it is. */
export const GUEST = "data-guest";
const isGuest = (node: Node | null) => node instanceof Element && node.hasAttribute(GUEST);
/** Replaced as a whole. */
const whole = (el: Element) => el.classList.contains("katex");

export function morph(old: Element, next: ParentNode) {
  let at = old.firstChild;
  const skip = () => {
    while (isGuest(at)) at = at!.nextSibling;
  };
  for (let want = next.firstChild; want; ) {
    const after = want.nextSibling;
    skip();
    if (!at) old.append(want);
    else {
      const here: ChildNode = at;
      at = at.nextSibling;
      if (here.nodeName !== want.nodeName || (here instanceof Element && (whole(here) || whole(want as Element)) && !here.isEqualNode(want))) here.replaceWith(want);
      else if (here instanceof CharacterData) {
        if (here.data !== (want as CharacterData).data) here.data = (want as CharacterData).data;
      } else if (here instanceof Element && !here.isEqualNode(want)) {
        attributes(here, want as Element);
        morph(here, want as Element);
      }
    }
    want = after;
  }
  for (skip(); at; skip()) {
    const gone: ChildNode = at;
    at = at.nextSibling;
    gone.remove();
  }
}
function attributes(old: Element, next: Element) {
  for (const { name } of [...old.attributes]) if (!next.hasAttribute(name)) old.removeAttribute(name);
  for (const { name, value } of next.attributes) if (old.getAttribute(name) !== value) old.setAttribute(name, value);
}
