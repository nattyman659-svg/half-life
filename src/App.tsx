import { useEffect, useRef, useState, useCallback } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import confetti from 'canvas-confetti'
import html2canvas from 'html2canvas'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import Memories from './Memories'

type Cat = { id: string; name: string; description: string | null; is_open: boolean }
type Cand = { id: string; category_id: string; full_name: string; bio: string | null; photo_url: string | null; photos: string[] | null; instagram: string | null; telegram: string | null }
type Prof = { id: string; full_name: string | null; role: 'voter' | 'admin' }
type Res = { category_id: string; candidate_id: string; full_name: string; votes: number }
type Note = { candidate_id: string; note: string }
type Cfg = { results_published: boolean; reveal_at: string | null }
type Page = 'home' | 'vote' | 'memories' | 'results' | 'profile' | 'about' | 'contact' | 'admin'

const fade = { initial: { opacity: 0, y: 16 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, y: -16 } }
const errText: Record<string, string> = {
  voting_closed: 'Voting is closed for this category.', voting_ended: 'Voting has ended. Results will be revealed soon.', self_vote: 'You cannot vote for yourself.',
  results_revealed: 'Results are revealed. Voting is locked.', not_a_student: 'Only registered students can vote.' }
const msg = (e: { message?: string }) => Object.entries(errText).find(([k]) => e.message?.includes(k))?.[1] ?? e.message ?? 'Something went wrong'
const igUser = (v: string | null) => (v ?? '').trim().replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/[/?#].*$/, '').replace(/^@/, '')
const igHandle = (v: string) => { const u = igUser(v); return u ? '@' + u : null }
const sidOf = (v: string) => v.match(/\d{4}/)?.[0] ?? null
const photosOf = (k: Cand) => (k.photos?.length ? k.photos : k.photo_url ? [k.photo_url] : [])
const toLocal = (iso: string) => { const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16) }

async function uploadPhotos(files: File[], say: (t: string) => void): Promise<string[] | null> {
  const urls: string[] = []
  for (const f of files) {
    if (!f.type.startsWith('image/') || f.size > 2e6) { say('Each photo must be an image under 2MB'); return null }
    const path = `${crypto.randomUUID()}.${f.name.split('.').pop()}`
    const up = await supabase.storage.from('photos').upload(path, f)
    if (up.error) { say(up.error.message); return null }
    urls.push(supabase.storage.from('photos').getPublicUrl(path).data.publicUrl)
  }
  return urls
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [prof, setProf] = useState<Prof | null>(null)
  const [page, setPageRaw] = useState<Page>('home')
  const [verified, setVerified] = useState(() => new URLSearchParams(location.search).get('verified') === '1')
  const [cfg, setCfg] = useState<Cfg>({ results_published: false, reveal_at: null })
  const [openCat, setOpenCat] = useState<string | null>(null)
  const go = useCallback((p: Page) => { history.pushState({ page: p }, '', '#' + p); setPageRaw(p) }, [])
  const goCat = useCallback((id: string) => { history.pushState({ page: 'vote', cat: id }, '', '#vote'); setOpenCat(id); setPageRaw('vote') }, [])
  const [toast, setToast] = useState('')
  const [menu, setMenu] = useState(false)
  const [ready, setReady] = useState(false)
  const say = useCallback((t: string) => { setToast(t); setTimeout(() => setToast(''), 3500) }, [])

  useEffect(() => {
    history.replaceState({ page: 'home' }, '')
    const f = (e: PopStateEvent) => setPageRaw((e.state?.page as Page) ?? 'home')
    window.addEventListener('popstate', f)
    return () => window.removeEventListener('popstate', f)
  }, [])
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true) })
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])
  useEffect(() => {
    if (!session) return setProf(null)
    supabase.from('profiles').select('*').eq('id', session.user.id).single().then(({ data }) => {
      setProf(data as Prof); if (data?.role === 'admin') { history.replaceState({ page: 'admin' }, '', '#admin'); setPageRaw('admin') } })
  }, [session])
  useEffect(() => {
    if (!session) return
    const l = () => supabase.from('settings').select('*').single().then(({ data }) => { if (data) setCfg(data as Cfg) })
    l(); const t = setInterval(l, 30000); return () => clearInterval(t)
  }, [session])

  if (verified) return <Verified onContinue={() => { history.replaceState({ page: 'home' }, '', '/'); setVerified(false) }} />
  if (!ready) return <div className="min-h-screen grid place-items-center"><div className="h-10 w-10 rounded-full border-4 border-neon border-t-transparent animate-spin" /></div>
  if (!session) return <Auth say={say} toast={toast} />
  const links: Page[] = ['home', 'vote', 'memories', ...(cfg.results_published ? ['results' as Page] : []), 'profile', 'about', 'contact', ...(prof?.role === 'admin' ? ['admin' as Page] : [])]
  return (
    <div className="glow min-h-screen">
      <nav className="sticky top-0 z-20 backdrop-blur bg-ink/70 border-b border-white/10 flex items-center justify-between px-4 py-2">
        <button aria-label="HALF LIFE home" onClick={() => go('home')}><img src="/brand.png" alt="HALF LIFE" className="h-12 w-auto" /></button>
        <button className="md:hidden btn bg-white/10" aria-label="Menu" onClick={() => setMenu(!menu)}>☰</button>
        <div className={`${menu ? 'flex' : 'hidden'} md:flex absolute md:static top-full left-0 right-0 flex-col md:flex-row gap-1 bg-ink md:bg-transparent p-3 md:p-0`}>
          {links.map(l => <button key={l} onClick={() => { go(l); setMenu(false) }}
            className={`btn capitalize ${page === l ? 'bg-neon text-ink' : 'hover:bg-white/10'}`}>{l === 'memories' ? 'Memory Gallery' : l}</button>)}
          <button className="btn hover:bg-white/10" onClick={() => supabase.auth.signOut()}>Logout</button>
        </div>
      </nav>
      <main className="max-w-6xl mx-auto p-4 md:p-8">
        <AnimatePresence mode="wait"><motion.div key={page} {...fade}>
          {page === 'home' && <Home go={go} goCat={goCat} cfg={cfg} />}
          {page === 'vote' && <Vote uid={session.user.id} cfg={cfg} say={say} openCat={openCat} clearOpen={() => setOpenCat(null)} />}
          {page === 'memories' && <Memories isAdmin={prof?.role === 'admin'} say={say} />}
          {page === 'results' && cfg.results_published && <Results />}
          {page === 'profile' && prof && <Profile prof={prof} email={session.user.email ?? ''} say={say} />}
          {page === 'about' && <About />}
          {page === 'contact' && <Contact />}
          {page === 'admin' && prof?.role === 'admin' && <Admin say={say} />}
        </motion.div></AnimatePresence>
      </main>
      <Toast t={toast} />
    </div>
  )
}

const Toast = ({ t }: { t: string }) => <AnimatePresence>{t && <motion.div {...fade} role="status"
  className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 card bg-ink/90 border-neon/40">{t}</motion.div>}</AnimatePresence>

const useNow = () => { const [n, setN] = useState(Date.now()); useEffect(() => { const t = setInterval(() => setN(Date.now()), 1000); return () => clearInterval(t) }, []); return n }

function Countdown({ cfg }: { cfg: Cfg }) {
  const now = useNow()
  if (cfg.results_published) return <div className="card text-center font-display text-neon text-xl">🏆 Results are out! Open the Results page.</div>
  if (!cfg.reveal_at) return null
  const ms = new Date(cfg.reveal_at).getTime() - now
  if (ms <= 0) return <div className="card text-center font-display text-neon text-xl animate-pulse">Results revealing soon...</div>
  const parts: [string, number][] = [['Days', Math.floor(ms / 864e5)], ['Hours', Math.floor(ms / 36e5) % 24], ['Min', Math.floor(ms / 6e4) % 60], ['Sec', Math.floor(ms / 1e3) % 60]]
  return (<div className="card"><p className="text-center text-white/60 text-sm mb-2">Results reveal in</p>
    <div className="grid grid-cols-4 gap-2 text-center">{parts.map(([l, v]) => <div key={l}><b className="block text-3xl md:text-4xl font-display text-neon">{String(v).padStart(2, '0')}</b><span className="text-xs text-white/50">{l}</span></div>)}</div></div>)
}

function Photos({ urls, name }: { urls: string[]; name: string }) {
  const [i, setI] = useState(0); const [x0, setX0] = useState(0)
  if (!urls.length) return <div className="aspect-square rounded-xl bg-white/10 grid place-items-center text-5xl">{name[0]}</div>
  const step = (d: number) => setI((i + d + urls.length) % urls.length)
  return (<div className="relative aspect-square overflow-hidden rounded-xl" onTouchStart={e => setX0(e.touches[0].clientX)}
    onTouchEnd={e => { const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 40) step(dx < 0 ? 1 : -1) }}>
    <img src={urls[i]} alt={name} loading="lazy" className="h-full w-full object-cover" />
    {urls.length > 1 && <>
      <button aria-label="Previous photo" onClick={() => step(-1)} className="absolute left-1 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-black/60 text-xl">‹</button>
      <button aria-label="Next photo" onClick={() => step(1)} className="absolute right-1 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-black/60 text-xl">›</button>
      <div className="absolute bottom-2 left-0 right-0 flex justify-center gap-1">{urls.map((_, n) => <button key={n} aria-label={`Photo ${n + 1}`} onClick={() => setI(n)} className={`h-2 w-2 rounded-full ${n === i ? 'bg-neon' : 'bg-white/50'}`} />)}</div></>}
  </div>)
}

function Auth({ say, toast }: { say: (t: string) => void; toast: string }) {
  const [mode, setMode] = useState<'in' | 'up' | 'reset'>('in')
  const [sid, setSid] = useState(''); const [email, setEmail] = useState(''); const [pw, setPw] = useState(''); const [name, setName] = useState(''); const [busy, setBusy] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true)
    if (!/^\S+@\S+\.\S+$/.test(email)) { say('Enter a valid email'); return setBusy(false) }
    if (mode === 'up') { const c = await supabase.rpc('check_student_id', { p: sid }); if (c.data !== 'ok') { say(c.data === 'taken' ? 'This Student ID is already registered' : 'Student ID not found in the class list'); return setBusy(false) } }
    const r = mode === 'in' ? await supabase.auth.signInWithPassword({ email, password: pw })
      : mode === 'up' ? await supabase.auth.signUp({ email, password: pw, options: { data: { full_name: name, student_id: sid.trim() } } })
      : await supabase.auth.resetPasswordForEmail(email, { redirectTo: location.origin })
    say(r.error ? r.error.message : mode === 'in' ? 'Welcome back' : mode === 'up' ? 'Account created. Welcome!' : 'Check your email to continue'); setBusy(false)
  }
  return (
    <div className="glow min-h-screen grid place-items-center p-4">
      <motion.form {...fade} onSubmit={submit} className="card w-full max-w-md space-y-3">
        <img src="/brand.png" alt="HALF LIFE 2026 Class Awards" className="h-32 w-auto mx-auto" />
        {mode === 'up' && <><input required minLength={2} placeholder="Full name" value={name} onChange={e => setName(e.target.value)} /><input required placeholder="Student ID number (4 digits, e.g. 1215)" value={sid} onChange={e => setSid(e.target.value)} /></>}
        <input type="email" required placeholder="Email" value={email} onChange={e => setEmail(e.target.value)} />
        {mode !== 'reset' && <input type="password" required minLength={8} placeholder="Password (8+ chars)" value={pw} onChange={e => setPw(e.target.value)} />}
        <button disabled={busy} className="btn w-full bg-neon text-ink">{mode === 'in' ? 'Log in' : mode === 'up' ? 'Create account' : 'Send reset link'}</button>
        <div className="flex justify-between text-sm text-white/60">
          <button type="button" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>{mode === 'in' ? 'Create account' : 'Have an account? Log in'}</button>
          <button type="button" onClick={() => setMode('reset')}>Forgot password?</button></div>
      </motion.form><Toast t={toast} />
    </div>)
}

function Home({ go, goCat, cfg }: { go: (p: Page) => void; goCat: (id: string) => void; cfg: Cfg }) {
  const [cats, setCats] = useState<Cat[]>([])
  useEffect(() => { supabase.from('categories').select('*').order('sort').then(({ data }) => setCats((data as Cat[]) ?? [])) }, [])
  return (<>
    <section className="py-10 md:py-20 text-center space-y-6">
      <motion.img src="/brand.png" alt="HALF LIFE 2026 Class Awards" initial={{ scale: .9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: .8 }} className="mx-auto w-72 md:w-[28rem]" />
      <p className="text-lg md:text-2xl text-white/70">The 2026 Third Year Software Engineering Awards. Your class. Your votes.</p>
      <div className="max-w-xl mx-auto"><Countdown cfg={cfg} /></div>
      <div className="flex flex-wrap justify-center gap-3">
        <button className="btn bg-neon text-ink text-lg hover:scale-105" onClick={() => go('vote')}>Start Voting</button>
        <button className="btn bg-white/10 border border-white/20 text-lg hover:scale-105" onClick={() => go('memories')}>📸 Memory Gallery</button>
      </div>
    </section>
    <h2 className="font-display text-2xl mb-4">Categories</h2>
    {!cats.length && <p className="text-white/50">No categories yet.</p>}
    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">{cats.map((c, i) => (
      <motion.button key={c.id} whileHover={{ y: -6 }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: i * .04 }}
        onClick={() => goCat(c.id)} className="card text-left">
        <span className={`text-xs px-2 py-1 rounded-full ${c.is_open ? 'bg-neon text-ink' : 'bg-white/10'}`}>{c.is_open ? 'Open' : 'Closed'}</span>
        <div className="font-display text-xl mt-3">{c.name}</div></motion.button>))}</div>
    <footer className="mt-16 pt-6 border-t border-white/10 flex gap-4 text-white/50">
      {(['vote', 'memories', 'about', 'contact'] as Page[]).map(p => <button key={p} className="capitalize" onClick={() => go(p)}>{p === 'memories' ? 'Memory Gallery' : p}</button>)}</footer>
  </>)
}

function Vote({ uid, cfg, say, openCat, clearOpen }: { uid: string; cfg: Cfg; say: (t: string) => void; openCat: string | null; clearOpen: () => void }) {
  const [cats, setCats] = useState<Cat[]>([]); const [cands, setCands] = useState<Cand[]>([])
  const [mine, setMine] = useState<Record<string, { candidate_id: string; note: string | null }>>({}); const [own, setOwn] = useState<Set<string>>(new Set())
  const [cat, setCat] = useState<Cat | null>(null); const [pick, setPick] = useState<Cand | null>(null); const [note, setNote] = useState('')
  const [ok, setOk] = useState(false); const [busy, setBusy] = useState(false)
  const now = useNow(); const ended = !!cfg.reveal_at && now >= new Date(cfg.reveal_at).getTime()
  const load = useCallback(async () => {
    const [a, b, c, d] = await Promise.all([supabase.from('categories').select('*').order('sort'), supabase.from('candidates').select('*'),
      supabase.from('votes').select('category_id,candidate_id,note').eq('voter_id', uid), supabase.rpc('my_candidate_ids')])
    setCats((a.data as Cat[]) ?? []); setCands((b.data as Cand[]) ?? [])
    setMine(Object.fromEntries((c.data ?? []).map(v => [v.category_id, v]))); setOwn(new Set((d.data as string[]) ?? []))
  }, [uid])
  useEffect(() => { load() }, [load])
  useEffect(() => { if (openCat && cats.length) { const c = cats.find(x => x.id === openCat); if (c) setCat(c); clearOpen() } }, [openCat, cats, clearOpen])
  useEffect(() => { const f = (e: PopStateEvent) => { if (!e.state?.cat) setCat(null) }; window.addEventListener('popstate', f); return () => window.removeEventListener('popstate', f) }, [])
  const confirm = async () => {
    if (!pick || !cat || busy) return; setBusy(true)
    const { data, error } = await supabase.rpc('cast_vote', { p_category: cat.id, p_candidate: pick.id, p_note: note.trim() || null })
    setBusy(false); setPick(null)
    if (error) return say(msg(error))
    if (data === 'updated') say('Vote updated!'); else { setOk(true); setTimeout(() => setOk(false), 2200) }
    load()
  }
  const total = cats.length; const done = Object.keys(mine).length
  if (!cat) return (<>
    <h2 className="font-display text-3xl mb-3">Your ballot</h2><Countdown cfg={cfg} />
    <p className="mt-4 text-white/80">Your Progress: {done} / {total} Categories Voted</p>
    <div className="h-2 bg-white/10 rounded-full my-3"><motion.div className="h-2 bg-neon rounded-full" animate={{ width: `${total ? done / total * 100 : 0}%` }} /></div>
    {cfg.results_published ? <p className="text-white/60 mb-4">Voting is locked because results were revealed.</p> : ended ? <p className="text-white/60 mb-4">Voting has ended. Results will be revealed soon.</p> : <p className="text-white/60 mb-4">You can change your vote until the countdown ends.</p>}
    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">{cats.map(c => (
      <button key={c.id} onClick={() => { history.pushState({ page: 'vote', cat: c.id }, '', '#vote'); setCat(c) }} className="card text-left hover:border-neon/50 w-full">
        <div className="font-display text-xl">{c.name}</div>
        <div className="text-sm mt-2 text-white/60">{mine[c.id] ? '✓ Voted' : c.is_open ? 'Open for voting' : 'Closed'}</div></button>))}</div></>)
  const list = cands.filter(k => k.category_id === cat.id); const myVote = mine[cat.id]
  return (<>
    <button className="text-white/60 mb-3" onClick={() => history.back()}>← All categories</button>
    <h2 className="font-display text-3xl mb-2">{cat.name}</h2>
    {cat.description && <p className="text-white/70 mb-4 max-w-2xl">{cat.description}</p>}
    <div className="mb-4"><Countdown cfg={cfg} /></div>
    {!list.length && <p className="text-white/50">No candidates yet.</p>}
    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">{list.map(k => {
      const sel = myVote?.candidate_id === k.id, isMe = own.has(k.id), locked = cfg.results_published || ended
      const label = locked ? 'Voting locked' : isMe ? 'You · cannot self-vote' : !cat.is_open ? 'Closed' : sel ? 'Voted ✓ (edit note)' : myVote ? 'Change vote to this' : 'Vote'
      return (<motion.div key={k.id} whileHover={{ y: -6 }} className={`card overflow-hidden ${sel ? 'border-neon ring-2 ring-neon/60' : ''}`}>
        <div className="relative"><Photos urls={photosOf(k)} name={k.full_name} />
          {sel && <span className="absolute top-2 left-2 rounded-full bg-neon text-ink text-xs font-semibold px-3 py-1">✓ Your vote</span>}
          {isMe && <span className="absolute top-2 right-2 rounded-full bg-ember text-xs font-semibold px-3 py-1">You</span>}</div>
        <div className="font-display text-xl mt-3">{k.full_name}</div><p className="text-sm text-white/60">{k.bio}</p>
        <div className="flex gap-3 text-sm my-2">{igUser(k.instagram) && <a className="underline" href={`https://instagram.com/${igUser(k.instagram)}`} target="_blank" rel="noreferrer">Instagram: @{igUser(k.instagram)}</a>}
          {k.telegram && <a className="underline" href={`https://t.me/${k.telegram.replace('@', '')}`} target="_blank" rel="noreferrer">Telegram</a>}</div>
        <button disabled={locked || isMe || !cat.is_open} onClick={() => { setPick(k); setNote(myVote?.note ?? '') }}
          className="btn w-full bg-neon text-ink disabled:opacity-40">{label}</button>
      </motion.div>) })}</div>
    <AnimatePresence>{pick && <motion.div {...fade} className="fixed inset-0 z-40 bg-black/70 grid place-items-center p-4" role="dialog" aria-modal>
      <div className="card bg-ink max-w-sm w-full space-y-3"><p className="text-center">{myVote ? 'Update your vote to' : 'Vote for'} <b>{pick.full_name}</b> as <b>{cat.name}</b>? You can change it until results are revealed.</p>
        <input maxLength={100} placeholder="Optional anonymous note: why they deserve it" value={note} onChange={e => setNote(e.target.value)} />
        <p className="text-xs text-white/50 text-right">{note.length}/100</p>
        <div className="flex gap-2"><button className="btn flex-1 bg-white/10" onClick={() => setPick(null)}>Cancel</button>
          <button disabled={busy} className="btn flex-1 bg-neon text-ink" onClick={confirm}>{busy ? '...' : 'Confirm'}</button></div></div></motion.div>}
      {ok && <motion.div {...fade} className="fixed inset-0 z-50 grid place-items-center bg-ink/90"><motion.div initial={{ scale: 0 }} animate={{ scale: [0, 1.3, 1] }}
        className="text-center"><div className="text-8xl text-neon">✓</div><p className="font-display text-2xl">Vote recorded</p></motion.div></motion.div>}</AnimatePresence>
  </>)
}

function WinnerCard({ cat, cand, pct }: { cat: Cat; cand: Cand; pct: number }) {
  const ref = useRef<HTMLDivElement>(null); const photo = photosOf(cand)[0]
  const dl = async () => {
    if (!ref.current) return
    const canvas = await html2canvas(ref.current, { useCORS: true, backgroundColor: '#07060d', scale: 2 })
    const a = document.createElement('a'); a.download = `half-life-${cat.name.replace(/\W+/g, '-')}.png`; a.href = canvas.toDataURL('image/png'); a.click()
  }
  return (<div className="space-y-2">
    <div ref={ref} className="mx-auto w-[300px] rounded-3xl p-5 text-center border-2 border-[#C6FF00]" style={{ background: 'radial-gradient(circle at 50% 0%, #243005, #07060d 70%)' }}>
      <img src="/brand.png" alt="HALF LIFE" className="h-16 mx-auto" />
      <p className="mt-2 text-[#C6FF00] font-bold tracking-widest text-sm">🏆 WINNER</p>
      <p className="font-display text-xl">{cat.name}</p>
      {photo ? <img src={photo} crossOrigin="anonymous" alt={cand.full_name} className="mx-auto mt-3 h-40 w-40 rounded-full object-cover border-4 border-[#C6FF00]" />
        : <div className="mx-auto mt-3 h-40 w-40 rounded-full bg-white/10 grid place-items-center text-6xl">{cand.full_name[0]}</div>}
      <p className="font-display text-2xl mt-3">{cand.full_name}</p>
      <p className="text-[#C6FF00]">{pct}% of the votes</p>
    </div>
    <button className="btn bg-neon text-ink block mx-auto" onClick={dl}>⬇ Download Winner Card</button></div>)
}

function Results() {
  const [cats, setCats] = useState<Cat[]>([]); const [cands, setCands] = useState<Cand[]>([]); const [res, setRes] = useState<Res[]>([]); const [notes, setNotes] = useState<Note[]>([])
  useEffect(() => { Promise.all([supabase.from('categories').select('*').order('sort'), supabase.from('candidates').select('*'), supabase.rpc('admin_results'), supabase.rpc('reveal_notes')])
    .then(([a, b, c, d]) => { setCats((a.data as Cat[]) ?? []); setCands((b.data as Cand[]) ?? []); setRes((c.data as Res[]) ?? []); setNotes((d.data as Note[]) ?? []) }) }, [])
  const has = res.length > 0
  useEffect(() => { if (has) confetti({ particleCount: 160, spread: 100, origin: { y: .25 }, colors: ['#C6FF00', '#A3E635', '#ffffff'] }) }, [has])
  const medal = ['🥇', '🥈', '🥉']
  return (<div className="space-y-6"><h2 className="font-display text-4xl text-neon">🏆 The Results</h2>
    {!has && <p className="text-white/60">Loading results...</p>}
    {cats.map(c => {
      const rows = res.filter(r => r.category_id === c.id).sort((a, b) => Number(b.votes) - Number(a.votes)); const sum = rows.reduce((a, r) => a + Number(r.votes), 0)
      const top = rows.slice(0, 3); if (!top.length || !sum) return null
      const pct = (v: number) => Math.round(v / sum * 100); const winner = cands.find(k => k.id === top[0].candidate_id)
      return (<section key={c.id} className="card space-y-4"><h3 className="font-display text-2xl">{c.name}</h3>
        <div className="flex items-end justify-center gap-2">{[top[1], top[0], top[2]].filter(Boolean).map(r => { const rank = top.indexOf(r); const k = cands.find(x => x.id === r.candidate_id)
          return (<div key={r.candidate_id} className="flex-1 text-center min-w-0"><div className="text-3xl">{medal[rank]}</div>
            {k && photosOf(k)[0] && <img src={photosOf(k)[0]} alt="" className="mx-auto h-14 w-14 rounded-full object-cover" />}
            <p className="font-semibold truncate">{r.full_name}</p><p className="text-neon text-sm">{pct(Number(r.votes))}% · {r.votes}</p>
            <div className={`mt-2 rounded-t-xl bg-neon/20 border border-neon/40 ${['h-28', 'h-20', 'h-14'][rank]}`} /></div>) })}</div>
        {notes.filter(n => n.candidate_id === top[0].candidate_id).map((n, i) => <p key={i} className="italic text-white/70 text-center">“{n.note}”</p>)}
        {winner && <WinnerCard cat={c} cand={winner} pct={pct(Number(top[0].votes))} />}</section>) })}</div>)
}

function Profile({ prof, email, say }: { prof: Prof; email: string; say: (t: string) => void }) {
  const [name, setName] = useState(prof.full_name ?? ''); const [mine, setMine] = useState(0); const [total, setTotal] = useState(0)
  useEffect(() => { supabase.from('votes').select('id', { count: 'exact', head: true }).then(r => setMine(r.count ?? 0))
    supabase.from('categories').select('id', { count: 'exact', head: true }).then(r => setTotal(r.count ?? 0)) }, [])
  const save = async () => { if (name.trim().length < 2) return say('Name too short')
    const { error } = await supabase.from('profiles').update({ full_name: name.trim() }).eq('id', prof.id); say(error ? error.message : 'Profile updated') }
  return (<div className="card max-w-lg space-y-3"><div className="h-20 w-20 rounded-full bg-neon text-ink grid place-items-center text-4xl font-display">{(name || email)[0]?.toUpperCase()}</div>
    <input value={name} onChange={e => setName(e.target.value)} aria-label="Full name" /><p className="text-white/60">{email} · {prof.role}</p>
    <p>Voted in {mine} / {total} categories ({total - mine} remaining)</p><button className="btn bg-neon text-ink" onClick={save}>Save</button></div>)
}

const About = () => (<div className="max-w-2xl space-y-5"><h2 className="font-display text-4xl">About HALF LIFE</h2>
  <p className="text-lg text-white/80">HALF LIFE is a class voting platform developed for the 2026 Third Year Software Engineering students. This website was created for entertainment purposes, to celebrate the unique talents, personalities, achievements, and friendships within our class.</p>
  <p className="text-white/70">Our goal is to bring classmates closer together, encourage participation, create unforgettable memories, and strengthen unity among the students.</p>
  <p className="text-neon font-display text-xl">It's not just about winning. It's about celebrating each other and making our class experience more memorable.</p>
  <div className="grid sm:grid-cols-4 gap-3">{['Sign up', 'Browse', 'Vote (change it until reveal)', 'Results revealed by admin'].map((s, i) =>
    <motion.div key={s} className="card" initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} transition={{ delay: i * .1 }}><b className="text-neon text-2xl">{i + 1}</b><p>{s}</p></motion.div>)}</div></div>)

const Contact = () => (<div className="max-w-xl space-y-3"><h2 className="font-display text-4xl">Contact the developer</h2>
  {[['Telegram', '@Alexander_345', 'https://t.me/Alexander_345'], ['Instagram', 'natnael__abera', 'https://www.instagram.com/natnael__abera/'],
    ['LinkedIn', 'natty-undefined', 'https://www.linkedin.com/in/natty-undefined-540294450'], ['GitHub', 'nattyman659-svg', 'https://github.com/nattyman659-svg'],
    ['Gmail', 'nattyman659@gmail.com', 'mailto:nattyman659@gmail.com']].map(([n, v, h]) =>
    <a key={n} href={h} target="_blank" rel="noreferrer" className="card block hover:border-neon/50"><b>{n}</b> <span className="text-white/60">{v}</span></a>)}</div>)

function Admin({ say }: { say: (t: string) => void }) {
  const [stats, setStats] = useState<Record<string, number>>({}); const [res, setRes] = useState<Res[]>([])
  const [cats, setCats] = useState<Cat[]>([]); const [cfg, setCfg] = useState<Cfg>({ results_published: false, reveal_at: null })
  const [cands, setCands] = useState<Cand[]>([]); const [owners, setOwners] = useState<Record<string, string>>({}); const [ed, setEd] = useState<Cand | null>(null)
  const [cn, setCn] = useState(''); const [cd, setCd] = useState(''); const [when, setWhen] = useState(''); const [mins, setMins] = useState('')
  const empty = { full_name: '', category_id: '', bio: '', instagram: '', telegram: '', sid: '' }
  const [k, setK] = useState(empty); const [files, setFiles] = useState<File[]>([]); const [fk, setFk] = useState(0)
  const load = useCallback(async () => {
    const [s, r, c, st, kk, ow] = await Promise.all([supabase.rpc('admin_stats'), supabase.rpc('admin_results'), supabase.from('categories').select('*').order('sort'),
      supabase.from('settings').select('*').single(), supabase.from('candidates').select('*').order('full_name'), supabase.from('candidate_owners').select('*')])
    setStats(s.data ?? {}); setRes((r.data as Res[]) ?? []); setCats((c.data as Cat[]) ?? []); if (st.data) setCfg(st.data as Cfg); setCands((kk.data as Cand[]) ?? [])
    setOwners(Object.fromEntries((ow.data ?? []).map((o: { candidate_id: string; student_id: string }) => [o.candidate_id, o.student_id])))
  }, [])
  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t) }, [load])
  const run = async (p: PromiseLike<{ error: { message: string } | null }>, ok: string) => { const { error } = await p; say(error ? error.message : ok); load() }
  const saveReveal = (iso: string | null) => run(supabase.from('settings').update({ reveal_at: iso }).eq('id', 1), iso ? 'Countdown updated' : 'Countdown cleared')
  const addMins = (m: number) => saveReveal(new Date(Math.max(cfg.reveal_at ? new Date(cfg.reveal_at).getTime() : 0, Date.now()) + m * 60000).toISOString())
  const addCand = async () => {
    if (k.full_name.trim().length < 2 || !k.category_id) return say('Name and category required')
    if (files.length > 5) return say('Maximum 5 photos')
    const urls = await uploadPhotos(files, say); if (!urls) return
    const { data, error } = await supabase.from('candidates').insert({ full_name: k.full_name.trim(), category_id: k.category_id, bio: k.bio.trim() || null,
      instagram: igHandle(k.instagram), telegram: k.telegram.trim() || null, photos: urls, photo_url: urls[0] ?? null }).select('id').single()
    if (error || !data) return say(error?.message ?? 'Could not add candidate')
    const sid = sidOf(k.sid); if (sid) await supabase.from('candidate_owners').upsert({ candidate_id: data.id, student_id: sid })
    say('Candidate added'); setK(empty); setFiles([]); setFk(fk + 1); load()
  }
  return (<div className="space-y-8"><h2 className="font-display text-3xl">Admin dashboard</h2>
    <div className="grid grid-cols-2 md:grid-cols-5 gap-3">{Object.entries(stats).map(([n, v]) => <div key={n} className="card"><motion.b key={v} initial={{ scale: 1.4 }} animate={{ scale: 1 }} className="text-3xl text-neon">{v}</motion.b><p className="capitalize text-white/60">{n}</p></div>)}</div>
    <section className="card space-y-3"><h3 className="font-display text-xl">Reveal countdown and results</h3>
      <p className="text-sm text-white/60">{cfg.reveal_at ? 'Reveal time: ' + new Date(cfg.reveal_at).toLocaleString() : 'No reveal time set'}</p>
      <div className="flex flex-wrap gap-2"><input type="datetime-local" className="sm:w-auto" value={when || (cfg.reveal_at ? toLocal(cfg.reveal_at) : '')} onChange={e => setWhen(e.target.value)} />
        <button className="btn bg-neon text-ink" onClick={() => when && saveReveal(new Date(when).toISOString())}>Set time</button>
        <button className="btn bg-white/10" onClick={() => { setWhen(''); saveReveal(null) }}>Clear</button></div>
      <div className="flex flex-wrap gap-2 items-center"><button className="btn bg-white/10" onClick={() => addMins(60)}>+1 Hour</button><button className="btn bg-white/10" onClick={() => addMins(1440)}>+24 Hours</button>
        <input type="number" min={1} className="sm:w-40" placeholder="Custom minutes" value={mins} onChange={e => setMins(e.target.value)} />
        <button className="btn bg-white/10" onClick={() => { if (Number(mins) > 0) { addMins(Number(mins)); setMins('') } }}>Add</button></div>
      <button className="btn bg-ember" onClick={() => window.confirm(cfg.results_published ? 'Hide results and reopen voting?' : 'Reveal results to everyone and lock all voting?') && run(supabase.from('settings').update({ results_published: !cfg.results_published }).eq('id', 1), cfg.results_published ? 'Results hidden' : 'Results revealed')}>{cfg.results_published ? 'Hide results (reopen voting)' : 'Reveal results (locks voting)'}</button></section>
    <section className="space-y-3"><h3 className="font-display text-xl">Categories</h3>
      <div className="flex flex-col sm:flex-row gap-2"><input placeholder="New category" value={cn} onChange={e => setCn(e.target.value)} /><input placeholder="Description (shown to voters)" value={cd} onChange={e => setCd(e.target.value)} />
        <button className="btn bg-neon text-ink" onClick={() => cn.trim() && run(supabase.from('categories').insert({ name: cn.trim(), description: cd.trim() || null }), 'Category added').then(() => { setCn(''); setCd('') })}>Add</button></div>
      {cats.map(c => <div key={c.id} className="card space-y-3"><div className="flex flex-wrap items-center gap-2 justify-between"><b>{c.name}</b><span className="flex gap-2">
        <button className="btn bg-white/10" onClick={() => run(supabase.from('categories').update({ is_open: !c.is_open }).eq('id', c.id), c.is_open ? 'Closed' : 'Opened')}>{c.is_open ? 'Close' : 'Open'}</button>
        <button className="btn bg-white/10" onClick={() => { const d = window.prompt('Description for ' + c.name, c.description ?? ''); if (d !== null) run(supabase.from('categories').update({ description: d.trim() || null }).eq('id', c.id), 'Description saved') }}>Description</button>
        <button className="btn bg-white/10" onClick={() => window.confirm(`Delete "${c.name}"? This removes its candidates and votes.`) && run(supabase.from('categories').delete().eq('id', c.id), 'Deleted')}>Delete</button></span></div>
        {cands.filter(x => x.category_id === c.id).map(x => (<div key={x.id} className="flex items-center justify-between gap-2 border-t border-white/10 pt-2"><span className="truncate">{x.full_name}</span><span className="flex gap-2 shrink-0">
          <button className="btn bg-white/10" onClick={() => setEd(x)}>Edit</button>
          <button className="btn bg-ember" onClick={() => window.confirm(`Delete candidate "${x.full_name}"? Their votes will also be deleted.`) && run(supabase.from('candidates').delete().eq('id', x.id), 'Candidate deleted')}>Delete</button></span></div>))}</div>)}</section>
    <section className="space-y-3"><h3 className="font-display text-xl">Add candidate (admins may be candidates too)</h3>
      <input placeholder="Full name" value={k.full_name} onChange={e => setK({ ...k, full_name: e.target.value })} />
      <select className="w-full rounded-xl bg-ink border border-white/10 p-3" value={k.category_id} onChange={e => setK({ ...k, category_id: e.target.value })}><option value="">Category…</option>{cats.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      <textarea placeholder="Short bio" value={k.bio} onChange={e => setK({ ...k, bio: e.target.value })} />
      <input placeholder="Instagram @username" value={k.instagram} onChange={e => setK({ ...k, instagram: e.target.value })} />
      <input placeholder="Telegram @handle" value={k.telegram} onChange={e => setK({ ...k, telegram: e.target.value })} />
      <input placeholder="Candidate's 4-digit student ID (optional, blocks self-voting)" value={k.sid} onChange={e => setK({ ...k, sid: e.target.value })} />
      <label className="text-sm text-white/60">Photos (up to 5, each under 2MB)</label>
      <input key={fk} type="file" accept="image/*" multiple onChange={e => setFiles(Array.from(e.target.files ?? []))} /><button className="btn bg-neon text-ink" onClick={addCand}>Add candidate</button></section>
    <section className="space-y-4"><h3 className="font-display text-xl">Live results (refreshes every 5s)</h3>{cats.map(c => { const rows = res.filter(r => r.category_id === c.id); const sum = rows.reduce((a, r) => a + Number(r.votes), 0)
      return <div key={c.id} className="card"><b>{c.name}</b>{rows.map(r => <div key={r.candidate_id} className="mt-2"><div className="flex justify-between text-sm"><span>{r.full_name}</span><span>{r.votes} ({sum ? Math.round(Number(r.votes) / sum * 100) : 0}%)</span></div>
        <div className="h-2 bg-white/10 rounded-full"><motion.div className="h-2 bg-neon rounded-full" animate={{ width: `${sum ? Number(r.votes) / sum * 100 : 0}%` }} /></div></div>)}</div> })}</section>
    {ed && <EditCand c={ed} owner={owners[ed.id] ?? ''} say={say} onClose={() => { setEd(null); load() }} />}</div>)
}

function EditCand({ c, owner, say, onClose }: { c: Cand; owner: string; say: (t: string) => void; onClose: () => void }) {
  const [f, setF] = useState({ full_name: c.full_name, bio: c.bio ?? '', instagram: igHandle(c.instagram ?? '') ?? '', telegram: c.telegram ?? '', sid: owner })
  const [photos, setPhotos] = useState<string[]>(photosOf(c)); const [files, setFiles] = useState<File[]>([]); const [busy, setBusy] = useState(false)
  const save = async () => {
    if (f.full_name.trim().length < 2) return say('Name too short')
    if (photos.length + files.length > 5) return say('Maximum 5 photos')
    setBusy(true); const added = await uploadPhotos(files, say); if (!added) return setBusy(false)
    const all = [...photos, ...added]
    const { error } = await supabase.from('candidates').update({ full_name: f.full_name.trim(), bio: f.bio.trim() || null, instagram: igHandle(f.instagram),
      telegram: f.telegram.trim() || null, photos: all, photo_url: all[0] ?? null }).eq('id', c.id)
    if (!error) { const sid = sidOf(f.sid); if (sid) await supabase.from('candidate_owners').upsert({ candidate_id: c.id, student_id: sid }); else await supabase.from('candidate_owners').delete().eq('candidate_id', c.id) }
    setBusy(false); say(error ? error.message : 'Candidate updated'); if (!error) onClose()
  }
  return (
    <div className="fixed inset-0 z-40 bg-black/70 grid place-items-center p-4 overflow-y-auto" role="dialog" aria-modal>
      <div className="card bg-ink w-full max-w-md space-y-3 my-8">
        <h3 className="font-display text-xl">Edit candidate</h3>
        <div className="flex flex-wrap gap-2">{photos.map((u, i) => <div key={u} className="relative"><img src={u} alt="" className="h-20 w-20 rounded-xl object-cover" />
          <button aria-label="Remove photo" className="absolute -top-2 -right-2 h-6 w-6 rounded-full bg-ember text-sm" onClick={() => setPhotos(photos.filter((_, n) => n !== i))}>×</button></div>)}</div>
        <input placeholder="Full name" value={f.full_name} onChange={e => setF({ ...f, full_name: e.target.value })} />
        <textarea placeholder="Short bio" value={f.bio} onChange={e => setF({ ...f, bio: e.target.value })} />
        <input placeholder="Instagram @username" value={f.instagram} onChange={e => setF({ ...f, instagram: e.target.value })} />
        <input placeholder="Telegram @handle" value={f.telegram} onChange={e => setF({ ...f, telegram: e.target.value })} />
        <input placeholder="Candidate's 4-digit student ID (blocks self-voting)" value={f.sid} onChange={e => setF({ ...f, sid: e.target.value })} />
        <label className="text-sm text-white/60">Add more photos (total max 5)</label>
        <input type="file" accept="image/*" multiple onChange={e => setFiles(Array.from(e.target.files ?? []))} />
        <div className="flex gap-2"><button className="btn flex-1 bg-white/10" onClick={onClose}>Cancel</button>
          <button disabled={busy} className="btn flex-1 bg-neon text-ink" onClick={save}>{busy ? '...' : 'Save'}</button></div>
      </div>
    </div>)
}

function Verified({ onContinue }: { onContinue: () => void }) {
  return (
    <div className="glow min-h-screen grid place-items-center p-4">
      <motion.div {...fade} className="card w-full max-w-md text-center space-y-4">
        <img src="/brand.png" alt="HALF LIFE" className="h-28 mx-auto" />
        <h2 className="font-display text-2xl">Thank you for verifying your email!</h2>
        <button className="btn w-full bg-neon text-ink" onClick={onContinue}>Go to HALF LIFE</button>
      </motion.div>
    </div>)
}
