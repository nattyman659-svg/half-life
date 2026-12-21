import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { supabase } from './lib/supabase'

type Mem = { id: string; image_url: string; caption: string | null; kind: 'image' | 'video' }
const fade = { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
const MAX_VIDEO = 45 * 1024 * 1024 // Supabase free plan allows up to 50 MB per file

const shuffle = <T,>(a: T[]): T[] => {
  const r = [...a]
  for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]] }
  return r
}

async function compress(f: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(f)
    const sc = Math.min(1, 1600 / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc)
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
    return await new Promise<Blob>((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('x'))), 'image/jpeg', 0.82))
  } catch { return f }
}

export default function Memories({ isAdmin, say }: { isAdmin: boolean; say: (t: string) => void }) {
  const [items, setItems] = useState<Mem[] | null>(null)
  const [open, setOpen] = useState<number | null>(null)
  const [files, setFiles] = useState<File[]>([]); const [cap, setCap] = useState('')
  const [busy, setBusy] = useState(false); const [prog, setProg] = useState(''); const [drag, setDrag] = useState(false)
  const touch = useRef({ x: 0, y: 0 })

  const previews = useMemo(() => files.map(f => URL.createObjectURL(f)), [files])
  useEffect(() => () => previews.forEach(u => URL.revokeObjectURL(u)), [previews])

  const load = useCallback(() => {
    supabase.from('memories').select('*').then(({ data }) => setItems(shuffle((data as Mem[]) ?? [])))
  }, [])
  useEffect(() => { load() }, [load])

  const step = useCallback((d: number) => setOpen(o => (o === null || !items?.length ? o : (o + d + items.length) % items.length)), [items])
  const cur = open !== null && items ? items[open] : null

  // keyboard: left/right arrows to move, Esc to close; lock page scroll while open
  useEffect(() => {
    if (!cur) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') step(1)
      else if (e.key === 'ArrowLeft') step(-1)
      else if (e.key === 'Escape') setOpen(null)
    }
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [cur, step])

  // preload the neighbouring photos so swiping feels instant
  useEffect(() => {
    if (open === null || !items?.length) return
    for (const d of [1, -1]) { const m = items[(open + d + items.length) % items.length]; if (m.kind === 'image') new Image().src = m.image_url }
  }, [open, items])

  const addFiles = (list: File[]) => {
    const good = list.filter(f => f.type.startsWith('image/') || f.type.startsWith('video/'))
    if (good.length < list.length) say('Only photos and videos are allowed')
    const big = good.filter(f => f.type.startsWith('video/') && f.size > MAX_VIDEO)
    if (big.length) say('Videos must be under 45 MB')
    setFiles(prev => [...prev, ...good.filter(f => !big.includes(f))].slice(0, 10))
  }

  const upload = async () => {
    if (!files.length) return say('Add photos or videos first')
    setBusy(true); let ok = true
    for (let i = 0; i < files.length; i++) {
      const f = files[i]; const video = f.type.startsWith('video/'); setProg(`Uploading ${i + 1} of ${files.length}...`)
      const blob = video ? f : await compress(f)
      const ext = video ? (f.name.split('.').pop() || 'mp4').toLowerCase() : 'jpg'
      const path = `${crypto.randomUUID()}.${ext}`
      const up = await supabase.storage.from('memories').upload(path, blob, { contentType: video ? f.type : blob.type || 'image/jpeg' })
      if (up.error) { say(up.error.message); ok = false; break }
      const url = supabase.storage.from('memories').getPublicUrl(path).data.publicUrl
      const { error } = await supabase.from('memories').insert({ image_url: url, caption: cap.trim() || null, kind: video ? 'video' : 'image' })
      if (error) { say(error.message); ok = false; break }
    }
    setBusy(false); setProg('')
    if (ok) { say('Memories uploaded'); setFiles([]); setCap('') }
    load()
  }
  const del = async (m: Mem) => {
    if (!window.confirm('Delete this from the gallery?')) return
    await supabase.storage.from('memories').remove([m.image_url.split('/').pop() ?? ''])
    const { error } = await supabase.from('memories').delete().eq('id', m.id)
    say(error ? error.message : 'Deleted'); load()
  }

  return (
    <div className="space-y-4">
      <h2 className="font-display text-4xl">📸 Memory Gallery</h2>
      <p className="text-white/70">Moments from our class, shuffled every visit. Tap a photo or video to open it.</p>

      {isAdmin && (
        <section className="card space-y-3">
          <h3 className="font-display text-xl">Add memories (admin only)</h3>
          <div tabIndex={0}
            onDragOver={e => { e.preventDefault(); setDrag(true) }} onDragLeave={() => setDrag(false)}
            onDrop={e => { e.preventDefault(); setDrag(false); addFiles(Array.from(e.dataTransfer.files)) }}
            onPaste={e => addFiles(Array.from(e.clipboardData.files))}
            className={`rounded-2xl border-2 border-dashed p-6 text-center transition ${drag ? 'border-neon bg-neon/10' : 'border-white/20'}`}>
            <p className="font-display text-lg">Drag and drop photos or videos here</p>
            <p className="text-sm text-white/50">You can also paste with Ctrl+V, or pick files below.</p>
            <label className="btn bg-white/10 inline-block cursor-pointer mt-3">Choose files
              <input type="file" className="hidden" multiple accept="image/*,video/*" onChange={e => { addFiles(Array.from(e.target.files ?? [])); e.target.value = '' }} />
            </label>
          </div>
          {files.length > 0 && <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">{files.map((f, i) => (
            <div key={previews[i]} className="relative">
              {f.type.startsWith('video/') ? <video src={previews[i]} muted playsInline className="aspect-square w-full rounded-lg object-cover" />
                : <img src={previews[i]} alt="" className="aspect-square w-full rounded-lg object-cover" />}
              <button aria-label="Remove" className="absolute -top-2 -right-2 h-6 w-6 rounded-full bg-ember text-sm" onClick={() => setFiles(files.filter((_, n) => n !== i))}>×</button>
            </div>))}</div>}
          <input placeholder="Caption for this batch (optional)" maxLength={120} value={cap} onChange={e => setCap(e.target.value)} />
          <button disabled={busy || !files.length} className="btn bg-neon text-ink disabled:opacity-40" onClick={upload}>{busy ? prog : `Upload ${files.length || ''} file${files.length === 1 ? '' : 's'} (max 10)`}</button>
        </section>
      )}

      {items === null && <p className="text-white/50">Loading...</p>}
      {items?.length === 0 && <p className="text-white/50">No memories yet. Check back soon!</p>}
      <div className="columns-2 md:columns-3 lg:columns-4 gap-3">
        {items?.map((m, i) => (
          <div key={m.id} className="relative mb-3 break-inside-avoid">
            <motion.button whileHover={{ scale: 1.02 }} onClick={() => setOpen(i)} className="block w-full overflow-hidden rounded-xl">
              {m.kind === 'video' ? <video src={m.image_url + '#t=0.1'} preload="metadata" muted playsInline className="w-full" />
                : <img src={m.image_url} alt={m.caption ?? 'Class memory'} loading="lazy" className="w-full" />}
            </motion.button>
            {m.kind === 'video' && <span className="pointer-events-none absolute inset-0 grid place-items-center"><span className="h-12 w-12 rounded-full bg-black/60 grid place-items-center text-xl">▶</span></span>}
            {isAdmin && <button aria-label="Delete" className="absolute top-2 right-2 h-8 w-8 rounded-full bg-ember" onClick={() => del(m)}>×</button>}
          </div>
        ))}
      </div>

      <AnimatePresence>
        {cur && (
          <motion.div {...fade} className="fixed inset-0 z-50 flex flex-col bg-black/95" role="dialog" aria-modal>
            {/* top bar: always the same size, so Close never moves */}
            <div className="flex h-14 shrink-0 items-center justify-between px-4">
              <span className="text-sm text-white/60">{(open ?? 0) + 1} / {items?.length}</span>
              <button className="btn bg-neon text-ink" onClick={() => setOpen(null)} aria-label="Close">✕ Close</button>
            </div>
            {/* middle: fixed area; photo is fitted inside it, arrows stay at the screen edges */}
            <div className="relative flex min-h-0 flex-1 items-center justify-center px-2"
              onTouchStart={e => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY } }}
              onTouchEnd={e => {
                const dx = e.changedTouches[0].clientX - touch.current.x; const dy = e.changedTouches[0].clientY - touch.current.y
                if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) step(dx < 0 ? 1 : -1)
              }}>
              <motion.div key={cur.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex h-full w-full items-center justify-center">
                {cur.kind === 'video'
                  ? <video src={cur.image_url} controls autoPlay playsInline className="max-h-full max-w-full rounded-xl" />
                  : <img src={cur.image_url} alt={cur.caption ?? 'Class memory'} draggable={false} className="max-h-full max-w-full select-none rounded-xl object-contain" />}
              </motion.div>
              <button aria-label="Previous" className="absolute left-2 top-1/2 h-12 w-12 -translate-y-1/2 rounded-full bg-black/60 text-2xl" onClick={() => step(-1)}>‹</button>
              <button aria-label="Next" className="absolute right-2 top-1/2 h-12 w-12 -translate-y-1/2 rounded-full bg-black/60 text-2xl" onClick={() => step(1)}>›</button>
            </div>
            {/* bottom bar: fixed height for the caption and hint */}
            <div className="flex h-24 shrink-0 flex-col items-center justify-center gap-1 px-4 text-center">
              <p className="line-clamp-2 min-h-[1.5rem]">{cur.caption ?? ''}</p>
              <p className="text-xs text-white/40">Swipe or use the ← → keys · Esc to close</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
