# Papertrail — paper reading workspace

A responsive research dashboard for **machine learning, computer architecture, memory systems, in-memory computing, compilers, and pre/post-training**. Built with React + Vite; deployable under a GitHub Pages repository path.

## Run locally

Requires Node.js 22 or newer.

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. No credentials are needed for local mode. Example papers and example summaries are clearly labeled and can be removed in **Settings & imports → Remove examples**.

```sh
npm test
npm run build
npm run preview
```

## Features

- Tile library with full-text metadata/notes search, topic and status filters, and title/date sorting.
- Add/edit paper metadata, reading status, a short takeaway, methods, findings, limitations, next steps, and reading notes.
- Upload a PDF first to autofill title, authors, publication year, venue, DOI/arXiv link, and abstract when detectable. PDF.js reads embedded metadata and the first two pages locally in your browser. Review the suggestions before saving; existing entries and manual corrections are preserved. Scanned PDFs require manual entry (no OCR). Inline author affiliations (including ACM-style bylines) are separated from author names; unlabeled opening abstracts are detected when supported by the page layout. Draft placeholder DOIs are ignored.
- Attach, replace, reopen, and delete annotated PDFs up to 25 MB. Local PDFs use IndexedDB; local metadata uses localStorage.
- Topic suggestions grounded in the existing **read** papers. Suggestions are editable and require acceptance. See [detect_paper_words.md](detect_paper_words.md).
- **Discover:** pick a paper (partial-word search) to see similar papers in your library (abstract similarity, with match % and shared terms) and published work from [OpenAlex](https://openalex.org): papers like it (searched by its title and keyword tags, re-ranked by abstract similarity), the papers that **cite** it, and its **references**. Papers already in your library are hidden; Crossref is the fallback. Only the title, tags, and DOI are sent, never notes. Add any result to the reading list with its abstract pre-filled.
- Monthly reading goals, optional topic focus, completion tracking, and library-based planning suggestions.
- Sign in with Google (via Supabase) and logout when configured; no separate password. Cloud libraries start empty and stay separate from the local example workspace.
- **Projects** (no account needed): start a research project from a template (research paper, course project, literature survey, or blank) that sets up its workflow of stages and tasks; tick tasks and move the current stage; link papers from your library and resources such as a Google Slides deck (with an inline preview when the deck is shared), Docs, Overleaf, GitHub, or Colab; and take dated **snapshots** that record the stage and progress at that moment with a templated write-up (summary, progress, results, blockers, next steps) and links such as that week's slides. Projects start private and are saved with your library. **Share with friends** (signed in) moves a project to Supabase, where the owner adds friends from a searchable pop-up and every member can edit it; saves are versioned, so if two people edit at once the app reloads the newer version and re-applies your change. Shared projects list papers by reference, so members see papers they don't own and can add them to their own library.
- **Groups** (requires sign-in): every account gets a unique user ID (like `@ada_4821`, shown and changeable on the **Friends** page); add friends by user ID or email (they accept your request). You can't unfriend someone while you're both in a group; leave the group or remove them from it first. New requests show a red badge on **Friends**, a bell in the top bar, and a pop-up (checked on load, every 30 seconds while the tab is open, and when you return to it). The **Account** dialog (click your name at the bottom of the sidebar) shows your photo, email, user ID, sign-in method, and a summary of your workspace. On the **Groups** page, pick a group from the list on the left to open it on the right; groups have **admin** and **member** roles: the creator is the owner and always an admin; admins add friends, remove members, promote members to admin, and can take down any shared version; only the owner removes or demotes admins and deletes the group; members share papers and can leave. Share papers into a group with the **+** button (from your library, or a new paper) or from a paper's **Share with a group** button. Each shared paper is a tile; every person who shared it appears as a round avatar you can click to read their version, and the avatars scroll sideways. At most **10 people can share the same paper in a group**; a group can hold any number of papers. When you share, a pop-up checklist lets you include your **annotated PDF**, **personal notes**, and **star ratings** (all ticked by default) along with the title, links, status, takeaway, abstract, topics, and summary sections; later edits update the shared copy. Group members can open a shared PDF only while it is shared with their group. Each group tile shows the group's average rating per topic across everyone who shared ratings. Papers shared before this choice existed now share everything.
- Export metadata, notes, and goals as JSON. PDF bytes are not included; retain original PDFs separately. JSON restore is not currently implemented.
- Assistant guidance in [agent.md](agent.md). This is an instruction file, not a running scheduled agent.

The current takeaway helper copies the first two sentences of your notes. It is explicitly labeled as an excerpt, **not an AI-generated summary**. PDF OCR, handwriting transcription, semantic embeddings, LLM summarization, and direct Notability account sync are not implemented. No API key is needed for the local workflow or Crossref search.

## Enable real accounts and private cloud storage

GitHub Pages serves static files; it cannot itself run authentication or store uploaded private PDFs. This app uses Supabase for those services.

1. Create a Supabase project and run [supabase/schema.sql](supabase/schema.sql) once in its SQL editor. It creates a per-user library table, row-level access policies, and a private `papers` storage bucket limited to PDFs up to 25 MB.
   Then run [supabase/ratings.sql](supabase/ratings.sql) and [supabase/groups.sql](supabase/groups.sql) the same way (both are safe to re-run). `groups.sql` adds friends, reading groups, and shared papers; its rules (friends first, admin and member roles, members-only access, the 10-person limit per paper) are enforced by the database, not just the app.
2. Enable Google sign-in:
   - In [Google Cloud Console](https://console.cloud.google.com/apis/credentials), configure the OAuth consent screen, then create an **OAuth client ID** of type *Web application*. Under **Authorized redirect URIs** add `https://<your-project-ref>.supabase.co/auth/v1/callback` (shown on Supabase's Google provider page).
   - In Supabase → **Authentication → Providers → Google**, turn it on and paste the client ID and client secret.
   - In Supabase → **Authentication → URL Configuration**, set **Site URL** to the deployed app URL and add the deployed URL and `http://127.0.0.1:5173/` to **Redirect URLs**.
   - Optionally turn off the Email provider, since the app no longer shows a password form. Supabase links a Google login to an existing account with the same verified email, so earlier email/password users keep their library.
3. Copy `.env.example` to `.env.local`. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to the project URL and **publishable / anon** key. Never use a secret or service-role key in the frontend.
4. Restart Vite and choose **Continue with Google**. Account libraries are distinct from local data; local papers are not silently uploaded.
5. For production, add the same two values as GitHub repository **Actions variables**, then rebuild/deploy.

The application stores one JSON library document per account. Concurrent edits from different tabs/devices use last-write-wins behavior; avoid editing the same account simultaneously. Live Supabase authentication and row-level policies need verification against your configured project before relying on the deployment for private research.

Suggested project verification: sign in with two different Google accounts; save a paper and upload a PDF as user A; ensure user B cannot query A's library, read A's file path, create a signed URL for it, or upload into A's folder. Logged-out visitors must not read either library.

## Mind map

**Mind map** draws your library's topics as circles linked by the papers they share, using a small physics simulation (`src/mindmap-core.js`, no extra libraries). Drag circles, hover for neighbors, click to open a topic in the library, or turn on **Show papers**. Motion stops with **Hold still**, and is off by default when the system asks for reduced motion.

## Friend profiles, people search, and themes

Click a friend's name on the Friends page to see their reading profile: counts (papers, read, reading, to read, read this month), a reading streak, top topics, topics in common, how long you've been friends, and a fun fact. `friend_profile` in `supabase/groups.sql` computes it from the friend's library on request and returns counts and topic names only, never titles, notes, or PDFs. Only accepted friends can call it (not pending requests or people who only share a group or project), and anyone can hide theirs with **Show my reading stats to friends**.

**Find people** searches user IDs and names as you type (2+ letters, at most 8 results) through `search_profiles`, which returns name, photo, and user ID, never emails. This means any signed-in person can find any account by name or user ID, as on GitHub. A full email address still sends a request directly.

The sun/moon button in the top bar switches between dark and light mode; the choice is kept in this browser, and papertrail starts dark.

## Meeting times and reminders

Groups (set by admins in **Group info**) and projects (set by the owner) can have an optional meeting time: weekly on a day, or once on a date, with a length, time zone, optional meeting link, and note. Everyone sees it in their own time zone next to an analog clock, can **Join** or **Add to calendar** (an `.ics` file that repeats weekly and has a 15-minute alarm), and gets an in-app reminder 15 minutes before while papertrail is open (plus desktop notifications if they allow them). Group meeting times are validated in `supabase/groups.sql`; project meeting times are saved with the project.

## Email invites

Friends, group admins, and project owners can **Invite by email**. An invite works once, for 7 days, only for the invited address, and accepting it also makes the two people friends (rules in `supabase/groups.sql`; at most 20 invites per person per day). Without the steps below, invites still work: the app offers **Copy invite link** and **Open in email app** instead of sending the email itself.

To send the email automatically from `pleasejoin@papertrail.blog`:

1. Create a [Resend](https://resend.com) account, add the domain `papertrail.blog`, and copy the DNS records Resend shows into your DNS provider (Hostinger). Wait until Resend marks the domain verified. Create an API key.
2. In Supabase → **Edge Functions**, deploy `supabase/functions/send-invite` (it imports `supabase/functions/_shared/invite-email.js`). With the Supabase CLI, linked to the project, that is the `functions deploy` command; check `supabase functions deploy --help` for the current flags.
3. In Supabase → **Edge Functions → Secrets**, set `RESEND_API_KEY` to the Resend key and `SITE_URL` to `https://papertrail.blog`. Optionally set `INVITE_FROM` (default `papertrail <pleasejoin@papertrail.blog>`).
4. Make sure `https://papertrail.blog/` is in Supabase → Authentication → URL Configuration → Redirect URLs, so invitees return to the site after signing in.

The function builds invite links only from `SITE_URL`, re-checks that the caller owns a live invite, escapes all names in the email, and refuses to resend the same invite within 10 minutes.

## Publish on GitHub Pages

The included [.github/workflows/deploy.yml](.github/workflows/deploy.yml) builds, runs unit tests, and deploys on pushes to `main` or manual dispatch.

1. In this repository's GitHub **Settings → Pages**, choose **GitHub Actions** as the source.
2. If you want cloud accounts, add the two Supabase variables under **Settings → Secrets and variables → Actions → Variables** before deploying. Without them, the build supports local mode and explains the account setup requirement.
3. Commit and push the changes to `main`. Watch the **Deploy Papertrail to GitHub Pages** workflow.
4. Once deployment succeeds, the expected URL for this repository is:
   `https://sankalp22863.github.io/paper-reading-summarizer/`
5. Link that URL from your personal site. Relative asset paths support project-site hosting. The application uses internal state rather than server-dependent routes.

The static app is publicly accessible, but signed-in libraries and PDFs remain private through Supabase policies. Visitors without a cloud login get their own browser-local example workspace; this is not a public view of the owner's library. Do not commit research PDFs, exported private notes, or `.env.local`.

If the GitHub CLI reports an expired token, run `gh auth login -h github.com` before using CLI deployment commands. The workflow does not publish until the changes are pushed and Pages is enabled.

## Import from Notability

Use **Share / Export → PDF** in Notability, then attach that file in Papertrail's Add/Edit paper dialog. You can also enable **Connected Services → Auto-Backup / Third-Party Backup**, choose a provider, and select PDF as the backup format, then upload a downloaded backup.

Notability documents PDF backups to Box, Dropbox, Google Drive, OneDrive, and WebDAV. It describes this as one-way backup. The app does not authenticate to Notability or watch a backup folder. The uploaded PDF is preserved unchanged; audio/bookmarks may not be included in Notability's PDF export. Handwritten annotations remain visible in the file but are not turned into summary text.

## Tests

`npm test` exercises PDF metadata inference, preservation of user edits, group evidence, cold-start behavior, self-exclusion, paper connections, monthly goal counting, safe links, and excerpt behavior. `npm run test:rls` checks the Supabase row-level security rules (including friends, groups, and the 10-person share limit) against a throwaway local Postgres. `npm run test:e2e` checks PDF autofill and fallback behavior, manual overrides, saved abstracts, the local UI, uploads/persistence, reading goals, and responsive layout using Playwright. Install its Chromium browser with `npx playwright install chromium`, or set `PLAYWRIGHT_CHROME_PATH` to a local Chrome executable. The production build is served for browser tests.

The session-focus regression uses an isolated mocked Supabase account, so it is skipped in the default local-mode suite. To run it (with `PLAYWRIGHT_CHROME_PATH` set if using installed Chrome):

```sh
VITE_SUPABASE_URL=https://papertrail-auth-test.supabase.co VITE_SUPABASE_ANON_KEY=sb_publishable_test npm run build
AUTH_REGRESSION=1 npm run test:e2e -- tests/browser/auth-focus.spec.js tests/browser/google-sso.spec.js tests/browser/groups.spec.js
npm run build
```

This checks that returning to a tab and repeat sign-in notifications preserve the open form, notes, and selected PDF, while actual sign-out clears private state. All test account requests are intercepted; no real Supabase account is used.

## Sources

- [GitHub Pages hosting model](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)
- [Supabase signup API](https://supabase.com/docs/reference/javascript/auth-signup)
- [Supabase storage access policies](https://supabase.com/docs/guides/storage/security/access-control)
- [Notability's official backup guide](https://support.gingerlabs.com/en-us/articles/16300117-auto-backup-third-party-backup-guide)
- [Crossref REST API](https://www.crossref.org/documentation/retrieve-metadata/rest-api/)
