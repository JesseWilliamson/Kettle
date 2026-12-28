# Speaking practice

[Pronunciada](https://pronunciada.dev) judges how a phrase was said. It runs in
the browser (`lib/speech/ear.ts`), and a recording never leaves it. The first
practice fetches about 60 MB from Pronunciada's page on Hugging Face, and the
browser keeps them. The sounds a phrase should have are worked out on the server,
in Python (`cloud/sounds`). `npm run dev:account` starts that by itself; it needs
[uv](https://docs.astral.sh/uv/), and the first time it fetches Python's packages.

A phrase can be practised where a reply teaches it, by its underline, and on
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
[FLEURS](https://huggingface.co/datasets/google/fleurs), both CC BY 4.0). The limit
for a phrase was chosen on half of the speakers. These are the others:

| The recording | Tries | No score from Pronunciada | Nor from the app |
| --- | --- | --- | --- |
| The phrase | 271 | 41 | 8 |
| Another phrase of the same length | 270 | 241 | 237 |
| The phrase with one word exchanged | 166 | 42 | 19 |
| Another language | 63 | 53 | 53 |
| Noise, a hum or silence | 72 | 72 | 72 |

- In the 33 phrases that now have a score, 136 of 144 words are clear. The exchanged
  word is in 1 of 23. In the 4 other phrases with a score, half of the words are.
- The limit for a word is less certain. It was chosen with both halves in view, and in
  the first one the exchanged word is clear in 5 of 30.
- In Dutch, Indonesian and Polish, without limits of their own, 7 of 238 phrases have
  no score instead of 16, and none of 207 others got one.
- Most phrases were cut out of longer readings that Pronunciada had matched, and only
  words that it had found clear there. Nobody was learning the language: how often a
  learner gets no score isn't known.

`node cloud/sounds/doubt.mjs <folder> vi` measures again. It says itself what the
folder needs.

## Single sounds

Under a word are its sounds as tiles, and for Vietnamese and Mandarin its tone. A
press plays one by itself and opens a card: its sign, how to make it, what English
has near it, what it's mixed up with, and a word that has it. They are there after a
recording with their scores, and before one behind the button "Sounds", which asks
the server for the sounds of the phrase as judging does.

| Where | What |
| --- | --- |
| `lib/speech/sounds/index.ts` | What a card says and plays (`aboutSound`, `aboutTones`) |
| `lib/speech/sounds/parts.ts`, `features.ts`, `words.ts` | A sign taken apart, what the mouth does for it, and the sentences made of that. They cover every language |
| `lib/speech/sounds/vietnamese.ts`, `lib/speech/tones.ts` | Vietnamese by hand, for Hanoi, Saigon and Huế |
| `lib/speech/hum.ts`, `pitch.ts` | The hum, and the pitch of one's own recording |
| `lib/speech/sounds/inventory.json` | Every sound that came up in some 400 sentences of each language, and how often. The tests go through it |
| `components/speech/sounds.tsx`, `sound-card.tsx` | Tiles and card, with a chart for vowels and a curve for tones |
| `components/speech/sounds-before.tsx` | The tiles before anybody has spoken |

### What is heard

- **A recording** where there is one of exactly this sound. With a puff, a short y,
  a dark throat, through the nose or without voice it is another sound, so the
  plain one isn't played for it. A short vowel is its long one cut off.
- **A hum** for a tone, and for the way from one vowel to another. It is made from
  numbers and follows the drawn curve exactly. The card says that it isn't a voice.
- **A word** for what can't stand alone, such as a k that stays closed, in the
  voice chosen for the language. Without such a voice nothing plays. Before a
  recording it's said by itself: cutting it out of the phrase needs what judges, and
  nobody should wait for 60 MB who only looks.

None of the recordings is of somebody speaking Vietnamese or any other language:
they are the general sounds of the signs. The example word is what shows how a
language says one. **They were measured, not listened to.** The page for that is
http://localhost:8787/lab/sounds ([lab](LAB.md)).

### The recordings

`uv run cloud/sounds/clips.py` makes `public/sounds` and `lib/speech/sounds/clips.json`
from the list in `cloud/sounds/clips.json`: files on Wikimedia Commons, cut to where
there's a sound, made equally loud and saved as MP3. People there replace each
other's files, so the list names each by its SHA-1, and as author whoever first
uploaded these bytes. Commons can ask for a wait of ten minutes. Browsers keep the
files for a year, so a changed recording needs a new folder (`VERSION`).

Most are under CC BY-SA 3.0. It asks for the author, the page and a word about the
change (the card, Score details and `THIRD-PARTY.txt` have them), and the changed
files stay under it. To do without them, delete `public/sounds`, write `{}` into
`lib/speech/sounds/clips.json` and take out those credits: then a word plays.

### Your own line on a tone

`pitch.ts` finds how high the voice is in a recording, in the browser. It judges
nothing. A curve has five levels, as linguists write tones, each about three
semitones high. Your line is on the same scale around your own middle, so low and
high voices look alike. Your middle is the height at which all words of the phrase
fit their tones best. With a single word that lays the line on the curve, so only
its shape can be compared, and the card says that. Where the voice catches there's
a gap. No line is drawn for a whisper, noise, or a word with less than 0.08 seconds
of voice.

On 11 recordings of native speakers it was 0.04 to 0.19 semitones from Praat in the
middle. At most 4 % of the points were an octave off, and those are left out.

### What the Vietnamese texts rest on

| Statement | Sources |
| --- | --- |
| b and đ start with the voice and a gulp, though not every time | Kirby; Wikipedia |
| t and th are made at the teeth | Kirby; Wikipedia |
| Hanoi: ch = tr, x = s, d = gi = r | Kirby; Wiktionary |
| p, t, c, ch at the end aren't let go | Kirby; [Tsukada 2008](https://www.isca-archive.org/interspeech_2008/tsukada08_interspeech.html) |
| ng and c after o, ô, u close the lips too, and these vowels turn into short glides (không, học). Not after uô | Kirby; Wikipedia; Wiktionary |
| nh and ch at the end: further forward ng and k in Hanoi, n and t in Saigon | Kirby; Pham 2008; Wikipedia; Wiktionary |
| Saigon: t and n at the end become k and ng, but not after i and ê | Pham 2008; Tsukada 2008; Wiktionary |
| Saigon: i and ê move back before n, nh, t, ch (xin, tên); i, u, ê, ô glide at the end of a word | Pham 2008; Wikipedia; Wiktionary |
| Saigon: nhiều, tuổi, mười lose the second half of the vowel | Pham 2008; Wiktionary |
| Saigon: kh often a k with a puff, v often a y, qu and ho often only a w, tr often ch, s often a plain s | Pham 2008, 2009; Wikipedia; Wiktionary; Wikivoyage |
| Hanoi: ngã is broken by a squeeze, nặng short and cut off, but plain before p, t, c, ch; hỏi falls | Kirby; [Brunelle and Jannedy 2007](https://www.icphs2007.de/conference/Papers/1231/1231.pdf); Wikipedia |
| Saigon: hỏi = ngã, falling then rising; nặng low, then up a little; no squeeze | [Brunelle 2017](https://www.cambridge.org/core/product/13F3BF93FCA2C9BD365B2AC012C35B7D/core-reader); Wikipedia |
| Huế: d and gi are y, tr and s curled, t and n at the end become k and ng | Wiktionary |
| Huế: its tones run in another way than Hanoi's and Saigon's, and hỏi = ngã | Nguyễn Văn Lợi 2013, read only in extracts; Wiktionary; Phan Đăng 2006 |
| "law", "go", "say", "near", "tour" are other vowels in Britain than in America | Wikipedia, after Lindsey 2019 |

- Kirby 2011, [Vietnamese (Hanoi Vietnamese)](https://doi.org/10.1017/S0025100311000181).
- A. H. Pham 2008, "The non-issue of dialect in teaching Vietnamese", and 2009 on the w before a vowel.
- Wikipedia: [Vietnamese phonology](https://en.wikipedia.org/wiki/Vietnamese_phonology),
  its [key](https://en.wikipedia.org/wiki/Help:IPA/Vietnamese), and Received Pronunciation.
- Wiktionary's transcriptions of about 80 words, and Wikivoyage's
  [phrasebook](https://en.wikivoyage.org/wiki/Vietnamese_phrasebook).

The sources disagree in two places. Saigon's hỏi and ngã stay low without the rise in
the sentences of Brunelle and Jannedy; the others, and 54 words measured in
recordings, have the rise, so the card shows it. For Huế's tones the published
numbers contradict each other, so nothing is drawn or hummed. Huế's vowels rest on
Wiktionary alone.

What somebody who speaks English says instead ("Not"), and the English words where
no source has one, are our own judgement. The curves of Hanoi and Saigon were
compared with 21 recordings of native speakers, of which only 5 are from the north.

## Online

Speaking practice is off until `speech_sounds = true` in `terraform.tfvars`
([terraform](terraform/README.md)). First pack the Python, with uv and zip
installed: `npm run package:sounds`. It becomes a function of its own, without an
address and without access to anything; results are kept for 90 days, for each
account by itself, under a key that gives neither away. The whole costs a few cents a month.

Your own model isn't used online: its files would need a place there, and the
app their address (`lib/server/speech-files.ts`, `speechHosts` in `lib/server/site.ts`).

## In the desktop app

The Python isn't brought along with the app (`desktop/`). With an account, it judges
speech as a browser does, and the site works out the sounds: the page asks it, and so
does the app before one of its own models may ask for a phrase
(`lib/server/desktop/link.ts`). Without one, nobody is asked to say anything: the
teacher doesn't get the tool, and phrases can only be heard, where the computer has a
voice for the language.

## A new version

`package.json`, `cloud/sounds/pyproject.toml` and `PRONUNCIADA` in
`lib/speech/judged.ts` name one version, and the address in `speech-files.ts` its
files; `tests/server/sounds.test.ts` compares. `VI_RULES` in `sounds.py` is the
file that the order of the accents was written for: look at its changes first.
Then measure again ("When the judge doubts"): the limits are those of this version.

To test with the real judge, put `model.onnx`, `pronunciada-fr.bin`, `fr.wav` and
`fr.target.json` from Pronunciada's page into a folder and name it:
`SPEECH_TEST_FILES=… npx vitest run --project unit lib/speech/engine.test.ts`.
