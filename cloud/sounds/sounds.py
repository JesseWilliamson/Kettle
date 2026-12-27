"""Turns a phrase into the sounds the judge in the browser expects (cloud/SPEECH.md).

In AWS Lambda `handler` is called. In development lib/server/sounds-local.ts keeps this
program running and writes one request a line. Both take {"text", "lang", "accent"}
and give {"target"} or {"error"}. The text is somebody's own: it is never printed,
and neither is an exception's message, which can repeat it.
"""
import hashlib
import json
import os
import sys
import unicodedata

# Lambda can only write there, and jieba keeps its dictionary in the temp folder.
os.environ.setdefault("HOME", "/tmp")

# The file the northern order below was written for. Rules of one's own stay as they are.
VI_RULES = "a301b575c45b89d03b98c18f3fbd80881b9d4a2bb70133074c0a5391d29b4ff7"
_north = None


def northern():
    """Vietnamese with Hanoi's sounds first, or None where the rules are not the known ones.
    Pronunciada puts Saigon's first and accepts Hanoi's; here it is the other way round."""
    global _north
    if _north is None:
        from pronunciada.text import vi

        with open(vi.__file__, "rb") as f:
            known = hashlib.sha256(f.read()).hexdigest() == VI_RULES

        class Northern(vi.VietnameseG2P):
            def say(self, word, before="", after=""):
                ways = super().say(word, before, after)
                word = unicodedata.normalize("NFC", word)
                if word[0] != "(" and "/" in word:  # said either way: two from the south, two from the north
                    return ways[2:] + ways[:2]
                if len(ways) == 3 and ways[1] == vi.sounds(vi.LETTER[word].partition("-")[0] if word in vi.LETTER else word):
                    south, north, easy = ways
                    return [north, south, easy]
                return ways

        _north = Northern() if known else False
    return _north or None


def target_of(text, lang, accent=""):
    from pronunciada import uncertain_word, word_lang
    from pronunciada.core import phones_for, reference_from_target, target_from_reference
    from pronunciada.text import prepare_text

    rules = northern() if lang == "vi" and accent == "north" else None
    target = target_from_reference(rules(prepare_text(text, lang)), {}) if rules else phones_for(text, lang)
    # Two marks the judge reads, as in Pronunciada's scripts/text_targets_server.py.
    ref = reference_from_target(target, lang)
    for word, uncertain, oov in zip(target["words"], uncertain_word.flags(ref), word_lang.oov_words(ref)):
        word["uncertain"], word["oov"] = bool(uncertain), bool(oov)
    return target


def answer(request):
    try:
        return {"target": target_of(request["text"], request["lang"], request.get("accent", ""))}
    except ValueError:
        return {"error": "unreadable"}
    except Exception as e:
        print("sounds:", request.get("lang"), type(e).__name__, file=sys.stderr, flush=True)
        return {"error": "missing" if isinstance(e, ImportError) else "failed"}


def handler(event, _context):
    return answer(event)


def main():
    # Whatever a library prints must not end up between the answers.
    out, sys.stdout = sys.stdout, sys.stderr
    import pronunciada

    print(json.dumps({"ready": pronunciada.__version__}), file=out, flush=True)
    for line in sys.stdin:
        print(json.dumps(answer(json.loads(line)), ensure_ascii=True), file=out, flush=True)


if __name__ == "__main__":
    main()
