// Reads docs/PATCH_NOTES.md into plain data for the About box (no HTML is ever produced).
// "## X.Y (date)" starts a version (the date is left off), "- " lines are bullets,
// any other line is a subheading. Everything before the first "##" is skipped.
const strip = (s) => s.replace(/\*\*|__|`/g, '').trim();

export function parsePatchNotes(text) {
  const sections = [];
  let section = null;
  let group = null;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('## ')) {
      section = { version: strip(line.slice(3)).replace(/\s*\(.*\)\s*$/, ''), groups: [] };
      sections.push(section);
      group = null;
    } else if (!section || line.startsWith('# ')) {
      continue;
    } else if (line.startsWith('- ') || line.startsWith('* ')) {
      if (!group) {
        group = { heading: '', items: [] };
        section.groups.push(group);
      }
      group.items.push(strip(line.slice(2)));
    } else {
      group = { heading: strip(line.replace(/^#+\s*/, '')), items: [] };
      section.groups.push(group);
    }
  }
  return sections;
}
