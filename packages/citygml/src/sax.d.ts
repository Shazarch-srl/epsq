/** The part of sax 1.6 the reader uses; sax ships no types. */
declare module "sax" {
  interface QualifiedAttribute {
    readonly local: string;
    readonly uri: string;
    readonly value: string;
  }
  interface QualifiedTag {
    readonly local: string;
    readonly uri: string;
    readonly attributes: Readonly<Record<string, QualifiedAttribute>>;
  }
  interface SAXParser {
    readonly line: number;
    onopentag: (tag: QualifiedTag) => void;
    onclosetag: () => void;
    ontext: (text: string) => void;
    oncdata: (text: string) => void;
    onerror: (error: Error) => void;
    write(text: string): SAXParser;
    close(): SAXParser;
  }
  const sax: { parser(strict: true, options: { readonly xmlns: true }): SAXParser };
  export default sax;
}
