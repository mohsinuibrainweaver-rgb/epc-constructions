# Folders in Files: working notes

Asked for: create folders in Files, open one, and drag files onto a folder (5-10 at once) or into it so they end up inside.
Rule from the user: test end to end on mobile and desktop first; do not implement blindly.

## Decisions
- One level of folders. A file is in at most one folder (`folderId`; `null` = moved back out, absent = never in one).
- Only uploaded files (photos and documents) go in folders. Receipts attached to payments stay with their payment.
- Deleting a folder never deletes files: they return to the main list; Undo puts them back.
- Folder names are unique per project, ignoring letters' case. A deleted folder frees its name.
- Sync: new `folders` table (optional on the sync side) and a `folder_id` column on `project_files`. The column is only sent
  when a file has been in a folder, so servers without the migration keep working until a file is put in a folder.
- SQL to run on Supabase: see the end of `supabase/schema.sql` (folders section). Safe to run again.

## Use cases (UC1-UC12 are listed at the top of `scripts/folders-test.ts`)
Data rules are checked by `npx vite-node scripts/folders-test.ts`; screens are walked through in the browser on a desktop
width and a phone width.

## How it works
- Folders show as cards above the photos in All files; tap one to open it (`/files?folder=<id>`, so Back and refresh work).
- Inside a folder: breadcrumb "All files > Name", Rename folder, Delete folder, Add files (saves into the folder), and a drop on the page goes into the folder.
- Desktop: drag files from the computer onto a folder card (opens the add dialog with "saved in the folder X"), or drag a photo or document
  already on the page onto a folder card (moves it; takes the whole selection along if it is part of one).
- Phone and desktop: Select files, tick some, "Move to folder", pick a folder (or "New folder" from the sheet).
- Receipts that belong to payments are not movable and only show in All files.

## Needs the database updated
Run the whole `supabase/schema.sql` in the Supabase SQL Editor (it is safe to run again). It adds the `folders` table and `project_files.folder_id`
(and also the `material_usage` table, which is missing today). Until then the app works on the device, and folders are not shared between phones.

## Checked
- `npx vite-node scripts/folders-test.ts` (UC1-UC5, UC12): all pass.
- Browser, desktop: create (blank and duplicate refused), drop 6 files on a folder card, drop on the page inside a folder, select and move,
  move back out, drag a photo onto a folder, delete with Undo, rename (duplicate refused), 404 on the missing server table does not break anything.
- Browser, phone width (375): folder cards 72px high, move sheet rows 48px, no sideways scroll, create from the move sheet, rename.
- The test rows were kept off the server (requests blocked) and removed from the device afterwards.

## Not checked
- A real finger drag on a touch screen (phones use Select + Move), a real mouse drag with files from Finder (simulated with the same events),
  Urdu right-to-left layout, two phones syncing (needs the SQL above).
