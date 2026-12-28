/** A sentence ends at . ! ? or … followed by whitespace and anything but a small letter, so ".NET" and "3 a.m. is" hold together. */
const SENTENCE = /\S[\s\S]*?(?:[.!?…]["”’)]*(?=\s+[^\p{Ll}\s])|$)/gu;

export function sentences(text: string): string[] {
  return [...text.trim().matchAll(SENTENCE)].map(([sentence]) => sentence);
}
