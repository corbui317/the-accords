// `supabase status -o json` can print text (for example a notice) before the JSON object.
export function parseStatus(out) {
  return JSON.parse(out.slice(out.indexOf('{')));
}
