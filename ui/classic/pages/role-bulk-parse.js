export function parseNames(text) {
  const seen = new Set();
  return String(text).split(/[\n\r,;\t]/).map((name) => name.trim()).filter((name) => {
    const key = name.toLowerCase();
    if (!name || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
