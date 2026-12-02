// Builds the public demo site into demo/_site/ (Netlify publishes it; see netlify.toml):
//   /                 one page, written in demo/site/home.md, with the before/after story
//   /playground/      the UI (dist/ui/, so run `pnpm build` first), offering the samples
//   /rosters/         the sample rosters (demo/rosters/)
// The UI asks its host for `session` and `file`, with the page's query string: _redirects answers
// playground/session?sample=<file> and playground/file?sample=<file> with that sample. Lookups go to the function
// in demo/netlify/functions/. `pnpm demo:serve` serves the result locally the same way.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { Marked, type Tokens } from 'marked';
import { buildStory } from './demo-previews.ts';

const root = new URL('../', import.meta.url);
const out = new URL('demo/_site/', root);
const REPO = 'https://github.com/costpluswellness/rostermapper';
const { version } = JSON.parse(readFileSync(new URL('package.json', root), 'utf8')) as { version: string };

type Sample = { file: string; title: string; format: string; rows: number; shows: string[] };
const samples = JSON.parse(readFileSync(new URL('demo/rosters/manifest.json', root), 'utf8')) as Sample[];

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(new URL('dist/ui/', root), new URL('playground/', out), { recursive: true });
mkdirSync(new URL('rosters/', out));
for (const s of samples) cpSync(new URL(`demo/rosters/${s.file}`, root), new URL(`rosters/${s.file}`, out));
cpSync(new URL('demo/site/style.css', root), new URL('style.css', out));

// ─── The UI's host routes ───────────────────────────────────
const offer = samples.map(({ file, title, shows }) => ({ file, title, note: shows.join('; ') }));
mkdirSync(new URL('playground/sessions/', out));
writeFileSync(new URL('playground/sessions/index.json', out), JSON.stringify({ home: '../', samples: offer }));
for (const s of samples) writeFileSync(new URL(`playground/sessions/${s.file}.json`, out), JSON.stringify({ name: s.file, home: '../', samples: offer }));
writeFileSync(new URL('_redirects', out), [
	'/playground/session  sample=:sample  /playground/sessions/:sample.json  200!',
	'/playground/session                  /playground/sessions/index.json    200!',
	'/playground/file     sample=:sample  /rosters/:sample            200!',
	// The app was at /app/ before /playground/.
	'/app/*             /playground/:splat  301',
	'/app               /playground/        301',
	// The docs were pages of their own before the site became one page.
	'/docs/usage.html   /#cli               301',
	'/docs/steps.html   /#processing-steps  301',
	'/docs/fields.html  /#schema            301',
	'/docs/*            /                   301',
	'',
].join('\n'));

// ─── Pages ──────────────────────────────────────────────────
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const slug = (text: string) => text.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-');

// The page: demo/site/home.md. Its text before the first # heading is the hero (the first paragraph
// the lede, a link to playground/ the button); each # heading is a section in the sidebar, with its
// ## headings under it. Headings drop a level (the page's h1 is the hero's). A line starting
// "`<--- gif 1" is where the story goes; other "`<---" lines are placeholders for media still to make.
type Section = { id: string; title: string; heads: { id: string; text: string; depth: 2 | 3 }[]; body: string };

const ids = new Set(['top', 'story']);
const claim = (id: string) => { if (ids.has(id)) throw new Error(`Two headings on the page share the id "${id}"`); ids.add(id); return id; };

// Links the first mention of each data source in every section (between headings) to its heading in
// Validate. Skips text inside links, code, headings and scripts, and the source's own section.
const SOURCES: [RegExp, string][] = [
	[/\bNPPES\b/, 'nppes'],
	[/\b(?:US )?Census(?: [Gg]eocoder)?\b/, 'us-census-geocoder'],
	[/\bNUCC\b/, 'nucc'],
];
function linkSources(html: string): string {
	let skip = 0, current = '', linked = new Set<string>();
	return html.replace(/(<\/?([a-z][\w-]*)\b[^>]*>)|([^<]+)/gi, (m, tag: string, name: string, text: string) => {
		if (tag) {
			const n = name.toLowerCase();
			const heading = /^h[1-6]$/.test(n);
			if (heading && !tag.startsWith('</')) {
				linked = new Set();
				current = /id="([^"]+)"/.exec(tag)?.[1] ?? '';
			}
			if (heading || ['a', 'code', 'pre', 'script', 'button', 'summary'].includes(n)) skip += tag.startsWith('</') ? -1 : 1;
			return m;
		}
		if (skip) return m;
		for (const [re, id] of SOURCES) {
			if (linked.has(id) || id === current) continue;
			text = text.replace(re, (t) => { linked.add(id); return `<a href="#${id}">${t}</a>`; });
		}
		return text;
	});
}

const STORY_MARK = 'STORY-GOES-HERE';
const md = readFileSync(new URL('demo/site/home.md', root), 'utf8')
	.split('\n')
	.map((l) => (l.startsWith('`<---') ? (l.includes('gif 1') ? STORY_MARK : '') : l))
	.join('\n');
const firstHeading = md.search(/^# /m);
const intro = md.slice(0, firstHeading).trim();
const rest = md.slice(firstHeading);

const sections: Section[] = [];
const marked = new Marked({
	gfm: true,
	renderer: {
		heading({ tokens, depth }: Tokens.Heading): string {
			const text = this.parser.parseInline(tokens);
			const plain = text.replace(/<[^>]+>/g, '');
			const id = claim(slug(plain));
			if (depth === 1) sections.push({ id, title: plain, heads: [], body: '' });
			else if (depth === 2 || depth === 3) sections.at(-1)?.heads.push({ id, text: plain, depth });
			const level = Math.min(depth + 1, 6);
			return `<h${level} id="${id}"><a class="anchor" href="#${id}">${text}</a></h${level}>\n`;
		},
		link({ href, tokens }: Tokens.Link): string {
			const text = this.parser.parseInline(tokens);
			// "#Aliases" (as Inkdrop writes them) → the heading's id on this page.
			const to = href.startsWith('#') ? `#${slug(href.slice(1))}` : href;
			const external = /^https?:/.test(to);
			return `<a href="${esc(to)}"${external ? ' target="_blank" rel="noopener"' : ''}>${text}</a>`;
		},
	},
});

const STORY_HTML = `<section class="story" id="story" data-stage="0" aria-label="From a messy roster to a network">
  <div class="story-bar">
    <span class="story-steps" role="group" aria-label="Steps">
      <button type="button" data-stage-btn="0"><b>1</b> Before</button>
      <button type="button" data-stage-btn="1"><b>2</b> After</button>
    </span>
    <button type="button" class="story-play" id="story-play" aria-label="Pause">❚❚</button>
  </div>
  <div class="story-stage">
    <div class="story-table"><table id="story-table"></table></div>
    <div class="story-graph"><svg id="story-graph" role="img" aria-label="Providers, practice locations and billing entities, linked"></svg></div>
  </div>
</section>`;

const icon = {
	play: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M5 3.5v9l7-4.5z" stroke-linejoin="round"/></svg>',
	shuffle: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4.5h2.5c3 0 4 7 7 7H14M12 9.5l2 2-2 2M2 11.5h2.5c1.2 0 2-1 2.7-2.3M9.3 6.8c.7-1.3 1.5-2.3 2.7-2.3H14M12 2.5l2 2-2 2"/></svg>',
	repo: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M6 12.5c-3 1-3-1.5-4.5-2M10 14.5v-2.3c0-.7.1-1.2-.4-1.7 2.2-.3 4.4-1 4.4-4.6 0-1-.4-1.8-1-2.5.1-.4.4-1.4-.1-2.6 0 0-.8-.3-2.7 1a9 9 0 0 0-4.6 0C3.7.5 2.9.8 2.9.8c-.5 1.2-.2 2.2-.1 2.6-.6.7-1 1.5-1 2.5 0 3.6 2.2 4.3 4.4 4.6-.5.4-.5 1-.4 1.7v2.3"/></svg>',
};

function shell(sections: Section[], body: string): string {
	// Each section, with its ## and ### headings under it; only the section in view is open (see the script below).
	const nav = sections.map((p) => {
		const sub = p.heads.length ? `<div class="sub">${p.heads.map((h) => `<a class="l${h.depth}" href="#${h.id}">${h.text}</a>`).join('')}</div>` : '';
		return `<div class="group"><a class="page" href="#${p.id}">${esc(p.title)}</a>${sub}</div>`;
	}).join('\n      ');
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Roster Mapper</title>
<meta name="description" content="Map any healthcare provider roster file (xlsx, xls, csv) to a canonical schema, in your browser. Try it on sample rosters.">
<meta name="color-scheme" content="dark">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%231c1c1c'/%3E%3Cpath d='M8 10h16M8 16h16M8 22h10' stroke='%23f0782c' stroke-width='3' stroke-linecap='round'/%3E%3C/svg%3E">
<link rel="stylesheet" href="style.css">
</head>
<body>
<aside class="side">
  <a class="brand" href="#top">Roster Mapper</a>
  <div class="quick">
    <a href="playground/">${icon.play} Playground</a>
    <a href="${REPO}" target="_blank" rel="noopener">${icon.repo} GitHub</a>
  </div>
  <details class="menu"><summary>Menu</summary></details>
  <nav aria-label="Sections">
      ${nav}
  </nav>
</aside>
<main id="top">
<article class="doc">
${body}
<footer class="foot">Roster Mapper ${esc(version)} · MIT · <a href="${REPO}" target="_blank" rel="noopener">Source on GitHub</a> · Made by the team at <a href="https://costpluswellness.com" target="_blank" rel="noopener">Cost Plus Wellness</a></footer>
</article>
</main>
<script>
  // Mark the heading in view in the sidebar, and open only its section.
  const links = [...document.querySelectorAll('.side nav a')];
  const targets = links.map((a) => document.getElementById(a.hash.slice(1))).filter(Boolean);
  // A click opens the clicked heading's section at once (the last sections can't scroll to the top).
  let clicked = null, until = 0;
  const mark = () => {
    if (clicked && Date.now() < until) return show(clicked);
    let on = targets[0];
    for (const t of targets) if (t.getBoundingClientRect().top < 120) on = t;
    show(links.find((a) => on && a.hash === '#' + on.id));
  };
  const show = (active) => {
    links.forEach((a) => a.classList.toggle('active', a === active));
    document.querySelectorAll('.side nav .group').forEach((g) => g.classList.toggle('open', !!active && g.contains(active)));
  };
  links.forEach((a) => a.addEventListener('click', () => { clicked = a; until = Date.now() + 800; show(a); }));
  addEventListener('wheel', () => { until = 0; }, { passive: true });
  addEventListener('touchmove', () => { until = 0; }, { passive: true });
  addEventListener('scroll', mark, { passive: true }); mark();
  links.forEach((a) => a.addEventListener('click', () => document.querySelector('.menu')?.removeAttribute('open')));
</script>
</body>
</html>
`;
}

// ─── Home ───────────────────────────────────────────────────
// The story: a few rows of the messiest sample, cleaned, then as a network.
const STORY_FILE = 'hand-edited.csv';
const storyData = JSON.stringify(await buildStory(root, STORY_FILE)).replace(/</g, '\\u003c');
const STORY_JS = readFileSync(new URL('demo/site/story.js', root), 'utf8');

// The hero: the intro's first paragraph is the lede; its links to playground/ become the button.
const introParas = intro.split(/\n{2,}/);
const lede = introParas.find((p) => !/^\[.*\]\(playground\/?\)$/.test(p.trim())) ?? '';
const tryIt = introParas.map((p) => /^\[(.*)\]\(playground\/?\)$/.exec(p.trim())).find(Boolean);
const hero = `<section class="hero">
<h1>Roster Mapper</h1>
<p class="lede">${marked.parseInline(lede) as string}</p>
<div class="actions">
  <a class="btn primary" href="playground/">${icon.play} ${esc(tryIt?.[1] ?? 'Open the Playground')}</a>
</div>
</section>`;

const story = `${STORY_HTML}
<script type="application/json" id="story-data">${storyData}</script>
<script>${STORY_JS}</script>`;
const body = (marked.parse(rest) as string).replace(`<p>${STORY_MARK}</p>`, story);
if (!body.includes('id="story"')) throw new Error('home.md has no `<--- gif 1` line for the story');

writeFileSync(new URL('index.html', out), shell(sections, linkSources(hero + '\n' + body)));
console.log(`Wrote ${out.pathname}: one page, ${samples.length} sample rosters, the playground.`);
