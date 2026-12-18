declare module 'bidi-js' {
  type Embedding = { levels: Uint8Array }
  export default function bidi(): {
    getEmbeddingLevels(text: string, direction: 'ltr' | 'rtl'): Embedding
    getReorderedIndices(text: string, embedding: Embedding): number[]
    getMirroredCharacter(char: string): string | null
  }
}
