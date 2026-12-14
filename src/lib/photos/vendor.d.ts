declare module 'exifr/dist/lite.esm.mjs' {
  export * from 'exifr';
}

declare module 'libheif-js/libheif-wasm/libheif.js' {
  interface HeifImage {
    is_primary(): boolean;
    get_width(): number;
    get_height(): number;
    display(target: ImageData, done: (result: ImageData | null) => void): void;
    free(): void;
  }
  interface HeifDecoder {
    decoder: number | null;
    decode(data: ArrayBuffer): HeifImage[];
  }
  export interface LibHeif {
    HeifDecoder: new () => HeifDecoder;
    heif_context_free(ctx: number): void;
  }
  const factory: (options: { wasmBinary: ArrayBuffer }) => LibHeif;
  export default factory;
}
