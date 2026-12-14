// The About screen: version, developer, and the patch notes from PATCH_NOTES.md.
// It calls no API, so it shows with or without a grid code, signed in or not.
import { h, fill } from '../dom.js?v=1.7';
import { VERSION } from '../version.js?v=1.7';
import { parsePatchNotes } from '../patchnotes.js?v=1.7';

function renderNotes(sections) {
  if (!sections.length) return h('p', { class: 'note' }, 'No patch notes yet.');
  return sections.map((section) => h('section', { class: 'notes-version' },
    h('h3', {}, `Version ${section.version}`),
    section.groups.map((group) => [
      group.heading && h('p', { class: 'notes-heading' }, group.heading),
      group.items.length > 0 && h('ul', {}, group.items.map((item) => h('li', {}, item))),
    ])));
}

async function loadNotes(box) {
  try {
    const res = await fetch('PATCH_NOTES.md', { cache: 'no-cache' });
    if (!res.ok) throw new Error(String(res.status));
    fill(box, renderNotes(parsePatchNotes(await res.text())));
  } catch {
    fill(box, h('p', { class: 'note error' }, 'The patch notes could not be loaded.'));
  }
}

export function renderAbout() {
  const notes = h('div', { class: 'notes' },
    h('p', { class: 'note' }, 'Loading the patch notes...'));
  const root = h('section', { class: 'panel about', 'aria-labelledby': 'about-title' },
    h('div', { class: 'about-head' },
      h('div', { class: 'about-titles' },
        h('h1', { id: 'about-title' }, `Secret Substation ${VERSION}`),
        h('p', { class: 'tagline' }, 'Secret Santa for the transmission group')),
      h('img', { class: 'about-icon', src: 'assets/icon.svg', alt: '', width: 64, height: 64 })),
    h('div', { class: 'panel-body' },
      h('div', { class: 'developer' },
        h('img', { src: 'assets/manyhats-logo-christmas-small.svg', alt: 'ManyHats Studios logo', width: 44, height: 44 }),
        h('div', {},
          h('span', { class: 'dev-label' }, 'Developer'),
          h('span', { class: 'dev-name' }, 'ManyHats Studios'))),
      h('h2', {}, 'Patch notes'),
      notes));
  loadNotes(notes);
  return root;
}
