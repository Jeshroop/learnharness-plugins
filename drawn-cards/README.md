# Drawn Cards

A LearnHarness plugin for flashcards you make yourself. The tutor picks what deserves a card; you draw it in
Obsidian Excalidraw, in your own way; later you review it by saying the answer aloud, then seeing your drawing and
the mark points it should hit.

## What it does

- **The tutor proposes cards.** In a teaching chat, the tutor calls `propose_card` when a term or definition is
  worth recalling exactly. The card in chat shows the prompt and where its wording came from ("unchecked wording"
  unless the tutor took it from a mark scheme you supplied), with **Open in Obsidian** and **Done**.
- **You draw it.** Each card is an ordinary `.excalidraw.md` file in your vault's card folder. It starts with only
  the prompt, the specification point and a source link; the definition and the drawing are yours. The mark points
  sit in the file's frontmatter (`card-points`) in mark-scheme wording, with `/` between accepted alternatives.
  The tutor says nothing while you draw.
- **Done.** Marks the card ready for review and lists the mark-scheme terms your card doesn't use yet. Tell the
  tutor you're done and it calls `check_card` to go through the wording: your words beside the terms examiners
  credit.
- **Review** (Cards view in the sidebar). Say the answer aloud (or type it). Then you see what you said, your
  drawing, and each mark point ticked or crossed. The ticks suggest a rating; you choose Again, Hard, Good or Easy
  (keys 1–4).
- **Scheduling.** FSRS ([ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs), default parameters) brings
  each card back about when you'd forget it; the desired retention is a setting (0.70–0.97, default 0.90). Within a
  session, a missed card comes back two cards later until you recall it once.

## Speech

The plugin sends your recording (16 kHz mono 16-bit PCM) to a whole-take speech-to-text server **on this
machine**: `POST <transcriber URL>` with `application/octet-stream`, answering `{"text": "..."}`, plus
`GET /health`. Only loopback addresses are accepted. If the server isn't running and a launch command is set, the
plugin starts it once. Without one, type your answers.

## Settings

Obsidian vault (full path), card folder (inside the vault, default `Flashcards/Computer Science`), desired
retention, transcriber URL (default `http://127.0.0.1:8041/transcribe`), transcriber launch command.

## Status

Early. Card files, matching, scheduling, transcription and the backend are covered by tests; the tutor tools have
not yet run in a real teaching chat.

## Install

See the [repository README](../README.md#install-a-plugin). Needs the Obsidian Excalidraw plugin in your vault.

## What it stores

- Card files in your vault's card folder. The plugin creates them and changes only their `card-status` line; it
  never deletes them.
- `<plugins folder>/drawn-cards/data/`: `settings.json`, `schedules.json` (each card's FSRS state) and
  `reviews.jsonl` (every review: rating, what you said, which points it hit, and the schedule before and after —
  kept in full so the scheduler can later be tuned to you).

Audio goes only to the transcriber you set on this machine; the plugin sends nothing anywhere else.

## Licence

AGPL-3.0 — see [LICENSE](LICENSE).
