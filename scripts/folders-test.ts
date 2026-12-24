// Folders in Files. Written before the feature, from the use cases below; run: npx vite-node scripts/folders-test.ts
//
// Use cases (the screen-level ones, UC6-UC12, are walked through in the browser on desktop and on a phone-sized screen):
//  UC1  Make a folder with a name; blank names and a name already used in the project are refused (letters in any case).
//  UC2  Rename a folder; same rules.
//  UC3  Add files straight into a folder (drop 5-10 files on a folder, or add while inside it): all land in it.
//  UC4  Move existing files into a folder, several at once; move them back out to the main list.
//  UC5  Delete a folder: its files are never lost, they return to the main list; undo puts them back in.
//  UC6  Desktop: drag files from the computer onto a folder card -> they go in. Drag onto the page -> normal add (main list).
//  UC7  Desktop: drag photos already on the page onto a folder card -> they move in.
//  UC8  Inside a folder: breadcrumb back to all files, add files lands here, drop on the page lands here.
//  UC9  Phone: no drag; create, open, select files then "Move to folder"; folder cards are big tap targets.
//  UC10 Counts on folder cards; empty folder says so; folders hidden while a search/phase filter hides nothing relevant.
//  UC11 Receipts attached to payments are not movable (they belong to the payment) and stay in the main list.
//  UC12 Sync: a folder and a file's folder survive the trip to the server and back; old servers without the column are not broken.
import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { db } from '../src/db/db'
import { addFiles, createFolder, deleteFolder, moveFilesToFolder, renameFolder, restoreFolder } from '../src/db/actions'
import { TABLES } from '../src/sync/mapping'

const P = 'proj-1'
const png = (n: string) => ({ blob: new Blob([n], { type: 'image/png' }), name: `${n}.png`, kind: 'photo' as const })
const meta = { date: '2026-12-20' }
const live = async (folderId?: string | null) =>
  (await db.files.where('projectId').equals(P).toArray()).filter((f) => !f.deletedAt && (folderId === undefined ? true : (f.folderId ?? null) === folderId))
const rejects = async (fn: () => Promise<unknown>, code: string) => {
  try {
    await fn()
  } catch (e) {
    assert.equal((e as Error).message, code)
    return
  }
  assert.fail(`expected ${code}`)
}

// UC1
const plans = await createFolder(P, '  Site plans ')
assert.equal((await db.folders.get(plans))?.name, 'Site plans', 'name is trimmed')
await rejects(() => createFolder(P, '   '), 'empty')
await rejects(() => createFolder(P, 'site PLANS'), 'duplicate')
const other = await createFolder('proj-2', 'Site plans') // another project may reuse the name
assert.ok(other)

// UC2
const slabs = await createFolder(P, 'Slab photos')
await renameFolder(slabs, 'Slab and roof')
assert.equal((await db.folders.get(slabs))?.name, 'Slab and roof')
await rejects(() => renameFolder(slabs, 'site plans'), 'duplicate')
await renameFolder(slabs, 'SLAB AND ROOF') // renaming to its own name in other letters is allowed
await rejects(() => renameFolder(slabs, ''), 'empty')

// UC3: ten files dropped on a folder
await addFiles(P, Array.from({ length: 10 }, (_, i) => png(`drop${i}`)), meta, plans)
assert.equal((await live(plans)).length, 10)
assert.equal((await live(null)).length, 0, 'none left in the main list')
await rejects(() => addFiles(P, [png('x')], meta, 'no-such-folder'), 'missing')

// UC4
await addFiles(P, [png('a'), png('b'), png('c')], meta)
const main = await live(null)
assert.equal(main.length, 3)
await moveFilesToFolder([main[0].id, main[1].id], slabs)
assert.equal((await live(slabs)).length, 2)
assert.equal((await live(null)).length, 1)
await moveFilesToFolder([main[0].id], null)
assert.equal((await live(slabs)).length, 1)
assert.equal((await live(null)).length, 2)
assert.equal((await db.files.get(main[0].id))?.dirty, 1, 'a move is a local change to sync')
await rejects(() => moveFilesToFolder([main[2].id], 'proj-2-folder'), 'missing')
await rejects(() => moveFilesToFolder([main[2].id], other), 'missing') // a folder of another project

// UC5
const toGo = (await live(plans)).map((f) => f.id)
const back = await deleteFolder(plans)
assert.deepEqual(new Set(back), new Set(toGo))
assert.equal((await live(null)).length, 2 + 10, 'files returned to the main list, none lost')
assert.ok((await db.folders.get(plans))?.deletedAt)
await restoreFolder(plans, back)
assert.equal((await live(plans)).length, 10, 'undo puts them back')
assert.equal((await live(null)).length, 2)
const gone = await createFolder(P, 'Temp')
await deleteFolder(gone)
assert.ok(await createFolder(P, 'Temp'), 'a deleted folder frees its name')

// UC12: sync mapping
const folderDef = TABLES.find((t) => t.name === 'folders')
assert.ok(folderDef, 'folders are synced')
assert.equal(folderDef.remote, 'folders')
assert.ok(folderDef.optional, 'a server without the table must not break the rest of the sync')
const row = folderDef.toRemote((await db.folders.get(slabs))!, 'u')
assert.equal(row.name, 'SLAB AND ROOF')
assert.equal(folderDef.fromRemote({ ...row, dirty: 0 }).name, 'SLAB AND ROOF')
const fileDef = TABLES.find((t) => t.name === 'files')!
const inFolder = (await live(slabs))[0]
assert.equal(fileDef.toRemote(inFolder, 'u').folder_id, slabs)
assert.equal(fileDef.fromRemote(fileDef.toRemote(inFolder, 'u')).folderId, slabs)
const plain = (await live(null))[1]
assert.ok(!('folder_id' in fileDef.toRemote(plain, 'u')), 'a file never put in a folder sends no new column (old servers keep working)')
const moved = (await db.files.get(main[0].id))!
assert.equal(fileDef.toRemote(moved, 'u').folder_id, null, 'moved back out: the server is told')

console.log('folders: all checks passed')
