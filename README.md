# Nook — boards, notes & projects

A visual organiser that runs in any browser and installs on a phone like an app.

- **Boards**: an infinite canvas for notes, sticky notes, to-do lists, sketches, images, links and arrows. Boards can hold other boards.
- **Projects**: tasks on a kanban board (To do / In progress / Done) or as a list, with due dates, priorities, notes and a progress ring.
- **My tasks**: every open task from every project, grouped by Overdue / Today / Next 7 days / Later.
- Project cards can sit on any board and show live progress.
- **Arrows** snap to 8 points on a card and follow it when it moves.
- **Select several cards** (Select tool, or Shift + drag) and **Group** them so they move together.
- **Team** (needs cloud sync): create a team, invite people by email, assign each person tasks. Members only see their own tasks and can tick them done; you see the date and time each one was finished. Leave Supabase's *Confirm email* on if you use teams, so nobody can claim an invite with an email they don't own.
- Search (Ctrl+K), undo/redo, dark/light theme, JSON backup export/import, works offline.

No build step and no dependencies: plain HTML, CSS and JavaScript.

## Run it on this computer

```powershell
powershell -ExecutionPolicy Bypass -File serve.ps1
```

Then open http://localhost:8080. (Opening `index.html` directly also mostly works, but offline mode and installing need the server.)

## Use it on your phone

To install it as an app, a phone needs the site served over **https**. Upload this folder to any static host (GitHub Pages, Netlify, Cloudflare Pages), open the address on the phone, then:

- **iPhone/iPad**: Safari → Share → *Add to Home Screen*
- **Android**: Chrome menu → *Install app*

To try it on a phone over Wi-Fi without installing, run `serve.ps1 -Lan` in an administrator PowerShell and open the address it prints.

## Where your data lives

Everything is saved in the browser on each device (IndexedDB), so the app works offline.

### Cloud sync (Supabase)

1. Create a free project at supabase.com.
2. In **SQL Editor**, run [`supabase/setup.sql`](supabase/setup.sql).
3. Put the project URL and anon/publishable key in [`js/config.js`](js/config.js).
4. In **Authentication → URL Configuration**, set *Site URL* to where Nook is hosted (used by the confirmation email link). Or turn off *Confirm email* under **Authentication → Sign In / Providers → Email** if it's only for you.

Then use the cloud button in the header to create an account / sign in on each device. Changes sync a moment after you make them, when the app regains focus, and every 30 seconds. If two devices changed things at the same time, both sets of changes are combined card by card. Images are uploaded to a private storage bucket only you can read.

**Settings → Export backup** saves boards and projects as JSON; images that were already uploaded to the cloud are referenced, not embedded.

## Files

| Path | What it is |
|---|---|
| `index.html` | App shell |
| `css/styles.css` | All styles (dark + light themes, mobile layout) |
| `js/core.js` | Icons, dates, helpers |
| `js/store.js` | Data model, saving, undo/redo, demo content |
| `js/config.js` | Supabase URL + key for sync |
| `js/sync.js` | Sign-in, cloud sync, merging, image upload |
| `supabase/setup.sql` | Database + storage setup to run in Supabase |
| `js/canvas.js` | Board canvas: cards, drag, zoom, pan, pinch |
| `js/sketch.js` | Sketch editor |
| `js/projects.js` | Projects, kanban, task panel, My tasks |
| `js/team.js` | Teams, invites, assigned tasks |
| `js/ui.js` | Dialogs, toasts, sheets |
| `js/app.js` | Routing, header, search, settings |
| `sw.js`, `manifest.webmanifest`, `icons/` | Offline support and install |
| `serve.ps1` | Local web server (PowerShell) |
| `tools/make-icons.ps1` | Re-generates the PNG icons |
