// PDFKit also accepts a font that it has already opened. Its types leave this out.
declare namespace PDFKit {
  type GlyphRun = { positions: object[] }
  type OpenFont = { layout(text: string, features?: string[]): GlyphRun }
  interface PDFDocument { _font: { font: OpenFont } }
  namespace Mixins {
    interface PDFFont { font(src: OpenFont): this }
  }
}
