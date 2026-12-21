# Design language

Calm, timeless, focused. The tool should feel like a well-kept production folder, not a dashboard. Every screen has one job and one obvious next step.

## Principles

1. **One focus per screen.** Each view has a single primary action, drawn as the only filled button. Everything else is quiet.
2. **Order of operations.** Content follows the order a producer works: set up the job, bring in the team, collect briefs, collect bids, produce. Top of the page is what comes next.
3. **Group by relationship.** Things that belong together sit in one container with one heading. Unrelated things never share a box.
4. **Fold what's secondary.** Settings, history and rare actions live in accordions, closed by default. Nothing important is ever hidden.
5. **Colour means something.** Type is always ink or grey. Colour is reserved for status (a dot) and for errors. No gradients, no decoration.
6. **Room to breathe.** When in doubt, remove. Whitespace separates groups; borders only where a group needs an edge.
7. **Motion is feedback.** Motion answers an action (hover, open, success), runs under 250 ms except the one playful loop on the primary button, and switches off for people who ask their system for reduced motion.

## Tokens

All values live as CSS variables in `src/app/globals.css`. INNOCEAN's brand values replace the `--brand-*` tokens when the brand files arrive; nothing else needs to change.

| Token | Value | Use |
| --- | --- | --- |
| Type | Archivo 400/500/600 for meaning; JetBrains Mono for notation (labels, figures, dates, tags), uppercase, tracked +0.12em, never sentences | |
| Type scale | 11 / 13 / 15 / 19 / 24 / 34 px | notation / meta / body / section titles / headline / page titles |
| Weights | 400, 500, 600 | body, controls, headings |
| Spacing | 4, 8, 12, 16, 24, 32, 48 px | 8 px rhythm, 4 for fine tuning |
| Radius | none: square corners, hairlines, no shadows (CPL craft) | |
| Controls | 40 px high (44 px on phones), one height for buttons, inputs and selects | |
| Emphasis | reverse a panel to ink (next step, needs you now) | |
| Accent | `--accent`, ink for now; INNOCEAN's colour goes here | |
| Ink | `--text`, `--muted`, `--faint` | three levels of text only |
| Surfaces | `--bg`, `--surface`, `--raised`, `--border` | page, side nav and inset areas, popovers, rules |
| Status | `--good`, `--warn`, `--bad`, `--info` | dots and messages only |
| Inputs | 16 px text minimum | stops phones zooming in |

Light and dark use the same tokens; dark follows the system setting.

## Layout

- **Side nav** (left, 248 px): wordmark, then labelled groups. *Workspace* holds Jobs and New job. On a job, *This job* lists its sections in working order. The person and Sign out sit at the bottom. Every item has a 16 px icon. On phones the nav folds into a menu button.
- **Top bar**: where you are (breadcrumb) on the left, the search widget on the right.
- **Content**: one column, max 880 px, page title first, then the next step, then the working sections.

## Components

| Component | Rule |
| --- | --- |
| Primary button | One per view. Filled ink. On hover the label changes to a small win ("Lock it in") and the paper plane flies off and loops back. Reduced motion: label changes, plane stays. |
| Secondary button | Outline. For anything that isn't the main action. |
| Quiet button | Text only. Row actions such as Remove and Delete. |
| Section | A titled group with an icon, a one-line description and its content. |
| Accordion | For secondary content. Shows a title and a one-line summary when closed. |
| Next step | A single line at the top of a job that says what to do next, with one link. |
| Status | A coloured dot plus a word. The colour lives in the dot. |
| Command menu | Opens with ⌘K / Ctrl K or the search widget. Jump to a job or run a quick action. Arrow keys, Enter, Esc. |
| Empty state | Says what goes here and how to add the first one. |

## Words

Plain, short, verbs first: "Add the team", "Upload the brief". Name things the way producers do (bid, treatment, PPM), never the way the code does.

## Icons

Lucide, 16 px, 1.5 stroke, in the text colour. Icons support labels; they never replace them.
