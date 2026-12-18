// A browser encoder can add a small tail after Stop. Only the exact File
// produced by this recorder qualifies for trimming at the duration boundary.
// File names, metadata and user-supplied imports cannot opt in.
const liveTakes = new WeakSet<File>();

export function markLiveTake(file: File): File {
  liveTakes.add(file);
  return file;
}

export function isLiveTake(file: File): boolean {
  return liveTakes.has(file);
}
