# Changelog

## Unreleased

- **Mind map:** a new page that shows your topics as circles (size = papers, inner arc = share read), linked by lines when papers share them (thicker = more papers). The circles drift and jiggle; drag them around, hover to light up a topic's neighbors, click to open the topic in the library. "Show papers" adds each paper as a small dot attached to its topics; "Shake it" scatters everything; "Hold still" stops the motion (and it starts still if your system asks for reduced motion).
- Friend profiles say "New friends" instead of "Friends for today".
- **Friend profiles:** click a friend's name to see their reading profile: papers, read, reading, to read, and read this month; a reading streak; top topics as bars (with topics in common with you ticked); how long you've been friends; groups you share; a playful reader rank; and a fun fact (with "Another one"). Only counts and topics are shown, never titles, notes, or PDFs. "Show my reading stats to friends" hides yours; "Preview my profile" shows what friends see.
- **Find people as you type:** the Friends page searches user IDs and names from 2 letters (like GitHub's user search) and adds, accepts, or shows "Friends" / "Requested" right in the results. A full email address still works. Search never shows or matches emails.
- **Dark and light mode:** a sun/moon button in the top bar. papertrail stays dark until you pick light, and remembers your choice on this device.

Database: re-run `supabase/groups.sql` (adds `friend_profile`, `set_stats_hidden`, `search_profiles`, and records when a friendship was accepted).

## 2.0.0 — 2026-12-02

papertrail becomes a shared research workspace: friends, reading groups, and projects on top of the private library.

- **Friends:** a unique user ID for every account; friend requests by user ID or email, with a badge, bell, and pop-up for new requests; email invites from pleasejoin@papertrail.blog.
- **Groups:** admin and member roles; share papers with a checklist (annotated PDF, personal notes, star ratings); each paper is a tile with up to 10 people's versions and the group's average ratings; a Group info pop-up; optional meeting time with an analog clock, calendar export, and reminders.
- **Projects:** templates, workflow stages and tasks, links (with Google Slides preview), dated snapshots, project tags on paper cards, meeting times, and sharing with friends — including each member's version of a paper (up to 10) and edits that never overwrite each other.
- **Library:** reading-status dropdown, project tags, and partial-word search for picking papers (Add papers, Discover).
- **Reading goals:** suggestions by abstract similarity (computed in the browser): the next paper within a goal is the unread one closest to what you've read there, "suggested to add" lists similar unread papers with a match % and shared terms, and the goal's paper picker sorts by similarity.
- **Discover:** OpenAlex search from the paper's title and keyword tags, results re-ranked by abstract similarity with match % and shared terms, Cited by and References tabs, papers already in your library hidden, Crossref fallback; library connections use abstract similarity.
- **Consistent add-papers pop-up** for groups and projects: collapsed sharing choices, partial-word search, already-added papers greyed out, "Add N papers".
- **Shared papers by person:** one card deck per person (newest paper on top, avatar at the top left), opened in a pop-up with search and a scrolling grid. "By person | All papers" tabs; each reader picks a default view in Group info (automatic = by person above 10 papers); above 25 papers a group is always by person.
- **Meeting times** show as a two-line dropdown that expands to the clock and its buttons (and opens by itself just before a meeting).
- **Group paper tiles** link to the original paper ("Original paper ↗") when the version has a link.
- **Reading goals** are tiles (month, topic, progress, due date); click one to expand its checklist. A new or edited goal opens by itself. The first 10 goals show, with a search for the rest.
- **New group** opens a pop-up: name, friends to add (searchable), your default view, and an option to set a meeting time next.
- **Deck stacks** show the count: one card for 1 paper, one card behind for 2, two behind for 3 or more; card contents sit at the top.
- **Groups on phones:** the group list and the open group are two screens, with "← All groups" to go back.
- **Long lists** show 20 papers at a time with "Showing the first 20 of N" and Show more: library, goal checklists, the goal and add-papers pickers, group papers and decks, project papers, Discover results, and the "Start from" search.
- **Groups:** "suggested to share" from your library by similarity to the group's papers; the group's + pop-up sorts by similarity.
- **Tags:** keyword tags suggested from each paper (the authors' Keywords / Index Terms first, then distinctive phrases of the title and abstract), next to the existing topic suggestions.
- **Rename:** a pencil to rename groups (admins, in Group info) and projects (owner, in Project settings and the project header).
- **Account:** Account dialog with user ID, sign-in methods, and a workspace summary; user ID and email in the sidebar.
- **Hosting:** the site moved to https://papertrail.blog.

Database: run `supabase/schema.sql`, `supabase/ratings.sql`, and `supabase/groups.sql` (all safe to re-run). Email invites use the `send-invite` Edge Function with Resend.

## 1.0.0

Private reading library: papers, notes, annotated PDFs, topic ratings, reading goals, Discover, and Google sign-in.
