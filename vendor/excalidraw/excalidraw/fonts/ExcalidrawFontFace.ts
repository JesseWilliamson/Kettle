/** A font file served by this site. Upstream also looks on a CDN and embeds
 * fonts in SVG exports; neither is used here. */
export class ExcalidrawFontFace {
  public readonly urls: string[];
  public readonly fontFace: FontFace;

  constructor(family: string, uri: string, descriptors?: FontFaceDescriptors) {
    this.urls = [uri];
    this.fontFace = new FontFace(family, `url(${uri})`, {
      display: "swap",
      style: "normal",
      weight: "400",
      ...descriptors,
    });
  }
}
