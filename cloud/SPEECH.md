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

To test with the real judge, put `model.onnx`, `pronunciada-fr.bin`, `fr.wav` and
`fr.target.json` from Pronunciada's page into a folder and name it:
`SPEECH_TEST_FILES=… npx vitest run --project unit lib/speech/engine.test.ts`.
