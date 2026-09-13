declare module 'font-blast' {
  export default function fontBlast(input: string, output: string): Promise<void>;
}

declare module 'opentype.js' {
  export type PathDataOptions = {
    decimalPlaces?: number;
    flipY?: boolean;
    flipYBase?: number;
    optimize?: boolean;
  };

  export type Path = {
    toPathData(options?: PathDataOptions): string;
  };

  export type Glyph = {
    name?: string;
    unicodes: number[];
    advanceWidth?: number;
    getPath(x: number, y: number, fontSize: number): Path;
  };

  export type Font = {
    unitsPerEm: number;
    ascender: number;
    descender: number;
    glyphs: {
      length: number;
      get(index: number): Glyph;
    };
    tables?: {
      head?: {
        xMin?: number;
        yMin?: number;
        xMax?: number;
        yMax?: number;
      };
      os2?: {
        usWeightClass?: number;
      };
    };
  };

  export function parse(buffer: ArrayBuffer): Font;
}
