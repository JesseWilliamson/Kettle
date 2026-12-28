// Small PDFs for the tests, made here so that nobody else's text is needed.
// Every letter is half as wide as it is high, so a test knows where words end.
import { createHash } from "node:crypto";

export type Mark = {
  text: string;
  x: number;
  /** The line the letters stand on, from the top of the page. */
  y: number;
  size?: number;
  /** Any name; the name is what tells bold, code and formulas. */
  font?: string;
  /** Turned against the clock, in degrees. */
  angle?: number;
  hidden?: boolean;
};
export type PdfPage = {
  marks?: Mark[];
  width?: number;
  height?: number;
  /** Grey pictures. */
  images?: { x: number; y: number; width: number; height: number }[];
  /** Lines and shapes as the page's own drawing operators, from the bottom left. */
  draw?: string;
};
export type PdfOptions = { pages: PdfPage[]; outline?: { title: string; page: number }[]; password?: string };

/** Lines below each other. */
export const lines = (text: string | string[], x: number, y: number, { size = 10, leading = size * 1.2, font }: { size?: number; leading?: number; font?: string } = {}): Mark[] =>
  (Array.isArray(text) ? text : text.trim().split("\n")).map((line, i) => ({ text: line.trim(), x: x + (line.length - line.trimStart().length) * size * 0.5 * (Array.isArray(text) ? 1 : 0), y: y + i * leading, size, font })).filter((m) => m.text);

const md5 = (data: Buffer) => createHash("md5").update(data).digest();
function rc4(key: Buffer, data: Buffer) {
  const s = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + s[i] + key[i % key.length]) & 255;
    [s[i], s[j]] = [s[j], s[i]];
  }
  let [i, j] = [0, 0];
  return Buffer.from(
    data.map((byte) => {
      i = (i + 1) & 255;
      j = (j + s[i]) & 255;
      [s[i], s[j]] = [s[j], s[i]];
      return byte ^ s[(s[i] + s[j]) & 255];
    }),
  );
}
const PAD = Buffer.from("28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A", "hex");

export function makePdf({ pages, outline = [], password }: PdfOptions): Buffer {
  const objects: (Buffer | string)[] = [];
  const add = (body: Buffer | string = "") => objects.push(body);
  const id = createHash("md5").update("learnbetter test").digest();
  // The oldest protection there is, which every reader knows.
  const padded = Buffer.concat([Buffer.from(password ?? "", "latin1"), PAD]).subarray(0, 32);
  const owner = rc4(md5(padded).subarray(0, 5), padded);
  const key = md5(Buffer.concat([padded, owner, Buffer.from([0xfc, 0xff, 0xff, 0xff]), id])).subarray(0, 5);
  const secret = (n: number, data: Buffer) => (password === undefined ? data : rc4(md5(Buffer.concat([key, Buffer.from([n & 255, (n >> 8) & 255, 0, 0, 0])])).subarray(0, 10), data));
  const stream = (n: number, dict: string, data: Buffer) => {
    const body = secret(n, data);
    return Buffer.concat([Buffer.from(`<< ${dict} /Length ${body.length} >>\nstream\n`), body, Buffer.from("\nendstream")]);
  };
  const string = (n: number, text: string) => "<" + secret(n, Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(text, "utf16le").swap16()])).toString("hex") + ">";

  const [catalog, tree] = [add(), add()];
  // Text is written as UTF-16, with a table that says so.
  const table = add();
  const cmap =
    "/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /U def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange 100 beginbfrange\n" +
    Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0")).map((h) => `<${h}00> <${h}ff> <${h}00>`).join("\n") +
    "\nendbfrange endcmap end end";
  objects[table - 1] = stream(table, "", Buffer.from(cmap));
  const fonts = new Map<string, number>();
  const font = (name: string) => {
    if (!fonts.has(name)) {
      const info = add(`<< /Type /FontDescriptor /FontName /${name} /Flags 4 /FontBBox [0 -200 1000 800] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 >>`);
      const inner = add(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} /CIDSystemInfo << /Registry (${"Adobe"}) /Ordering (Identity) /Supplement 0 >> /DW 500 /FontDescriptor ${info} 0 R >>`);
      fonts.set(name, add(`<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H /DescendantFonts [${inner} 0 R] /ToUnicode ${table} 0 R >>`));
    }
    return "F" + fonts.get(name);
  };
  const kids = pages.map(({ marks = [], width = 595, height = 842, images = [], draw = "" }) => {
    const used = new Set<string>();
    const text = marks.map((m) => {
      const name = font(m.font ?? "Test-Roman");
      used.add(name);
      const a = ((m.angle ?? 0) * Math.PI) / 180;
      const turn = [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a)].map((v) => v.toFixed(4)).join(" ");
      return `BT ${m.hidden ? 3 : 0} Tr /${name} ${m.size ?? 10} Tf ${turn} ${m.x} ${height - m.y} Tm <${Buffer.from(m.text, "utf16le").swap16().toString("hex")}> Tj ET`;
    });
    let grey = 0;
    if (images.length) {
      grey = add();
      objects[grey - 1] = stream(grey, "/Type /XObject /Subtype /Image /Width 16 /Height 16 /ColorSpace /DeviceGray /BitsPerComponent 8", Buffer.from(Array.from({ length: 256 }, (_, i) => 160 + ((i * 7) % 90))));
    }
    const shown = images.map((b) => `q ${b.width} 0 0 ${b.height} ${b.x} ${height - b.y - b.height} cm /Im Do Q`);
    const content = add();
    objects[content - 1] = stream(content, "", Buffer.from([...shown, draw, ...text].join("\n")));
    return add(
      `<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 ${width} ${height}] /Contents ${content} 0 R /Resources << /Font << ${[...used].map((f) => `/${f} ${f.slice(1)} 0 R`).join(" ")} >>${grey ? ` /XObject << /Im ${grey} 0 R >>` : ""} >> >>`,
    );
  });
  let contents = "";
  if (outline.length) {
    const root = add();
    const first = root + 1;
    outline.forEach((o, i) => {
      const n = add();
      objects[n - 1] = `<< /Title ${string(n, o.title)} /Parent ${root} 0 R /Dest [${kids[o.page - 1]} 0 R /Fit]${i ? ` /Prev ${n - 1} 0 R` : ""}${i < outline.length - 1 ? ` /Next ${n + 1} 0 R` : ""} >>`;
    });
    objects[root - 1] = `<< /Type /Outlines /First ${first} 0 R /Last ${first + outline.length - 1} 0 R /Count ${outline.length} >>`;
    contents = ` /Outlines ${root} 0 R`;
  }
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${tree} 0 R${contents} >>`;
  objects[tree - 1] = `<< /Type /Pages /Kids [${kids.map((k) => k + " 0 R").join(" ")}] /Count ${kids.length} >>`;
  const lock = password === undefined ? 0 : add(`<< /Filter /Standard /V 1 /R 2 /Length 40 /P -4 /O <${owner.toString("hex")}> /U <${rc4(key, PAD).toString("hex")}> >>`);

  const out: Buffer[] = [Buffer.from("%PDF-1.5\n")];
  let at = out[0].length;
  const places = objects.map((body, i) => {
    const place = at;
    const whole = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), Buffer.from(body), Buffer.from("\nendobj\n")]);
    out.push(whole);
    at += whole.length;
    return place;
  });
  out.push(
    Buffer.from(
      `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${places.map((p) => String(p).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /ID [<${id.toString("hex")}> <${id.toString("hex")}>]${lock ? ` /Encrypt ${lock} 0 R` : ""} >>\nstartxref\n${at}\n%%EOF\n`,
    ),
  );
  return Buffer.concat(out);
}
