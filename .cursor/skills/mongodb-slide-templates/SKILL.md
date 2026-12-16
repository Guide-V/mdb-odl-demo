---
name: mongodb-slide-templates
description: Use when asked to create a presentation, slides, a deck, or a pitch in MongoDB style (Google Slides, pptx, or HTML): MongoDB speaker template palette (Slate, Evergreen, Cream, Spring Green, per-slide accents), Special Gothic Condensed headlines, stripe/chevron/grid-arc motifs, footer spec, and a layout catalog (cover, title, stats, chapter break, charts, tables, dot matrix).
---

# MongoDB slide templates

Build decks that look like the official MongoDB speaker presentation template: big condensed uppercase headlines, lots of whitespace, one accent per slide, and angled stripe or chevron art. All geometry below is for a 1920x1080 (16:9) canvas. Scale proportionally for Google Slides (13.333in x 7.5in) or pptx. Use the same tokens for HTML.

## Palette

Two columns of hex. **Canonical** is the official brand hex. **Template** is the shade sampled from the template's rendered slides (may be shifted slightly by color management). Use canonical for text, thin rules, small marks, and any brand-compliance context. Use the template shade for full-bleed backgrounds, large fills and stripe art, where it looks closer to the reference and is easier on the eye than pure #00ED64.

| Token | Canonical | Template | Role |
|---|---|---|---|
| Slate | #001E2B | #081D2A | Default dark background, text on light |
| Evergreen | #023430 | #133330 | Second dark background, stripe art base, subdued panels |
| Cream | n/a (new) | #FDFEEE | Default light background. Warmer than the old Off White #FAFBFC. Use #FDFEEE, never pure white, as a slide background |
| Spring Green | #00ED64 | #6CEA75 | Primary accent and green background. Title on slate, positive movement |
| Mid Green | n/a | #53B56A | Stripe art middle band, secondary series |
| Forest | n/a | #2B664C | Stripe art first band, dividers on dark |
| Chartreuse | #B1FF05 | #C2FD51 | Stripe art peak, single hero number or phrase. Never competes with Spring Green as a text accent in one slide |
| White | #FFFFFF | #FFFFFF | Text on Slate or Evergreen |
| Grey | n/a | #757775 | Body and footer text on Cream only. On dark, use white at 60 percent opacity instead |

**Per-slide accent options** (pick exactly one per slide). These are sampled from the template, not official brand values. MongoDB's public guidance (LeafyGreen palette) lists only purple #B45AF2, yellow #FFC010, and blue #016BF8 as approximate matches, and has no orchid or pink. Treat the sampled hexes as canonical for these slides.

| Accent | Hex | Old skill name | Best for |
|---|---|---|---|
| Violet | #725DEF | Purple | Data viz, growth stats, tables, dot matrices |
| Amber | #F3B13D | Chrome Yellow | Chapter breaks, warnings, highlights |
| Cyan | #57BFE7 | Sky | Infrastructure, performance, links |
| Orchid | #CA61E3 | Cosmic Pink | Search and AI topics |
| Orange-red | #EC5D2A | Deep Orange | Urgency, security, chapter breaks |
| Pink | #DD307D | Pink | Community, events, chapter breaks |

Green (Spring Green) is also a valid accent. Assign each accent to one category and keep it for the whole deck.

## Typography

- Headlines, eyebrows, big numbers, footers: **Special Gothic Condensed** (Google Fonts name: "Special Gothic Condensed One"), uppercase, tight leading (0.92 to 1.0), letter spacing 0 to 0.02em. Fallbacks in order: Bebas Neue, Oswald (600).
- Body, captions, table text: **Euclid Circular A**, then Inter, then Lato. Sentence case, weight 400 to 500, line height 1.35 to 1.5.
- Size scale (px at 1920 wide): chapter number or hero 360 to 420, cover title 180 to 220, section title 150 to 190, big stat 240 to 280, statement or callout 100 to 120, headline 72 to 96, eyebrow 32 to 40, subheadline 40 to 44 (body font, bold), body 30 to 34, footer 18 to 20.
- Never go below 28px for body on a content slide. Use fewer words, not smaller type.

## Background modes

Pick one per slide.

1. **Slate** (default): #081D2A background, white body, green or accent headline. Evergreen #133330 may replace it for covers and panels.
2. **Green**: #6CEA75 full bleed, Slate text and Slate headline. Used for title variants and split headlines.
3. **Cream**: #FDFEEE background, Slate headline and body, grey #757775 for footer. Green is not used for text on cream. Use violet, evergreen, or Slate for emphasis.
4. **Solid color** (chapter breaks only): Slate, Amber, Orange-red, Pink, Orchid, Violet, Cyan, Spring Green, or Evergreen, full bleed with white or Slate text (see contrast rules).

Pairing rule: green on slate, or slate on green and cream. Title text is green on slate, slate on green or cream.

## Motifs

Use sparingly; each slide gets at most one motif and it never sits under body text.

- **Angled stripes** (cover, speaker title, statement): 6 to 9 parallel bands, each 70 to 110px wide, slanted about 25 degrees off vertical (leaning right at the top), no gaps larger than 8px. Color sequence from edge to centre: Evergreen, Forest, Mid Green, Spring Green, Chartreuse. On the cover they fill the right 35 to 40 percent. On statement slides they run full width along the bottom 40 percent.
- **Chevrons** (speaker title variants, big centered title): the same bands bent into symmetric V or inverted V shapes around the vertical centre, Chartreuse at the centre.
- **Grid arcs** (centered title, split headline): thin 2px lines in the accent at 15 to 25 percent opacity: 6 to 10 concentric ellipses or perspective arcs rising from the bottom, crossed by 8 to 12 curved verticals converging on a point below the slide. No fill. Text sits over them.

## Footer (every content slide, not on covers or chapter breaks)

- Left, x=96, baseline at y=1010: MongoDB leaf mark (about 28px tall), then 16px gap, then a confidentiality line in the condensed face, uppercase, 18px, letter spacing 0.08em. Example text: "MONGODB CONFIDENTIAL. DO NOT DISTRIBUTE." Match the real text to the user's policy.
- Right, x=1824 right aligned: page number, same style.
- Color: grey #757775 on cream; white at 60 percent on slate or evergreen; Slate at 70 percent on green.
- Always use the official MongoDB leaf asset when available. If not, a placeholder leaf must be flagged to the user.
- Margins: 96px left and right, 80px top, 72px bottom. Keep at least 40 percent of the slide empty.

## Layout catalog

Template slide numbers in brackets. Choose by purpose.

| Layout | When | Key geometry |
|---|---|---|
| Cover [1] | Opening | Evergreen or slate. Title white, 180 to 220px, uppercase, top-left at (96, 120), up to 3 lines. A green note box (about 520x120, Slate text) under the title. Stripe art on the right 38 percent |
| Title, centered [2 to 5] | Section or topic intro | Eyebrow (36px, accent), 2-line title (170px), subtitle (36px body font) centered on slate, green, or grid arcs on slate |
| Title, left [6 to 8] | Same, calmer | Same type, left aligned at x=96, vertically centered. Slate, green, or cream |
| Speaker title [9 to 12] | Talks | Eyebrow, title, circle headshot placeholder (200px) with name (bold) and role at bottom-left (96, 760), stripe or chevron art on the right. Slate or cream |
| Statement [29] | Single claim | Body text 100px top-left, max 3 lines. Stripes full width along the bottom 40 percent |
| Big centered title [30] | Dramatic close or pivot | One title 220px centered on symmetric chevrons, Chartreuse at centre |
| 3-column big-number stats [31 to 40] | Proof points | Headline top-left (small condensed uppercase, 44px). Three columns at x=96, 704, 1312, each 512 wide: number 260px in the accent, 2px rule, bold subheadline 40px, body 30px. One accent per slide. Slate or cream |
| Stat rows [61] | 3 stats with explanation | Headline in the left 35 percent, three stacked rows on the right: accent % 120px, subheadline, text |
| Numbered columns [62 to 68] | Steps or pillars | Big numerals 1, 2, 3 at 240px with rules, subheadlines, body. Variant: cream top band (about 35 percent) with a centered headline over a slate lower half with vertical dividers |
| 3-column bullets [69, 70] | Capabilities | Intro paragraph then three columns of 3 to 5 bullets with subheadlines |
| Large text callout [71, 72] | Quote or key message | Accent-colored condensed paragraph, 100 to 120px, right of centre (x about 640 to 1824) on slate |
| Chapter break [85 to 93] | Agenda section changes | Full-bleed solid color. "01" at roughly 400px over "CHAPTER BREAK" at 200px, white (Slate on Amber, Cyan, Spring Green), top-left. Nothing else |
| Split headline [94 to 96] | Two-part message | Two-line headline top-left and two-line headline bottom-right, on green or slate with grid arcs. The second part can take an accent (Amber) |
| Bar chart [161, 162] | Comparisons | Centered headline, green plus violet series, caption below. Axis and labels in body font |
| Comparison table [163, 164] | Feature or option compare | Columns with violet link-style labels and green up-arrow indicators |
| 4-column growth stats [165, 166] | Growth | Four columns with vertical dividers, violet values 200px |
| Staircase growth chart [167, 168] | Milestones | Bold sentence headline (84px) top-left. 5 stepped boxes rising left to right with values, green top border or arrow on each step. Cream or slate |
| Capability dot matrix [169, 170] | Product by use-case coverage | Legend box top-left. Rows by columns grid of violet dots: filled = always, ring = sometimes, empty = not needed. Row labels left, column headers top |
| Label grid table [171, 172] | Grouped lists | Two column groups of boxed cells. One group is highlighted in bright green with Slate text |

## Accent and contrast rules

- One accent per slide, plus Slate/Evergreen/Cream and white. Footer and rules do not count.
- Body text: white on Slate or Evergreen, Slate on Cream, Slate on Spring Green, Slate on Chartreuse. Never grey on Slate for body.
- Measured contrast against Slate #081D2A: Chartreuse 14:1, Spring Green 11:1, Amber 9:1, Cyan 8:1, Orchid 5.2:1, Orange-red 5.1:1, Pink 3.9:1, Violet 3.7:1. Anything under 4.5:1 (Pink, Violet) is for large text (48px or more) and graphics only, never small body text.
- On Cream, accent text only works for Violet (4.5:1, large text) and Pink (4.3:1, large text only). Amber, Cyan, Orchid, Orange-red, Spring Green, and Chartreuse fail as text on Cream (1.2 to 3.3:1). Use them as fills or shapes there, and keep text Slate or Evergreen.
- Footer grey #757775 on Cream is 4.4:1: acceptable for the tiny footer only, never body.
- On Amber, Cyan, and Spring Green solid backgrounds, use Slate text. On Slate, Violet, Orange-red, Pink, Orchid, and Evergreen backgrounds, use white.
- Do not use color as the only signal: add labels, icons, or data labels. Dot matrix needs a legend.
- No drop shadows, no photographic backgrounds, no gradients other than the stripe band sequence.
- Charts: neutral base, the focal series in green, the second series in violet. Extra series use other accents sparingly.

## Build notes

- Google Slides, pptx: set theme colors to the table, set theme fonts to the headline and body fonts, and build the layouts above as master layouts. Bundle fonts or ask the user to install them.
- HTML: 1920x1080 sections with CSS variables for the tokens. Render with headless Chromium for PNG checks.
- Stripes and arcs are vector shapes (SVG or freeform), not images.

## Quality check

Before finalizing, confirm: one accent per slide; the background mode and text color pair per the rules; the footer on every content slide; 96px margins; headlines are uppercase condensed; no number is presented as real unless sourced (label examples as "Example"); and the deck has a visible stripe or chevron motif only on cover, title, statement, or speaker slides.
