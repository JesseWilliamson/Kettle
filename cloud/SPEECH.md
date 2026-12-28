# Speaking practice

[Pronunciada](https://pronunciada.dev) judges how a phrase was said. It runs in
the browser (`lib/speech/ear.ts`), and a recording never leaves it. The first
practice fetches about 60 MB from Pronunciada's page on Hugging Face, and the
browser keeps them. The sounds a phrase should have are worked out on the server,
in Python (`cloud/sounds`). `npm run dev:account` starts that by itself; it needs
[uv](https://docs.astral.sh/uv/), and the first time it fetches Python's packages.

A phrase can be practised where a reply teaches it, by its dotted underline, and on
a card when the teacher asks for one (`components/speech`). What the teacher does
with the result is in [TEACHER.md](TEACHER.md), "Saying a phrase". The languages, the accent
of each and the voice that says its phrases are chosen in **Settings → Languages**
([VOICE.md](VOICE.md), "Phrases of a language").

What a reading shows about each word of the phrase is kept with the words somebody has
met (TEACHER.md, "Teaching a language"), apart from whether they know it.

## Your own model

1. In your copy of Pronunciada, version 1.6.0, write the file for Vietnamese:

   ```bash
   python scripts/export_cpp_bundle.py --lang vi --out ~/speech
   ```

   Did you also train the speech model itself, for all languages? Then write that
   too, and rename `model.q4.scoring.onnx` to `model.onnx`. The two files have to
   be made together:

   ```bash
   python scripts/export_sherpa_onnx.py --out ~/speech --scoring
   ```

2. Put `pronunciada-vi.bin`, and `model.onnx` if there is one, into
   `cloud/.dev-data/speech/`. Git ignores that folder. `SPEECH_FILES` names
   another one.
3. Reload the page. Under a result, Score details then says for example
   `pronunciada 1.6.0 · vi · own file of 27 Dec, 14:05`. A newer file is noticed
   at the next reload.

To go back, take the files out of the folder and reload.

If judging then fails, the browser's console says why, such as a file that was
made for another speech model.

### Your own rules for the text

If your version also turns text into sounds in its own way, start the app with
the Python it is installed in, and restart it after each change:

```bash
SPEECH_PYTHON=~/pronunciada/.venv/bin/python npm run dev:account
```

The terminal says `working out sounds with pronunciada … from SPEECH_PYTHON`.
Then nothing it works out is stored. Your order of the accents stays as it is.

### Tones

The usual model for Vietnamese doesn't judge tones. The app shows them as soon as
a result has them (`tone_prob`). But version 1.6.0 of the browser's judge only
knows the five tones of Mandarin, so a model for the six of Vietnamese also needs
a judge built from your own code. That is a change to the app: the npm package
`pronunciada`.

## Accents

Pronunciada accepts Hanoi's and Saigon's, and names Saigon's sounds first. For
Vietnamese the app turns that round (`northern` in `cloud/sounds/sounds.py`),
unless Saigon's accent is chosen. So the sounds it shows are Hanoi's, and Saigon's
stay right: `d` and `gi` may be [z] or [j], `r` [z] or [r], `s` [s] or [ʂ],
`tr` [tɕ] or [ʈ]. `v` is [v] in both, so Saigon's [j] for it counts as wrong. So do
two more things that most people in Saigon say: `qu` without [k] (quá, quê), and
`i` and `ê` moved back before `n` and `t` (xin, ít, tên, hết).

It has no other choice of accents. Huế is judged by Saigon's sounds, which are much
nearer to it than Hanoi's: 2 of 80 common words differ instead of 19. Spain's Spanish
is judged by Latin America's, without [θ]. So sounds that are right there can score
low. `judged` in `lib/speech/languages.ts` marks these two, and the settings say so.

## When the judge doubts

Outside its ten main languages (such as in Vietnamese, Dutch or Polish) Pronunciada
also writes down what it hears, and compares that with the one way its dictionary
says the phrase. If too much differs, it warns that the recording "does not seem to
be a reading of this text" and lowers the number of every word. It is wrong about
one in six short Vietnamese phrases that natives read.

So the app decides once more, from the same result and in no time
(`lib/speech/doubt.ts`). For each sound Pronunciada says how much better the
recording fits with it than without it (`llr_del`), and than with the best other
sound in its place (`llr_sub`). Their mean over a phrase that was doubted by mistake
is about −2, and over another phrase about −11. From −5.5 on the doubt is dropped,
and each word gets the number of its least clear sound. A word below −7 was probably
another one, and never gets more than its lowered number. A phrase below −5.5 has no
score, as before.

Measured in December 2026 with short phrases, one to ten words, that natives read
([LSVSC](https://huggingface.co/datasets/doof-ferb/LSVSC) and
[FLEURS](https://huggingface.co/datasets/google/fleurs), both CC BY 4.0). The limits
were chosen on half of the speakers. These are the others:

| The recording | Tries | No score from Pronunciada | Nor from the app |
| --- | --- | --- | --- |
| The phrase | 271 | 41 | 8 |
| Another phrase of the same length | 270 | 241 | 237 |
| The phrase with one word exchanged | 166 | 42 | 19 |
| Another language | 63 | 53 | 53 |
| Noise, a hum or silence | 72 | 72 | 72 |

- In the 33 phrases that now have a score, 136 of 144 words are clear. The exchanged
  word is in 1 of 23. In the 4 other phrases with a score, half of the words are.
- In Dutch and Indonesian, without limits of their own, 4 of 143 phrases have no score
  instead of 9, and none of 124 others got one.
- Most phrases were cut out of longer readings that Pronunciada had matched, and only
  words that it had found clear there. Nobody was learning the language: how often a
  learner gets no score isn't known.

`node cloud/sounds/doubt.mjs <folder> vi` measures again. It says itself what the
folder needs.

## Online

Speaking practice is off until `speech_sounds = true` in `terraform.tfvars`
([terraform](terraform/README.md)). First pack the Python, with uv and zip
installed: `npm run package:sounds`. It becomes a function of its own, without an
address and without access to anything; results are kept for 90 days without a
name. The whole costs a few cents a month.

Your own model isn't used online: its files would need a place there, and the
app their address (`lib/server/speech-files.ts`, `speechHosts` in `lib/server/site.ts`).

## A new version

`package.json`, `cloud/sounds/pyproject.toml` and `PRONUNCIADA` in
`lib/speech/judged.ts` name one version, and the address in `speech-files.ts` its
files; `tests/server/sounds.test.ts` compares. `VI_RULES` in `sounds.py` is the
file that the order of the accents was written for: look at its changes first.
Then measure again ("When the judge doubts"): the limits are those of this version.

To test with the real judge, put `model.onnx`, `pronunciada-fr.bin`, `fr.wav` and
`fr.target.json` from Pronunciada's page into a folder and name it:
`SPEECH_TEST_FILES=… npx vitest run --project unit lib/speech/engine.test.ts`.
